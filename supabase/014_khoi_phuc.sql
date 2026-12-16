-- 014: "Khôi phục" = undo ONE logged data operation (root only). Needs 010 and 013 (audit_log, nhat_ky, nd_ghi, my_role,
-- the root-only log policies). UNEXECUTED when written (no database was available): review, run, then 014_verify.sql.
--
-- What it adds
--   public.khoi_phuc_xem(p_audit_id bigint) returns jsonb
--       Dry run for ONE audit_log row (id = the number in v_nhat_ky.id without its 'd'). Changes nothing. Returns
--         { audit_id, hanh_dong, bang, loai, ma_stt, so_pxk, row_id, truoc, sau, khac, xung_dot }
--       hanh_dong = the ORIGINAL operation being undone: 'sua' (UPDATE), 'xoa' (DELETE), 'them' (INSERT).
--       khac  = the columns that are shown (UPDATE: the changed columns; DELETE / INSERT: the non-empty columns of the row,
--               without id, version, client_id).
--       truoc = those columns as they are NOW (null when the row does not exist now: DELETE),
--       sau   = those columns as they will be AFTER the undo (null when the row will not exist: INSERT).
--       xung_dot = [ { ma, cung, mo_ta } ]  (mo_ta is Vietnamese text; cung = true: a HARD conflict, no override possible)
--   public.khoi_phuc_thao_tac(p_audit_id bigint, p_ep boolean default false) returns jsonb
--       Does it. Returns { ok, audit_id, audit_moi, hanh_dong, bang, loai, ma_stt, so_pxk }; audit_moi = the audit_log row
--       that the undo itself wrote. One transaction: any error leaves nothing changed.
--   Both: root only (42501 otherwise), execute for authenticated only (anon / public: none), the role is tested inside.
--
-- Undo rules (what is written back)
--   UPDATE  only the columns that differ between old and new are set back to their old value (id and version untouched; the
--           bump_version trigger of 007 raises version as for any update).
--   DELETE  the row is inserted again from audit_log.old with its ORIGINAL id (overriding the identity), its original
--           client_id and values (version restarts at 0, the 007 trigger forces that on every insert).
--   INSERT  the row is deleted.
--   The audit triggers record the undo itself like any change; its audit_log.nguon is 'khoi_phuc' (see audit_nguon below), so
--   the log shows it with that source. v_nhat_ky is unchanged: the new nguon value flows through. Every undo also writes ONE
--   nhat_ky row 'khoi_phuc' (doi_tuong 'tbl#row_id', chi_tiet { audit_id, audit_moi, hanh_dong, ep, bang, loai, ma_stt, so_pxk })
--   so the log says who restored what; ep = true only when the caller really overrode soft conflicts.
--   Side effects follow the existing triggers and foreign keys: undoing a lenh_sx rename (UPDATE of ma_stt) cascades to
--   ban_giao / xuat_kho (ON UPDATE CASCADE) and those rows get their own audit rows (nguon 'khoi_phuc' too).
--
-- Conflicts (xung_dot). SOFT = may be overridden with p_ep = true; HARD (cung = true) = never.
--   SOFT  SUA_SAU          UPDATE: a column that the operation changed has been changed again (current value <> the audit 'new').
--                          INSERT: the row was edited after it was inserted (deleting it throws those edits away too).
--   HARD  DA_KHOI_PHUC     this audit entry was already undone (KP002), see "already undone" below.
--         KHOA_TRUNG       re-inserting would clash: the row id exists again, (loai, ma_stt) is used by another row of lenh_sx /
--                          ban_giao, or the client_id of an xuat_kho line exists again; an UPDATE that sets loai / ma_stt back to
--                          a value another lenh_sx / ban_giao row now holds (23505 when p_ep is true).
--         PXK_CAP_LAI      xuat_kho DELETE: the Số PXK of the deleted line was given to ANOTHER phiếu afterwards (see below).
--         DONG_MAT         UPDATE / INSERT: the row no longer exists (deleted since), nothing to change back.
--         KHONG_DOI        UPDATE: the row already has the old values (or the operation only moved version): nothing to do.
--         CON_DONG_CON     INSERT of a lenh_sx row: ban_giao / xuat_kho rows still use its Mã STT (the foreign key forbids the delete).
--         MAT_LENH_SX      DELETE / UPDATE of a ban_giao / xuat_kho row: its Lệnh SX (loai, ma_stt) no longer exists.
--   Errors: no conflict check can be skipped, so with conflicts and p_ep = false the undo raises SQLSTATE KP001 (message 'Có
--   xung đột...', DETAIL = the xung_dot json) and changes nothing; with p_ep = true and a HARD conflict it raises KP002
--   (already undone), 23505 (KHOA_TRUNG) or KP003 (all other hard ones), also with DETAIL = the xung_dot json. Other:
--   42501 no right, P0002 no such audit row, 22023 not a lenh_sx / ban_giao / xuat_kho row. A race the checks cannot see is
--   caught by the constraints: 23505, 23503, 23514 (a re-inserted OLD row must satisfy the CHECKs of today, e.g. a row with a
--   negative so_luong from Excel such as lenh_sx 3959 cannot be re-inserted) with Vietnamese messages.
--
-- Số PXK
--   The undo never issues a number: private.cap_so_pxk() fires only for '#...' placeholders and the restored line carries its real
--   number. so_pxk_san (floors) and so_pxk_dem are not touched, so numbering stays as it was: the number is simply in use again.
--   PXK_CAP_LAI: a deleted line's number may have been freed (011/012 give out the smallest unused number) and issued to a new
--   phiếu. Rule (xuat_kho DELETE with a real number S): the number counts as re-issued when rows with S exist now, all of
--   them inserted AFTER the delete (audit INSERT with a bigger id, not made by an undo) and none was there before it. If a
--   line of the same phiếu was still there (or was brought back by an undo), the phiếu is the same and the restore is allowed.
--   Not covered: undoing an UPDATE that moved a line to another Số PXK is a plain column undo (SUA_SAU only).
--
-- Already undone / redo
--   An undo writes nhat_ky 'khoi_phuc' with chi_tiet.audit_id = X and chi_tiet.audit_moi = Y (the audit row of the undo
--   itself). audit_log is append-only and never changed. X is "already undone" when its LATEST khoi_phuc entry exists and Y is not
--   itself undone (recursively). So the undo of an undo is simply an undo of Y: it is allowed, it is a "redo", and afterwards
--   X is no longer undone and may be undone again. Chain walk in private.kp_da_hoan(): odd length = undone.
--   nhat_ky_don (retention) removes old nhat_ky rows: an undone entry older than the cut-off would look "not undone", but its
--   audit_log row is deleted by the same clean-up (the undo entry is newer than the audit row it undoes, so it outlives it).
--
-- Concurrency: one advisory lock for undo (kho.khoi_phuc) and the Số PXK lock (kho.pxk, the same one cap_so_pxk takes), so a
-- re-inserted line and a phiếu being issued at the same moment cannot take the same number. The target row is locked FOR UPDATE
-- before the checks, so the checks and the change see the same row.
--
-- audit_nguon(): private.audit_nguon() gets one new first branch: the transaction-local setting kho.nguon = 'khoi_phuc' -> 'khoi_phuc'.
-- The import / sql / app branches are as in 010. Only the two RPCs below set it, with set_config(..., true), and reset it. The
-- audit_log.nguon column has no CHECK (010: text not null default 'app'), so the new label needs no other change.
-- mo_ta_thao_tac(): same as 010 plus a 'khoi_phuc' branch (the log line reads 'Khôi phục sửa Xuất kho T0123 (sổ XCT) ...').
--
-- Apply order: ... 013, then THIS file, then 014_verify.sql (rolls back). Run in the Supabase SQL editor (role postgres).
-- Re-runnable. Deploy web/admin.js and web/admin.css after it.
begin;
set local lock_timeout = '5s';

-- 0. Needs 010 and 013.
do $$
begin
  if to_regclass('public.audit_log') is null or to_regclass('public.nhat_ky') is null
     or to_regprocedure('private.nd_ghi(text,text,jsonb)') is null or to_regprocedure('private.audit_nguon()') is null then
    raise exception 'Chưa áp dụng 010 (thiếu audit_log / nhat_ky / nd_ghi / audit_nguon)';
  end if;
  if not exists (select 1 from pg_catalog.pg_policies p
                 where p.schemaname = 'public' and p.tablename = 'audit_log' and p.policyname = 'root read') then
    raise exception 'Chưa áp dụng 013 (nhật ký chỉ root đọc): áp dụng 013 trước';
  end if;
end $$;

-- 1. Finding the undo entries of one audit row is by chi_tiet.audit_id.
create index if not exists nhat_ky_khoi_phuc_idx on public.nhat_ky ((chi_tiet ->> 'audit_id')) where hanh_dong = 'khoi_phuc';

-- 2. The label of an undo in audit_log.nguon. Same as 010 with one new first branch.
create or replace function private.audit_nguon()
returns text
language plpgsql stable set search_path = '' as $$
declare h text;
begin
  if coalesce(current_setting('kho.nguon', true), '') = 'khoi_phuc' then return 'khoi_phuc'; end if; -- set by khoi_phuc_thao_tac only
  begin
    h := current_setting('request.headers', true)::json ->> 'x-nguon';
  exception when others then
    h := null; -- header JSON missing or malformed
  end;
  if h = 'import' then return 'import'; end if;
  if auth.uid() is null then return 'sql'; end if;
  return 'app';
end;
$$;
revoke execute on function private.audit_nguon() from public, anon, authenticated;

-- 3. The log line of an undo. Same as 010 plus the 'khoi_phuc' branch.
create or replace function private.mo_ta_thao_tac(p_hanh_dong text, p_doi_tuong text, p_chi_tiet jsonb)
returns text
language sql immutable set search_path = '' as $$
  select case p_hanh_dong
    when 'dang_nhap'  then 'Đăng nhập'
    when 'dang_xuat'  then 'Đăng xuất'
    when 'in_phieu'   then 'In phiếu' || coalesce(' ' || p_doi_tuong, '')
    when 'in_bang_ke' then 'In bảng kê' || coalesce(' ' || p_doi_tuong, '')
    when 'nguoi_dung_tao' then 'Thêm người dùng ' || coalesce(p_doi_tuong, '?')
                               || coalesce(' (' || (p_chi_tiet #>> '{moi,role}') || ')', '')
    when 'nguoi_dung_doi' then
      case
        when (p_chi_tiet #>> '{cu,role}') is distinct from (p_chi_tiet #>> '{moi,role}')
          then 'Đổi vai trò ' || coalesce(p_doi_tuong, '?') || ': ' || coalesce(p_chi_tiet #>> '{cu,role}', '?')
               || ' → ' || coalesce(p_chi_tiet #>> '{moi,role}', '?')
        when (p_chi_tiet #>> '{cu,active}') is distinct from (p_chi_tiet #>> '{moi,active}')
          then case when (p_chi_tiet #>> '{moi,active}') = 'true' then 'Mở khóa ' else 'Khóa ' end || coalesce(p_doi_tuong, '?')
        else 'Cập nhật ' || coalesce(p_doi_tuong, '?')
      end
    when 'nguoi_dung_dat_lai_mk' then 'Đặt lại mật khẩu ' || coalesce(p_doi_tuong, '?')
    when 'nhat_ky_don' then 'Dọn nhật ký: xóa ' || coalesce(p_chi_tiet->>'nhat_ky', '0') || ' dòng thao tác và '
                            || coalesce(p_chi_tiet->>'audit_log', '0') || ' dòng dữ liệu cũ hơn ' || coalesce(p_chi_tiet->>'cutoff', '?')
    when 'khoi_phuc' then 'Khôi phục '
                          || case p_chi_tiet->>'hanh_dong' when 'sua' then 'sửa' when 'xoa' then 'xóa' when 'them' then 'thêm' else '?' end
                          || ' ' || case p_chi_tiet->>'bang' when 'lenh_sx' then 'Lệnh SX' when 'ban_giao' then 'Bàn giao'
                                      when 'xuat_kho' then 'Xuất kho' else coalesce(p_doi_tuong, '?') end
                          || coalesce(' ' || (p_chi_tiet->>'ma_stt'), '')
                          || coalesce(' (sổ ' || (p_chi_tiet->>'loai') || ')', '')
                          || coalesce(', Số PXK ' || (p_chi_tiet->>'so_pxk'), '')
                          || coalesce(' [nhật ký d' || (p_chi_tiet->>'audit_id') || ']', '')
                          || case when (p_chi_tiet->>'ep') = 'true' then ', ghi đè dữ liệu đã sửa sau đó' else '' end
    else p_hanh_dong
  end;
$$;
revoke execute on function private.mo_ta_thao_tac(text, text, jsonb) from public, anon;
grant execute on function private.mo_ta_thao_tac(text, text, jsonb) to authenticated;

-- 4. Helpers (schema private, called only from the security definer RPCs below).
create or replace function private.kp_xd(p_ma text, p_cung boolean, p_mo_ta text)
returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_array(jsonb_build_object('ma', p_ma, 'cung', p_cung, 'mo_ta', p_mo_ta));
$$;

-- true when the audit entry p_id is currently undone (chain X -> Y -> Z of undo entries; odd length = undone).
create or replace function private.kp_da_hoan(p_id bigint)
returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_cur bigint := p_id;
  v_ct  jsonb;
  v_n   int := 0;
begin
  loop
    select k.chi_tiet into v_ct from public.nhat_ky k
    where k.hanh_dong = 'khoi_phuc' and (k.chi_tiet ->> 'audit_id') = v_cur::text
    order by k.id desc limit 1;
    exit when not found;
    v_n := v_n + 1;
    v_cur := nullif(v_ct ->> 'audit_moi', '')::bigint;
    exit when v_cur is null or v_n >= 1000; -- audit_moi is always bigger than audit_id, so the chain ends; 1000 = safety
  end loop;
  return v_n % 2 = 1;
end;
$$;

-- The dry run: everything khoi_phuc_xem returns and khoi_phuc_thao_tac acts on. Reads with the owner's rights (the callers
-- test the role). Changes nothing.
create or replace function private.kp_phan_tich(p_audit_id bigint)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a       public.audit_log;
  v_cols  text[];
  v_cur   jsonb;
  v_old   jsonb;
  v_new   jsonb;
  v_hd    text;
  v_cot   text[];
  v_truoc jsonb;
  v_sau   jsonb;
  v_xd    jsonb := '[]'::jsonb;
  v_loai  text;
  v_ma    text;
  v_pxk   text;
  v_l     text;
  v_b     boolean;
  v_moi   int;
  v_cu    int;
begin
  select * into a from public.audit_log l where l.id = p_audit_id;
  if not found then
    raise exception 'Không tìm thấy dòng nhật ký này' using errcode = 'P0002';
  end if;
  if a.tbl not in ('lenh_sx', 'ban_giao', 'xuat_kho') or a.op not in ('INSERT', 'UPDATE', 'DELETE') or a.row_id is null then
    raise exception 'Không khôi phục được thao tác này (bảng %, thao tác %). Chỉ khôi phục được Lệnh SX, Bàn giao, Xuất kho.',
      a.tbl, a.op using errcode = '22023';
  end if;
  select array_agg(t.attname::text order by t.attnum) into v_cols
  from pg_catalog.pg_attribute t
  where t.attrelid = format('public.%I', a.tbl)::regclass and t.attnum > 0 and not t.attisdropped;
  execute format('select to_jsonb(t) from public.%I t where t.id = $1', a.tbl) into v_cur using a.row_id;
  v_hd := case a.op when 'UPDATE' then 'sua' when 'DELETE' then 'xoa' else 'them' end;

  if a.op = 'UPDATE' then
    v_old := a.old; v_new := a.new;
    if v_old is null or v_new is null then
      raise exception 'Dòng nhật ký này thiếu giá trị cũ hoặc mới' using errcode = '22023';
    end if;
    select coalesce(array_agg(u.c order by u.i), '{}') into v_cot
    from unnest(v_cols) with ordinality as u(c, i)
    where u.c not in ('id', 'version') and (v_old -> u.c) is distinct from (v_new -> u.c);
    v_loai := v_old ->> 'loai'; v_ma := v_old ->> 'ma_stt'; v_pxk := nullif(v_old ->> 'so_pxk', '');
    if cardinality(v_cot) = 0 then
      v_xd := v_xd || private.kp_xd('KHONG_DOI', true, 'Thao tác này không đổi giá trị nào (chỉ số phiên bản), không có gì để khôi phục.');
    end if;
    if v_cur is null then
      v_xd := v_xd || private.kp_xd('DONG_MAT', true, 'Dòng này không còn trong dữ liệu (đã bị xóa), không sửa lại được.');
    else
      if cardinality(v_cot) > 0 and not exists (select 1 from unnest(v_cot) c where (v_cur -> c) is distinct from (v_old -> c)) then
        v_xd := v_xd || private.kp_xd('KHONG_DOI', true, 'Dòng hiện tại đã có đúng các giá trị cũ, không có gì để khôi phục.');
      end if;
      select string_agg(u.c, ', ' order by u.i) into v_l
      from unnest(v_cot) with ordinality as u(c, i) where (v_cur -> u.c) is distinct from (v_new -> u.c);
      if v_l is not null then
        v_xd := v_xd || private.kp_xd('SUA_SAU', false,
          'Dữ liệu đã bị sửa lại sau thao tác này (cột: ' || v_l || '). Khôi phục sẽ ghi đè các giá trị đó.');
      end if;
      if v_cot && array['loai', 'ma_stt'] then
        if a.tbl in ('lenh_sx', 'ban_giao') then
          execute format('select exists (select 1 from public.%I t where t.loai = $1 and t.ma_stt = $2 and t.id <> $3)', a.tbl)
            into v_b using v_old ->> 'loai', v_old ->> 'ma_stt', a.row_id;
          if v_b then
            v_xd := v_xd || private.kp_xd('KHOA_TRUNG', true,
              'Mã STT ' || coalesce(v_ma, '?') || ' (sổ ' || coalesce(v_loai, '?') || ') đã được một dòng khác dùng, không đổi lại được.');
          end if;
        end if;
        if a.tbl in ('ban_giao', 'xuat_kho')
           and not exists (select 1 from public.lenh_sx p where p.loai = v_old ->> 'loai' and p.ma_stt = v_old ->> 'ma_stt') then
          v_xd := v_xd || private.kp_xd('MAT_LENH_SX', true,
            'Lệnh SX của Mã STT ' || coalesce(v_ma, '?') || ' (sổ ' || coalesce(v_loai, '?') || ') không còn, không đổi lại được.');
        end if;
      end if;
    end if;
    select jsonb_object_agg(c, v_old -> c) into v_sau from unnest(v_cot) c;
    if v_cur is not null then select jsonb_object_agg(c, v_cur -> c) into v_truoc from unnest(v_cot) c; end if;

  elsif a.op = 'DELETE' then
    v_old := a.old;
    if v_old is null then
      raise exception 'Dòng nhật ký này thiếu giá trị cũ' using errcode = '22023';
    end if;
    select coalesce(array_agg(u.c order by u.i), '{}') into v_cot
    from unnest(v_cols) with ordinality as u(c, i)
    where u.c not in ('id', 'version', 'client_id') and coalesce(jsonb_typeof(v_old -> u.c), 'null') <> 'null';
    v_loai := v_old ->> 'loai'; v_ma := v_old ->> 'ma_stt'; v_pxk := nullif(v_old ->> 'so_pxk', '');
    select coalesce(jsonb_object_agg(c, v_old -> c), '{}') into v_sau from unnest(v_cot) c;
    if v_cur is not null then
      v_xd := v_xd || private.kp_xd('KHOA_TRUNG', true, 'Dòng này đang có trong dữ liệu (đã được thêm lại hoặc khôi phục rồi).');
    else
      if a.tbl in ('lenh_sx', 'ban_giao') then
        execute format('select exists (select 1 from public.%I t where t.loai = $1 and t.ma_stt = $2)', a.tbl)
          into v_b using v_loai, v_ma;
        if v_b then
          v_xd := v_xd || private.kp_xd('KHOA_TRUNG', true,
            'Mã STT ' || coalesce(v_ma, '?') || ' (sổ ' || coalesce(v_loai, '?') || ') đã được dùng lại ở một dòng khác, không thêm lại được.');
        end if;
      end if;
      if a.tbl = 'xuat_kho' and nullif(v_old ->> 'client_id', '') is not null
         and exists (select 1 from public.xuat_kho x where x.client_id = (v_old ->> 'client_id')::uuid) then
        v_xd := v_xd || private.kp_xd('KHOA_TRUNG', true, 'Mã nội bộ (client_id) của dòng này đã có ở một dòng khác, không thêm lại được.');
      end if;
      if a.tbl in ('ban_giao', 'xuat_kho')
         and not exists (select 1 from public.lenh_sx p where p.loai = v_loai and p.ma_stt = v_ma) then
        v_xd := v_xd || private.kp_xd('MAT_LENH_SX', true,
          'Lệnh SX của Mã STT ' || coalesce(v_ma, '?') || ' (sổ ' || coalesce(v_loai, '?') || ') không còn, không thêm lại được dòng này.');
      end if;
      if a.tbl = 'xuat_kho' and v_pxk is not null and v_pxk not like '#%' then
        -- v_moi: rows with this Số PXK made after the delete (not by an undo); v_cu: rows that were already there
        select count(*) filter (where m.moi), count(*) filter (where not m.moi) into v_moi, v_cu
        from (select exists (select 1 from public.audit_log l
                             where l.tbl = 'xuat_kho' and l.op = 'INSERT' and l.row_id = x.id and l.id > a.id and l.nguon <> 'khoi_phuc') as moi
              from public.xuat_kho x where x.so_pxk = v_pxk) m;
        if v_moi > 0 and v_cu = 0 then
          v_xd := v_xd || private.kp_xd('PXK_CAP_LAI', true,
            'Số PXK ' || v_pxk || ' đã được cấp lại cho một phiếu khác sau khi dòng này bị xóa. Không thêm lại được, vì sẽ trùng số phiếu.');
        end if;
      end if;
    end if;

  else -- INSERT
    v_new := a.new;
    if v_new is null then
      raise exception 'Dòng nhật ký này thiếu giá trị mới' using errcode = '22023';
    end if;
    select coalesce(array_agg(u.c order by u.i), '{}') into v_cot
    from unnest(v_cols) with ordinality as u(c, i)
    where u.c not in ('id', 'version', 'client_id') and coalesce(jsonb_typeof(coalesce(v_cur, v_new) -> u.c), 'null') <> 'null';
    v_loai := coalesce(v_cur ->> 'loai', v_new ->> 'loai'); v_ma := coalesce(v_cur ->> 'ma_stt', v_new ->> 'ma_stt');
    v_pxk := nullif(coalesce(v_cur ->> 'so_pxk', v_new ->> 'so_pxk'), '');
    if v_cur is null then
      v_xd := v_xd || private.kp_xd('DONG_MAT', true, 'Dòng này không còn trong dữ liệu (đã bị xóa), không có gì để xóa.');
    else
      select jsonb_object_agg(c, v_cur -> c) into v_truoc from unnest(v_cot) c;
      select string_agg(u.c, ', ' order by u.i) into v_l
      from unnest(v_cols) with ordinality as u(c, i)
      where u.c not in ('id', 'version') and (v_cur -> u.c) is distinct from (v_new -> u.c);
      if v_l is not null then
        v_xd := v_xd || private.kp_xd('SUA_SAU', false,
          'Dòng đã được sửa sau khi thêm (cột: ' || v_l || '). Khôi phục sẽ xóa dòng cùng các chỉnh sửa đó.');
      end if;
      if a.tbl = 'lenh_sx'
         and (exists (select 1 from public.ban_giao b where b.loai = v_loai and b.ma_stt = v_ma)
              or exists (select 1 from public.xuat_kho x where x.loai = v_loai and x.ma_stt = v_ma)) then
        v_xd := v_xd || private.kp_xd('CON_DONG_CON', true,
          'Mã STT ' || coalesce(v_ma, '?') || ' (sổ ' || coalesce(v_loai, '?') || ') vẫn còn dòng Bàn giao hoặc Xuất kho. Xóa các dòng đó trước.');
      end if;
    end if;
  end if;

  if private.kp_da_hoan(a.id) then
    v_xd := v_xd || private.kp_xd('DA_KHOI_PHUC', true,
      'Thao tác này đã được khôi phục rồi. Muốn đưa lại như trước, khôi phục dòng "khôi phục" mới nhất của nó trong nhật ký.');
  end if;

  return jsonb_build_object('audit_id', a.id, 'hanh_dong', v_hd, 'bang', a.tbl, 'loai', v_loai, 'ma_stt', v_ma, 'so_pxk', v_pxk,
                            'row_id', a.row_id, 'truoc', v_truoc, 'sau', v_sau, 'khac', to_jsonb(v_cot), 'xung_dot', v_xd);
end;
$$;

-- 5. The RPCs.
create or replace function public.khoi_phuc_xem(p_audit_id bigint)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.my_role() is distinct from 'root' then
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;
  return private.kp_phan_tich(p_audit_id);
end;
$$;

create or replace function public.khoi_phuc_thao_tac(p_audit_id bigint, p_ep boolean default false)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a        public.audit_log;
  v        jsonb;
  v_ep     boolean := coalesce(p_ep, false);
  v_cung   jsonb;
  v_ma     text;
  v_msg    text;
  v_set    text;
  v_cols   text;
  v_before bigint;
  v_moi    bigint;
  v_n      bigint;
begin
  if private.my_role() is distinct from 'root' then
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('kho.khoi_phuc', 0));
  perform pg_advisory_xact_lock(hashtextextended('kho.pxk', 0)); -- the lock cap_so_pxk takes: no number is issued while a line is put back

  -- lock the target row first: the checks below and the change then see the same row (id of a table name that is not allowed is not locked)
  select * into a from public.audit_log l where l.id = p_audit_id;
  if found and a.tbl in ('lenh_sx', 'ban_giao', 'xuat_kho') and a.row_id is not null then
    execute format('select t.id from public.%I t where t.id = $1 for update', a.tbl) into v_n using a.row_id;
  end if;

  v := private.kp_phan_tich(p_audit_id); -- raises P0002 / 22023 for a bad id
  select jsonb_agg(x) into v_cung from jsonb_array_elements(v -> 'xung_dot') x where (x ->> 'cung')::boolean;
  if v_cung is not null and v_ep then -- a hard conflict is never overridden; the SQLSTATE names the most telling one
    select x ->> 'ma', x ->> 'mo_ta' into v_ma, v_msg from jsonb_array_elements(v_cung) x
    order by (x ->> 'ma' = 'DA_KHOI_PHUC') desc, (x ->> 'ma' = 'KHOA_TRUNG') desc limit 1;
    raise exception '%', v_msg
      using errcode = case v_ma when 'DA_KHOI_PHUC' then 'KP002' when 'KHOA_TRUNG' then '23505' else 'KP003' end,
            detail = (v -> 'xung_dot')::text;
  elsif jsonb_array_length(v -> 'xung_dot') > 0 and not v_ep then
    raise exception 'Có xung đột, chưa khôi phục gì' using errcode = 'KP001', detail = (v -> 'xung_dot')::text;
  end if;

  perform set_config('kho.nguon', 'khoi_phuc', true); -- the audit triggers label the undo
  select coalesce(max(l.id), 0) into v_before from public.audit_log l;
  begin
    if a.op = 'UPDATE' then
      select string_agg(format('%1$I = r.%1$I', t.col), ', ' order by t.i) into v_set
      from jsonb_array_elements_text(v -> 'khac') with ordinality as t(col, i);
      execute format('update public.%1$I t set %2$s from jsonb_populate_record(null::public.%1$I, $1) r where t.id = $2', a.tbl, v_set)
        using a.old, a.row_id;
      get diagnostics v_n = row_count;
    elsif a.op = 'DELETE' then
      -- the columns that the old row had (an old log row may lack version / client_id: those take their defaults)
      select string_agg(format('%I', p.attname), ', ' order by p.attnum) into v_cols
      from pg_catalog.pg_attribute p
      where p.attrelid = format('public.%I', a.tbl)::regclass and p.attnum > 0 and not p.attisdropped
        and (a.old -> p.attname::text) is not null;
      execute format('insert into public.%1$I (%2$s) overriding system value select %2$s from jsonb_populate_record(null::public.%1$I, $1)',
                     a.tbl, v_cols) using a.old;
      get diagnostics v_n = row_count;
    else
      execute format('delete from public.%I where id = $1', a.tbl) using a.row_id;
      get diagnostics v_n = row_count;
    end if;
    if v_n is distinct from 1 then
      raise exception 'Không khôi phục được: dữ liệu vừa thay đổi, hãy mở lại hộp khôi phục' using errcode = 'KP003';
    end if;
  exception
    when unique_violation then
      raise exception 'Khóa (Mã STT hoặc mã dòng) đã có ở một dòng khác, không khôi phục được' using errcode = '23505';
    when foreign_key_violation then
      raise exception 'Không khôi phục được vì còn dòng Bàn giao / Xuất kho liên quan, hoặc Lệnh SX của Mã STT không còn' using errcode = '23503';
    when check_violation then
      raise exception 'Giá trị cũ không còn hợp lệ với ràng buộc hiện tại (số âm, Mã STT không chuẩn...), không khôi phục được' using errcode = '23514';
  end;
  perform set_config('kho.nguon', '', true);

  select min(l.id) into v_moi from public.audit_log l
  where l.id > v_before and l.nguon = 'khoi_phuc' and l.tbl = a.tbl and l.row_id = a.row_id;
  if v_moi is null then -- cannot happen (the change is real); roll back rather than leave an undo that cannot be undone
    raise exception 'Không ghi được nhật ký của việc khôi phục' using errcode = 'KP003';
  end if;
  perform private.nd_ghi('khoi_phuc', a.tbl || '#' || a.row_id,
    jsonb_strip_nulls(jsonb_build_object('audit_id', a.id, 'audit_moi', v_moi, 'hanh_dong', v ->> 'hanh_dong',
      'ep', v_ep and jsonb_array_length(v -> 'xung_dot') > 0, 'bang', a.tbl, 'loai', v ->> 'loai', 'ma_stt', v ->> 'ma_stt',
      'so_pxk', v ->> 'so_pxk')));
  return jsonb_build_object('ok', true, 'audit_id', a.id, 'audit_moi', v_moi, 'hanh_dong', v ->> 'hanh_dong', 'bang', a.tbl,
                            'loai', v ->> 'loai', 'ma_stt', v ->> 'ma_stt', 'so_pxk', v ->> 'so_pxk');
end;
$$;

revoke execute on function public.khoi_phuc_xem(bigint), public.khoi_phuc_thao_tac(bigint, boolean) from public, anon;
grant execute on function public.khoi_phuc_xem(bigint), public.khoi_phuc_thao_tac(bigint, boolean) to authenticated;
revoke execute on function private.kp_xd(text, boolean, text), private.kp_da_hoan(bigint), private.kp_phan_tich(bigint)
  from public, anon, authenticated;

commit;
