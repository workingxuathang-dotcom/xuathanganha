-- 013b: app_users.created_by is never NULL because of root. UNEXECUTED when written: review, then run. Needs 013_root_an.sql.
-- 013 made created_by NULL when the creator is a root (so an admin, who reads that column, never sees a root e-mail). A NULL there
-- is itself a hint ("somebody I may not know made this account"). From now on the neutral constant 'hệ thống' is written instead,
-- so every account has a creator that looks the same whoever made it:
--   1. Backfill: created_by is set to 'hệ thống' where it is NULL or names a root.
--   2. nguoi_dung_them / nguoi_dung_doi (create or replace): the 013 bodies, changed ONLY where they wrote NULL created_by
--      (a user made by root) or nulled the rows of somebody who becomes root: both now write 'hệ thống'. Every other rule, error
--      code and message is as in 013 (root hiding, admin limits, last-root protection, self rules, the log row).
--   3. service_role may SELECT / INSERT public.nhat_ky: the Edge Function admin-users writes the refused add attempts of an admin
--      ('nguoi_dung_tao_bi_tu_choi') and counts them for its 10-per-hour limit. Only root reads that log (013 policy "root read");
--      service_role bypasses RLS anyway. (An identity column needs no sequence grant.)
--
-- Who may ADD users is NOT changed here: admins keep the right (owner decision, accepted residual risk: an admin can probe whether an
-- e-mail is a root by adding it). Mitigations live in the Edge Function (one identical refusal text, every refused attempt logged for
-- root, 10 refused attempts per admin per hour). STILL OPEN at SQL level: an admin who calls rpc/nguoi_dung_them directly through
-- PostgREST (not through the Edge Function that the web page uses) gets the 42501 "Không đủ quyền" for a root e-mail and success for a
-- free one, without that limit. The owner accepted this exposure.
--
-- Apply order: 013, 013_verify.sql, THEN 013b, then 013b_verify.sql (rolls back). After 013b do NOT run 013_verify.sql again:
-- its check 4 asserts the old NULL. Deploy functions/admin-users (see its README) after 013b.
-- Re-runnable. Run in the Supabase SQL editor (role postgres).
begin;
set local lock_timeout = '5s';

-- 0. Needs 013.
do $$
begin
  if to_regprocedure('public.nguoi_dung_them(text,text,text)') is null or to_regprocedure('public.nguoi_dung_doi(text,text,text,boolean)') is null
     or not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'app_users' and policyname = 'xem theo vai tro') then
    raise exception 'Chưa áp dụng 013 (thiếu nguoi_dung_them / nguoi_dung_doi / chính sách "xem theo vai tro")';
  end if;
end $$;

-- 1. Backfill.
update public.app_users c set created_by = 'hệ thống'
where c.created_by is null
   or exists (select 1 from public.app_users r where r.email = c.created_by and r.role = 'root');

-- 2. RPCs: bodies of 013, 'hệ thống' where 013 wrote NULL.
create or replace function public.nguoi_dung_them(p_email text, p_ten text, p_role text)
returns public.app_users
language plpgsql security definer set search_path = '' as $$
declare
  v_me text;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_old public.app_users;
  v_new public.app_users;
  v_co boolean;
begin
  perform pg_advisory_xact_lock(hashtext('public.app_users'));
  v_me := private.my_role();
  if v_me is null or v_me not in ('root', 'admin') then
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    raise exception 'Email không hợp lệ' using errcode = '22023';
  end if;
  if p_role is null or p_role not in ('root', 'admin', 'user') then
    raise exception 'Vai trò không hợp lệ' using errcode = '22023';
  end if;
  if v_me = 'admin' and p_role <> 'user' then
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;

  select * into v_old from public.app_users u where u.email = v_email for update;
  v_co := found;
  if v_co then
    -- a root row is root's business only: the refusal is the generic one (never "đã tồn tại", which would confirm it)
    if v_me <> 'root' and v_old.role = 'root' then
      raise exception 'Không đủ quyền' using errcode = '42501';
    end if;
    if v_old.active then
      raise exception 'Người dùng đã tồn tại' using errcode = '23505';
    end if;
    if v_me = 'admin' and v_old.role <> 'user' then -- admin cannot touch a root / admin row, even a locked one
      raise exception 'Không đủ quyền' using errcode = '42501';
    end if;
    update public.app_users u
    set ten = coalesce(nullif(private.sach(p_ten, 100), ''), u.ten), role = p_role, active = true
    where u.email = v_email returning * into v_new;
  else
    insert into public.app_users (email, ten, role, created_by)
    values (v_email, nullif(private.sach(p_ten, 100), ''), p_role, case when v_me = 'root' then 'hệ thống' else private.my_email() end)
    returning * into v_new;
  end if;
  if v_new.role = 'root' then -- a new root must not stay named as somebody's creator
    update public.app_users u set created_by = 'hệ thống' where u.created_by = v_email;
  end if;

  perform private.nd_ghi('nguoi_dung_tao', v_email,
    jsonb_build_object('cu', case when v_co then to_jsonb(v_old) end, 'moi', to_jsonb(v_new)));
  return v_new;
end;
$$;

create or replace function public.nguoi_dung_doi(p_email text, p_ten text, p_role text, p_active boolean)
returns public.app_users
language plpgsql security definer set search_path = '' as $$
declare
  v_me text;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_old public.app_users;
  v_new public.app_users;
  v_role text;
  v_active boolean;
begin
  perform pg_advisory_xact_lock(hashtext('public.app_users'));
  v_me := private.my_role();
  if v_me is null or v_me not in ('root', 'admin') then
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;
  -- for a caller who is not root a root row does not exist: same P0002 and message as an unknown e-mail
  select * into v_old from public.app_users u where u.email = v_email and (v_me = 'root' or u.role <> 'root') for update;
  if not found then
    raise exception 'Không tìm thấy người dùng' using errcode = 'P0002';
  end if;
  if p_role is not null and p_role not in ('root', 'admin', 'user') then
    raise exception 'Vai trò không hợp lệ' using errcode = '22023';
  end if;
  v_role := coalesce(p_role, v_old.role);
  v_active := coalesce(p_active, v_old.active);

  if v_me = 'admin' and (v_old.role <> 'user' or v_role <> 'user') then -- not above 'user', not a root / admin row
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;
  if v_old.role = 'root' and v_old.active and (v_role <> 'root' or not v_active)
     and not exists (select 1 from public.app_users u where u.role = 'root' and u.active and u.email <> v_email) then
    raise exception 'Không thể hạ quyền hoặc khóa root cuối cùng' using errcode = 'ND002';
  end if;
  if v_email = private.my_email() and (v_role <> v_old.role or v_active <> v_old.active) then
    raise exception 'Không thể tự đổi vai trò hoặc khóa chính mình' using errcode = 'ND001';
  end if;

  update public.app_users u
  set ten = coalesce(nullif(private.sach(p_ten, 100), ''), u.ten), role = v_role, active = v_active
  where u.email = v_email returning * into v_new;
  if v_new.role = 'root' then -- somebody made root must not stay named as a creator
    update public.app_users u set created_by = 'hệ thống' where u.created_by = v_email;
  end if;

  perform private.nd_ghi('nguoi_dung_doi', v_email, jsonb_build_object('cu', to_jsonb(v_old), 'moi', to_jsonb(v_new)));
  return v_new;
end;
$$;

-- Same grants as 010 / 013 (create or replace keeps them; stated again so this file stands alone).
revoke execute on function public.nguoi_dung_them(text, text, text), public.nguoi_dung_doi(text, text, text, boolean) from public, anon;
grant execute on function public.nguoi_dung_them(text, text, text), public.nguoi_dung_doi(text, text, text, boolean) to authenticated;

-- 3. The Edge Function (service_role) logs and counts refused adds.
grant select, insert on public.nhat_ky to service_role;

commit;
