-- 010_verify: proves what 010_nguoi_dung.sql does, then ROLLS BACK (no row is kept, not even a test helper
-- function; only a few id numbers are used up, because sequences do not roll back).
-- Run in the Supabase SQL editor after 010. Run the WHOLE file from "begin;" to "rollback;". A partial selection
-- is not safe, because check 8 deletes old log rows inside the transaction (the final rollback restores them).
-- It runs as role authenticated with fake JWTs, so RLS, grants and triggers are exercised as the app sees them.
-- DEPENDS ON REAL ACCOUNTS: the JWTs of the root and admin checks use the REAL Auth ids of the two seed accounts
-- (read from auth.users; 010 guarantees they exist). The fake users (user-010@..., off-010@..., etc.) are TEMPORARY rows
-- inserted into auth.users and app_users inside the transaction and rolled back. If a trigger on auth.users in your
-- project rejects a bare insert, the setup fails with an error before any check runs and nothing is changed.
-- Result: "Success. No rows returned" = every check passed (PASS lines are RAISE NOTICEs, shown by psql).
-- Any failed check stops the script with an error starting "FAIL".
begin;

-- Helper (rolled back with everything): run one statement as the CURRENT role / JWT and require SQLSTATE p_state.
create function public.t010_expect(p_sql text, p_state text, p_label text) returns void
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
grant execute on function public.t010_expect(text, text, text) to authenticated;

-- Setup as the owner (role postgres): the real ids, test users, old log rows.
select set_config('request.jwt.claims', '', true);
select set_config('request.headers', '', true);
do $$
begin
  perform set_config('kho.adm010', (select a.id::text from auth.users a where lower(a.email) = 'workingxuathang@gmail.com' limit 1), true);
  perform set_config('kho.root010', (select a.id::text from auth.users a where lower(a.email) = 'thaibao06061997@gmail.com' limit 1), true);
  if nullif(current_setting('kho.adm010'), '') is null or nullif(current_setting('kho.root010'), '') is null then
    raise exception 'FAIL 0: the 2 seed accounts must exist in auth.users';
  end if;
end $$;
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, banned_until) values
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000010b3', 'authenticated', 'authenticated', 'user-010@example.invalid',    now(), null),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000010b4', 'authenticated', 'authenticated', 'off-010@example.invalid',     now(), null),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000010b5', 'authenticated', 'authenticated', 'nobody-010@example.invalid',  now(), null),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000010b7', 'authenticated', 'authenticated', 'unconf-010@example.invalid',  null,  null),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000010b8', 'authenticated', 'authenticated', 'ban-010@example.invalid',     now(), now() + interval '1 day');
insert into public.app_users (email, ten, role, active, created_by) values
  ('user-010@example.invalid',   'User thử', 'user', true,  'verify-010'),
  ('off-010@example.invalid',    'Đã khóa',  'user', false, 'verify-010'),
  ('unconf-010@example.invalid', 'Chưa xác nhận', 'user', true, 'verify-010'),
  ('ban-010@example.invalid',    'Bị ban',   'user', true,  'verify-010');
insert into public.nhat_ky (at, email, hanh_dong) values
  (now() - interval '2 years', 'old-010@example.invalid', 'dang_nhap'),
  (now() - interval '1 month', 'recent-010@example.invalid', 'dang_nhap');
insert into public.audit_log (at, tbl, op, email) values
  (now() - interval '2 years', 'verify010', 'DELETE', 'old-010@example.invalid'),
  (now() - interval '1 month', 'verify010', 'DELETE', 'recent-010@example.invalid');

-- 1. Seed, policies, grants, helpers (as owner).
do $$
declare n int; f text;
begin
  if not exists (select 1 from public.app_users where email = 'thaibao06061997@gmail.com' and role = 'root' and active) then
    raise exception 'FAIL 1: root seed row missing'; end if;
  if not exists (select 1 from public.app_users where email = 'workingxuathang@gmail.com' and role = 'admin' and active) then
    raise exception 'FAIL 1: admin seed row missing'; end if;
  if (select count(*) from public.lenh_sx) = 0 then raise exception 'FAIL 1: lenh_sx is empty, nothing to test with'; end if;
  raise notice 'PASS 1a: seed rows exist (root, admin)';

  select count(*) into n from pg_policies
  where schemaname = 'public' and tablename in ('lenh_sx', 'ban_giao', 'xuat_kho');
  if n is distinct from 12 or exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'authenticated all'
                        and tablename in ('lenh_sx', 'ban_giao', 'xuat_kho')) then
    raise exception 'FAIL 1: expected exactly 12 policies (select/insert/update/delete x 3) and no "authenticated all", found % policies', n;
  end if;
  raise notice 'PASS 1b: 12 policies on the 3 data tables, the open one is gone';

  foreach f in array array['public.vai_tro_cua_toi()', 'public.nguoi_dung_ds()', 'public.nguoi_dung_them(text,text,text)',
      'public.nguoi_dung_doi(text,text,text,boolean)', 'public.nguoi_dung_dat_lai_mk(text)', 'public.ghi_nhat_ky(text,text,jsonb)',
      'public.nhat_ky_don(integer)', 'public.nguoi_dung_auth_id(text)'] loop
    if has_function_privilege('anon', f, 'execute') then raise exception 'FAIL 1: anon can execute %', f; end if;
    if (f = 'public.nguoi_dung_auth_id(text)') = has_function_privilege('authenticated', f, 'execute') then
      raise exception 'FAIL 1: authenticated execute right on % is wrong', f; end if;
  end loop;
  if not has_function_privilege('service_role', 'public.nguoi_dung_auth_id(text)', 'execute') then
    raise exception 'FAIL 1: service_role cannot execute nguoi_dung_auth_id'; end if;
  if has_table_privilege('anon', 'public.app_users', 'select') or has_table_privilege('anon', 'public.nhat_ky', 'select')
     or has_table_privilege('anon', 'public.v_nhat_ky', 'select')
     or has_table_privilege('authenticated', 'public.app_users', 'insert') or has_table_privilege('authenticated', 'public.app_users', 'update')
     or has_table_privilege('authenticated', 'public.app_users', 'delete') or has_table_privilege('authenticated', 'public.nhat_ky', 'insert')
     or not has_table_privilege('authenticated', 'public.v_nhat_ky', 'select') then
    raise exception 'FAIL 1: table grants of app_users / nhat_ky / v_nhat_ky are wrong';
  end if;
  raise notice 'PASS 1c: function and table grants (anon nothing; authenticated select only; auth_id service_role only)';

  -- schema private: anon has nothing; authenticated may run only the helpers that policies / the view call
  if has_schema_privilege('anon', 'private', 'usage') then raise exception 'FAIL 1: anon has usage on schema private'; end if;
  foreach f in array array['private.my_email()', 'private.my_role()', 'private.nd_ghi(text,text,jsonb)', 'private.audit_nguon()',
      'private.audit_row()', 'private.audit_ins()', 'private.json_khac(jsonb,jsonb)', 'private.mo_ta_du_lieu(text,text,jsonb,jsonb)',
      'private.mo_ta_thao_tac(text,text,jsonb)', 'private.sach(text,integer)'] loop
    if has_function_privilege('anon', f, 'execute') then raise exception 'FAIL 1: anon can execute %', f; end if;
    if (f in ('private.my_email()', 'private.my_role()', 'private.json_khac(jsonb,jsonb)', 'private.mo_ta_du_lieu(text,text,jsonb,jsonb)',
              'private.mo_ta_thao_tac(text,text,jsonb)')) is distinct from has_function_privilege('authenticated', f, 'execute') then
      raise exception 'FAIL 1: authenticated execute right on % is wrong', f; end if;
  end loop;
  raise notice 'PASS 1d: anon has no usage / execute in schema private; authenticated only on the policy and view helpers';

  if private.sach('  a' || chr(7) || 'b' || chr(10) || ' ', 100) is distinct from 'ab' or length(private.sach(repeat('x', 300), 200)) is distinct from 200 then
    raise exception 'FAIL 1: private.sach does not strip control characters / cut'; end if;
  if public.nguoi_dung_auth_id('  WorkingXuatHang@Gmail.com ') is distinct from current_setting('kho.adm010')::uuid then
    raise exception 'FAIL 1: nguoi_dung_auth_id did not find the admin Auth user'; end if;
  raise notice 'PASS 1e: private.sach strips control characters and cuts; nguoi_dung_auth_id finds an Auth user';
end $$;

-- 2. The nguon of a change made with no JWT (SQL editor / service key) is 'sql'.
do $$
declare k record; i bigint; a record;
begin
  select loai, ma_stt into k from public.lenh_sx where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' limit 1;
  insert into public.xuat_kho (loai, ma_stt, ghi_chu) values (k.loai, k.ma_stt, '010_sql') returning id into i;
  select * into a from public.audit_log where tbl = 'xuat_kho' and op = 'INSERT' and row_id = i;
  if a.id is null or a.nguon is distinct from 'sql' or a.uid is not null or a.email is not null or a.new->>'ghi_chu' is distinct from '010_sql' then
    raise exception 'FAIL 2: insert with no JWT: expected INSERT row with nguon sql, got %', to_jsonb(a); end if;
  raise notice 'PASS 2: insert with no JWT logged with nguon = sql';
end $$;

-- 3. Not listed / inactive / anonymous / unconfirmed / banned / wrong Auth id: nothing readable, nothing writable, no RPC.
select set_config('request.jwt.claims', '{}', true);
set local role authenticated;
do $$
declare c record; n bigint;
begin
  for c in select * from (values
      ('00000000-0000-0000-0000-0000000010b5', 'nobody-010@example.invalid', false, 'not listed'),
      ('00000000-0000-0000-0000-0000000010b4', 'off-010@example.invalid', false, 'inactive'),
      (current_setting('kho.adm010'), 'workingxuathang@gmail.com', true, 'anonymous JWT'),
      ('00000000-0000-0000-0000-0000000010b7', 'unconf-010@example.invalid', false, 'unconfirmed Auth e-mail'),
      ('00000000-0000-0000-0000-0000000010b8', 'ban-010@example.invalid', false, 'banned in Auth'),
      ('00000000-0000-0000-0000-0000000010ff', 'workingxuathang@gmail.com', false, 'admin e-mail but another Auth id')
    ) t(sub, email, anon, why) loop
    perform set_config('request.jwt.claims', json_build_object('sub', c.sub, 'email', c.email, 'role', 'authenticated',
      'is_anonymous', c.anon)::text, true);
    select (select count(*) from public.lenh_sx) + (select count(*) from public.ban_giao) + (select count(*) from public.xuat_kho)
         + (select count(*) from public.v_xuat_kho) + (select count(*) from public.v_ban_giao) + (select count(*) from public.audit_log)
         + (select count(*) from public.nhat_ky) + (select count(*) from public.v_nhat_ky) + (select count(*) from public.app_users) into n;
    if n is distinct from 0 then raise exception 'FAIL 3: % user sees % rows', c.why, n; end if;
    if public.vai_tro_cua_toi() is not null then raise exception 'FAIL 3: % user has a role', c.why; end if;
    perform public.t010_expect($q$insert into public.lenh_sx (loai, ma_stt) values ('XCT', 'T010NOBODY')$q$, '42501', '3a insert as ' || c.why);
    perform public.t010_expect($q$select public.nguoi_dung_ds()$q$, '42501', '3b list users as ' || c.why);
    perform public.t010_expect($q$select public.nguoi_dung_them('x-010@example.invalid', 'X', 'user')$q$, '42501', '3c add user as ' || c.why);
    perform public.t010_expect($q$select public.ghi_nhat_ky('dang_nhap')$q$, '42501', '3d write log as ' || c.why);
    update public.lenh_sx set ghi_chu = 'x'; get diagnostics n = row_count;
    if n is distinct from 0 then raise exception 'FAIL 3: % user updated % rows', c.why, n; end if;
    delete from public.xuat_kho; get diagnostics n = row_count;
    if n is distinct from 0 then raise exception 'FAIL 3: % user deleted % rows', c.why, n; end if;
  end loop;
  raise notice 'PASS 3: unlisted, inactive, anonymous, unconfirmed, banned and wrong-id users see 0 rows, cannot write, cannot call the RPCs';
end $$;

-- 4. A plain user: reads, inserts, updates; cannot delete; sees only own app_users row; no log, no admin RPC.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000010b3","email":"user-010@example.invalid","role":"authenticated","is_anonymous":false}', true);
do $$
declare n bigint; i bigint;
begin
  if public.vai_tro_cua_toi() is distinct from 'user' then raise exception 'FAIL 4: role is %', public.vai_tro_cua_toi(); end if;
  if (select count(*) from public.lenh_sx) = 0 or (select count(*) from public.v_xuat_kho) = 0 then raise exception 'FAIL 4: user cannot read data'; end if;
  insert into public.lenh_sx (loai, ma_stt) values ('XCT', 'T010USER') returning id into i;
  update public.lenh_sx set ghi_chu = '010' where id = i; get diagnostics n = row_count;
  if n is distinct from 1 then raise exception 'FAIL 4: user could not update (% rows)', n; end if;
  delete from public.lenh_sx where id = i; get diagnostics n = row_count;
  if n is distinct from 0 or not exists (select 1 from public.lenh_sx where id = i) then raise exception 'FAIL 4: user deleted a row'; end if;
  raise notice 'PASS 4a: user reads, inserts, updates, but delete removes 0 rows';

  if (select count(*) from public.app_users) is distinct from 1 or (select count(*) from public.audit_log) is distinct from 0
     or (select count(*) from public.nhat_ky) is distinct from 0 or (select count(*) from public.v_nhat_ky) is distinct from 0 then
    raise exception 'FAIL 4: user sees users / logs they should not'; end if;
  perform public.t010_expect($q$select public.nguoi_dung_ds()$q$, '42501', '4b list users');
  perform public.t010_expect($q$select public.nguoi_dung_them('x-010@example.invalid', 'X', 'user')$q$, '42501', '4c add user');
  perform public.t010_expect($q$select public.nguoi_dung_doi('user-010@example.invalid', null, 'root', null)$q$, '42501', '4d promote self');
  perform public.t010_expect($q$select public.nhat_ky_don(12)$q$, '42501', '4e retention');
  perform public.t010_expect($q$update public.app_users set role = 'root'$q$, '42501', '4f direct app_users update');
  perform public.t010_expect($q$insert into public.nhat_ky (hanh_dong) values ('dang_nhap')$q$, '42501', '4g direct nhat_ky insert');
  perform public.t010_expect($q$select private.nd_ghi('x', null, null)$q$, '42501', '4k private.nd_ghi');
  perform public.t010_expect($q$select private.audit_ins()$q$, '42501', '4l private.audit_ins');
  perform public.t010_expect($q$select private.audit_row()$q$, '42501', '4m private.audit_row');
  raise notice 'PASS 4b: user sees only own app_users row, no logs, no admin RPC, no direct writes, no private helpers';

  -- ghi_nhat_ky: whitelist, size cap, control characters, length, identity from the JWT
  perform public.ghi_nhat_ky('in_phieu', 'AH26/12-150', '{"k":1}'::jsonb);
  perform public.ghi_nhat_ky('in_bang_ke', 'a' || chr(7) || 'b' || chr(10) || 'c');
  perform public.ghi_nhat_ky('in_phieu', repeat('z', 250));
  perform public.t010_expect($q$select public.ghi_nhat_ky('xoa_het')$q$, '22023', '4h action not in the whitelist');
  perform public.t010_expect($q$select public.ghi_nhat_ky('in_phieu', null, jsonb_build_object('x', repeat('a', 3000)))$q$, '22023', '4i detail over 2 KB');
end $$;

-- 5. Admin (mixed-case e-mail, as a JWT may carry it): data, user management rules, audit of inserts.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('kho.adm010'), 'email', 'WorkingXuatHang@Gmail.com',
  'role', 'authenticated', 'is_anonymous', false)::text, true);
do $$
declare
  k record; n bigint; i bigint; a record; u public.app_users; m text;
  sub uuid := current_setting('kho.adm010')::uuid;
begin
  if public.vai_tro_cua_toi() is distinct from 'admin' then raise exception 'FAIL 5: role is %', public.vai_tro_cua_toi(); end if;
  if (select count(*) from public.lenh_sx) = 0 then raise exception 'FAIL 5: admin cannot read lenh_sx'; end if;
  insert into public.lenh_sx (loai, ma_stt) values ('XCT', 'T010ADMIN') returning id into i;
  update public.lenh_sx set ghi_chu = '010' where id = i;
  delete from public.lenh_sx where id = i; get diagnostics n = row_count;
  if n is distinct from 1 then raise exception 'FAIL 5: admin could not delete'; end if;
  raise notice 'PASS 5a: admin (WorkingXuatHang@Gmail.com) reads, inserts, updates, deletes';

  -- audit of INSERT / UPDATE / DELETE with nguon
  select loai, ma_stt into k from public.lenh_sx where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' limit 1;
  insert into public.xuat_kho (loai, ma_stt, ghi_chu) values (k.loai, k.ma_stt, '010_verify') returning id into i;
  select * into a from public.audit_log where tbl = 'xuat_kho' and op = 'INSERT' and row_id = i;
  if a.id is null or a.nguon is distinct from 'app' or a.old is not null or a.new->>'ghi_chu' is distinct from '010_verify'
     or a.uid is distinct from sub or lower(a.email) is distinct from 'workingxuathang@gmail.com' then
    raise exception 'FAIL 5: xuat_kho insert audit wrong: %', to_jsonb(a); end if;
  raise notice 'PASS 5b: xuat_kho INSERT written to audit_log (op INSERT, new only, uid / email, nguon app)';

  update public.xuat_kho set ghi_chu = ghi_chu where id = i; -- no change: not logged
  if (select count(*) from public.audit_log where tbl = 'xuat_kho' and row_id = i) is distinct from 1 then
    raise exception 'FAIL 5: a no-change update was logged'; end if;
  update public.xuat_kho set ghi_chu = '010_verify_2' where id = i;
  select * into a from public.audit_log where tbl = 'xuat_kho' and op = 'UPDATE' and row_id = i;
  if a.id is null or a.nguon is distinct from 'app' or a.old->>'ghi_chu' is distinct from '010_verify'
     or a.new->>'ghi_chu' is distinct from '010_verify_2' then
    raise exception 'FAIL 5: xuat_kho update audit wrong: %', to_jsonb(a); end if;
  select mo_ta into m from public.v_nhat_ky where id = 'd' || a.id;
  if m is null or m not like 'Sửa Xuất kho % (sổ %): ghi_chu 010_verify → 010_verify_2' then raise exception 'FAIL 5: mo_ta of update is "%"', m; end if;
  select mo_ta into m from public.v_nhat_ky v join public.audit_log l on 'd' || l.id = v.id where l.tbl = 'xuat_kho' and l.op = 'INSERT' and l.row_id = i;
  if m is null or m not like 'Thêm dòng Xuất kho % (sổ %)' then raise exception 'FAIL 5: mo_ta of insert is "%"', m; end if;
  delete from public.xuat_kho where id = i;
  select mo_ta into m from public.v_nhat_ky v join public.audit_log l on 'd' || l.id = v.id where l.tbl = 'xuat_kho' and l.op = 'DELETE' and l.row_id = i;
  if m is null or m not like 'Xóa dòng Xuất kho % (sổ %)' then raise exception 'FAIL 5: mo_ta of delete is "%"', m; end if;
  raise notice 'PASS 5c: update / delete logged; v_nhat_ky mo_ta reads "%"', m;

  -- a member's bulk insert of 500 rows writes 500 INSERT audit rows
  insert into public.xuat_kho (loai, ma_stt, ghi_chu) select k.loai, k.ma_stt, '010_bulk' from generate_series(1, 500);
  select count(*), count(distinct row_id) into n, i from public.audit_log where tbl = 'xuat_kho' and op = 'INSERT' and new->>'ghi_chu' = '010_bulk';
  if n is distinct from 500 or i is distinct from 500 then raise exception 'FAIL 5: bulk insert of 500 wrote % audit rows (% distinct)', n, i; end if;
  raise notice 'PASS 5d: bulk insert of 500 rows wrote 500 INSERT audit rows';

  -- nguon from the x-nguon header
  perform set_config('request.headers', '{"x-nguon":"import"}', true);
  insert into public.xuat_kho (loai, ma_stt, ghi_chu) values (k.loai, k.ma_stt, '010_imp') returning id into i;
  if (select nguon from public.audit_log where tbl = 'xuat_kho' and op = 'INSERT' and row_id = i) is distinct from 'import' then
    raise exception 'FAIL 5: header x-nguon=import not honoured'; end if;
  perform set_config('request.headers', 'not json at all', true);
  insert into public.xuat_kho (loai, ma_stt, ghi_chu) values (k.loai, k.ma_stt, '010_bad') returning id into i;
  if (select nguon from public.audit_log where tbl = 'xuat_kho' and op = 'INSERT' and row_id = i) is distinct from 'app' then
    raise exception 'FAIL 5: a malformed header should give nguon app'; end if;
  perform set_config('request.headers', '', true);
  raise notice 'PASS 5e: nguon = import with header x-nguon: import; malformed header falls back to app';

  -- user management as admin
  if (select count(*) from public.nguoi_dung_ds()) < 4 then raise exception 'FAIL 5: admin list is short'; end if;
  u := public.nguoi_dung_them('  New-010@Example.Invalid ', 'N' || chr(7) || 'ew', 'user');
  if u.email is distinct from 'new-010@example.invalid' or u.role is distinct from 'user' or u.active is not true
     or u.created_by is distinct from 'workingxuathang@gmail.com' or u.ten is distinct from 'New' then
    raise exception 'FAIL 5: nguoi_dung_them returned %', to_jsonb(u); end if;
  raise notice 'PASS 5f: admin adds a user (e-mail normalised, name cleaned, created_by = admin)';
  perform public.t010_expect($q$select public.nguoi_dung_them('new-010@example.invalid', 'N', 'user')$q$, '23505', '5g add an existing user');
  perform public.t010_expect($q$select public.nguoi_dung_them('adm-010@example.invalid', 'A', 'admin')$q$, '42501', '5h admin adds an admin');
  perform public.t010_expect($q$select public.nguoi_dung_them('adm-010@example.invalid', 'A', 'root')$q$, '42501', '5i admin adds a root');
  perform public.t010_expect($q$select public.nguoi_dung_them('abc', 'A', 'user')$q$, '22023', '5j bad e-mail');
  perform public.t010_expect($q$select public.nguoi_dung_them('ok-010@example.invalid', 'A', 'boss')$q$, '22023', '5k bad role');
  perform public.t010_expect($q$select public.nguoi_dung_doi('thaibao06061997@gmail.com', null, 'user', null)$q$, '42501', '5l admin demotes root');
  perform public.t010_expect($q$select public.nguoi_dung_doi('thaibao06061997@gmail.com', null, null, false)$q$, '42501', '5m admin locks root');
  perform public.t010_expect($q$select public.nguoi_dung_doi('workingxuathang@gmail.com', null, 'user', null)$q$, '42501', '5n admin changes own role');
  perform public.t010_expect($q$select public.nguoi_dung_dat_lai_mk('thaibao06061997@gmail.com')$q$, '42501', '5o admin resets root password');
  perform public.t010_expect($q$select public.nguoi_dung_doi('new-010@example.invalid', null, 'admin', null)$q$, '42501', '5p admin promotes a user');
  perform public.nguoi_dung_doi('new-010@example.invalid', 'Mới', null, null);
  if (select ten from public.app_users where email = 'new-010@example.invalid') is distinct from 'Mới' then raise exception 'FAIL 5: rename failed'; end if;
  perform public.nguoi_dung_doi('new-010@example.invalid', null, null, false);
  if (select active from public.app_users where email = 'new-010@example.invalid') is distinct from false then raise exception 'FAIL 5: lock failed'; end if;
  u := public.nguoi_dung_them('new-010@example.invalid', 'New2', 'user'); -- re-activates
  if u.active is not true or u.ten is distinct from 'New2' then raise exception 'FAIL 5: re-activation failed: %', to_jsonb(u); end if;
  perform public.nguoi_dung_dat_lai_mk('new-010@example.invalid');
  raise notice 'PASS 5q: admin renames, locks, re-activates and resets a plain user; cannot touch roots or promote';

  -- the log of all that is readable by admin
  select mo_ta into m from public.v_nhat_ky where hanh_dong = 'nguoi_dung_tao' and mo_ta like '%new-010@example.invalid%' limit 1;
  if m is distinct from 'Thêm người dùng new-010@example.invalid (user)' then raise exception 'FAIL 5: mo_ta of nguoi_dung_tao is "%"', m; end if;
  if not exists (select 1 from public.v_nhat_ky where hanh_dong = 'nguoi_dung_dat_lai_mk' and mo_ta = 'Đặt lại mật khẩu new-010@example.invalid'
                   and email = 'workingxuathang@gmail.com' and ten is not null and loai_nguon = 'thao_tac') then
    raise exception 'FAIL 5: reset-password row missing from v_nhat_ky'; end if;
  if (select count(*) from public.audit_log) = 0 then raise exception 'FAIL 5: admin cannot read audit_log'; end if;
  raise notice 'PASS 5r: admin reads v_nhat_ky (both logs) and audit_log';
  perform public.t010_expect($q$select public.nhat_ky_don(12)$q$, '42501', '5s admin runs retention');
end $$;

-- 6. ghi_nhat_ky wrote the rows of check 4 with uid and e-mail from the JWT, control characters stripped,
--    object cut to 200 (read as owner).
reset role;
select set_config('request.jwt.claims', '', true);
do $$
declare r public.nhat_ky;
begin
  select * into r from public.nhat_ky where hanh_dong = 'in_phieu' and doi_tuong = 'AH26/12-150' and email = 'user-010@example.invalid';
  if r.id is null or r.uid is distinct from '00000000-0000-0000-0000-0000000010b3'::uuid or r.ten is distinct from 'User thử'
     or r.chi_tiet->>'k' is distinct from '1' then
    raise exception 'FAIL 6: ghi_nhat_ky row wrong: %', to_jsonb(r); end if;
  if not exists (select 1 from public.nhat_ky where hanh_dong = 'in_bang_ke' and doi_tuong = 'abc' and email = 'user-010@example.invalid') then
    raise exception 'FAIL 6: control characters were not stripped'; end if;
  if not exists (select 1 from public.nhat_ky where hanh_dong = 'in_phieu' and length(doi_tuong) = 200 and email = 'user-010@example.invalid') then
    raise exception 'FAIL 6: doi_tuong was not cut to 200 characters'; end if;
  if (select count(*) from public.nhat_ky where email = 'user-010@example.invalid') is distinct from 3 then
    raise exception 'FAIL 6: rejected calls left rows behind'; end if;
  raise notice 'PASS 6: ghi_nhat_ky wrote 3 clean rows; uid and e-mail come from the JWT, rejected calls wrote nothing';
end $$;

-- 6b. Throttle: 30 rows per e-mail per minute. The user has 3 rows, so call 28 is the first refused (the 31st row).
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000010b3","email":"user-010@example.invalid","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;
do $$
declare i int; refused int := 0;
begin
  for i in 1..40 loop
    begin
      perform public.ghi_nhat_ky('dang_nhap');
    exception when sqlstate '54000' then
      refused := i;
      exit;
    end;
  end loop;
  if refused is distinct from 28 then raise exception 'FAIL 6b: expected the throttle at call 28, got %', refused; end if;
  raise notice 'PASS 6b: the 31st row within a minute is refused with 54000 (Quá nhiều thao tác)';
end $$;

-- 7. Root: everything, last-root and self rules.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('kho.root010'), 'email', 'thaibao06061997@gmail.com',
  'role', 'authenticated', 'is_anonymous', false)::text, true);
do $$
declare n bigint; i bigint; m text;
begin
  if public.vai_tro_cua_toi() is distinct from 'root' then raise exception 'FAIL 7: role is %', public.vai_tro_cua_toi(); end if;
  if (select count(*) from public.lenh_sx) = 0 then raise exception 'FAIL 7: root cannot read lenh_sx'; end if;
  insert into public.lenh_sx (loai, ma_stt) values ('XCT', 'T010ROOT') returning id into i;
  update public.lenh_sx set ghi_chu = '010' where id = i;
  delete from public.lenh_sx where id = i; get diagnostics n = row_count;
  if n is distinct from 1 then raise exception 'FAIL 7: root could not delete'; end if;
  raise notice 'PASS 7a: root reads, inserts, updates, deletes';

  perform public.nguoi_dung_them('adm-010@example.invalid', 'A', 'admin');
  perform public.nguoi_dung_them('root2-010@example.invalid', 'R2', 'root');
  perform public.nguoi_dung_doi('adm-010@example.invalid', null, 'user', null);
  select mo_ta into m from public.v_nhat_ky where hanh_dong = 'nguoi_dung_doi' and mo_ta like '%adm-010@example.invalid%' limit 1;
  if m is distinct from 'Đổi vai trò adm-010@example.invalid: admin → user' then raise exception 'FAIL 7: mo_ta of role change is "%"', m; end if;
  perform public.nguoi_dung_doi('adm-010@example.invalid', null, null, false);
  if not exists (select 1 from public.v_nhat_ky where mo_ta = 'Khóa adm-010@example.invalid') then raise exception 'FAIL 7: lock mo_ta missing'; end if;
  if not exists (select 1 from public.v_nhat_ky where hanh_dong = 'nguoi_dung_doi' and chi_tiet #>> '{cu,role}' = 'admin' and chi_tiet #>> '{moi,role}' = 'user') then
    raise exception 'FAIL 7: old / new missing from chi_tiet'; end if;
  raise notice 'PASS 7b: root adds admin and root, changes roles, locks; the log has old and new ("%")', m;

  perform public.nguoi_dung_doi('thaibao06061997@gmail.com', 'Thái Bảo', null, null); -- own name is fine
  perform public.nguoi_dung_dat_lai_mk('workingxuathang@gmail.com'); -- root resets anyone
  perform public.t010_expect($q$select public.nguoi_dung_doi('thaibao06061997@gmail.com', null, 'user', null)$q$, 'ND001', '7c root demotes itself (another root exists)');
  perform public.t010_expect($q$select public.nguoi_dung_doi('thaibao06061997@gmail.com', null, null, false)$q$, 'ND001', '7d root locks itself (another root exists)');
  perform public.t010_expect($q$select public.nguoi_dung_dat_lai_mk('thaibao06061997@gmail.com')$q$, 'ND001', '7e root resets own password here');
  perform public.nguoi_dung_doi('root2-010@example.invalid', null, 'user', null); -- root demotes another root: allowed
  perform public.t010_expect($q$select public.nguoi_dung_doi('thaibao06061997@gmail.com', null, 'user', null)$q$, 'ND002', '7f last root demoted');
  perform public.t010_expect($q$select public.nguoi_dung_doi('thaibao06061997@gmail.com', null, null, false)$q$, 'ND002', '7g last root locked');
  perform public.t010_expect($q$select public.nguoi_dung_doi('nobody-010@example.invalid', null, 'user', null)$q$, 'P0002', '7h unknown user');
end $$;

-- 8. Retention: root only, minimum 3 months, trims both logs, writes its own row first and keeps it.
do $$
declare r jsonb;
begin
  perform public.t010_expect($q$select public.nhat_ky_don(2)$q$, '22023', '8a keep fewer than 3 months');
  r := public.nhat_ky_don(12);
  if (r->>'nhat_ky')::int < 1 or (r->>'audit_log')::int < 1 or r->>'cutoff' is null then raise exception 'FAIL 8: result %', r; end if;
  if exists (select 1 from public.nhat_ky where email = 'old-010@example.invalid')
     or exists (select 1 from public.audit_log where tbl = 'verify010' and email = 'old-010@example.invalid') then
    raise exception 'FAIL 8: old rows survived'; end if;
  if not exists (select 1 from public.nhat_ky where email = 'recent-010@example.invalid')
     or not exists (select 1 from public.audit_log where tbl = 'verify010' and email = 'recent-010@example.invalid') then
    raise exception 'FAIL 8: a recent row was deleted'; end if;
  if (select count(*) from public.nhat_ky where hanh_dong = 'nhat_ky_don' and chi_tiet->>'giu_thang' = '12'
        and email = 'thaibao06061997@gmail.com') is distinct from 1
     or not exists (select 1 from public.v_nhat_ky where hanh_dong = 'nhat_ky_don' and mo_ta like 'Dọn nhật ký: xóa % dòng dữ liệu cũ hơn %') then
    raise exception 'FAIL 8: the retention run did not log itself'; end if;
  raise notice 'PASS 8: nhat_ky_don is root only, min 3 months, trimmed both logs, logged itself: %', r;
end $$;

reset role;
select set_config('request.jwt.claims', '', true);
rollback;
