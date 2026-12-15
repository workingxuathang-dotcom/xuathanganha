-- 012: Số PXK with a per-month FLOOR. Needs 009, 010 and 011 (already applied). UNEXECUTED when written: review, then run.
-- Problem with 011: imported legacy months have many holes (e.g. 26/12: max 149 but 19 hole ranges), so the next new
-- phiếu would take the lowest legacy hole (AH26/12-002) instead of 150.
-- Rule now: a new phiếu number must be GREATER than the month's floor (public.so_pxk_san.san); among the numbers above
-- the floor the smallest unused one is taken (holes that appear later, by deleting a phiếu, are still filled).
--   floor of a month = the highest AHyy/mm number that existed when 012 was first applied;
--   a month with no floor row (a new month) has floor 0: it fills from 1 and its holes are filled, because only the
--   app can create them. The trigger writes a (ky, 0) row the first time it issues in a month, so re-running 012 later
--   can never put a floor under a month the app has already started (the seed insert is "on conflict do nothing").
-- Candidates for the next number: {floor+1} U {used+1 for used > floor}; take the smallest candidate that is unused.
-- The rest of cap_so_pxk is as in 011 (advisory lock, client_id retry lookup, placeholder-head reuse, per-transaction
-- list kho.pxk.u<YY>_<MM> of numbers issued so far).
-- phieu_nhay_so (signature, rights and role check as 011) now reports only holes ABOVE the floor. Legacy holes below
-- the floor are deliberately NOT reported as gaps (they are permanent, nobody fills them).
-- A floor is never changed by this file: re-running does not lower or raise an existing floor. To change one on purpose:
--   update public.so_pxk_san set san = <n> where ky = 'YY/MM';   (postgres role)
-- CAUTION re-running: a month that has numbers but no floor row (only hand-typed/imported, never issued by the app) gets
-- floor = its max, so its holes become permanent. Run the FIRST apply when nobody is saving a phiếu.
-- Safe to re-run. One transaction. Run in the Supabase SQL editor (role postgres), then 012_verify.sql, then
--   select * from public.so_pxk_san order by ky;
begin;
set local lock_timeout = '5s';
select pg_advisory_xact_lock(hashtextextended('kho.pxk', 0)); -- no phiếu may be issued while the floors are seeded

create table if not exists public.so_pxk_san (
  ky  text primary key,   -- 'YY/MM', month in Asia/Ho_Chi_Minh
  san int  not null check (san >= 0)  -- floor: new numbers of that month are > san
);
alter table public.so_pxk_san enable row level security;
drop policy if exists "authenticated read" on public.so_pxk_san;
create policy "authenticated read" on public.so_pxk_san for select to authenticated
  using ((select coalesce((auth.jwt()->>'is_anonymous')::boolean, false)) = false);
revoke all on public.so_pxk_san from anon, authenticated, public;
grant select on public.so_pxk_san to authenticated;

-- Seed: floor = highest number per month present now. Existing rows are never touched.
insert into public.so_pxk_san (ky, san)
select p.m[1], max(p.m[2]::int)
from (select regexp_match(x.so_pxk, '^AH(\d{2}/\d{2})-(\d{1,9})$') as m from public.xuat_kho x) p
where p.m is not null and p.m[2]::int >= 1
group by p.m[1]
on conflict (ky) do nothing;

create or replace function private.cap_so_pxk()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_key  text := 'kho.pxk.h' || md5(new.so_pxk);
  v_so   text;
  v_ky   text;
  v_ukey text;
  v_u    text;
  v_f    int;
  v_n    int;
begin
  perform pg_advisory_xact_lock(hashtextextended('kho.pxk', 0)); -- waits for an in-flight duplicate / other issuer
  -- a retried upsert of a stored line keeps its number
  select x.so_pxk into v_so from public.xuat_kho x where x.client_id = new.client_id;
  -- another line of the same phiếu already got one in this transaction
  if v_so is null then
    v_so := nullif(current_setting(v_key, true), '');
  end if;
  if v_so is null then
    v_ky   := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM');
    v_ukey := 'kho.pxk.u' || replace(v_ky, '/', '_');           -- numbers issued so far in this transaction
    v_u    := coalesce(current_setting(v_ukey, true), '');
    -- first issue in a month without a floor row: floor 0, remembered so a later re-run of 012 cannot add a floor
    insert into public.so_pxk_san (ky, san) values (v_ky, 0) on conflict (ky) do nothing;
    select s.san into v_f from public.so_pxk_san s where s.ky = v_ky;
    -- smallest unused number above the floor: candidates are floor+1 and (every used number above the floor + 1)
    with used as (
      select (regexp_match(x.so_pxk, '^AH\d{2}/\d{2}-(\d{1,9})$'))[1]::int as s
      from public.xuat_kho x
      where x.so_pxk like ('AH' || v_ky || '-%')
      union
      select t::int from unnest(string_to_array(nullif(v_u, ''), ',')) as t
    ), u as (select s from used where s >= 1)
    select min(c.n) into v_n
    from (select v_f + 1 as n union select s + 1 from u where s > v_f) c
    where c.n > v_f and not exists (select 1 from u where u.s = c.n);
    v_so := 'AH' || v_ky || '-' || lpad(v_n::text, greatest(3, length(v_n::text)), '0');
    perform set_config(v_ukey, case when v_u = '' then v_n::text else v_u || ',' || v_n end, true);
  end if;
  perform set_config(v_key, v_so, true); -- transaction-local; rolled back with a failed savepoint
  new.so_pxk := v_so;
  return new;
end;
$$;
revoke execute on function private.cap_so_pxk() from public, anon, authenticated;
-- the trigger cap_so_pxk (009) already points at this function name: nothing else to change.

-- Gap RANGES per month, only above the month's floor (p_ky 'YY/MM', null = all months). Legacy holes below the floor
-- are not reported. A month with no floor row counts from 0. security invoker (RLS applies, so_pxk_san is readable
-- by authenticated) + private.my_role() check; authenticated only.
create or replace function public.phieu_nhay_so(p_ky text default null)
returns table (ky text, tu_so int, den_so int, so_thieu int, mo_ta text)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if private.my_role() is null then
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;
  return query
  with p as (
    select regexp_match(x.so_pxk, '^AH(\d{2}/\d{2})-(\d{1,9})$') as m from public.xuat_kho x
  ), n as (
    select distinct p.m[1] as k, p.m[2]::int as s
    from p
    where p.m is not null and p.m[2]::int >= 1 and (p_ky is null or p.m[1] = p_ky)
  ), f as (
    select n.k, n.s, coalesce(sf.san, 0) as fl
    from n left join public.so_pxk_san sf on sf.ky = n.k
  ), a as (
    select f.k, f.s, f.fl from f where f.s > f.fl            -- numbers above the floor only
  ), g as (
    select a.k, a.s, coalesce(lag(a.s) over (partition by a.k order by a.s), a.fl) as truoc from a
  )
  select g.k, g.truoc + 1, g.s - 1, g.s - g.truoc - 1,
         'AH' || g.k || '-' || lpad((g.truoc + 1)::text, greatest(3, length((g.truoc + 1)::text)), '0')
         || case when g.s - g.truoc - 1 > 1
                 then ' .. AH' || g.k || '-' || lpad((g.s - 1)::text, greatest(3, length((g.s - 1)::text)), '0') else '' end
  from g
  where g.s - g.truoc > 1
  order by g.k, g.truoc;
end;
$$;
revoke execute on function public.phieu_nhay_so(text) from public, anon;
grant execute on function public.phieu_nhay_so(text) to authenticated;

commit;
