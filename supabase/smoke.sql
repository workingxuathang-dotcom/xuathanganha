-- smoke: read-only health check. Run in the Supabase SQL editor after every migration (from 006 on).
-- One result table: kiem_tra (check), ket_qua (result), ok (false = problem, empty = information only).
-- An error instead of a table also means a problem (a view or RPC is broken).
-- Changes nothing: a single SELECT over views, STABLE functions (which cannot write) and the catalog;
-- "set transaction read only" turns any write into an error as well.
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

  -- RLS policies in public
  union all
  select 40, 'policy ' || p.tablename || ' "' || p.policyname || '"',
         p.cmd || ' to ' || array_to_string(p.roles, ',') || ' using ' || coalesce(p.qual, '-') || ' check ' || coalesce(p.with_check, '-'),
         null
  from pg_policies p where p.schemaname = 'public'
  union all
  select 41, 'RLS on ' || c.oid::regclass, c.relrowsecurity::text, c.relrowsecurity
  from pg_class c
  where c.oid in ('public.lenh_sx'::regclass, 'public.ban_giao'::regclass, 'public.xuat_kho'::regclass, 'public.audit_log'::regclass)

  -- Audit triggers (ok = enabled)
  union all
  select 50, 'trigger ' || t.tgrelid::regclass || '.' || t.tgname, pg_get_triggerdef(t.oid), t.tgenabled <> 'D'
  from pg_trigger t
  where not t.tgisinternal
    and t.tgrelid in ('public.lenh_sx'::regclass, 'public.ban_giao'::regclass, 'public.xuat_kho'::regclass)
  union all
  select 51, 'audit_row trigger count (want 3)', n::text, n = 3
  from (select count(*) n from pg_trigger where tgfoid = 'private.audit_row()'::regprocedure) t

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
      from unnest(array['public.lenh_sx', 'public.ban_giao', 'public.xuat_kho', 'public.v_ban_giao', 'public.v_xuat_kho', 'public.audit_log']) o
    ) w
  ) g
  union all
  select 61, r || ': execute ' || f, h::text, h = (r = 'authenticated' and f not like 'private.%')
  from (
    select r, f, has_function_privilege(r::name, f, 'execute') as h
    from unnest(array['authenticated', 'anon']) r,
         unnest(array['public.phieu_xuat_kho(text,text)', 'public.bc_tinh_hinh(text,text,text,boolean,text)',
                       'public.bc_xuat_theo_ngay(text,date,date,text)', 'public.bc_phieu(text,date,date,text)',
                       'public.bc_theo_thang(text,integer)', 'private.audit_row()']) f
  ) w
  union all
  select 62, r || ': usage on schema private', h::text, not h
  from (select r, has_schema_privilege(r::name, 'private', 'usage') as h from unnest(array['authenticated', 'anon']) r) w
) s
order by n, kiem_tra;
