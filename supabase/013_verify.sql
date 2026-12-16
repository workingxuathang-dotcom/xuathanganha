-- 013_verify: proves what 013_root_an.sql does, then ROLLS BACK (nothing is kept, not even a helper function).
-- Run in the Supabase SQL editor AFTER 013. Run the WHOLE file from "begin;" to "rollback;".
-- It runs as role authenticated with fake JWTs, so RLS, grants and the RPCs are exercised as the app sees them.
-- It needs the data of the live system (at least one row in audit_log) and creates TEMPORARY accounts in auth.users /
-- app_users (a root, an admin, two users) that are rolled back. Other real root accounts are left alone: when a check needs
-- "the only active root" they are locked INSIDE the transaction (rolled back).
-- Result: "Success. No rows returned" = every check passed (PASS lines are RAISE NOTICEs). A failed check stops with "FAIL ...".
-- Side effect that a rollback does NOT undo: identity sequences advance (a few ids of nhat_ky / audit_log are skipped). Harmless.
-- The retention function nhat_ky_don is deliberately NOT run as root here (it deletes real log rows older than the cutoff, and a
-- commit by the editor mid-run would keep that). Only the admin refusal (3h) calls it, and it must fail before deleting anything.
-- Run it BEFORE 013b_created_by.sql: check 4 asserts created_by NULL for root-made users, which 013b changes on purpose.
begin;

-- Helpers (rolled back with everything).
create function public.t013_expect(p_sql text, p_state text, p_label text) returns void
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
-- the outcome of a statement as text: 'OK' or 'SQLSTATE|message' (to compare a root e-mail with an unknown one)
create function public.t013_out(p_sql text) returns text
language plpgsql as $$
begin
  execute p_sql;
  return 'OK';
exception when others then
  return sqlstate || '|' || sqlerrm;
end;
$$;
grant execute on function public.t013_expect(text, text, text), public.t013_out(text) to authenticated;

-- Setup as the owner: temporary accounts (ids ...13b1 root, ...13b2 admin, ...13b3 user, ...13b4 other user).
select set_config('request.jwt.claims', '', true);
select set_config('request.headers', '', true);
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, banned_until) values
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000013b1', 'authenticated', 'authenticated', 'rootb-013@example.invalid', now(), null),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000013b2', 'authenticated', 'authenticated', 'adm-013@example.invalid',   now(), null),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000013b3', 'authenticated', 'authenticated', 'user-013@example.invalid',  now(), null),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000013b4', 'authenticated', 'authenticated', 'user2-013@example.invalid', now(), null);
insert into public.app_users (email, ten, role, active, created_by) values
  ('rootb-013@example.invalid', 'Root thử',  'root',  true, null),
  ('adm-013@example.invalid',   'Admin thử', 'admin', true, null),
  ('user-013@example.invalid',  'User thử',  'user',  true, null),
  ('user2-013@example.invalid', 'User hai',  'user',  true, 'adm-013@example.invalid');
-- one row in each log, whatever the live data holds
insert into public.nhat_ky (email, hanh_dong, doi_tuong) values ('rootb-013@example.invalid', 'dang_nhap', null);
insert into public.audit_log (tbl, op, email) values ('verify013', 'DELETE', 'rootb-013@example.invalid');

-- 1. Policies, grants.
do $$
declare n int; q text; f text;
begin
  for f in select unnest(array['audit_log', 'nhat_ky']) loop
    select count(*), max(p.qual) into n, q from pg_policies p where p.schemaname = 'public' and p.tablename = f and p.cmd = 'SELECT';
    if n is distinct from 1 or q not like '%''root''%' or q like '%admin%' then
      raise exception 'FAIL 1: % must have exactly one SELECT policy, root only; found % (%)', f, n, q; end if;
  end loop;
  select count(*), max(p.qual) into n, q from pg_policies p where p.schemaname = 'public' and p.tablename = 'app_users';
  if n is distinct from 1 or q not like '%root%' then raise exception 'FAIL 1: app_users must have exactly one policy, found % (%)', n, q; end if;
  if (select pg_get_viewdef('public.v_nhat_ky'::regclass)) not like '%my_role%root%' then
    raise exception 'FAIL 1: v_nhat_ky has no root filter'; end if;
  if has_table_privilege('anon', 'public.v_nhat_ky', 'select') or not has_table_privilege('authenticated', 'public.v_nhat_ky', 'select') then
    raise exception 'FAIL 1: grants of v_nhat_ky are wrong'; end if;
  foreach f in array array['public.nguoi_dung_ds()', 'public.nguoi_dung_them(text,text,text)', 'public.nguoi_dung_doi(text,text,text,boolean)',
                           'public.nguoi_dung_dat_lai_mk(text)'] loop
    if has_function_privilege('anon', f, 'execute') or not has_function_privilege('authenticated', f, 'execute') then
      raise exception 'FAIL 1: execute rights of % are wrong', f; end if;
  end loop;
  if has_function_privilege('authenticated', 'public.nguoi_dung_auth_id(text)', 'execute')
     or not has_function_privilege('service_role', 'public.nguoi_dung_auth_id(text)', 'execute') then
    raise exception 'FAIL 1: nguoi_dung_auth_id must stay service_role only'; end if;
  -- the backfill of 013 on the live data: no row names a root as its creator
  if exists (select 1 from public.app_users c join public.app_users r on r.email = c.created_by and r.role = 'root') then
    raise exception 'FAIL 1: a created_by column still names a root (013 backfill did not run?)'; end if;
  raise notice 'PASS 1: log policies are root only, app_users has one policy, the view filters root, grants as in 010, no creator is a root';
end $$;

-- 2. A plain user: own row only, no log, no list.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000013b3","email":"user-013@example.invalid","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.app_users) is distinct from 1 or (select count(*) from public.audit_log) is distinct from 0
     or (select count(*) from public.nhat_ky) is distinct from 0 or (select count(*) from public.v_nhat_ky) is distinct from 0 then
    raise exception 'FAIL 2: a plain user sees users or logs it should not'; end if;
  perform public.t013_expect($q$select public.nguoi_dung_ds()$q$, '42501', '2a list users as a user');
  perform public.t013_expect($q$select public.nguoi_dung_doi('rootb-013@example.invalid', null, 'user', null)$q$, '42501', '2b change a root as a user');
  raise notice 'PASS 2: a plain user sees only its own row and no log';
end $$;

-- 3. Admin: no root anywhere, no log.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000013b2","email":"adm-013@example.invalid","role":"authenticated","is_anonymous":false}', true);
do $$
declare
  n bigint;
  unknown_doi text; unknown_pw text; unknown_add text;
begin
  if public.vai_tro_cua_toi() is distinct from 'admin' then raise exception 'FAIL 3: temp admin has role %', public.vai_tro_cua_toi(); end if;
  -- the log
  if (select count(*) from public.audit_log) is distinct from 0 or (select count(*) from public.nhat_ky) is distinct from 0
     or (select count(*) from public.v_nhat_ky) is distinct from 0 then
    raise exception 'FAIL 3: admin reads a log'; end if;
  raise notice 'PASS 3a: admin reads no audit_log, nhat_ky or v_nhat_ky row';
  -- the users
  if exists (select 1 from public.app_users where role = 'root') or (select count(*) from public.app_users where email like '%-013@example.invalid') is distinct from 3 then
    raise exception 'FAIL 3: admin reads a root row, or misses a temp row'; end if;
  if not exists (select 1 from public.app_users where email = 'adm-013@example.invalid') then raise exception 'FAIL 3: admin does not see its own row'; end if;
  if exists (select 1 from public.nguoi_dung_ds() d where d.role = 'root') or (select count(*) from public.nguoi_dung_ds()) < 3 then
    raise exception 'FAIL 3: nguoi_dung_ds returns a root row, or is short for an admin'; end if;
  if exists (select 1 from public.nguoi_dung_ds() d join public.app_users r on r.email = d.created_by and r.role = 'root') then
    raise exception 'FAIL 3: a root e-mail is named as a creator'; end if;
  raise notice 'PASS 3b: admin sees no root row, in the table or in nguoi_dung_ds; no creator column names a root';

  -- a root e-mail behaves as an unknown e-mail
  unknown_doi := public.t013_out($q$select public.nguoi_dung_doi('nobody-013@example.invalid', null, 'user', null)$q$);
  unknown_pw  := public.t013_out($q$select public.nguoi_dung_dat_lai_mk('nobody-013@example.invalid')$q$);
  if unknown_doi is distinct from 'P0002|Không tìm thấy người dùng' or unknown_pw is distinct from 'P0002|Không tìm thấy người dùng' then
    raise exception 'FAIL 3: the reference answers for an unknown e-mail changed: % / %', unknown_doi, unknown_pw; end if;
  if public.t013_out($q$select public.nguoi_dung_doi('rootb-013@example.invalid', 'X', null, null)$q$) is distinct from unknown_doi
     or public.t013_out($q$select public.nguoi_dung_doi('  ROOTB-013@Example.Invalid ', null, 'user', null)$q$) is distinct from unknown_doi
     or public.t013_out($q$select public.nguoi_dung_doi('rootb-013@example.invalid', null, null, false)$q$) is distinct from unknown_doi
     or public.t013_out($q$select public.nguoi_dung_doi('rootb-013@example.invalid', null, 'root', null)$q$) is distinct from unknown_doi then
    raise exception 'FAIL 3: nguoi_dung_doi on a root e-mail differs from an unknown e-mail'; end if;
  if public.t013_out($q$select public.nguoi_dung_dat_lai_mk('rootb-013@example.invalid')$q$) is distinct from unknown_pw then
    raise exception 'FAIL 3: nguoi_dung_dat_lai_mk on a root e-mail differs from an unknown e-mail'; end if;
  raise notice 'PASS 3c: nguoi_dung_doi / nguoi_dung_dat_lai_mk answer a root e-mail exactly as an unknown one (%)', unknown_doi;

  -- adding a root e-mail: the generic refusal, never "đã tồn tại"
  unknown_add := public.t013_out($q$select public.nguoi_dung_them('adm2-013@example.invalid', 'A', 'admin')$q$); -- the refusal of any admin who asks too much
  if unknown_add is distinct from '42501|Không đủ quyền' then raise exception 'FAIL 3: reference refusal changed: %', unknown_add; end if;
  if public.t013_out($q$select public.nguoi_dung_them('rootb-013@example.invalid', 'R', 'user')$q$) is distinct from unknown_add
     or public.t013_out($q$select public.nguoi_dung_them('  ROOTB-013@Example.Invalid ', 'R', 'user')$q$) is distinct from unknown_add
     or public.t013_out($q$select public.nguoi_dung_them('rootb-013@example.invalid', 'R', 'root')$q$) is distinct from unknown_add
     or public.t013_out($q$select public.nguoi_dung_them('rootb-013@example.invalid', 'R', 'admin')$q$) is distinct from unknown_add then
    raise exception 'FAIL 3: adding a root e-mail is not refused with the generic message'; end if;
  perform public.t013_expect($q$select public.nguoi_dung_them('rootb-013@example.invalid', 'R', 'user')$q$, '42501', '3d admin adds a root e-mail');
  -- the old rules stay
  perform public.t013_expect($q$select public.nguoi_dung_them('adm3-013@example.invalid', 'A', 'root')$q$, '42501', '3e admin adds a root');
  perform public.t013_expect($q$select public.nguoi_dung_doi('user2-013@example.invalid', null, 'admin', null)$q$, '42501', '3f admin promotes a user');
  perform public.t013_expect($q$select public.nguoi_dung_them('user2-013@example.invalid', 'U', 'user')$q$, '23505', '3g admin re-adds an active user (still "đã tồn tại")');
  perform public.nguoi_dung_them('new-013@example.invalid', 'Mới', 'user');
  if (select created_by from public.app_users where email = 'new-013@example.invalid') is distinct from 'adm-013@example.invalid' then
    raise exception 'FAIL 3: created_by of an admin-made user is not the admin'; end if;
  perform public.nguoi_dung_doi('new-013@example.invalid', 'Mới 2', null, false);
  perform public.nguoi_dung_dat_lai_mk('user2-013@example.invalid');
  perform public.t013_expect($q$select public.nhat_ky_don(12)$q$, '42501', '3h admin runs retention');
  raise notice 'PASS 3d: admin still adds / renames / locks / resets a plain user and is refused the rest';
end $$;

-- 4. Root: sees everything, the last-root and self rules stay, created_by stays clean.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000013b1","email":"rootb-013@example.invalid","role":"authenticated","is_anonymous":false}', true);
do $$
declare u public.app_users; n bigint;
begin
  if public.vai_tro_cua_toi() is distinct from 'root' then raise exception 'FAIL 4: temp root has role %', public.vai_tro_cua_toi(); end if;
  if not exists (select 1 from public.app_users where email = 'rootb-013@example.invalid')
     or (select count(*) from public.app_users where email like '%-013@example.invalid') < 5 then
    raise exception 'FAIL 4: root does not see every app_users row'; end if;
  if not exists (select 1 from public.nguoi_dung_ds() where email = 'rootb-013@example.invalid' and role = 'root') then
    raise exception 'FAIL 4: root does not see the root row in nguoi_dung_ds'; end if;
  if (select count(*) from public.audit_log where tbl = 'verify013') is distinct from 1
     or (select count(*) from public.nhat_ky where email = 'rootb-013@example.invalid' and hanh_dong = 'dang_nhap') is distinct from 1
     or not exists (select 1 from public.v_nhat_ky where email = 'rootb-013@example.invalid') then
    raise exception 'FAIL 4: root does not read the logs'; end if;
  -- the temp admin's action of check 3 is in the log, readable by root
  if not exists (select 1 from public.v_nhat_ky where hanh_dong = 'nguoi_dung_tao' and mo_ta like '%new-013@example.invalid%') then
    raise exception 'FAIL 4: root does not read the operations log'; end if;
  raise notice 'PASS 4a: root sees every user, its own row, and both logs';

  u := public.nguoi_dung_them('byroot-013@example.invalid', 'Do root', 'user');
  if u.created_by is not null then raise exception 'FAIL 4: a user made by root names its creator: %', u.created_by; end if;
  -- promote the temp admin to root: the rows it created lose the reference
  perform public.nguoi_dung_doi('adm-013@example.invalid', null, 'root', null);
  if exists (select 1 from public.app_users c join public.app_users r on r.email = c.created_by and r.role = 'root') then
    raise exception 'FAIL 4: a creator column names a root after a promotion'; end if;
  perform public.nguoi_dung_doi('adm-013@example.invalid', null, 'admin', null); -- back
  raise notice 'PASS 4b: created_by never names a root (root-made users, promotions)';

  -- self rule, with a second root for a moment (the temp admin)
  perform public.nguoi_dung_doi('adm-013@example.invalid', null, 'root', null);
  perform public.t013_expect($q$select public.nguoi_dung_doi('rootb-013@example.invalid', null, 'user', null)$q$, 'ND001', '4c root demotes itself (another root exists)');
  perform public.nguoi_dung_doi('adm-013@example.invalid', null, 'admin', null);
end $$;
reset role;
select set_config('request.jwt.claims', '', true);
update public.app_users set active = false where role = 'root' and email <> 'rootb-013@example.invalid'; -- rolled back
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000013b1","email":"rootb-013@example.invalid","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;
do $$
begin
  perform public.t013_expect($q$select public.nguoi_dung_doi('rootb-013@example.invalid', null, 'user', null)$q$, 'ND002', '4d last root demoted');
  perform public.t013_expect($q$select public.nguoi_dung_doi('rootb-013@example.invalid', null, null, false)$q$, 'ND002', '4e last root locked');
  perform public.t013_expect($q$select public.nguoi_dung_doi('nobody-013@example.invalid', null, 'user', null)$q$, 'P0002', '4f unknown user, as root');
  raise notice 'PASS 4c: the last-root protection works as before';
end $$;

-- 5. Not listed / inactive / anonymous: nothing, as in 010.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000013ff","email":"nobody-013@example.invalid","role":"authenticated","is_anonymous":false}', true);
do $$
begin
  if (select count(*) from public.app_users) + (select count(*) from public.audit_log) + (select count(*) from public.nhat_ky)
     + (select count(*) from public.v_nhat_ky) is distinct from 0 then
    raise exception 'FAIL 5: a signed-in stranger sees users or logs'; end if;
  raise notice 'PASS 5: a signed-in stranger sees nothing';
end $$;

reset role;
select set_config('request.jwt.claims', '', true);
rollback;
