-- 010: user management, roles and an activity log. Needs 006 (audit_log, schema private).
-- Does not depend on 007-009: it creates nothing they create and only replaces objects by name.
--
--   1. public.app_users (email = key): who may use the app and with which role (root / admin / user).
--      Seeded here, in the SAME transaction as the policy change below, with the 2 real accounts:
--        thaibao06061997@gmail.com = root, workingxuathang@gmail.com = admin (the shared login of all staff).
--      Everything is keyed on the e-mail (lower-case) of the JWT, never on a user id, so root may be created in
--      Supabase Auth later.
--   2. private.my_role() / private.my_email(): role of the caller (NULL = not a member, inactive, or anonymous).
--      Policies call them as (select private.my_role()), evaluated once per statement.
--   3. The 3 data tables (lenh_sx, ban_giao, xuat_kho): the 006 policy "authenticated all" is replaced by
--      "kho select / insert / update / delete": any ACTIVE member reads, inserts and updates; only root / admin delete.
--      A signed-in user who is not listed (or inactive, or anonymous) now sees 0 rows and cannot write.
--      Views v_ban_giao / v_xuat_kho are security_invoker, so they follow (no change needed).
--      audit_log: only root / admin read.
--   4. RPCs (security definer, search_path '', explicit role checks, granted to authenticated only):
--        vai_tro_cua_toi()                           my role (NULL = none); used by the Edge Function and the web
--        nguoi_dung_ds()                             root / admin: all rows of app_users
--        nguoi_dung_them(email, ten, role)           root: any role; admin: only 'user'. Re-adding an INACTIVE row
--                                                    re-activates it (same rules), so a failed account creation can be retried.
--        nguoi_dung_doi(email, ten, role, active)    NULL argument = leave unchanged. root: anything; admin: only rows
--                                                    that are 'user' and stay 'user'. Nobody changes own role / active.
--                                                    The last active root can never be demoted or deactivated.
--        nguoi_dung_dat_lai_mk(email)                permission check + activity row for the Edge Function's password reset
--        nguoi_dung_auth_id(email)                   service_role ONLY (Edge Function): auth.users id of an e-mail
--      They take an advisory lock, so two people editing users at the same moment cannot both pass the last-root check.
--      SQLSTATEs: 42501 no right, 22023 bad value, 23505 already exists, P0002 not found,
--                 ND001 own role / active, ND002 last root.
--   5. Activity log:
--        audit_log.nguon ('sql' | 'import' | 'app') + private.audit_ins(): AFTER INSERT trigger on the 3 tables
--        (before this only UPDATE / DELETE were logged). private.audit_row() is replaced to fill nguon too.
--        nguon: header x-nguon = 'import' -> 'import'; else no auth.uid() (SQL editor, service key) -> 'sql'; else 'app'.
--        (The header is checked first so an import done with the service key is still labelled 'import'.)
--        public.nhat_ky: operations that are not row changes (login, print, user management). Written only by
--        the RPCs; root / admin read.
--        public.ghi_nhat_ky(action, object, detail): the app reports dang_nhap, dang_xuat, in_phieu, in_bang_ke.
--          uid / e-mail come from the JWT. Only active members. detail <= 2 KB, object cut to 200 chars, control characters removed.
--          NO rate limit: a member can write many rows (cost: disk). Use nhat_ky_don to trim; add a limit later if needed.
--        public.v_nhat_ky: both logs in one view (security_invoker; base-table RLS limits it to root / admin).
--          id is text ('d<id>' data log, 't<id>' operations log) because the 2 id series overlap.
--        public.nhat_ky_don(months = 12): root only, minimum 3; trims BOTH logs; writes its own row first. Not scheduled.
--
-- BEFORE YOU RUN THIS (the script refuses to run otherwise, see section 1b):
--   1. BOTH accounts must already exist in Supabase Auth, confirmed:
--        thaibao06061997@gmail.com (root) and workingxuathang@gmail.com (admin).
--      Create root by hand: Dashboard > Authentication > Users > Add user > "Create new user", tick "Auto Confirm User".
--      (Otherwise a stranger could register root's e-mail first and become root.)
--   2. Authentication settings (Dashboard > Authentication): sign-ups OFF ("Allow new users to sign up"),
--      "Confirm email" ON, "Secure email change" ON, anonymous sign-ins OFF. Today sign-up is OFF and confirm is ON.
--      Any OAuth / SSO / phone provider enabled later MUST return verified e-mails, because access is keyed on the e-mail.
--   3. Every other Auth account that signed in during the last 90 days must be added to the seed list (section 1)
--      first, with its role, or it is locked out: the script lists them and aborts.
--
-- LOCK-OUT SAFETY: seed + policies + checks are ONE transaction. Section 1b aborts if a seed account is missing,
-- unconfirmed or banned in Auth, or if another recent Auth account is not in app_users. Before COMMIT (section 8) the
-- script switches to role authenticated with the real Auth id + e-mail of both seed accounts and requires that each still
-- reads every lenh_sx / v_xuat_kho / v_ban_giao row the owner sees and still has the role stored in app_users. If not,
-- it raises and NOTHING is applied. Re-run is safe; seed rows are never overwritten (a seed account that was
-- deliberately locked or demoted makes a re-run abort: that is the guard working, nothing needs re-running then).
-- private.my_role() also requires that the Auth user (same id, same e-mail) exists, is confirmed and not banned.
--
-- NOTES
--   * Web UI: render mo_ta, ten, doi_tuong and chi_tiet (any text from the logs or user list) with textContent or the
--     escape helper, NEVER innerHTML. doi_tuong is client-supplied text (control characters stripped, 200 chars max).
--   * nguon = 'import' is informational and spoofable: any member can send the x-nguon header. The importer must send
--     "x-nguon: import" for its rows to be labelled; audit_log keeps the e-mail whatever the label.
--   * nguoi_dung_dat_lai_mk writes its log row BEFORE the Edge Function changes the password: the row says it was
--     allowed and attempted, not that Auth succeeded (informational).
--   * ghi_nhat_ky throttle: 30 rows per e-mail per minute in nhat_ky, then error 54000 "Quá nhiều thao tác".
--
-- LOCKS: CREATE TRIGGER (3 tables) and the policy swap block writes on lenh_sx / ban_giao / xuat_kho for a moment;
-- audit_log gets a constant-default column (no rewrite). lock_timeout fails fast and rolls back everything: re-run.
-- Cost: every INSERT is now also written to audit_log (the Excel import of ~52k rows adds ~52k rows).
-- Apply order: 006 ... 009 first if they are being applied anyway (010 works with or without them), then 010,
-- then 010_verify.sql (rolls back), then smoke.sql.
-- Run in the Supabase SQL editor (role postgres).
begin;
set local lock_timeout = '5s';

-- 0. Needs 006.
do $$
begin
  if to_regclass('public.audit_log') is null or to_regnamespace('private') is null then
    raise exception 'Chưa áp dụng 006 (thiếu audit_log hoặc schema private)';
  end if;
end $$;

-- 1. Who may use the app. Policies call private functions: authenticated needs USAGE on the schema
--    (functions there stay unreachable unless EXECUTE is granted; the API does not expose schema private).
grant usage on schema private to authenticated;

create table if not exists public.app_users (
  email      text primary key check (email = lower(btrim(email)) and email <> ''),
  ten        text,
  role       text not null check (role in ('root', 'admin', 'user')),
  active     boolean not null default true,
  created_at timestamptz default now(),
  created_by text
);
alter table public.app_users enable row level security;
revoke all on public.app_users from anon, authenticated, public;
grant select on public.app_users to authenticated; -- writes only through the RPCs below

-- SEED. Add every other staff account that signs in today here (section 1b lists the ones you forgot).
insert into public.app_users (email, ten, role, created_by) values
  ('thaibao06061997@gmail.com', 'Thái Bảo', 'root',  'seed 010'),
  ('workingxuathang@gmail.com', 'Quản trị', 'admin', 'seed 010')
  -- , ('nhanvien@example.com', 'Tên nhân viên', 'user', 'seed 010')
on conflict do nothing;

-- [guard:start]
-- 1b. Pre-flight: refuse to run where it would lock somebody out or let a stranger in.
do $$
declare
  s text;
  a record;
  v_lai text;
begin
  foreach s in array array['thaibao06061997@gmail.com', 'workingxuathang@gmail.com'] loop
    select u.email_confirmed_at, u.banned_until into a from auth.users u where lower(u.email) = s limit 1;
    if not found then
      raise exception 'Thiếu tài khoản Auth %: tạo bằng tay trong Dashboard > Authentication > Users > Add user (tick Auto Confirm User), rồi chạy lại 010.', s;
    end if;
    if a.email_confirmed_at is null then
      raise exception 'Tài khoản Auth % chưa xác nhận email: mở nó trong Authentication > Users và xác nhận (hoặc tạo lại với Auto Confirm User).', s;
    end if;
    if a.banned_until is not null and a.banned_until > now() then
      raise exception 'Tài khoản Auth % đang bị khóa (banned): bỏ khóa trước khi chạy 010.', s;
    end if;
  end loop;

  select string_agg(distinct lower(u.email), ', ') into v_lai
  from auth.users u
  where u.email is not null and not coalesce(u.is_anonymous, false)
    and u.last_sign_in_at > now() - interval '90 days'
    and not exists (select 1 from public.app_users m where m.email = lower(u.email));
  if v_lai is not null then
    raise exception 'Các tài khoản Auth sau đã đăng nhập trong 90 ngày qua nhưng chưa có trong app_users, sẽ mất quyền: %. Thêm họ vào khối SEED (mục 1 của file 010, dòng insert into public.app_users) với vai trò phù hợp rồi chạy lại.', v_lai;
  end if;
end $$;
-- [guard:end]

-- 2. Role of the caller. security definer: reads app_users past its own RLS (and past recursion in its policy).
create or replace function private.my_email()
returns text
language sql stable set search_path = '' as $$
  select lower(btrim(auth.jwt()->>'email'));
$$;

create or replace function private.my_role()
returns text
language sql stable security definer set search_path = '' as $$
  select u.role
  from public.app_users u
  where u.email = private.my_email()
    and u.active
    and coalesce((auth.jwt()->>'is_anonymous')::boolean, false) = false
    -- the e-mail must belong to THIS Auth user, confirmed and not banned (a JWT e-mail alone is not enough)
    and exists (select 1 from auth.users a
                where a.id = auth.uid() and lower(a.email) = u.email and a.email_confirmed_at is not null
                  and (a.banned_until is null or a.banned_until <= now()));
$$;
revoke execute on function private.my_email(), private.my_role() from public, anon;
grant execute on function private.my_email(), private.my_role() to authenticated;

-- 3. Policies of the 3 data tables (dropped by name, so it does not matter whether 007-009 ran).
drop policy if exists "authenticated all" on public.lenh_sx;
drop policy if exists "kho select" on public.lenh_sx;
drop policy if exists "kho insert" on public.lenh_sx;
drop policy if exists "kho update" on public.lenh_sx;
drop policy if exists "kho delete" on public.lenh_sx;
create policy "kho select" on public.lenh_sx for select to authenticated using ((select private.my_role()) is not null);
create policy "kho insert" on public.lenh_sx for insert to authenticated with check ((select private.my_role()) is not null);
create policy "kho update" on public.lenh_sx for update to authenticated
  using ((select private.my_role()) is not null) with check ((select private.my_role()) is not null);
create policy "kho delete" on public.lenh_sx for delete to authenticated using ((select private.my_role()) in ('root', 'admin'));

drop policy if exists "authenticated all" on public.ban_giao;
drop policy if exists "kho select" on public.ban_giao;
drop policy if exists "kho insert" on public.ban_giao;
drop policy if exists "kho update" on public.ban_giao;
drop policy if exists "kho delete" on public.ban_giao;
create policy "kho select" on public.ban_giao for select to authenticated using ((select private.my_role()) is not null);
create policy "kho insert" on public.ban_giao for insert to authenticated with check ((select private.my_role()) is not null);
create policy "kho update" on public.ban_giao for update to authenticated
  using ((select private.my_role()) is not null) with check ((select private.my_role()) is not null);
create policy "kho delete" on public.ban_giao for delete to authenticated using ((select private.my_role()) in ('root', 'admin'));

drop policy if exists "authenticated all" on public.xuat_kho;
drop policy if exists "kho select" on public.xuat_kho;
drop policy if exists "kho insert" on public.xuat_kho;
drop policy if exists "kho update" on public.xuat_kho;
drop policy if exists "kho delete" on public.xuat_kho;
create policy "kho select" on public.xuat_kho for select to authenticated using ((select private.my_role()) is not null);
create policy "kho insert" on public.xuat_kho for insert to authenticated with check ((select private.my_role()) is not null);
create policy "kho update" on public.xuat_kho for update to authenticated
  using ((select private.my_role()) is not null) with check ((select private.my_role()) is not null);
create policy "kho delete" on public.xuat_kho for delete to authenticated using ((select private.my_role()) in ('root', 'admin'));

-- audit_log: root / admin only (was: any signed-in user).
drop policy if exists "authenticated read" on public.audit_log;
drop policy if exists "root admin read" on public.audit_log;
create policy "root admin read" on public.audit_log for select to authenticated
  using ((select private.my_role()) in ('root', 'admin'));

-- app_users: a member sees own row, root / admin see all. No insert / update / delete policy (and no grant).
drop policy if exists "xem ban than hoac admin xem tat ca" on public.app_users;
create policy "xem ban than hoac admin xem tat ca" on public.app_users for select to authenticated
  using ((select private.my_role()) in ('root', 'admin')
         or (email = (select private.my_email()) and (select private.my_role()) is not null));

-- 4. Operations log + helpers.
create table if not exists public.nhat_ky (
  id        bigint generated always as identity primary key,
  at        timestamptz default now(),
  uid       uuid,
  email     text,
  ten       text,
  hanh_dong text not null,
  doi_tuong text,
  chi_tiet  jsonb
);
create index if not exists nhat_ky_at_idx on public.nhat_ky (at);
create index if not exists nhat_ky_email_at_idx on public.nhat_ky (email, at);
alter table public.nhat_ky enable row level security;
drop policy if exists "root admin read" on public.nhat_ky;
create policy "root admin read" on public.nhat_ky for select to authenticated
  using ((select private.my_role()) in ('root', 'admin'));
revoke all on public.nhat_ky from anon, authenticated, public;
grant select on public.nhat_ky to authenticated;

-- Text from a client or a form: control characters removed, trimmed, cut to p_n characters.
create or replace function private.sach(p text, p_n int)
returns text
language sql immutable set search_path = '' as $$
  select left(btrim(regexp_replace(p, '[[:cntrl:]]', '', 'g')), p_n);
$$;
revoke execute on function private.sach(text, int) from public, anon, authenticated;

-- Writes one operations row for the caller (uid / e-mail from the JWT, name from app_users). Used by the RPCs.
create or replace function private.nd_ghi(p_hanh_dong text, p_doi_tuong text, p_chi_tiet jsonb)
returns void
language sql security definer set search_path = '' as $$
  insert into public.nhat_ky (uid, email, ten, hanh_dong, doi_tuong, chi_tiet)
  select auth.uid(), private.my_email(), (select u.ten from public.app_users u where u.email = private.my_email()),
         p_hanh_dong, p_doi_tuong, p_chi_tiet;
$$;
revoke execute on function private.nd_ghi(text, text, jsonb) from public, anon, authenticated;

-- 5. Data audit: nguon + INSERT.
alter table public.audit_log add column if not exists nguon text not null default 'app';

create or replace function private.audit_nguon()
returns text
language plpgsql stable set search_path = '' as $$
declare h text;
begin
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

-- Same as 006 plus nguon.
create or replace function private.audit_row()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old is not distinct from new then
    return null; -- nothing changed
  end if;
  insert into public.audit_log (uid, email, tbl, op, row_id, old, new, nguon)
  values (auth.uid(), auth.jwt()->>'email', tg_table_name, tg_op, old.id,
          to_jsonb(old), case when tg_op = 'UPDATE' then to_jsonb(new) end, private.audit_nguon());
  return null; -- AFTER trigger: return value ignored
end;
$$;
revoke execute on function private.audit_row() from public, anon, authenticated;

create or replace function private.audit_ins()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.audit_log (uid, email, tbl, op, row_id, old, new, nguon)
  values (auth.uid(), auth.jwt()->>'email', tg_table_name, 'INSERT', new.id, null, to_jsonb(new), private.audit_nguon());
  return null; -- AFTER trigger: return value ignored
end;
$$;
revoke execute on function private.audit_ins() from public, anon, authenticated;

create or replace trigger audit_ins after insert on public.lenh_sx  for each row execute function private.audit_ins();
create or replace trigger audit_ins after insert on public.ban_giao for each row execute function private.audit_ins();
create or replace trigger audit_ins after insert on public.xuat_kho for each row execute function private.audit_ins();

-- 6. RPCs.
create or replace function public.vai_tro_cua_toi()
returns text
language sql stable security definer set search_path = '' as $$
  select private.my_role();
$$;

create or replace function public.nguoi_dung_ds()
returns setof public.app_users
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.my_role() is null or private.my_role() not in ('root', 'admin') then
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;
  return query select * from public.app_users u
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
    values (v_email, nullif(private.sach(p_ten, 100), ''), p_role, private.my_email())
    returning * into v_new;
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
  select * into v_old from public.app_users u where u.email = v_email for update;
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

  perform private.nd_ghi('nguoi_dung_doi', v_email, jsonb_build_object('cu', to_jsonb(v_old), 'moi', to_jsonb(v_new)));
  return v_new;
end;
$$;

-- Called by the Edge Function BEFORE it changes a password: same matrix as nguoi_dung_doi, plus the activity row.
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
  select * into v_old from public.app_users u where u.email = v_email;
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

-- Edge Function only (service_role): the Auth user id of an e-mail, or NULL.
create or replace function public.nguoi_dung_auth_id(p_email text)
returns uuid
language sql stable security definer set search_path = '' as $$
  select u.id from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1;
$$;

create or replace function public.ghi_nhat_ky(p_hanh_dong text, p_doi_tuong text default null, p_chi_tiet jsonb default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.my_role() is null then
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;
  if p_hanh_dong is null or p_hanh_dong not in ('dang_nhap', 'dang_xuat', 'in_phieu', 'in_bang_ke') then
    raise exception 'Hành động không hợp lệ' using errcode = '22023';
  end if;
  if p_chi_tiet is not null and octet_length(p_chi_tiet::text) > 2048 then
    raise exception 'Chi tiết quá dài (tối đa 2 KB)' using errcode = '22023';
  end if;
  -- throttle: at most 30 rows per e-mail per minute (any action), so one member cannot flood the log
  if (select count(*) from public.nhat_ky n where n.email = private.my_email() and n.at > now() - interval '1 minute') >= 30 then
    raise exception 'Quá nhiều thao tác' using errcode = '54000';
  end if;
  perform private.nd_ghi(p_hanh_dong, private.sach(p_doi_tuong, 200), p_chi_tiet);
end;
$$;

create or replace function public.nhat_ky_don(p_giu_thang int default 12)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_cutoff timestamptz;
  v_n1 bigint;
  v_n2 bigint;
  v_ct jsonb;
begin
  if private.my_role() is distinct from 'root' then
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;
  if p_giu_thang is null or p_giu_thang < 3 then
    raise exception 'Phải giữ nhật ký ít nhất 3 tháng' using errcode = '22023';
  end if;
  v_cutoff := now() - make_interval(months => p_giu_thang);
  select count(*) into v_n1 from public.nhat_ky where at < v_cutoff;
  select count(*) into v_n2 from public.audit_log where at < v_cutoff;
  v_ct := jsonb_build_object('giu_thang', p_giu_thang, 'cutoff', to_char(v_cutoff at time zone 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD'),
                             'nhat_ky', v_n1, 'audit_log', v_n2);
  perform private.nd_ghi('nhat_ky_don', null, v_ct); -- first, so it exists even if the delete fails (it is newer than the cutoff)
  delete from public.nhat_ky where at < v_cutoff;
  delete from public.audit_log where at < v_cutoff;
  return v_ct;
end;
$$;

-- Not callable by anon / public; the first six by authenticated (the checks are inside), the last by service_role only.
revoke execute on function public.vai_tro_cua_toi(), public.nguoi_dung_ds(), public.nguoi_dung_them(text, text, text),
  public.nguoi_dung_doi(text, text, text, boolean), public.nguoi_dung_dat_lai_mk(text),
  public.ghi_nhat_ky(text, text, jsonb), public.nhat_ky_don(int), public.nguoi_dung_auth_id(text)
  from public, anon;
grant execute on function public.vai_tro_cua_toi(), public.nguoi_dung_ds(), public.nguoi_dung_them(text, text, text),
  public.nguoi_dung_doi(text, text, text, boolean), public.nguoi_dung_dat_lai_mk(text),
  public.ghi_nhat_ky(text, text, jsonb), public.nhat_ky_don(int) to authenticated;
revoke execute on function public.nguoi_dung_auth_id(text) from authenticated;
grant execute on function public.nguoi_dung_auth_id(text) to service_role;

-- 7. One readable log. Helpers are in schema private (they run as the invoker, so authenticated needs EXECUTE).
-- Changed columns of an UPDATE as {"col": {"tu": old, "den": new}}, without version (always bumped).
create or replace function private.json_khac(p_old jsonb, p_new jsonb)
returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_object_agg(k, jsonb_build_object('tu', p_old->k, 'den', p_new->k))
  from jsonb_object_keys(p_new) as k
  where k <> 'version' and (p_old->k) is distinct from (p_new->k);
$$;

-- 'Thêm dòng Lệnh SX T0123 (sổ GCN)', 'Sửa Xuất kho T0123 (sổ XCT): so_luong 12 → 10', 'Xóa dòng Bàn giao T0456 (sổ DC)'
create or replace function private.mo_ta_du_lieu(p_tbl text, p_op text, p_old jsonb, p_new jsonb)
returns text
language sql immutable set search_path = '' as $$
  with b as (
    select case p_tbl when 'lenh_sx' then 'Lệnh SX' when 'ban_giao' then 'Bàn giao' when 'xuat_kho' then 'Xuất kho' else p_tbl end as bang,
           coalesce(p_new->>'ma_stt', p_old->>'ma_stt', '?')
             || coalesce(' (sổ ' || coalesce(p_new->>'loai', p_old->>'loai') || ')', '') as dong
  ), ch as (
    select e.key as k, coalesce(left((e.value->'tu') #>> '{}', 40), '∅') as o,
           coalesce(left((e.value->'den') #>> '{}', 40), '∅') as n
    from jsonb_each(private.json_khac(p_old, p_new)) e
  )
  select case p_op
    when 'INSERT' then 'Thêm dòng ' || b.bang || ' ' || b.dong
    when 'DELETE' then 'Xóa dòng ' || b.bang || ' ' || b.dong
    else 'Sửa ' || b.bang || ' ' || b.dong
         || coalesce(': ' || ((select string_agg(c.k || ' ' || c.o || ' → ' || c.n, ', ' order by c.k)
                               from (select * from ch order by k limit 3) c)
                              || case when (select count(*) from ch) > 3 then ' …' else '' end), '')
  end
  from b;
$$;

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
    else p_hanh_dong
  end;
$$;
revoke execute on function private.json_khac(jsonb, jsonb), private.mo_ta_du_lieu(text, text, jsonb, jsonb),
  private.mo_ta_thao_tac(text, text, jsonb) from public, anon;
grant execute on function private.json_khac(jsonb, jsonb), private.mo_ta_du_lieu(text, text, jsonb, jsonb),
  private.mo_ta_thao_tac(text, text, jsonb) to authenticated;

create or replace view public.v_nhat_ky with (security_invoker = on) as
select 'd' || a.id as id, a.at, lower(a.email) as email, u.ten, 'du_lieu'::text as loai_nguon,
       a.op as hanh_dong, a.tbl as bang, a.row_id,
       private.mo_ta_du_lieu(a.tbl, a.op, a.old, a.new) as mo_ta,
       case a.op when 'INSERT' then a.new when 'DELETE' then a.old else private.json_khac(a.old, a.new) end as chi_tiet,
       a.nguon
from public.audit_log a
left join public.app_users u on u.email = lower(a.email)
union all
select 't' || n.id, n.at, n.email, coalesce(u.ten, n.ten), 'thao_tac',
       n.hanh_dong, null::text, null::bigint,
       private.mo_ta_thao_tac(n.hanh_dong, n.doi_tuong, n.chi_tiet),
       n.chi_tiet, 'app'
from public.nhat_ky n
left join public.app_users u on u.email = n.email;
revoke all on public.v_nhat_ky from anon, public;
grant select on public.v_nhat_ky to authenticated;

-- [guard:start]
-- 8. Lock-out check, still inside the transaction: both seed accounts, with their REAL Auth ids, as role authenticated,
--    must read every row of lenh_sx / v_xuat_kho / v_ban_giao that the owner sees and still hold the role of app_users.
--    Any failure raises and nothing above is applied.
select set_config('kho.n010', (select count(*) from public.lenh_sx)::text, true);
select set_config('kho.nx010', (select count(*) from public.v_xuat_kho)::text, true);
select set_config('kho.nb010', (select count(*) from public.v_ban_giao)::text, true);
select set_config('kho.ids010', (select json_agg(json_build_object('email', m.email, 'id', a.id, 'role', m.role))::text
  from public.app_users m join auth.users a on lower(a.email) = m.email
  where m.email in ('thaibao06061997@gmail.com', 'workingxuathang@gmail.com')), true);
select set_config('request.jwt.claims', '', true);
set local role authenticated;
do $$
declare
  c record;
  n int := 0;
begin
  for c in select * from json_to_recordset(current_setting('kho.ids010')::json) as t(email text, id uuid, role text) loop
    n := n + 1;
    perform set_config('request.jwt.claims', json_build_object('sub', c.id, 'email', c.email, 'role', 'authenticated',
                                                                  'is_anonymous', false)::text, true);
    if (select count(*) from public.lenh_sx)::text is distinct from current_setting('kho.n010')
       or (select count(*) from public.v_xuat_kho)::text is distinct from current_setting('kho.nx010')
       or (select count(*) from public.v_ban_giao)::text is distinct from current_setting('kho.nb010')
       or (select private.my_role()) is distinct from c.role then
      raise exception 'DỪNG: % sẽ mất quyền đọc dữ liệu (vai trò mong đợi %, thực tế %). Không áp dụng gì cả.',
        c.email, c.role, coalesce((select private.my_role()), 'không có');
    end if;
  end loop;
  if n <> 2 then raise exception 'DỪNG: không tìm thấy đủ 2 tài khoản seed (%).', n; end if;
end $$;
reset role;
select set_config('request.jwt.claims', '', true);
-- [guard:end]

commit;
