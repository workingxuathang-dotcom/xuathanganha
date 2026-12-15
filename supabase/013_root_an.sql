-- 013: root is invisible to everybody who is not root, and only root reads the activity log. Needs 010 (app_users,
-- nhat_ky, audit_log, the nguoi_dung_* RPCs). Replaces objects by name; 011 / 012 are not touched. Re-runnable.
--
-- Rules (owner's security requirements):
--   R1  Nobody but root can see that a root account exists.
--   R2  Only root reads the activity log (audit_log, nhat_ky, v_nhat_ky).
--
--   1. audit_log / nhat_ky SELECT policy: root only (was root + admin). v_nhat_ky is security_invoker, so it follows;
--      it also carries its own "root only" filter now. nhat_ky_don was already root only. ghi_nhat_ky only WRITES.
--   2. app_users SELECT policy: root reads every row; admin reads every row EXCEPT role 'root' (and its own row);
--      a plain user reads only its own row.
--   3. nguoi_dung_ds(): a caller who is not root gets no root row.
--      nguoi_dung_doi / nguoi_dung_dat_lai_mk: for a caller who is not root, a root e-mail behaves EXACTLY as an unknown
--      e-mail (same SQLSTATE P0002 and the same message "Không tìm thấy người dùng").
--      nguoi_dung_them: an admin who names a root e-mail gets the same refusal as for any other row he may not touch
--      (42501 "Không đủ quyền"), never "đã tồn tại". Admin still cannot create or promote to admin / root.
--      The last-root protection of 010 is unchanged.
--      nguoi_dung_auth_id: UNCHANGED on purpose. It is granted to service_role only (the Edge Function) and has no caller
--      identity to test; the Edge Function calls the permission RPCs (which hide root) before it uses the id, and for
--      "tao" it checks the caller's own view of app_users (so a root e-mail looks like any unlisted Auth account).
--   4. app_users.created_by: a root's e-mail must not show up as somebody's creator (an admin reads that column).
--      Backfill: created_by is set to NULL where it names a root. From now on it is NULL when the creator is root, and
--      when somebody is made root the rows they created lose the reference too. (The log, readable by root only,
--      still says who created whom: nhat_ky 'nguoi_dung_tao'.) The "Người tạo" column of the user list is therefore
--      empty for accounts root created.
--
-- WHAT ELSE WAS CHECKED for a way to learn who root is (nothing more to fix in SQL):
--   * the 3 data tables and v_ban_giao / v_xuat_kho: no column holds the account of the editor (nguoi_lap_phieu, thu_kho ...
--     are free text typed by people); 011 / 012 RPCs return no e-mail.
--   * public.vai_tro_cua_toi() returns the caller's own role only.
--   * Realtime (008): the database broadcast 'db' carries {t, op, loai}. Presence and the other broadcasts are
--     client-written: the web client (collab.js) now hides root there. The RLS on realtime.messages cannot tell senders
--     apart, so an OLD web page of root (before this change) still announces its e-mail until it is reloaded.
--   * Edge Function admin-users: returns only { ok } or { error }; its messages for a root e-mail now equal those of an
--     unknown / unlisted e-mail (see its README). Supabase Auth itself (login, "recover") is not under this file's control.
--   * Inherent: an admin who tries to ADD an e-mail learns "refused" for a root e-mail and "accepted" for a free one.
--     Hiding that completely would need admins to be unable to add users at all (owner's decision).
--
-- Apply order: 010, (011, 012,) THEN 013, then 013_verify.sql (rolls back). After 013 do NOT run 010_verify.sql any more:
-- it asserts the old rules (admin reads the log and sees root) and will fail on purpose. Deploy the web page and the Edge
-- Function after 013 (web/admin.js, web/collab.js, functions/admin-users); root must reload its page.
-- Run in the Supabase SQL editor (role postgres).
begin;
set local lock_timeout = '5s';

-- 0. Needs 010.
do $$
begin
  if to_regclass('public.app_users') is null or to_regclass('public.nhat_ky') is null or to_regclass('public.audit_log') is null
     or to_regprocedure('public.nguoi_dung_doi(text,text,text,boolean)') is null then
    raise exception 'Chưa áp dụng 010 (thiếu app_users / nhat_ky / audit_log / nguoi_dung_doi)';
  end if;
end $$;

-- 1. The activity log: root only.
drop policy if exists "root admin read" on public.audit_log;
drop policy if exists "root read" on public.audit_log;
create policy "root read" on public.audit_log for select to authenticated
  using ((select private.my_role()) = 'root');

drop policy if exists "root admin read" on public.nhat_ky;
drop policy if exists "root read" on public.nhat_ky;
create policy "root read" on public.nhat_ky for select to authenticated
  using ((select private.my_role()) = 'root');

-- Same definition as 010 plus the explicit root filter (the base tables already enforce it through their policies).
create or replace view public.v_nhat_ky with (security_invoker = on) as
select 'd' || a.id as id, a.at, lower(a.email) as email, u.ten, 'du_lieu'::text as loai_nguon,
       a.op as hanh_dong, a.tbl as bang, a.row_id,
       private.mo_ta_du_lieu(a.tbl, a.op, a.old, a.new) as mo_ta,
       case a.op when 'INSERT' then a.new when 'DELETE' then a.old else private.json_khac(a.old, a.new) end as chi_tiet,
       a.nguon
from public.audit_log a
left join public.app_users u on u.email = lower(a.email)
where (select private.my_role()) = 'root'
union all
select 't' || n.id, n.at, n.email, coalesce(u.ten, n.ten), 'thao_tac',
       n.hanh_dong, null::text, null::bigint,
       private.mo_ta_thao_tac(n.hanh_dong, n.doi_tuong, n.chi_tiet),
       n.chi_tiet, 'app'
from public.nhat_ky n
left join public.app_users u on u.email = n.email
where (select private.my_role()) = 'root';
revoke all on public.v_nhat_ky from anon, public;
grant select on public.v_nhat_ky to authenticated;

-- 2. app_users: root sees all, admin sees all but root (and itself), a user sees itself.
drop policy if exists "xem ban than hoac admin xem tat ca" on public.app_users;
drop policy if exists "xem theo vai tro" on public.app_users;
create policy "xem theo vai tro" on public.app_users for select to authenticated
  using ((select private.my_role()) = 'root'
         or ((select private.my_role()) = 'admin' and role <> 'root')
         or (email = (select private.my_email()) and (select private.my_role()) is not null));

-- 2b. created_by never names a root (backfill, point 4 of the header; the functions below keep it that way).
update public.app_users c set created_by = null
where c.created_by is not null
  and exists (select 1 from public.app_users r where r.email = c.created_by and r.role = 'root');

-- 3. RPCs. Bodies are those of 010 with the root rules added; everything else is as it was.
create or replace function public.nguoi_dung_ds()
returns setof public.app_users
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me text := private.my_role();
begin
  if v_me is null or v_me not in ('root', 'admin') then
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;
  return query select * from public.app_users u
    where v_me = 'root' or u.role <> 'root' -- nobody but root gets a root row, so no root is in any list or count
    order by case u.role when 'root' then 0 when 'admin' then 1 else 2 end, u.email;
end;
$$;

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
    values (v_email, nullif(private.sach(p_ten, 100), ''), p_role, case when v_me = 'root' then null else private.my_email() end)
    returning * into v_new;
  end if;
  if v_new.role = 'root' then -- a new root must not stay named as somebody's creator
    update public.app_users u set created_by = null where u.created_by = v_email;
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
    update public.app_users u set created_by = null where u.created_by = v_email;
  end if;

  perform private.nd_ghi('nguoi_dung_doi', v_email, jsonb_build_object('cu', to_jsonb(v_old), 'moi', to_jsonb(v_new)));
  return v_new;
end;
$$;

create or replace function public.nguoi_dung_dat_lai_mk(p_email text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me text;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_old public.app_users;
begin
  v_me := private.my_role();
  if v_me is null or v_me not in ('root', 'admin') then
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;
  select * into v_old from public.app_users u where u.email = v_email and (v_me = 'root' or u.role <> 'root'); -- root hidden, as above
  if not found then
    raise exception 'Không tìm thấy người dùng' using errcode = 'P0002';
  end if;
  if v_me = 'admin' and v_old.role <> 'user' then
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;
  if v_email = private.my_email() then
    raise exception 'Không thể tự đặt lại mật khẩu của chính mình ở đây' using errcode = 'ND001';
  end if;
  perform private.nd_ghi('nguoi_dung_dat_lai_mk', v_email, jsonb_build_object('role', v_old.role));
end;
$$;

-- Same grants as 010 (create or replace keeps them; stated again so this file stands alone).
revoke execute on function public.nguoi_dung_ds(), public.nguoi_dung_them(text, text, text),
  public.nguoi_dung_doi(text, text, text, boolean), public.nguoi_dung_dat_lai_mk(text) from public, anon;
grant execute on function public.nguoi_dung_ds(), public.nguoi_dung_them(text, text, text),
  public.nguoi_dung_doi(text, text, text, boolean), public.nguoi_dung_dat_lai_mk(text) to authenticated;

-- 5. Guard, still inside the transaction: an active root with an Auth account, as role authenticated, must still read every
--    app_users row and every audit_log row, and must see log rows in v_nhat_ky. If not, raise: nothing above is applied.
select set_config('kho.n013', (select count(*) from public.app_users)::text, true);
select set_config('kho.nl013', (select count(*) from public.audit_log)::text, true);
select set_config('kho.root013', (select json_build_object('email', m.email, 'id', a.id)::text
  from public.app_users m join auth.users a on lower(a.email) = m.email
  where m.role = 'root' and m.active and a.email_confirmed_at is not null and (a.banned_until is null or a.banned_until <= now())
  order by m.email limit 1), true);
do $$
begin
  if nullif(current_setting('kho.root013'), '') is null then
    raise exception 'DỪNG: không có root đang hoạt động nào có tài khoản Auth hợp lệ: không ai đọc được nhật ký. Không áp dụng gì cả.';
  end if;
end $$;
select set_config('request.jwt.claims', '', true);
set local role authenticated;
do $$
declare
  c json := current_setting('kho.root013')::json;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', c->>'id', 'email', c->>'email', 'role', 'authenticated',
                                                              'is_anonymous', false)::text, true);
  if (select private.my_role()) is distinct from 'root'
     or (select count(*) from public.app_users)::text is distinct from current_setting('kho.n013')
     or (select count(*) from public.audit_log)::text is distinct from current_setting('kho.nl013')
     or (current_setting('kho.nl013')::bigint > 0 and (select count(*) from public.v_nhat_ky) = 0) then
    raise exception 'DỪNG: root % sẽ không đọc được người dùng hoặc nhật ký. Không áp dụng gì cả.', c->>'email';
  end if;
end $$;
reset role;
select set_config('request.jwt.claims', '', true);

commit;
