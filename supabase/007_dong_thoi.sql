-- 007: optimistic concurrency (several people editing at once). Needs 006.
--   1. New column version int not null default 0 on lenh_sx, ban_giao and xuat_kho.
--      A constant default is stored in the catalog: NO table rewrite, only a brief ACCESS EXCLUSIVE lock.
--   2. BEFORE INSERT OR UPDATE row trigger private.bump_version() on the 3 tables:
--      INSERT: version := 0, whatever the client sent (a version near the int maximum would make the next
--      update fail with 22003 "integer out of range").
--      UPDATE: version := old.version, + 1 only if some OTHER column changed. So
--        - a client can never set version itself (update ... set version = 999 is ignored);
--        - a no-op update keeps version, so the row is still "not distinct" and audit_row (006) still skips it.
--      Order: BEFORE row triggers run before the row is written, AFTER row triggers (audit_row) run after,
--      so the audit_log "new" already holds the bumped version. Inserts are not audited (as in 006).
--      On xuat_kho INSERT, 009 adds BEFORE trigger cap_so_pxk; same-timing triggers run in name order
--      (bump_version first). They touch different columns, so the order does not matter.
--      ON UPDATE CASCADE (lenh_sx.ma_stt renamed) updates ban_giao / xuat_kho rows: their version bumps too.
--   3. v_ban_giao and v_xuat_kho are recreated so their b.* / x.* include version (same text as schema.sql).
--
-- How the app uses it: read version with the row, then save with
--   update ... set ... where id = :id and version = :version   (supabase-js: .eq('id', id).eq('version', v).select())
-- 0 rows back = someone else saved (or deleted) the row first: reload it and tell the user.
-- Inserts: version is always 0.
--
-- LOCKS: each ALTER TABLE takes ACCESS EXCLUSIVE for a moment, the views are dropped and recreated.
-- lock_timeout makes it fail fast (and roll back everything) instead of queueing behind a busy user: just re-run.
-- How to verify: run 007_verify.sql (proves the behaviour, rolls back), then smoke.sql (read-only).
-- Safe to re-run. Run in the Supabase SQL editor (role postgres).
begin;
set local lock_timeout = '5s';

-- 1. version columns
alter table public.lenh_sx  add column if not exists version int not null default 0;
alter table public.ban_giao add column if not exists version int not null default 0;
alter table public.xuat_kho add column if not exists version int not null default 0;

-- 2. bump trigger. Not security definer: it only changes NEW. Kept in schema private (not exposed by the API).
create or replace function private.bump_version()
returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.version := 0;                -- a client-supplied version is ignored
    return new;
  end if;
  new.version := old.version;        -- a client-supplied version is ignored
  if new is distinct from old then   -- version is equal on both sides now, so this compares the other columns
    new.version := old.version + 1;
  end if;
  return new;
end;
$$;
revoke execute on function private.bump_version() from public, anon, authenticated;

create or replace trigger bump_version before insert or update on public.lenh_sx  for each row execute function private.bump_version();
create or replace trigger bump_version before insert or update on public.ban_giao for each row execute function private.bump_version();
create or replace trigger bump_version before insert or update on public.xuat_kho for each row execute function private.bump_version();

-- 3. Views: b.* / x.* were expanded when the views were made; create or replace cannot add a column in the
--    middle, so drop and create. The SQL functions reading them need no change (their bodies are not tracked).
drop view if exists public.v_ban_giao;
create view public.v_ban_giao with (security_invoker = on) as
select b.*, l.so_lenh_sx, l.so_lan_ban_hanh, l.ma_ct, l.ten_ct, l.hang_muc, l.don_vi_gia_cong,
       l.chung_loai, l.ten_mat_hang, l.quy_cach, l.chieu_dai, l.dvt, l.so_luong, l.trong_luong_rieng,
       coalesce(l.so_luong,0) * coalesce(l.trong_luong_rieng,0) as tong_khoi_luong
from public.ban_giao b left join public.lenh_sx l using (loai, ma_stt);

drop view if exists public.v_xuat_kho;
create view public.v_xuat_kho with (security_invoker = on) as
select x.*, l.ma_ct, l.ten_ct, l.hang_muc, l.chung_loai, l.ten_mat_hang, l.quy_cach, l.chieu_dai,
       l.dvt, l.so_luong, l.trong_luong_rieng,
       coalesce(l.so_luong,0) * coalesce(l.trong_luong_rieng,0) as tong_khoi_luong
from public.xuat_kho x left join public.lenh_sx l using (loai, ma_stt);

revoke all on public.v_ban_giao, public.v_xuat_kho from anon, public;
grant select on public.v_ban_giao, public.v_xuat_kho to authenticated, service_role;

commit;
