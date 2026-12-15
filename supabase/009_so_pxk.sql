-- 009: the database issues Số PXK. Needs 006 (schema private, xuat_kho.client_id) and 007.
-- Format (as in the live data): AH + YY + '/' + MM + '-' + sequence, e.g. AH26/12-150. AH is the only prefix.
-- The sequence is ONE series per month (Asia/Ho_Chi_Minh) shared by all 3 sổ, at least 3 digits, and restarts
-- each month. Old months used 4 digits (0003): existing numbers are read as integers.
--
--   1. Counter table public.so_pxk_dem (ky 'YY/MM', so = last number issued). Users may read it; only the
--      trigger writes it (users get SELECT only, so nobody can move the counter by hand).
--   2. A new phiếu: the app sends so_pxk = '#' || <a uuid for the phiếu> on each of its lines.
--      BEFORE INSERT row trigger private.cap_so_pxk() (only for so_pxk like '#%') swaps it for a real number:
--        - one number per placeholder per transaction: the first line takes the next number and remembers it in
--          the transaction-local setting kho.pxk.h<md5(placeholder)>; the other lines (same statement or later
--          statements of the same transaction) reuse it. ('h': a setting name part may not start with a digit.)
--        - a retried save (upsert onConflict client_id) of a line that is already stored keeps that line's
--          number, so a retry never renumbers a phiếu or burns a number.
--        - next number = greatest(counter + 1, max existing sequence of the month in ANY sổ + 1), so it never
--          reuses a number, also when the month has no counter row yet or someone typed a number by hand.
--        - padded to at least 3 digits, never cut (1000 stays 1000; lpad(.., 3) would cut it to 100).
--   3. CHECK so_pxk not like '#%' (NOT VALID, like 006): a placeholder can never be stored, e.g. by an UPDATE.
--
-- CLIENT CONTRACT: a '#...' placeholder is valid only inside the ONE save transaction (API request) that sends
-- it. Lines added to the same phiếu later must carry the real number the first save returned; a placeholder
-- reused in a later request would open a NEW phiếu (a retry of already stored lines is recognised by client_id).
--
-- No gaps from failures: the counter row is updated in the same transaction as the insert. If the insert (or
-- anything else in the transaction, or a savepoint around it) fails, the counter and the remembered number
-- roll back with it. A number is consumed only when the insert commits.
-- No gaps from double submits: the trigger first takes a transaction advisory lock (one for all of Số PXK), so
-- a duplicate request that arrives while the first is still running waits for it; its client_id lookup (a new
-- statement, so a new snapshot) then sees the committed line and reuses its number, and ON CONFLICT
-- (client_id) DO NOTHING / DO UPDATE stores nothing new. Issuing was already serialised by the counter row,
-- so the lock costs nothing extra.
-- Gaps can still appear when a whole phiếu is deleted later (its number is not given out again).
-- Concurrency: the advisory lock and the month's counter row lock (insert ... on conflict (ky) do update)
-- serialise two people creating a phiếu at the same moment: the second waits until the first commits (or
-- rolls back), then takes the next number. The locks are held to the end of the saving transaction (one API
-- request: short). Inserts of lines with a real number take no lock (the trigger does not fire for them).
-- 009_verify cannot prove this (it needs two sessions). To see it by hand: in two SQL editor tabs run
-- "begin; insert ... so_pxk '#a' ...;" in tab 1, the same with '#b' in tab 2 (it waits), commit tab 1, then
-- tab 2 finishes with the next number.
--
-- Old app copies that still type Số PXK themselves keep working (real numbers pass through untouched).
-- Cost: one scan of xuat_kho (~52k rows, a few ms) per new phiếu, not per line.
-- LOCKS: CREATE TRIGGER / ADD CONSTRAINT briefly lock xuat_kho. lock_timeout makes it fail fast: just re-run.
-- How to verify: run 009_verify.sql (proves the behaviour, rolls back), then smoke.sql (read-only).
-- Safe to re-run. Run in the Supabase SQL editor (role postgres).
begin;
set local lock_timeout = '5s';

-- 1. Counter
create table if not exists public.so_pxk_dem (
  ky text primary key,    -- 'YY/MM', month in Asia/Ho_Chi_Minh
  so int  not null        -- last sequence issued for that month
);
alter table public.so_pxk_dem enable row level security;
drop policy if exists "authenticated read" on public.so_pxk_dem;
create policy "authenticated read" on public.so_pxk_dem for select to authenticated
  using ((select coalesce((auth.jwt()->>'is_anonymous')::boolean, false)) = false);
revoke all on public.so_pxk_dem from anon, authenticated, public;
grant select on public.so_pxk_dem to authenticated;

-- 2. Trigger. Security definer: users cannot write so_pxk_dem, and the max must see every sổ.
create or replace function private.cap_so_pxk()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_key text := 'kho.pxk.h' || md5(new.so_pxk);
  v_so  text;
  v_ky  text;
  v_n   int;
begin
  perform pg_advisory_xact_lock(hashtextextended('kho.pxk', 0)); -- see header: waits for an in-flight duplicate
  -- a retried upsert of a stored line keeps its number
  select x.so_pxk into v_so from public.xuat_kho x where x.client_id = new.client_id;
  -- another line of the same phiếu already got one in this transaction
  if v_so is null then
    v_so := nullif(current_setting(v_key, true), '');
  end if;
  if v_so is null then
    v_ky := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM');
    insert into public.so_pxk_dem as d (ky, so)
    select v_ky, coalesce(max((regexp_match(x.so_pxk, '^AH\d{2}/\d{2}-(\d{1,9})$'))[1]::int), 0) + 1
    from public.xuat_kho x
    where x.so_pxk like ('AH' || v_ky || '-%')
    on conflict (ky) do update set so = greatest(d.so + 1, excluded.so)
    returning d.so into v_n;
    v_so := 'AH' || v_ky || '-' || lpad(v_n::text, greatest(3, length(v_n::text)), '0');
  end if;
  perform set_config(v_key, v_so, true); -- transaction-local; rolled back with a failed savepoint
  new.so_pxk := v_so;
  return new;
end;
$$;
revoke execute on function private.cap_so_pxk() from public, anon, authenticated;

create or replace trigger cap_so_pxk before insert on public.xuat_kho
  for each row when (new.so_pxk like '#%') execute function private.cap_so_pxk();

-- 3. A placeholder is never stored. NOT VALID: old rows are not scanned (there are none with '#').
do $$
begin
  if not exists (select 1 from pg_catalog.pg_constraint
                 where conrelid = 'public.xuat_kho'::regclass and conname = 'xuat_kho_so_pxk_khong_tam') then
    alter table public.xuat_kho add constraint xuat_kho_so_pxk_khong_tam check (so_pxk not like '#%') not valid;
  end if;
end $$;

commit;
