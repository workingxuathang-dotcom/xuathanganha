-- 011: Số PXK without gaps. Needs 009 (trigger private.cap_so_pxk, CHECK) and 010 (private.my_role).
-- 009 issued "last counter + 1" from public.so_pxk_dem, so a number freed by deleting a phiếu (or all lines of the
-- newest one) was never given out again and the series AHyy/mm-NNN got holes. Now a new placeholder phiếu takes
-- the SMALLEST UNUSED number of the current month (Asia/Ho_Chi_Minh, key 'YY/MM'):
--   unused = not in any xuat_kho row of ANY of the 3 sổ (one series per month) AND not already issued earlier in
--   this transaction.
--
-- WHY the in-transaction numbers are tracked by hand (set_config), not read back from xuat_kho:
--   a BEFORE ROW trigger of a multi-row INSERT cannot be trusted to see rows the same statement inserted a moment
--   earlier (their visibility depends on command ids / snapshots). So each number issued is also appended to the
--   transaction-local setting kho.pxk.u<YY>_<MM> ('1,2,5'), and the next pick reads table + list. A transaction
--   local setting is rolled back with a failed savepoint, exactly like the per-placeholder setting 009 used
--   (kho.pxk.h<md5>, kept as is: same placeholder = same number). Consequence: a number is consumed only when
--   the insert commits, and rolled-back inserts leave no hole.
--   so_pxk_dem is NOT used any more (and not dropped: harmless, read-only, can be dropped later). 009_verify checks
--   that depend on the counter no longer apply; 011_verify replaces them.
--
-- Concurrency: unchanged. pg_advisory_xact_lock('kho.pxk') is taken first and held to the end of the transaction,
-- so two people creating phiếu at once are serialised; the second one's queries (new statement = new snapshot in
-- READ COMMITTED, the Supabase default) then see the first one's committed rows. Not valid under REPEATABLE READ /
-- SERIALIZABLE (the app does not use them).
-- Cost: one scan of xuat_kho for the month's numbers per NEW phiếu (not per line), as in 009.
--
-- Rules and edge cases
--   - Only numbers shaped AHyy/mm-<1..9 digits> of the current month count; legacy / other-prefix numbers
--     (e.g. 'PXK-12', '12/2024') and sequence 0 are ignored. Old months with 4 digits (0003) read as integers.
--   - Deleting a phiếu frees its number: the next new phiếu takes it (smallest first). That also means a printed
--     number of a deleted phiếu can be given to a different phiếu later: that is the requested behaviour.
--   - A number typed by hand (real number, trigger not fired) is respected as used. Editing a phiếu's so_pxk to
--     another number frees the old one and occupies the new one; if it was edited to a number far above the rest,
--     the numbers between stay holes and ARE filled first (use phieu_nhay_so to see them).
--   - Existing holes of the current month are filled by the next new phiếu; holes of past months are never
--     touched (only the current month is issued), phieu_nhay_so only reports them.
--   - A placeholder's number is stable inside its transaction (same head = same number); a retry by client_id
--     returns the stored number (looked up before anything is issued).
--
-- phieu_nhay_so(p_ky text default null): read-only, returns the gap RANGES per month (p_ky 'YY/MM', null = all
-- months). security invoker (RLS of xuat_kho applies) + private.my_role() check like the 010 RPCs; authenticated only.
-- Gaps are counted from 1 up to the month's highest number. Cheap (ranges, no generate_series over the max).
--
-- Safe to re-run (create or replace). One transaction. Run in the Supabase SQL editor (role postgres).
-- Then run 011_verify.sql.
begin;
set local lock_timeout = '5s';

create or replace function private.cap_so_pxk()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_key  text := 'kho.pxk.h' || md5(new.so_pxk);
  v_so   text;
  v_ky   text;
  v_ukey text;
  v_u    text;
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
    -- smallest unused: candidates are 1 and (every used number + 1); take the lowest candidate that is not used
    with used as (
      select (regexp_match(x.so_pxk, '^AH\d{2}/\d{2}-(\d{1,9})$'))[1]::int as s
      from public.xuat_kho x
      where x.so_pxk like ('AH' || v_ky || '-%')
      union
      select t::int from unnest(string_to_array(nullif(v_u, ''), ',')) as t
    ), u as (select s from used where s >= 1)
    select min(c.n) into v_n
    from (select 1 as n union select s + 1 from u) c
    where not exists (select 1 from u where u.s = c.n);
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
  ), g as (
    select k, s, coalesce(lag(s) over (partition by k order by s), 0) as truoc from n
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
