-- 014_verify: proves what 014_khoi_phuc.sql does, then ROLLS BACK (nothing is kept, not even a helper function; only a few
-- id numbers are used up, because sequences do not roll back). UNEXECUTED when written (no database was available): if a
-- check fails because of a typo in THIS file, fix the file, do not weaken the check.
-- Run in the Supabase SQL editor AFTER 014. Run the WHOLE file from "begin;" to "rollback;".
-- It runs as role authenticated with fake JWTs, so RLS, grants and the RPCs are exercised as the app sees them.
-- It creates TEMPORARY accounts in auth.users / app_users (a root, an admin, a user) and a few lenh_sx / xuat_kho rows with
-- Mã STT T014A .. T014E, all rolled back. Other real accounts and data are not touched.
-- Result: "Success. No rows returned" = every check passed (PASS lines are RAISE NOTICEs). A failed check stops with "FAIL ...".
begin;

-- Helpers (rolled back with everything).
create function public.t014_expect(p_sql text, p_state text, p_label text) returns void
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlstate = p_state then
      raise notice 'PASS %: % (%)', p_label, p_state, sqlerrm;
      return;
    end if;
    raise exception 'FAIL %: expected %, got % (%)', p_label, p_state, sqlstate, sqlerrm;
  end;
  raise exception 'FAIL %: no error, expected %', p_label, p_state;
end;
$$;
-- switch the fake JWT: 1 = root, 2 = admin, 3 = user
create function public.t014_as(p_n int) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000014b' || p_n,
    'email', (array['rootb-014', 'adm-014', 'user-014'])[p_n] || '@example.invalid', 'role', 'authenticated', 'is_anonymous', false)::text, true);
end;
$$;
grant execute on function public.t014_expect(text, text, text), public.t014_as(int) to authenticated;

-- Setup as the owner: temporary accounts, one audit row of a table the undo must refuse.
select set_config('request.jwt.claims', '', true);
select set_config('request.headers', '', true);
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, banned_until) values
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000014b1', 'authenticated', 'authenticated', 'rootb-014@example.invalid', now(), null),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000014b2', 'authenticated', 'authenticated', 'adm-014@example.invalid',   now(), null),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000014b3', 'authenticated', 'authenticated', 'user-014@example.invalid',  now(), null);
insert into public.app_users (email, ten, role, active, created_by) values
  ('rootb-014@example.invalid', 'Root thử 14',  'root',  true, null),
  ('adm-014@example.invalid',   'Admin thử 14', 'admin', true, null),
  ('user-014@example.invalid',  'User thử 14',  'user',  true, null);
do $$
declare i bigint;
begin
  insert into public.audit_log (tbl, op, row_id, old, new, email)
  values ('app_users', 'UPDATE', 1, '{"a":1}', '{"a":2}', 'rootb-014@example.invalid') returning id into i;
  perform set_config('kho.bad014', i::text, true);
end $$;

-- 1. Grants, the label of an undo, the nguon column.
do $$
declare f text;
begin
  foreach f in array array['public.khoi_phuc_xem(bigint)', 'public.khoi_phuc_thao_tac(bigint,boolean)'] loop
    if has_function_privilege('anon', f, 'execute') or not has_function_privilege('authenticated', f, 'execute') then
      raise exception 'FAIL 1: execute rights of % are wrong (anon none, authenticated yes)', f; end if;
  end loop;
  foreach f in array array['private.kp_phan_tich(bigint)', 'private.kp_da_hoan(bigint)', 'private.kp_xd(text,boolean,text)'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then
      raise exception 'FAIL 1: the helper % must not be executable by anon / authenticated', f; end if;
  end loop;
  if exists (select 1 from pg_constraint c where c.conrelid = 'public.audit_log'::regclass and c.contype = 'c') then
    raise exception 'FAIL 1: audit_log has a CHECK constraint, it may forbid the nguon label khoi_phuc'; end if;
  raise notice 'PASS 1a: grants (anon none, authenticated the 2 RPCs only), no CHECK on audit_log';

  -- audit_nguon: sql (no JWT), import (header), app (JWT), khoi_phuc (setting beats all)
  if private.audit_nguon() is distinct from 'sql' then raise exception 'FAIL 1: no JWT must give sql, got %', private.audit_nguon(); end if;
  perform set_config('request.headers', '{"x-nguon":"import"}', true);
  if private.audit_nguon() is distinct from 'import' then raise exception 'FAIL 1: header import must give import'; end if;
  perform set_config('request.headers', '', true);
  perform public.t014_as(1);
  if private.audit_nguon() is distinct from 'app' then raise exception 'FAIL 1: a JWT must give app, got %', private.audit_nguon(); end if;
  perform set_config('kho.nguon', 'khoi_phuc', true);
  if private.audit_nguon() is distinct from 'khoi_phuc' then raise exception 'FAIL 1: kho.nguon = khoi_phuc must give khoi_phuc'; end if;
  perform set_config('kho.nguon', '', true);
  if private.audit_nguon() is distinct from 'app' then raise exception 'FAIL 1: after the reset a JWT must give app again'; end if;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'PASS 1b: audit_nguon gives sql / import / app as before and khoi_phuc when kho.nguon says so';
end $$;

select set_config('request.jwt.claims', '', true);
set local role authenticated;

-- 2. Not root: refused (admin, plain user, no JWT user). Nothing to read, nothing to run.
do $$
declare n int;
begin
  foreach n in array array[2, 3] loop
    perform public.t014_as(n);
    perform public.t014_expect($q$select public.khoi_phuc_xem(1)$q$, '42501', '2a xem as role ' || n);
    perform public.t014_expect($q$select public.khoi_phuc_thao_tac(1, true)$q$, '42501', '2b thao_tac as role ' || n);
  end loop;
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000014ff","email":"nobody-014@example.invalid","role":"authenticated","is_anonymous":false}', true);
  perform public.t014_expect($q$select public.khoi_phuc_xem(1)$q$, '42501', '2c xem as an unlisted user');
  raise notice 'PASS 2: admin, user and an unlisted user are refused with 42501';
end $$;

-- 3. As root: bad ids.
do $$
begin
  perform public.t014_as(1);
  perform public.t014_expect($q$select public.khoi_phuc_xem(-1)$q$, 'P0002', '3a no such audit row');
  perform public.t014_expect(format($q$select public.khoi_phuc_xem(%s)$q$, current_setting('kho.bad014')), '22023', '3b a table that cannot be undone');
  perform public.t014_expect(format($q$select public.khoi_phuc_thao_tac(%s, true)$q$, current_setting('kho.bad014')), '22023', '3c the same on the undo');
  raise notice 'PASS 3: unknown audit row -> P0002, other table -> 22023';
end $$;

-- 4. UPDATE: dry run, undo, label, log, "already undone", redo, soft conflict.
do $$
declare
  i bigint; au bigint; au2 bigint; x jsonb; r jsonb; moi bigint; n1 bigint; n2 bigint; n3 bigint; n4 bigint;
begin
  perform public.t014_as(1);
  insert into public.lenh_sx (loai, ma_stt, so_luong, ghi_chu) values ('XCT', 'T014A', 5, 'v014') returning id into i;
  update public.lenh_sx set so_luong = 7 where id = i;
  select max(l.id) into au from public.audit_log l where l.tbl = 'lenh_sx' and l.op = 'UPDATE' and l.row_id = i;
  x := public.khoi_phuc_xem(au);
  if x ->> 'hanh_dong' is distinct from 'sua' or x ->> 'bang' is distinct from 'lenh_sx' or x ->> 'ma_stt' is distinct from 'T014A'
     or x ->> 'loai' is distinct from 'XCT' or x -> 'khac' is distinct from '["so_luong"]'::jsonb
     or (x -> 'truoc' ->> 'so_luong')::numeric is distinct from 7 or (x -> 'sau' ->> 'so_luong')::numeric is distinct from 5
     or jsonb_array_length(x -> 'xung_dot') is distinct from 0 then
    raise exception 'FAIL 4: dry run of an UPDATE is wrong: %', x; end if;
  if (select so_luong from public.lenh_sx where id = i) is distinct from 7 then raise exception 'FAIL 4: the dry run changed data'; end if;
  raise notice 'PASS 4a: dry run of an UPDATE (sua, so_luong 7 -> 5, no conflict, nothing changed)';

  r := public.khoi_phuc_thao_tac(au);
  moi := (r ->> 'audit_moi')::bigint;
  if (r ->> 'ok')::boolean is distinct from true or moi is null then raise exception 'FAIL 4: bad answer %', r; end if;
  if (select so_luong from public.lenh_sx where id = i) is distinct from 5 or (select version from public.lenh_sx where id = i) is distinct from 2 then
    raise exception 'FAIL 4: after the undo so_luong must be 5 and version 2 (0 insert, 1 update, 2 undo)'; end if;
  if not exists (select 1 from public.audit_log l where l.id = moi and l.nguon = 'khoi_phuc' and l.op = 'UPDATE' and l.row_id = i
                 and (l.new ->> 'so_luong')::numeric = 5) then
    raise exception 'FAIL 4: the audit row of the undo is missing or not labelled khoi_phuc'; end if;
  if not exists (select 1 from public.nhat_ky k where k.hanh_dong = 'khoi_phuc' and k.doi_tuong = 'lenh_sx#' || i
                 and k.email = 'rootb-014@example.invalid' and (k.chi_tiet ->> 'audit_id')::bigint = au
                 and (k.chi_tiet ->> 'audit_moi')::bigint = moi and k.chi_tiet ->> 'hanh_dong' = 'sua' and k.chi_tiet ->> 'ep' = 'false') then
    raise exception 'FAIL 4: the nhat_ky row of the undo is missing or wrong'; end if;
  if not exists (select 1 from public.v_nhat_ky v where v.loai_nguon = 'thao_tac' and v.hanh_dong = 'khoi_phuc'
                 and v.mo_ta like 'Khôi phục sửa Lệnh SX T014A (sổ XCT)%') then
    raise exception 'FAIL 4: v_nhat_ky does not show the undo as "Khôi phục sửa Lệnh SX T014A"'; end if;
  if not exists (select 1 from public.v_nhat_ky v where v.id = 'd' || moi and v.nguon = 'khoi_phuc') then
    raise exception 'FAIL 4: v_nhat_ky does not show nguon khoi_phuc on the data row of the undo'; end if;
  raise notice 'PASS 4b: undo done (so_luong 5, version 2), audit row nguon khoi_phuc, nhat_ky row, v_nhat_ky line';

  -- again: already undone
  if not (public.khoi_phuc_xem(au) -> 'xung_dot' @> '[{"ma":"DA_KHOI_PHUC","cung":true}]'::jsonb) then raise exception 'FAIL 4: no DA_KHOI_PHUC after an undo'; end if;
  perform public.t014_expect(format($q$select public.khoi_phuc_thao_tac(%s)$q$, au), 'KP001', '4c second undo, no override');
  perform public.t014_expect(format($q$select public.khoi_phuc_thao_tac(%s, true)$q$, au), 'KP002', '4d second undo WITH override is still refused');

  -- redo = undo of the undo; afterwards au is not undone any more
  r := public.khoi_phuc_thao_tac(moi);
  if (select so_luong from public.lenh_sx where id = i) is distinct from 7 then raise exception 'FAIL 4: redo must give so_luong 7'; end if;
  if jsonb_array_length(public.khoi_phuc_xem(au) -> 'xung_dot') is distinct from 0 then
    raise exception 'FAIL 4: after the redo the first entry must be undoable again: %', public.khoi_phuc_xem(au); end if;
  if not (public.khoi_phuc_xem(moi) -> 'xung_dot' @> '[{"ma":"DA_KHOI_PHUC"}]'::jsonb) then raise exception 'FAIL 4: the undone undo must be marked'; end if;
  perform public.khoi_phuc_thao_tac(au);
  if (select so_luong from public.lenh_sx where id = i) is distinct from 5 then raise exception 'FAIL 4: undo after redo must give 5'; end if;
  raise notice 'PASS 4e: redo (undo of an undo) works and frees the first entry';

  -- soft conflict: the same column changed again
  update public.lenh_sx set so_luong = 9 where id = i;
  select max(l.id) into au2 from public.audit_log l where l.tbl = 'lenh_sx' and l.op = 'UPDATE' and l.row_id = i and l.nguon = 'app';
  update public.lenh_sx set so_luong = 11 where id = i;
  x := public.khoi_phuc_xem(au2);
  if not (x -> 'xung_dot' @> '[{"ma":"SUA_SAU","cung":false}]'::jsonb) or jsonb_array_length(x -> 'xung_dot') is distinct from 1 then
    raise exception 'FAIL 4: expected exactly one soft conflict SUA_SAU, got %', x -> 'xung_dot'; end if;
  select count(*) into n1 from public.audit_log; select count(*) into n2 from public.nhat_ky;
  perform public.t014_expect(format($q$select public.khoi_phuc_thao_tac(%s)$q$, au2), 'KP001', '4f soft conflict without override');
  if (select so_luong from public.lenh_sx where id = i) is distinct from 11 then raise exception 'FAIL 4: a refused undo changed data'; end if;
  select count(*) into n3 from public.audit_log; select count(*) into n4 from public.nhat_ky;
  if n1 is distinct from n3 or n2 is distinct from n4 then raise exception 'FAIL 4: a refused undo wrote log rows'; end if;
  r := public.khoi_phuc_thao_tac(au2, true);
  if (select so_luong from public.lenh_sx where id = i) is distinct from 5 then raise exception 'FAIL 4: override must set so_luong back to 5'; end if;
  if not exists (select 1 from public.nhat_ky k where (k.chi_tiet ->> 'audit_id')::bigint = au2 and k.chi_tiet ->> 'ep' = 'true') then
    raise exception 'FAIL 4: the nhat_ky row must say ep = true when a soft conflict was overridden'; end if;
  raise notice 'PASS 4f: a soft conflict stops the undo (KP001, nothing written) and is overridden with p_ep';
end $$;

-- 5. DELETE: re-insert with the original id; unique-key clash is hard.
do $$
declare
  ib bigint; ad bigint; ad2 bigint; x jsonb; r jsonb; n1 bigint; n2 bigint; n3 bigint; n4 bigint;
begin
  perform public.t014_as(1);
  insert into public.lenh_sx (loai, ma_stt, so_luong, ghi_chu) values ('XCT', 'T014B', 3, 'b014') returning id into ib;
  delete from public.lenh_sx where id = ib;
  select max(l.id) into ad from public.audit_log l where l.tbl = 'lenh_sx' and l.op = 'DELETE' and l.row_id = ib;
  x := public.khoi_phuc_xem(ad);
  if x ->> 'hanh_dong' is distinct from 'xoa' or jsonb_typeof(x -> 'truoc') is distinct from 'null' or x -> 'sau' ->> 'ma_stt' is distinct from 'T014B'
     or (x -> 'sau' ->> 'so_luong')::numeric is distinct from 3 or jsonb_array_length(x -> 'xung_dot') is distinct from 0
     or (x -> 'sau') ->> 'id' is not null or (x -> 'sau') ->> 'version' is not null then
    raise exception 'FAIL 5: dry run of a DELETE is wrong: %', x; end if;
  r := public.khoi_phuc_thao_tac(ad);
  if not exists (select 1 from public.lenh_sx t where t.id = ib and t.ma_stt = 'T014B' and t.so_luong = 3 and t.ghi_chu = 'b014' and t.version = 0) then
    raise exception 'FAIL 5: the deleted row must be back with its ORIGINAL id and values'; end if;
  if not exists (select 1 from public.audit_log l where l.id = (r ->> 'audit_moi')::bigint and l.op = 'INSERT' and l.nguon = 'khoi_phuc' and l.row_id = ib) then
    raise exception 'FAIL 5: the re-insert must be logged as INSERT with nguon khoi_phuc'; end if;
  raise notice 'PASS 5a: a deleted row is re-inserted with its original id and values';

  -- delete again; a new row takes the Mã STT: hard conflict
  delete from public.lenh_sx where id = ib;
  select max(l.id) into ad2 from public.audit_log l where l.tbl = 'lenh_sx' and l.op = 'DELETE' and l.row_id = ib;
  insert into public.lenh_sx (loai, ma_stt, so_luong) values ('XCT', 'T014B', 99);
  x := public.khoi_phuc_xem(ad2);
  if not (x -> 'xung_dot' @> '[{"ma":"KHOA_TRUNG","cung":true}]'::jsonb) then raise exception 'FAIL 5: expected KHOA_TRUNG, got %', x -> 'xung_dot'; end if;
  select count(*) into n1 from public.audit_log; select count(*) into n2 from public.nhat_ky;
  perform public.t014_expect(format($q$select public.khoi_phuc_thao_tac(%s)$q$, ad2), 'KP001', '5b unique clash, no override');
  perform public.t014_expect(format($q$select public.khoi_phuc_thao_tac(%s, true)$q$, ad2), '23505', '5c unique clash WITH override is refused');
  select count(*) into n3 from public.audit_log; select count(*) into n4 from public.nhat_ky;
  if n1 is distinct from n3 or n2 is distinct from n4 or exists (select 1 from public.lenh_sx where id = ib) then
    raise exception 'FAIL 5: a refused re-insert changed data or the logs'; end if;
  raise notice 'PASS 5d: a Mã STT taken by another row cannot be re-inserted, nothing is written';
end $$;

-- 6. INSERT: undo = delete; the row gone; children block.
do $$
declare
  ic bigint; ai bigint; x jsonb; r jsonb; id_d bigint; ap bigint;
begin
  perform public.t014_as(1);
  insert into public.lenh_sx (loai, ma_stt, so_luong, ghi_chu) values ('XCT', 'T014C', 1, 'c014') returning id into ic;
  update public.lenh_sx set ghi_chu = 'c014 sửa' where id = ic;
  select max(l.id) into ai from public.audit_log l where l.tbl = 'lenh_sx' and l.op = 'INSERT' and l.row_id = ic;
  x := public.khoi_phuc_xem(ai);
  if x ->> 'hanh_dong' is distinct from 'them' or x -> 'truoc' ->> 'ma_stt' is distinct from 'T014C' or jsonb_typeof(x -> 'sau') is distinct from 'null'
     or not (x -> 'xung_dot' @> '[{"ma":"SUA_SAU","cung":false}]'::jsonb) then
    raise exception 'FAIL 6: dry run of an INSERT is wrong: %', x; end if;
  perform public.t014_expect(format($q$select public.khoi_phuc_thao_tac(%s)$q$, ai), 'KP001', '6a edited after insert, no override');
  r := public.khoi_phuc_thao_tac(ai, true);
  if exists (select 1 from public.lenh_sx where id = ic) then raise exception 'FAIL 6: the inserted row must be deleted'; end if;
  if not exists (select 1 from public.audit_log l where l.id = (r ->> 'audit_moi')::bigint and l.op = 'DELETE' and l.nguon = 'khoi_phuc') then
    raise exception 'FAIL 6: the delete must be logged with nguon khoi_phuc'; end if;
  x := public.khoi_phuc_xem(ai);
  if not (x -> 'xung_dot' @> '[{"ma":"DONG_MAT"}]'::jsonb) or not (x -> 'xung_dot' @> '[{"ma":"DA_KHOI_PHUC"}]'::jsonb) then
    raise exception 'FAIL 6: after the undo expected DONG_MAT and DA_KHOI_PHUC, got %', x -> 'xung_dot'; end if;
  perform public.t014_expect(format($q$select public.khoi_phuc_thao_tac(%s, true)$q$, ai), 'KP002', '6b the row is gone and the entry is undone');
  -- the redo of that delete (undo of the undo) puts the row back
  r := public.khoi_phuc_thao_tac((r ->> 'audit_moi')::bigint);
  if not exists (select 1 from public.lenh_sx where id = ic and ma_stt = 'T014C') then raise exception 'FAIL 6: the redo must put the row back'; end if;
  raise notice 'PASS 6a: undo of an INSERT deletes the row; redo puts it back';

  -- a lenh_sx with an xuat_kho line cannot be removed
  insert into public.lenh_sx (loai, ma_stt, so_luong) values ('XCT', 'T014D', 1);
  select max(l.id) into ap from public.audit_log l where l.tbl = 'lenh_sx' and l.op = 'INSERT' and (l.new ->> 'ma_stt') = 'T014D';
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values ('XCT', 'T014D', 'T014-PXK', 'd014');
  if not (public.khoi_phuc_xem(ap) -> 'xung_dot' @> '[{"ma":"CON_DONG_CON","cung":true}]'::jsonb) then raise exception 'FAIL 6: expected CON_DONG_CON'; end if;
  perform public.t014_expect(format($q$select public.khoi_phuc_thao_tac(%s, true)$q$, ap), 'KP003', '6c lenh_sx with children, even with override');
  raise notice 'PASS 6b: a lenh_sx that still has xuat_kho lines is not deleted by an undo';
end $$;

-- 7. Số PXK: a restored line keeps its number, nothing is issued, a re-issued number blocks.
do $$
declare
  k1 bigint; k2 bigint; k3 bigint; n text; a1 bigint; a2 bigint; s0 text; s1 text; x jsonb; mx0 text; mx1 text;
begin
  perform public.t014_as(1);
  insert into public.lenh_sx (loai, ma_stt, so_luong) values ('XCT', 'T014E', 1);
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values ('XCT', 'T014E', '#014a', 'k1'), ('XCT', 'T014E', '#014a', 'k2');
  select id, so_pxk into k1, n from public.xuat_kho where ghi_chu = 'k1' and ma_stt = 'T014E';
  select id into k2 from public.xuat_kho where ghi_chu = 'k2' and ma_stt = 'T014E';
  if n is null or n like '#%' or n is distinct from (select so_pxk from public.xuat_kho where id = k2) then raise exception 'FAIL 7: setup, number is %', n; end if;
  select coalesce(string_agg(s.ky || ':' || s.san, ',' order by s.ky), '') into s0 from public.so_pxk_san s;
  select coalesce(max(x.so_pxk), '') into mx0 from public.xuat_kho x where x.so_pxk like 'AH%';

  -- one line of a phiếu that still has another line: restore is fine
  delete from public.xuat_kho where id = k1;
  select max(l.id) into a1 from public.audit_log l where l.tbl = 'xuat_kho' and l.op = 'DELETE' and l.row_id = k1;
  x := public.khoi_phuc_xem(a1);
  if x ->> 'so_pxk' is distinct from n or jsonb_array_length(x -> 'xung_dot') is distinct from 0 then raise exception 'FAIL 7: restore of one line of a live phiếu must be free of conflicts: %', x; end if;
  perform public.khoi_phuc_thao_tac(a1);
  if not exists (select 1 from public.xuat_kho t where t.id = k1 and t.so_pxk = n and t.ghi_chu = 'k1') then raise exception 'FAIL 7: the line must be back with its number %', n; end if;
  raise notice 'PASS 7a: a restored line keeps its Số PXK %', n;

  -- the whole phiếu deleted, its number given to a NEW phiếu (simulated by a line typed with the same number): hard conflict
  delete from public.xuat_kho where id in (k1, k2);
  select max(l.id) into a1 from public.audit_log l where l.tbl = 'xuat_kho' and l.op = 'DELETE' and l.row_id = k1;
  select max(l.id) into a2 from public.audit_log l where l.tbl = 'xuat_kho' and l.op = 'DELETE' and l.row_id = k2;
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values ('XCT', 'T014E', n, 'k3') returning id into k3;
  if not (public.khoi_phuc_xem(a1) -> 'xung_dot' @> '[{"ma":"PXK_CAP_LAI","cung":true}]'::jsonb) then
    raise exception 'FAIL 7: expected PXK_CAP_LAI, got %', public.khoi_phuc_xem(a1) -> 'xung_dot'; end if;
  perform public.t014_expect(format($q$select public.khoi_phuc_thao_tac(%s, true)$q$, a1), 'KP003', '7b re-issued Số PXK, even with override');
  if exists (select 1 from public.xuat_kho where id in (k1, k2)) then raise exception 'FAIL 7: a refused restore changed data'; end if;

  -- the new phiếu goes away: the number is free again, both lines come back, the second one because the first (an undo) counts as the same phiếu
  delete from public.xuat_kho where id = k3;
  if jsonb_array_length(public.khoi_phuc_xem(a1) -> 'xung_dot') is distinct from 0 then raise exception 'FAIL 7: no conflict expected once the number is free'; end if;
  perform public.khoi_phuc_thao_tac(a1);
  if jsonb_array_length(public.khoi_phuc_xem(a2) -> 'xung_dot') is distinct from 0 then raise exception 'FAIL 7: the second line must be restorable after the first'; end if;
  perform public.khoi_phuc_thao_tac(a2);
  if (select count(*) from public.xuat_kho where so_pxk = n and ma_stt = 'T014E' and ghi_chu in ('k1', 'k2')) is distinct from 2 then raise exception 'FAIL 7: both lines must be back'; end if;

  -- numbering untouched: floors and the highest AH number are as before the restores
  select coalesce(string_agg(s.ky || ':' || s.san, ',' order by s.ky), '') into s1 from public.so_pxk_san s;
  select coalesce(max(x.so_pxk), '') into mx1 from public.xuat_kho x where x.so_pxk like 'AH%';
  if s0 is distinct from s1 or mx0 is distinct from mx1 then raise exception 'FAIL 7: an undo touched the Số PXK numbering (% / % vs % / %)', s0, mx0, s1, mx1; end if;
  raise notice 'PASS 7c: a re-issued number blocks the restore, a free one does not, floors and numbering are untouched';
end $$;

reset role;
select set_config('request.jwt.claims', '', true);
rollback;
