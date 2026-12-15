-- SUPERSEDED by 012_verify.sql: after 012 the smallest-unused rule has a floor, so run 012_verify.sql instead of this file.
-- 011_verify: proves what 011_so_pxk_lap_day.sql does, then ROLLS BACK (no row, user, number or setting is kept;
-- only a few id numbers are used up, because sequences do not roll back). Run in the Supabase SQL editor after 011.
-- It runs as a TEMPORARY admin user (auth.users + app_users rows, rolled back) with role authenticated, as the app does.
-- Oracle: pg_temp.sm_011() finds the smallest unused number of the month with a loop and a regex, a different
-- method from the trigger, so the checks hold whatever holes the real data has today.
-- NOT provable here: two people saving at the same moment (needs two sessions). By hand, in two SQL editor tabs:
-- tab 1 "begin; insert into public.xuat_kho (loai, ma_stt, so_pxk) values ('<loai>', '<ma_stt>', '#a');" (no commit),
-- tab 2 the same with '#b' (it WAITS on the advisory lock), then "commit;" in tab 1: tab 2 finishes with the next
-- number, different from tab 1's. Delete those test rows afterwards. (The check 4 below is the one-session version.)
-- Result: "Success. No rows returned" = every check passed. Any failed check stops the script with "FAIL".
begin;
select set_config('request.jwt.claims', '', true);
create function pg_temp.sm_011(p_ky text, p_ex int[]) returns int language plpgsql as $f$
declare n int := 1;
begin
  loop
    if not (n = any(p_ex)) and not exists (select 1 from public.xuat_kho x where x.so_pxk ~ ('^AH' || p_ky || '-0*' || n || '$')) then
      return n;
    end if;
    n := n + 1;
  end loop;
end $f$;
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, banned_until) values
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000011a1', 'authenticated', 'authenticated', 'verify-011@example.invalid', now(), null);
insert into public.app_users (email, ten, role, active, created_by) values
  ('verify-011@example.invalid', 'Verify 011', 'admin', true, 'verify-011');
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000011a1","email":"verify-011@example.invalid","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;

-- 1. Fills the LOWEST hole: a hand-typed number 2 above the month's max leaves a hole below it; the new phiếu goes there.
do $$
declare
  v_ky text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM');
  a record; m int; e int; n text; q int;
begin
  select loai, min(ma_stt) as ma_stt into a from public.lenh_sx
  where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' group by loai order by loai limit 1;
  if a.loai is null then raise exception 'FAIL 0: need lenh_sx rows'; end if;
  select coalesce(max((regexp_match(so_pxk, '^AH\d{2}/\d{2}-(\d{1,9})$'))[1]::int), 0) into m
  from public.xuat_kho where so_pxk like ('AH' || v_ky || '-%');
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, 'AH' || v_ky || '-' || lpad((m + 2)::text, greatest(3, length((m + 2)::text)), '0'), '011_verify');
  e := pg_temp.sm_011(v_ky, '{}');
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, '#' || gen_random_uuid(), '011_verify') returning so_pxk into n;
  q := (regexp_match(n, '-(\d+)$'))[1]::int;
  if q is distinct from e or q >= m + 2 then raise exception 'FAIL 1: got %, want sequence % (below the hand-typed %)', n, e, m + 2; end if;
  if n is distinct from 'AH' || v_ky || '-' || lpad(e::text, greatest(3, length(e::text)), '0') then raise exception 'FAIL 1: bad format %', n; end if;
  raise notice 'PASS 1: hole filled: hand-typed AH%-% above, new phiếu got % (lowest unused)', v_ky, m + 2, n;
end $$;

-- 2. One batch (a multi-row INSERT): different placeholders get consecutive lowest numbers, same head = same number.
do $$
declare
  v_ky text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM');
  a record; b record; pa text := '#' || gen_random_uuid(); pb text := '#' || gen_random_uuid(); pc text := '#' || gen_random_uuid();
  e1 int; e2 int; e3 int;
  sa1 int; sb int; sa2 int; sc int;
begin
  select loai, min(ma_stt) as ma_stt into a from public.lenh_sx
  where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' group by loai order by loai limit 1;
  select loai, min(ma_stt) as ma_stt into b from public.lenh_sx
  where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' and loai <> a.loai group by loai order by loai limit 1;
  if b.loai is null then raise exception 'FAIL 0: need lenh_sx rows in 2 sổ'; end if;
  e1 := pg_temp.sm_011(v_ky, '{}');
  e2 := pg_temp.sm_011(v_ky, array[e1]);
  e3 := pg_temp.sm_011(v_ky, array[e1, e2]);
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values
    (a.loai, a.ma_stt, pa, '011_verify a1'), (b.loai, b.ma_stt, pb, '011_verify b'),
    (a.loai, a.ma_stt, pa, '011_verify a2'), (b.loai, b.ma_stt, pc, '011_verify c');
  select (regexp_match(so_pxk, '-(\d+)$'))[1]::int into sa1 from public.xuat_kho where ghi_chu = '011_verify a1';
  select (regexp_match(so_pxk, '-(\d+)$'))[1]::int into sb  from public.xuat_kho where ghi_chu = '011_verify b';
  select (regexp_match(so_pxk, '-(\d+)$'))[1]::int into sa2 from public.xuat_kho where ghi_chu = '011_verify a2';
  select (regexp_match(so_pxk, '-(\d+)$'))[1]::int into sc  from public.xuat_kho where ghi_chu = '011_verify c';
  if sa1 is distinct from e1 or sa2 is distinct from e1 or sb is distinct from e2 or sc is distinct from e3 then
    raise exception 'FAIL 2: batch got a1=% b=% a2=% c=%, want % % % %', sa1, sb, sa2, sc, e1, e2, e1, e3;
  end if;
  raise notice 'PASS 2: batch a,b,a,c -> %, %, %, % (a twice = same number, others the next lowest)', e1, e2, e1, e3;
end $$;

-- 3. A retry by client_id returns the stored number and consumes nothing (do update, and do nothing).
do $$
declare
  v_ky text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM');
  a record; p5 text := '#' || gen_random_uuid(); p6 text := '#' || gen_random_uuid();
  c5 uuid := gen_random_uuid(); c6 uuid := gen_random_uuid();
  n5 text; n6 text; s text; n int; e0 int;
begin
  select loai, min(ma_stt) as ma_stt into a from public.lenh_sx
  where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' group by loai order by loai limit 1;
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu, client_id) values (a.loai, a.ma_stt, p5, '011_verify', c5) returning so_pxk into n5;
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu, client_id) values (a.loai, a.ma_stt, p6, '011_verify', c6) returning so_pxk into n6;
  e0 := pg_temp.sm_011(v_ky, '{}');
  -- a retry is a NEW transaction: forget this transaction's remembered heads and issued numbers
  perform set_config('kho.pxk.h' || md5(p5), '', true);
  perform set_config('kho.pxk.h' || md5(p6), '', true);
  perform set_config('kho.pxk.u' || replace(v_ky, '/', '_'), '', true);
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu, client_id) values (a.loai, a.ma_stt, p5, '011_verify retry', c5)
  on conflict (client_id) do update set so_pxk = excluded.so_pxk, ghi_chu = excluded.ghi_chu returning so_pxk into s;
  if s is distinct from n5 then raise exception 'FAIL 3: do-update retry renumbered % to %', n5, s; end if;
  s := null;
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu, client_id) values (a.loai, a.ma_stt, p6, '011_verify retry', c6)
  on conflict (client_id) do nothing returning so_pxk into s;
  get diagnostics n = row_count;
  if n is distinct from 0 or s is not null then raise exception 'FAIL 3: do-nothing retry returned % row(s)', n; end if;
  if (select x.so_pxk from public.xuat_kho x where x.client_id = c6) is distinct from n6 then raise exception 'FAIL 3: stored line changed'; end if;
  if pg_temp.sm_011(v_ky, '{}') is distinct from e0 then raise exception 'FAIL 3: a retry used up a number'; end if;
  raise notice 'PASS 3: client_id retries kept % and %, nothing consumed', n5, n6;
end $$;

-- 4. Distinct placeholders in separate statements of one transaction (one-session stand-in for "concurrent"):
--    different numbers, and a repeated head still returns its first number. See the header for the 2-tab test.
do $$
declare
  v_ky text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM');
  a record; pa text := '#' || gen_random_uuid(); pb text := '#' || gen_random_uuid();
  ea int; eb int; na text; nb text; na2 text;
begin
  select loai, min(ma_stt) as ma_stt into a from public.lenh_sx
  where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' group by loai order by loai limit 1;
  ea := pg_temp.sm_011(v_ky, '{}');
  eb := pg_temp.sm_011(v_ky, array[ea]);
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, pa, '011_verify') returning so_pxk into na;
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, pb, '011_verify') returning so_pxk into nb;
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, pa, '011_verify') returning so_pxk into na2;
  if (regexp_match(na, '-(\d+)$'))[1]::int is distinct from ea or (regexp_match(nb, '-(\d+)$'))[1]::int is distinct from eb or na2 is distinct from na then
    raise exception 'FAIL 4: got % % %, want sequences % % and a repeated', na, nb, na2, ea, eb;
  end if;
  raise notice 'PASS 4: a=% b=% a again=%', na, nb, na2;
end $$;

-- 5. A rolled-back insert leaves no hole: the next phiếu takes the number the failed one had.
do $$
declare
  v_ky text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM');
  a record; p3 text := '#' || gen_random_uuid(); p4 text := '#' || gen_random_uuid(); e int; n text;
begin
  select loai, min(ma_stt) as ma_stt into a from public.lenh_sx
  where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' group by loai order by loai limit 1;
  e := pg_temp.sm_011(v_ky, '{}');
  begin
    insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, p3, '011_verify');
    raise exception 'undo';
  exception when raise_exception then null;
  end;
  if nullif(current_setting('kho.pxk.h' || md5(p3), true), '') is not null then raise exception 'FAIL 5: rolled-back placeholder still remembered'; end if;
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, p4, '011_verify') returning so_pxk into n;
  if (regexp_match(n, '-(\d+)$'))[1]::int is distinct from e then raise exception 'FAIL 5: got %, want sequence % (rolled-back number reused)', n, e; end if;
  raise notice 'PASS 5: rolled-back insert left no hole; next phiếu got %', n;
end $$;

-- 6. Deleting the newest/any phiếu frees its number; legacy numbers and sequence 0 are ignored.
do $$
declare
  v_ky text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM');
  a record; n text; s int; r int; n2 text;
begin
  select loai, min(ma_stt) as ma_stt into a from public.lenh_sx
  where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' group by loai order by loai limit 1;
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, '#' || gen_random_uuid(), '011_verify del') returning so_pxk into n;
  s := (regexp_match(n, '-(\d+)$'))[1]::int;
  delete from public.xuat_kho where ghi_chu = '011_verify del'; get diagnostics r = row_count;
  if r is distinct from 1 then raise exception 'FAIL 6: could not delete the test line (% rows)', r; end if;
  -- same-transaction delete+reissue is not covered: the trigger's per-transaction list still remembers n
  perform set_config('kho.pxk.u' || replace(v_ky, '/', '_'), '', true);
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values
    (a.loai, a.ma_stt, 'PXK-011-CU', '011_verify'), (a.loai, a.ma_stt, 'AH' || v_ky || '-000', '011_verify'), (a.loai, a.ma_stt, 'AH' || v_ky || '-x1', '011_verify');
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, '#' || gen_random_uuid(), '011_verify') returning so_pxk into n2;
  if n2 is distinct from n then raise exception 'FAIL 6: after deleting % the next phiếu got % (legacy / 000 rows must be ignored)', n, n2; end if;
  raise notice 'PASS 6: deleted % -> reissued %; legacy numbers and -000 ignored', n, n2;
end $$;

-- 7. phieu_nhay_so: exact gap ranges, rights, filter.
do $$
declare
  v_ky text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM');
  a record; m int; k int; g record; first_tu int;
begin
  select loai, min(ma_stt) as ma_stt into a from public.lenh_sx
  where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' group by loai order by loai limit 1;
  select coalesce(max((regexp_match(so_pxk, '^AH\d{2}/\d{2}-(\d{1,9})$'))[1]::int), 0) into m
  from public.xuat_kho where so_pxk like ('AH' || v_ky || '-%');
  -- numbers m+4, m+7, m+9 -> gaps m+1..m+3 (3), m+5..m+6 (2), m+8 (1)
  foreach k in array array[m + 4, m + 7, m + 9] loop
    insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, 'AH' || v_ky || '-' || lpad(k::text, greatest(3, length(k::text)), '0'), '011_verify');
  end loop;
  select count(*) into k from public.phieu_nhay_so(v_ky) where tu_so >= m + 1;
  if k is distinct from 3 then raise exception 'FAIL 7: % gap ranges above %, want 3', k, m; end if;
  select * into g from public.phieu_nhay_so(v_ky) where tu_so = m + 1;
  if g.den_so is distinct from m + 3 or g.so_thieu is distinct from 3 or g.ky is distinct from v_ky
     or g.mo_ta is distinct from 'AH' || v_ky || '-' || lpad((m + 1)::text, greatest(3, length((m + 1)::text)), '0') || ' .. AH' || v_ky || '-' || lpad((m + 3)::text, greatest(3, length((m + 3)::text)), '0') then
    raise exception 'FAIL 7: first range is %', g;
  end if;
  select * into g from public.phieu_nhay_so(v_ky) where tu_so = m + 8;
  if g.den_so is distinct from m + 8 or g.so_thieu is distinct from 1 or position('..' in g.mo_ta) > 0 then raise exception 'FAIL 7: single gap is %', g; end if;
  select min(tu_so) into first_tu from public.phieu_nhay_so(v_ky);
  if first_tu is distinct from pg_temp.sm_011(v_ky, '{}') then raise exception 'FAIL 7: first gap % is not the next number to issue %', first_tu, pg_temp.sm_011(v_ky, '{}'); end if;
  if exists (select 1 from public.phieu_nhay_so('99/99')) then raise exception 'FAIL 7: unknown month returned rows'; end if;
  if has_function_privilege('anon', 'public.phieu_nhay_so(text)', 'execute') or not has_function_privilege('authenticated', 'public.phieu_nhay_so(text)', 'execute') then
    raise exception 'FAIL 7: execute rights wrong (anon must not, authenticated must)';
  end if;
  raise notice 'PASS 7: phieu_nhay_so reports m+1..m+3, m+5..m+6, m+8 (m=%), first gap = next number to issue, anon blocked', m;
end $$;

rollback;

-- 8. No trace: a fresh transaction sees none of the test data, no leftover setting, so_pxk_dem untouched by 011.
begin;
do $$
declare v_ky text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM'); n int;
begin
  select (select count(*) from public.xuat_kho where ghi_chu like '011_verify%' or so_pxk like '#%' or so_pxk = 'PXK-011-CU')
       + (select count(*) from public.app_users where email = 'verify-011@example.invalid')
       + (select count(*) from auth.users where email = 'verify-011@example.invalid') into n;
  if n is distinct from 0 then raise exception 'FAIL 8: % test rows are still there', n; end if;
  if nullif(current_setting('kho.pxk.u' || replace(v_ky, '/', '_'), true), '') is not null then raise exception 'FAIL 8: issued-number setting leaked'; end if;
  raise notice 'PASS 8: no test rows, no leftover setting';
end $$;
rollback;

-- OPTIONAL diagnostic (read-only, safe on real data): the holes that exist now, per month. As the app user, the same
-- list is  select * from public.phieu_nhay_so();  (all months) or  phieu_nhay_so('26/12').  Postgres-role version:
-- with p as (select regexp_match(so_pxk, '^AH(\d{2}/\d{2})-(\d{1,9})$') as m from public.xuat_kho),
--      n as (select distinct m[1] as ky, m[2]::int as s from p where m is not null and m[2]::int >= 1),
--      g as (select ky, s, coalesce(lag(s) over (partition by ky order by s), 0) as truoc from n)
-- select ky, truoc + 1 as tu_so, s - 1 as den_so, s - truoc - 1 as so_thieu from g where s - truoc > 1 order by ky, truoc;
