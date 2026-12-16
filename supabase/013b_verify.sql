-- 013b_verify: proves what 013b_created_by.sql does, then ROLLS BACK (nothing is kept, not even a helper function).
-- Run in the Supabase SQL editor AFTER 013b. Run the WHOLE file from "begin;" to "rollback;".
-- It runs as role authenticated with fake JWTs, so RLS, grants and the RPCs are exercised as the app sees them.
-- It creates TEMPORARY accounts in auth.users / app_users (a root, an admin) that are rolled back. Identity sequences advance
-- (a few ids of nhat_ky / audit_log are skipped): that is not undone by a rollback and is harmless.
-- Result: "Success. No rows returned" = every check passed (PASS lines are RAISE NOTICEs). A failed check stops with "FAIL ...".
begin;

-- Helper (rolled back with everything).
create function public.t013b_expect(p_sql text, p_state text, p_label text) returns void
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
grant execute on function public.t013b_expect(text, text, text) to authenticated;

-- Setup as the owner (ids ...13c1 root, ...13c2 admin).
select set_config('request.jwt.claims', '', true);
select set_config('request.headers', '', true);
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, banned_until) values
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000013c1', 'authenticated', 'authenticated', 'rootc-013b@example.invalid', now(), null),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000013c2', 'authenticated', 'authenticated', 'adm-013b@example.invalid',   now(), null);
insert into public.app_users (email, ten, role, active, created_by) values
  ('rootc-013b@example.invalid', 'Root thử',  'root',  true,  'hệ thống'),
  ('adm-013b@example.invalid',   'Admin thử', 'admin', true,  'hệ thống'),
  ('lock-013b@example.invalid',  'Đã khóa',   'admin', false, 'hệ thống'),                       -- will be made root by nguoi_dung_them
  ('kid-013b@example.invalid',   'Con',       'user',  true,  'lock-013b@example.invalid');       -- created by that account
-- every root e-mail of the system, for the "admin sees none of them" checks
select set_config('kho.roots013b', (select string_agg(email, ',') from public.app_users where role = 'root'), true);

-- 1. Backfill, grants, function bodies.
do $$
declare f text;
begin
  if exists (select 1 from public.app_users where created_by is null) then
    raise exception 'FAIL 1: a created_by is still NULL (backfill did not run?)'; end if;
  if exists (select 1 from public.app_users c join public.app_users r on r.email = c.created_by and r.role = 'root') then
    raise exception 'FAIL 1: a created_by still names a root'; end if;
  if not has_table_privilege('service_role', 'public.nhat_ky', 'select') or not has_table_privilege('service_role', 'public.nhat_ky', 'insert') then
    raise exception 'FAIL 1: service_role cannot select / insert nhat_ky (the Edge Function needs it)'; end if;
  if has_table_privilege('anon', 'public.nhat_ky', 'select') or has_table_privilege('authenticated', 'public.nhat_ky', 'insert') then
    raise exception 'FAIL 1: nhat_ky grants to anon / authenticated are wider than before'; end if;
  foreach f in array array['public.nguoi_dung_them(text,text,text)', 'public.nguoi_dung_doi(text,text,text,boolean)'] loop
    if pg_get_functiondef(f::regprocedure) not like '%hệ thống%' or pg_get_functiondef(f::regprocedure) ~* 'created_by *= *null' then
      raise exception 'FAIL 1: % still writes NULL created_by', f; end if;
    if has_function_privilege('anon', f, 'execute') or not has_function_privilege('authenticated', f, 'execute') then
      raise exception 'FAIL 1: execute rights of % are wrong', f; end if;
  end loop;
  raise notice 'PASS 1: no NULL created_by, none names a root, service_role may log, the RPCs use the constant and keep their grants';
end $$;

-- 2. Root: its new users and the rows of somebody made root carry the constant, never NULL.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000013c1","email":"rootc-013b@example.invalid","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;
do $$
declare u public.app_users;
begin
  if public.vai_tro_cua_toi() is distinct from 'root' then raise exception 'FAIL 2: temp root has role %', public.vai_tro_cua_toi(); end if;
  u := public.nguoi_dung_them('byroot-013b@example.invalid', 'Do root', 'user');
  if u.created_by is distinct from 'hệ thống' then raise exception 'FAIL 2: a user made by root has created_by % (expected hệ thống)', u.created_by; end if;
  -- nguoi_dung_them path: a locked account is re-added as root, the rows it created lose the reference
  perform public.nguoi_dung_them('lock-013b@example.invalid', null, 'root');
  if (select created_by from public.app_users where email = 'kid-013b@example.invalid') is distinct from 'hệ thống' then
    raise exception 'FAIL 2: nguoi_dung_them as root left the creator reference of the rows it created'; end if;
  raise notice 'PASS 2a: root-made users and rows of a newly added root carry hệ thống';
  perform public.nguoi_dung_doi('lock-013b@example.invalid', null, 'admin', null); -- back to a non-root (another root exists)
end $$;
reset role;
-- nguoi_dung_doi path: the temp admin creates a user, then root promotes the admin
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000013c2","email":"adm-013b@example.invalid","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;
do $$
declare u public.app_users;
begin
  u := public.nguoi_dung_them('byadm-013b@example.invalid', 'Do admin', 'user');
  if u.created_by is distinct from 'adm-013b@example.invalid' then raise exception 'FAIL 2: an admin-made user has created_by %', u.created_by; end if;
end $$;
reset role;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000013c1","email":"rootc-013b@example.invalid","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;
do $$
begin
  perform public.nguoi_dung_doi('adm-013b@example.invalid', null, 'root', null);
  if (select created_by from public.app_users where email = 'byadm-013b@example.invalid') is distinct from 'hệ thống' then
    raise exception 'FAIL 2: nguoi_dung_doi to root left the creator reference'; end if;
  if exists (select 1 from public.app_users c join public.app_users r on r.email = c.created_by and r.role = 'root') or exists (select 1 from public.app_users where created_by is null) then
    raise exception 'FAIL 2: a created_by is NULL or names a root after the promotions'; end if;
  perform public.nguoi_dung_doi('adm-013b@example.invalid', null, 'admin', null); -- back
  raise notice 'PASS 2b: promoting somebody to root replaces the reference by hệ thống; no NULL, no root creator';
end $$;
reset role;

-- 3. Admin reading app_users (the table and nguoi_dung_ds): no NULL created_by, no root e-mail anywhere in it.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000013c2","email":"adm-013b@example.invalid","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;
do $$
declare roots text[] := string_to_array(current_setting('kho.roots013b'), ',');
begin
  if public.vai_tro_cua_toi() is distinct from 'admin' then raise exception 'FAIL 3: temp admin has role %', public.vai_tro_cua_toi(); end if;
  if (select count(*) from public.app_users) < 3 then raise exception 'FAIL 3: admin reads too few app_users rows'; end if;
  if exists (select 1 from public.app_users where created_by is null) or exists (select 1 from public.nguoi_dung_ds() where created_by is null) then
    raise exception 'FAIL 3: an admin reads a NULL created_by'; end if;
  if exists (select 1 from public.app_users u where u.role = 'root' or u.email = any(roots) or u.created_by = any(roots))
     or exists (select 1 from public.nguoi_dung_ds() u where u.role = 'root' or u.email = any(roots) or u.created_by = any(roots)) then
    raise exception 'FAIL 3: an admin reads a root e-mail (as a row, or as a creator)'; end if;
  -- the root rules of 013 are untouched
  perform public.t013b_expect($q$select public.nguoi_dung_them('rootc-013b@example.invalid', 'R', 'user')$q$, '42501', '3a admin adds a root e-mail');
  perform public.t013b_expect($q$select public.nguoi_dung_doi('rootc-013b@example.invalid', null, 'user', null)$q$, 'P0002', '3b admin changes a root e-mail (unknown user)');
  perform public.t013b_expect($q$select public.nguoi_dung_them('x-013b@example.invalid', 'X', 'admin')$q$, '42501', '3c admin adds an admin');
  raise notice 'PASS 3: an admin reads no NULL created_by and no root e-mail; the 013 refusals are unchanged';
end $$;
reset role;
select set_config('request.jwt.claims', '', true);
rollback;
