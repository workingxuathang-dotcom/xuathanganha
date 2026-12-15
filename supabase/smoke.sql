-- smoke: read-only health check. Run in the Supabase SQL editor after every migration (from 006 on).
-- One result table: kiem_tra (check), ket_qua (result), ok (false = problem, empty = information only).
-- An error instead of a table also means a problem (a view or RPC is broken).
-- Changes nothing: a single SELECT over views, STABLE functions (which cannot write) and the catalog;
-- "set transaction read only" turns any write into an error as well.
-- Checks for 007-009 objects use to_regclass / to_regprocedure: before those migrations they show ok = false
-- instead of breaking the query.
set transaction read only;

select kiem_tra, ket_qua, ok from (
  -- Views
  select 10 as n, 'view v_ban_giao: rows' as kiem_tra, (select count(*) from public.v_ban_giao)::text as ket_qua, null::boolean as ok
  union all select 11, 'view v_xuat_kho: rows', (select count(*) from public.v_xuat_kho)::text, null
  union all select 12, 'audit_log: rows', (select count(*) from public.audit_log)::text, null

  -- RPCs (as the app calls them)
  union all select 20, 'rpc phieu_xuat_kho(XCT, AH26/12-123): rows', (select count(*) from public.phieu_xuat_kho('XCT', 'AH26/12-123'))::text, null
  union all select 21, 'rpc bc_tinh_hinh(null, tong): rows (want 1)', c::text, c = 1 from (select count(*) c from public.bc_tinh_hinh(null, 'tong')) t
  union all select 22, 'rpc bc_xuat_theo_ngay(null, null, null, so): rows', (select count(*) from public.bc_xuat_theo_ngay(null, null, null, 'so'))::text, null
  union all select 23, 'rpc bc_phieu(): rows', (select count(*) from public.bc_phieu())::text, null
  union all select 24, 'rpc bc_theo_thang(null, 2026): rows (want 12)', c::text, c = 12 from (select count(*) c from public.bc_theo_thang(null, 2026)) t

  -- Constraints (CHECK, UNIQUE) and indexes on the data tables
  union all
  select 30, 'constraint ' || c.conrelid::regclass || '.' || c.conname,
         pg_get_constraintdef(c.oid) || case when c.convalidated then '' else ' NOT VALID' end, null
  from pg_constraint c
  where c.conrelid in ('public.lenh_sx'::regclass, 'public.ban_giao'::regclass, 'public.xuat_kho'::regclass, 'public.audit_log'::regclass)
    and c.contype in ('c', 'u')
  union all
  select 31, 'index ' || i.indexrelid::regclass, pg_get_indexdef(i.indexrelid), null
  from pg_index i where i.indrelid in ('public.ban_giao'::regclass, 'public.audit_log'::regclass)
  union all
  select 32, 'ban_giao (loai, ma_stt) is unique', u::text, u
  from (select exists (select 1 from pg_index i where i.indrelid = 'public.ban_giao'::regclass and i.indisunique
                         and pg_get_indexdef(i.indexrelid) like '% USING btree (loai, ma_stt)') u) t
  union all
  select 33, 'v_xuat_kho has client_id', h::text, h
  from (select exists (select 1 from pg_attribute where attrelid = 'public.v_xuat_kho'::regclass
                         and attname = 'client_id' and not attisdropped) h) t
  union all
  select 34, 'version int not null default 0 on ' || o, h::text, h
  from unnest(array['public.lenh_sx', 'public.ban_giao', 'public.xuat_kho', 'public.v_ban_giao', 'public.v_xuat_kho']) o,
       lateral (select exists (select 1 from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
                               where a.attrelid = o::regclass and a.attname = 'version' and not a.attisdropped
                                 and a.atttypid = 'int4'::regtype
                                 and (o like 'public.v\_%' or (a.attnotnull and pg_get_expr(d.adbin, d.adrelid) = '0'))) h) t
  union all
  select 35, 'xuat_kho rows storing a Số PXK placeholder (want 0)', n::text, n = 0
  from (select count(*) n from public.xuat_kho where so_pxk like '#%') t
  union all
  select 36, 'table so_pxk_dem exists', (to_regclass('public.so_pxk_dem') is not null)::text, to_regclass('public.so_pxk_dem') is not null

  -- RLS policies in public
  union all
  select 40, 'policy ' || p.tablename || ' "' || p.policyname || '"',
         p.cmd || ' to ' || array_to_string(p.roles, ',') || ' using ' || coalesce(p.qual, '-') || ' check ' || coalesce(p.with_check, '-'),
         null
  from pg_policies p where p.schemaname = 'public' or (p.schemaname = 'realtime' and p.tablename = 'messages')
  union all
  select 42, 'realtime.messages policies "kho receive" + "kho send" (want 2)', n::text, n = 2
  from (select count(*) n from pg_policies where schemaname = 'realtime' and tablename = 'messages'
          and policyname in ('kho receive', 'kho send') and roles = '{authenticated}') t
  union all
  select 41, 'RLS on ' || c.oid::regclass, c.relrowsecurity::text, c.relrowsecurity
  from pg_class c
  where c.oid in ('public.lenh_sx'::regclass, 'public.ban_giao'::regclass, 'public.xuat_kho'::regclass, 'public.audit_log'::regclass,
                  to_regclass('public.so_pxk_dem'))

  -- Triggers on the 3 tables: audit (006), version (007), realtime (008), Số PXK (009). ok = enabled
  union all
  select 50, 'trigger ' || t.tgrelid::regclass || '.' || t.tgname, pg_get_triggerdef(t.oid), t.tgenabled <> 'D'
  from pg_trigger t
  where not t.tgisinternal
    and t.tgrelid in ('public.lenh_sx'::regclass, 'public.ban_giao'::regclass, 'public.xuat_kho'::regclass)
  union all
  select 51, 'audit_row trigger count (want 3)', n::text, n = 3
  from (select count(*) n from pg_trigger where tgfoid = 'private.audit_row()'::regprocedure) t
  union all
  select 52, 'bump_version: BEFORE INSERT OR UPDATE row triggers (want 3)', n::text, n = 3
  from (select count(*) n from pg_trigger where tgfoid = to_regprocedure('private.bump_version()')
          and tgtype & 1 = 1 and tgtype & 2 = 2 and tgtype & 28 = 20) t
  union all
  select 53, 'kho_broadcast: AFTER statement triggers with transition tables (want 9)', n::text, n = 9
  from (select count(*) n from pg_trigger where tgfoid = to_regprocedure('private.kho_broadcast()')
          and tgtype & 1 = 0 and tgtype & 2 = 0 and (tgoldtable is not null or tgnewtable is not null)) t
  union all
  select 54, 'cap_so_pxk: BEFORE INSERT row trigger on xuat_kho (want 1)', n::text, n = 1
  from (select count(*) n from pg_trigger where tgfoid = to_regprocedure('private.cap_so_pxk()')
          and tgrelid = 'public.xuat_kho'::regclass and tgtype & 1 = 1 and tgtype & 2 = 2 and tgtype & 28 = 4) t

  -- Grants (ok = as intended)
  union all
  select 60, g.r || ': ' || g.p || ' on ' || g.o, g.has::text, g.has = g.want
  from (
    select r, o, p, want, has_table_privilege(r::name, o, p) as has from (
      select 'authenticated' as r, o, p, true as want
      from unnest(array['public.lenh_sx', 'public.ban_giao', 'public.xuat_kho']) o, unnest(array['select', 'insert', 'update', 'delete']) p
      union all select 'authenticated', o, 'select', true from unnest(array['public.v_ban_giao', 'public.v_xuat_kho', 'public.audit_log']) o
      union all select 'authenticated', 'public.audit_log', p, false from unnest(array['insert', 'update', 'delete']) p
      union all select 'anon', o, 'select', false
      from unnest(array['public.lenh_sx', 'public.ban_giao', 'public.xuat_kho', 'public.v_ban_giao', 'public.v_xuat_kho', 'public.audit_log',
                        'public.so_pxk_dem']) o
      union all select 'authenticated', 'public.so_pxk_dem', 'select', true
      union all select 'authenticated', 'public.so_pxk_dem', p, false from unnest(array['insert', 'update', 'delete']) p
      union all select 'service_role', 'public.v_ban_giao', 'select', true
    ) w
    where to_regclass(o) is not null -- so_pxk_dem before 009 (36 shows it missing)
  ) g
  union all
  select 61, r || ': execute ' || f, h::text, h = (r = 'authenticated' and f not like 'private.%')
  from (
    select r, f, has_function_privilege(r::name, f, 'execute') as h
    from unnest(array['authenticated', 'anon']) r,
         unnest(array['public.phieu_xuat_kho(text,text)', 'public.bc_tinh_hinh(text,text,text,boolean,text)',
                       'public.bc_xuat_theo_ngay(text,date,date,text)', 'public.bc_phieu(text,date,date,text)',
                       'public.bc_theo_thang(text,integer)', 'private.audit_row()', 'private.bump_version()',
                       'private.kho_broadcast()', 'private.cap_so_pxk()']) f
    where to_regprocedure(f) is not null -- 007-009 functions before those migrations (52-54 show them missing)
  ) w
  union all
  select 62, r || ': usage on schema private', h::text, not h
  from (select r, has_schema_privilege(r::name, 'private', 'usage') as h from unnest(array['anon']) r) w -- authenticated has usage after 010 (policies call private.my_role()); its functions stay locked, see 010 checks
) s
order by n, kiem_tra;

-- ===== 010 (user management, roles, activity log): run this block ON ITS OWN =====
-- The editor shows only the result of the last statement, so run this second query separately from the one above.
-- Read-only, same format (kiem_tra, ket_qua, ok). Needs 010 applied (before that it stops with an error: that is the answer).
set transaction read only;

select kiem_tra, ket_qua, ok from (
  select 100 as n, 'app_users: rows (all roles / active)' as kiem_tra,
         (select count(*) from public.app_users)::text as ket_qua, null::boolean as ok
  union all select 101, 'seed root thaibao06061997@gmail.com is active root', e::text, e
    from (select exists (select 1 from public.app_users where email = 'thaibao06061997@gmail.com' and role = 'root' and active) e) t
  union all select 102, 'seed admin workingxuathang@gmail.com is active', e::text, e
    from (select exists (select 1 from public.app_users where email = 'workingxuathang@gmail.com' and role in ('admin', 'root') and active) e) t
  union all select 103, 'active roots (want >= 1)', c::text, c >= 1 from (select count(*) c from public.app_users where role = 'root' and active) t
  union all select 104, 'Auth accounts signed in during the last 90 days but not in app_users (want none)', coalesce(l, 'none'), l is null
    from (select string_agg(distinct lower(u.email), ', ') l from auth.users u
          where u.email is not null and not coalesce(u.is_anonymous, false) and u.last_sign_in_at > now() - interval '90 days'
            and not exists (select 1 from public.app_users m where m.email = lower(u.email))) t
  union all select 105, 'seed accounts confirmed and not banned in Auth (want 2)', c::text, c = 2
    from (select count(*) c from auth.users u
          where lower(u.email) in ('thaibao06061997@gmail.com', 'workingxuathang@gmail.com') and u.email_confirmed_at is not null
            and (u.banned_until is null or u.banned_until <= now())) t

  -- Policies and RLS
  union all select 110, 'policies "kho select/insert/update/delete" on the 3 data tables (want 12, none called "authenticated all")',
         n::text, n = 12 and not x
    from (select (select count(*) from pg_policies where schemaname = 'public' and policyname like 'kho %'
                    and tablename in ('lenh_sx', 'ban_giao', 'xuat_kho')) n,
                 exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'authenticated all'
                           and tablename in ('lenh_sx', 'ban_giao', 'xuat_kho')) x) t
  union all select 111, 'RLS on ' || c.oid::regclass, c.relrowsecurity::text, c.relrowsecurity
    from pg_class c where c.oid in ('public.app_users'::regclass, 'public.nhat_ky'::regclass)
  union all select 112, 'audit_log read policy is root / admin only', p.qual, p.qual like '%my_role%'
    from pg_policies p where p.schemaname = 'public' and p.tablename = 'audit_log' and p.cmd = 'SELECT'

  -- Audit
  union all select 120, 'audit_log.nguon exists', h::text, h
    from (select exists (select 1 from pg_attribute where attrelid = 'public.audit_log'::regclass and attname = 'nguon' and not attisdropped) h) t
  union all select 121, 'audit_ins AFTER INSERT row triggers (want 3)', n::text, n = 3
    from (select count(*) n from pg_trigger where tgfoid = 'private.audit_ins()'::regprocedure and tgtype & 1 = 1 and tgtype & 2 = 0 and tgtype & 4 = 4) t
  union all select 122, 'audit_row triggers still 3 after the 010 replace', n::text, n = 3
    from (select count(*) n from pg_trigger where tgfoid = 'private.audit_row()'::regprocedure) t
  union all select 123, 'v_nhat_ky is security_invoker', coalesce(array_to_string(reloptions, ','), '-'), coalesce('security_invoker=on' = any (reloptions), false)
    from pg_class where oid = 'public.v_nhat_ky'::regclass
  union all select 124, 'v_nhat_ky: rows (data log + operations log)', (select count(*) from public.v_nhat_ky)::text, null
  union all select 125, 'nhat_ky: rows', (select count(*) from public.nhat_ky)::text, null

  -- Grants (ok = as intended)
  union all
  select 130, r || ': execute ' || f, h::text, h = want
  from (
    select r, f, has_function_privilege(r::name, f, 'execute') as h,
           (r = 'authenticated' and f <> 'public.nguoi_dung_auth_id(text)') or (r = 'service_role' and f = 'public.nguoi_dung_auth_id(text)') as want
    from unnest(array['authenticated', 'anon', 'service_role']) r,
         unnest(array['public.vai_tro_cua_toi()', 'public.nguoi_dung_ds()', 'public.nguoi_dung_them(text,text,text)',
                       'public.nguoi_dung_doi(text,text,text,boolean)', 'public.nguoi_dung_dat_lai_mk(text)',
                       'public.ghi_nhat_ky(text,text,jsonb)', 'public.nhat_ky_don(integer)', 'public.nguoi_dung_auth_id(text)']) f
    where r <> 'service_role' or f = 'public.nguoi_dung_auth_id(text)'
  ) w
  union all
  select 131, r || ': ' || p || ' on ' || o, h::text, h = want
  from (
    select r, o, p, want, has_table_privilege(r::name, o, p) as h from (
      select 'authenticated' as r, o, 'select' as p, true as want from unnest(array['public.app_users', 'public.nhat_ky', 'public.v_nhat_ky']) o
      union all select 'authenticated', o, p, false from unnest(array['public.app_users', 'public.nhat_ky']) o, unnest(array['insert', 'update', 'delete']) p
      union all select 'anon', o, 'select', false from unnest(array['public.app_users', 'public.nhat_ky', 'public.v_nhat_ky']) o
    ) z
  ) w
  union all
  select 140, r || ': execute ' || f, h::text, h = (r = 'authenticated' and f in ('private.my_email()', 'private.my_role()', 'private.json_khac(jsonb,jsonb)',
                                                    'private.mo_ta_du_lieu(text,text,jsonb,jsonb)', 'private.mo_ta_thao_tac(text,text,jsonb)'))
  from (
    select r, f, has_function_privilege(r::name, f, 'execute') as h
    from unnest(array['authenticated', 'anon']) r,
         unnest(array['private.my_email()', 'private.my_role()', 'private.nd_ghi(text,text,jsonb)', 'private.audit_nguon()', 'private.audit_ins()',
                       'private.audit_row()', 'private.json_khac(jsonb,jsonb)', 'private.mo_ta_du_lieu(text,text,jsonb,jsonb)',
                       'private.mo_ta_thao_tac(text,text,jsonb)', 'private.sach(text,integer)']) f
  ) w
  union all select 143, 'anon: usage on schema private', h::text, not h from (select has_schema_privilege('anon', 'private', 'usage') h) t
) s
order by n, kiem_tra;
