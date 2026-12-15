-- 012_verify: proves what 012_so_pxk_san.sql does, then ROLLS BACK (no row, user, floor, number or setting is kept;
-- only a few id numbers are used up, because sequences do not roll back). UNEXECUTED when written. Run in the
-- Supabase SQL editor (role postgres) AFTER 012. Order: apply 012, run this, then  select * from public.so_pxk_san order by ky;
-- Runs as a TEMPORARY admin user (auth.users + app_users rows, rolled back) with role authenticated, as the app does.
-- The floor of the current month is set by the test itself (pg_temp.set_san, security definer, rolled back), so the
-- checks hold whatever the real floor and holes are. Oracle: pg_temp.sm_012(ky, floor, excluded) counts upward from
-- floor+1 with a loop and a regex, a different method from the trigger's candidate set.
-- NOT provable here: two people saving at the same moment (see the 2-tab recipe in 011_verify.sql; unchanged lock).
-- Result: "Success. No rows returned" = every check passed. Any failed check stops the script with "FAIL".
begin;
select set_config('request.jwt.claims', '', true);
do $$ begin
  if to_regclass('public.so_pxk_san') is null then raise exception 'FAIL 0: 012 is not applied (public.so_pxk_san missing)'; end if;
end $$;
create function pg_temp.sm_012(p_ky text, p_fl int, p_ex int[]) returns int language plpgsql as $f$
declare n int := p_fl + 1;
begin
  loop
    if not (n = any(p_ex)) and not exists (select 1 from public.xuat_kho x where x.so_pxk ~ ('^AH' || p_ky || '-0*' || n || '$')) then
      return n;
    end if;
    n := n + 1;
  end loop;
end $f$;
create function pg_temp.sq(p text) returns int language sql immutable as $f$ select (regexp_match(p, '-(\d+)$'))[1]::int $f$;
create function pg_temp.mx(p_ky text) returns int language sql stable as $f$
  select coalesce(max((regexp_match(x.so_pxk, '^AH\d{2}/\d{2}-(\d{1,9})$'))[1]::int), 0)
  from public.xuat_kho x where x.so_pxk like ('AH' || p_ky || '-%') $f$;
create function pg_temp.fmt(p_ky text, n int) returns text language sql immutable as $f$
  select 'AH' || p_ky || '-' || lpad(n::text, greatest(3, length(n::text)), '0') $f$;
-- null = delete the floor row (month "without floor row")
create function pg_temp.set_san(p_ky text, p_san int) returns void language plpgsql security definer set search_path = '' as $f$
begin
  if p_san is null then delete from public.so_pxk_san where ky = p_ky;
  else insert into public.so_pxk_san as t (ky, san) values (p_ky, p_san) on conflict (ky) do update set san = excluded.san;
  end if;
end $f$;
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, banned_until) values
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000012a1', 'authenticated', 'authenticated', 'verify-012@example.invalid', now(), null);
insert into public.app_users (email, ten, role, active, created_by) values
  ('verify-012@example.invalid', 'Verify 012', 'admin', true, 'verify-012');
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000012a1","email":"verify-012@example.invalid","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;

-- 1. A hole BELOW the floor is NOT filled: floor = max+5 (so max+1..max+5 are sub-floor holes); the new phiếu is floor+1.
do $$
declare
  v_ky text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM');
  a record; m int; f int; e int; n text;
begin
  select loai, min(ma_stt) as ma_stt into a from public.lenh_sx
  where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' group by loai order by loai limit 1;
  if a.loai is null then raise exception 'FAIL 0: need lenh_sx rows'; end if;
  m := pg_temp.mx(v_ky); f := m + 5;
  perform pg_temp.set_san(v_ky, f);
  e := pg_temp.sm_012(v_ky, f, '{}');
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, '#' || gen_random_uuid(), '012_verify') returning so_pxk into n;
  if pg_temp.sq(n) is distinct from e or pg_temp.sq(n) is distinct from f + 1 then raise exception 'FAIL 1: got %, want sequence % (floor % + 1; holes below the floor must stay)', n, f + 1, f; end if;
  if n is distinct from pg_temp.fmt(v_ky, f + 1) then raise exception 'FAIL 1: bad format %', n; end if;
  raise notice 'PASS 1: floor %, holes % .. % untouched, new phiếu got %', f, m + 1, f, n;
end $$;

-- 2. No hole above the floor: the first new number is exactly floor+1 (floor = current max).
do $$
declare
  v_ky text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM');
  a record; f int; n text;
begin
  select loai, min(ma_stt) as ma_stt into a from public.lenh_sx
  where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' group by loai order by loai limit 1;
  f := pg_temp.mx(v_ky);
  perform pg_temp.set_san(v_ky, f);
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, '#' || gen_random_uuid(), '012_verify') returning so_pxk into n;
  if pg_temp.sq(n) is distinct from f + 1 then raise exception 'FAIL 2: got %, want sequence %', n, f + 1; end if;
  raise notice 'PASS 2: floor %, no hole above it -> first number %', f, n;
end $$;

-- 3. A hole ABOVE the floor IS filled (lowest first): floor = max, hand-typed floor+3 leaves floor+1, floor+2.
do $$
declare
  v_ky text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM');
  a record; f int; e1 int; e2 int; e3 int; n1 text; n2 text; n3 text;
begin
  select loai, min(ma_stt) as ma_stt into a from public.lenh_sx
  where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' group by loai order by loai limit 1;
  f := pg_temp.mx(v_ky);
  perform pg_temp.set_san(v_ky, f);
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, pg_temp.fmt(v_ky, f + 3), '012_verify typed');
  e1 := pg_temp.sm_012(v_ky, f, '{}');
  e2 := pg_temp.sm_012(v_ky, f, array[e1]);
  e3 := pg_temp.sm_012(v_ky, f, array[e1, e2]);
  if e1 is distinct from f + 1 or e2 is distinct from f + 2 or e3 is distinct from f + 4 then raise exception 'FAIL 3: oracle broken % % %', e1, e2, e3; end if;
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, '#' || gen_random_uuid(), '012_verify') returning so_pxk into n1;
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, '#' || gen_random_uuid(), '012_verify') returning so_pxk into n2;
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, '#' || gen_random_uuid(), '012_verify') returning so_pxk into n3;
  if pg_temp.sq(n1) is distinct from e1 or pg_temp.sq(n2) is distinct from e2 or pg_temp.sq(n3) is distinct from e3 then
    raise exception 'FAIL 3: got % % %, want sequences % % %', n1, n2, n3, e1, e2, e3;
  end if;
  raise notice 'PASS 3: holes above the floor filled: % % % (typed % stayed)', n1, n2, n3, f + 3;
end $$;

-- 4. One batch (multi-row INSERT): consecutive numbers from floor+1, same head = same number.
do $$
declare
  v_ky text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM');
  a record; b record; pa text := '#' || gen_random_uuid(); pb text := '#' || gen_random_uuid(); pc text := '#' || gen_random_uuid();
  f int; e1 int; e2 int; e3 int; sa1 int; sb int; sa2 int; sc int;
begin
  select loai, min(ma_stt) as ma_stt into a from public.lenh_sx
  where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' group by loai order by loai limit 1;
  select loai, min(ma_stt) as ma_stt into b from public.lenh_sx
  where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' and loai <> a.loai group by loai order by loai limit 1;
  if b.loai is null then raise exception 'FAIL 0: need lenh_sx rows in 2 sổ'; end if;
  f := pg_temp.mx(v_ky);
  perform pg_temp.set_san(v_ky, f);
  e1 := pg_temp.sm_012(v_ky, f, '{}');
  e2 := pg_temp.sm_012(v_ky, f, array[e1]);
  e3 := pg_temp.sm_012(v_ky, f, array[e1, e2]);
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values
    (a.loai, a.ma_stt, pa, '012_verify a1'), (b.loai, b.ma_stt, pb, '012_verify b'),
    (a.loai, a.ma_stt, pa, '012_verify a2'), (b.loai, b.ma_stt, pc, '012_verify c');
  select pg_temp.sq(so_pxk) into sa1 from public.xuat_kho where ghi_chu = '012_verify a1';
  select pg_temp.sq(so_pxk) into sb  from public.xuat_kho where ghi_chu = '012_verify b';
  select pg_temp.sq(so_pxk) into sa2 from public.xuat_kho where ghi_chu = '012_verify a2';
  select pg_temp.sq(so_pxk) into sc  from public.xuat_kho where ghi_chu = '012_verify c';
  if sa1 is distinct from e1 or sa2 is distinct from e1 or sb is distinct from e2 or sc is distinct from e3
     or e1 is distinct from f + 1 or e2 is distinct from f + 2 or e3 is distinct from f + 3 then
    raise exception 'FAIL 4: batch got a1=% b=% a2=% c=%, want % % % % (floor %)', sa1, sb, sa2, sc, e1, e2, e1, e3, f;
  end if;
  raise notice 'PASS 4: batch a,b,a,c -> %, %, %, % (floor %)', sa1, sb, sa2, sc, f;
end $$;

-- 5. A retry by client_id returns the stored number and consumes nothing (do update, and do nothing).
do $$
declare
  v_ky text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM');
  a record; p5 text := '#' || gen_random_uuid(); p6 text := '#' || gen_random_uuid();
  c5 uuid := gen_random_uuid(); c6 uuid := gen_random_uuid();
  n5 text; n6 text; s text; n int; e0 int; f int;
begin
  select loai, min(ma_stt) as ma_stt into a from public.lenh_sx
  where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' group by loai order by loai limit 1;
  f := pg_temp.mx(v_ky);
  perform pg_temp.set_san(v_ky, f);
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu, client_id) values (a.loai, a.ma_stt, p5, '012_verify', c5) returning so_pxk into n5;
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu, client_id) values (a.loai, a.ma_stt, p6, '012_verify', c6) returning so_pxk into n6;
  e0 := pg_temp.sm_012(v_ky, f, '{}');
  -- a retry is a NEW transaction: forget this transaction's remembered heads and issued numbers
  perform set_config('kho.pxk.h' || md5(p5), '', true);
  perform set_config('kho.pxk.h' || md5(p6), '', true);
  perform set_config('kho.pxk.u' || replace(v_ky, '/', '_'), '', true);
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu, client_id) values (a.loai, a.ma_stt, p5, '012_verify retry', c5)
  on conflict (client_id) do update set so_pxk = excluded.so_pxk, ghi_chu = excluded.ghi_chu returning so_pxk into s;
  if s is distinct from n5 then raise exception 'FAIL 5: do-update retry renumbered % to %', n5, s; end if;
  s := null;
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu, client_id) values (a.loai, a.ma_stt, p6, '012_verify retry', c6)
  on conflict (client_id) do nothing returning so_pxk into s;
  get diagnostics n = row_count;
  if n is distinct from 0 or s is not null then raise exception 'FAIL 5: do-nothing retry returned % row(s)', n; end if;
  if (select x.so_pxk from public.xuat_kho x where x.client_id = c6) is distinct from n6 then raise exception 'FAIL 5: stored line changed'; end if;
  if pg_temp.sm_012(v_ky, f, '{}') is distinct from e0 then raise exception 'FAIL 5: a retry used up a number'; end if;
  raise notice 'PASS 5: client_id retries kept % and %, nothing consumed', n5, n6;
end $$;

-- 6. A rolled-back insert leaves no hole: the next phiếu takes the number the failed one had.
do $$
declare
  v_ky text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM');
  a record; p3 text := '#' || gen_random_uuid(); p4 text := '#' || gen_random_uuid(); e int; n text; f int;
begin
  select loai, min(ma_stt) as ma_stt into a from public.lenh_sx
  where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' group by loai order by loai limit 1;
  f := pg_temp.mx(v_ky);
  perform pg_temp.set_san(v_ky, f);
  e := pg_temp.sm_012(v_ky, f, '{}');
  begin
    insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, p3, '012_verify');
    raise exception 'undo';
  exception when raise_exception then null;
  end;
  if nullif(current_setting('kho.pxk.h' || md5(p3), true), '') is not null then raise exception 'FAIL 6: rolled-back placeholder still remembered'; end if;
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, p4, '012_verify') returning so_pxk into n;
  if pg_temp.sq(n) is distinct from e or e is distinct from f + 1 then raise exception 'FAIL 6: got %, want sequence % (rolled-back number reused)', n, e; end if;
  raise notice 'PASS 6: rolled-back insert left no hole; next phiếu got %', n;
end $$;

-- 7. A month with no floor row fills from 1 (floor 0): the new phiếu takes the lowest unused number, and the trigger
--    records floor 0 for the month. (With real legacy holes this is the lowest legacy hole; with none, max+1.)
do $$
declare
  v_ky text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM');
  a record; e int; n text; fl int;
begin
  select loai, min(ma_stt) as ma_stt into a from public.lenh_sx
  where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' group by loai order by loai limit 1;
  perform pg_temp.set_san(v_ky, null);
  if exists (select 1 from public.so_pxk_san where ky = v_ky) then raise exception 'FAIL 7: could not remove the floor row'; end if;
  e := pg_temp.sm_012(v_ky, 0, '{}');
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, '#' || gen_random_uuid(), '012_verify') returning so_pxk into n;
  if pg_temp.sq(n) is distinct from e then raise exception 'FAIL 7: got %, want sequence % (lowest unused from 1)', n, e; end if;
  select san into fl from public.so_pxk_san where ky = v_ky;
  if fl is distinct from 0 then raise exception 'FAIL 7: floor row after first issue is %, want 0', fl; end if;
  raise notice 'PASS 7: no floor row -> from 1: got % (floor row now 0)', n;
end $$;

-- 8. The floor insert of 012 is idempotent: never lowers or raises a floor, adds a missing month, covers every month.
--    Runs as postgres (reset role) because authenticated cannot write so_pxk_san; the statement is the one in 012.
do $$
declare
  v_ky text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM');
  m int; s int; c0 int; c1 int;
begin
  reset role;
  m := pg_temp.mx(v_ky);
  if m < 1 then raise exception 'FAIL 0: current month has no numbered phiếu to test the floor insert with'; end if;
  perform pg_temp.set_san(v_ky, 7);
  for i in 1..2 loop
    insert into public.so_pxk_san (ky, san)
    select p.m[1], max(p.m[2]::int)
    from (select regexp_match(x.so_pxk, '^AH(\d{2}/\d{2})-(\d{1,9})$') as m from public.xuat_kho x) p
    where p.m is not null and p.m[2]::int >= 1
    group by p.m[1]
    on conflict (ky) do nothing;
    select san into s from public.so_pxk_san where ky = v_ky;
    if s is distinct from 7 then raise exception 'FAIL 8: run % changed an existing floor 7 to % (max is %)', i, s, m; end if;
    perform pg_temp.set_san(v_ky, 900000000);   -- a floor far above the max must survive too
    insert into public.so_pxk_san (ky, san)
    select p.m[1], max(p.m[2]::int)
    from (select regexp_match(x.so_pxk, '^AH(\d{2}/\d{2})-(\d{1,9})$') as m from public.xuat_kho x) p
    where p.m is not null and p.m[2]::int >= 1
    group by p.m[1]
    on conflict (ky) do nothing;
    select san into s from public.so_pxk_san where ky = v_ky;
    if s is distinct from 900000000 then raise exception 'FAIL 8: run % changed a high floor to %', i, s; end if;
    perform pg_temp.set_san(v_ky, 7);
  end loop;
  -- a missing month is added with its max
  perform pg_temp.set_san(v_ky, null);
  insert into public.so_pxk_san (ky, san)
  select p.m[1], max(p.m[2]::int)
  from (select regexp_match(x.so_pxk, '^AH(\d{2}/\d{2})-(\d{1,9})$') as m from public.xuat_kho x) p
  where p.m is not null and p.m[2]::int >= 1
  group by p.m[1]
  on conflict (ky) do nothing;
  select san into s from public.so_pxk_san where ky = v_ky;
  if s is distinct from m then raise exception 'FAIL 8: missing month got floor %, want max %', s, m; end if;
  select count(*) into c0 from public.so_pxk_san;
  insert into public.so_pxk_san (ky, san)
  select p.m[1], max(p.m[2]::int)
  from (select regexp_match(x.so_pxk, '^AH(\d{2}/\d{2})-(\d{1,9})$') as m from public.xuat_kho x) p
  where p.m is not null and p.m[2]::int >= 1
  group by p.m[1]
  on conflict (ky) do nothing;
  select count(*) into c1 from public.so_pxk_san;
  if c1 is distinct from c0 then raise exception 'FAIL 8: a re-run added % rows', c1 - c0; end if;
  -- every month that has a numbered phiếu has a floor row (month taken by position, a different way from the regex capture)
  if exists (
    select 1 from public.xuat_kho x
    where x.so_pxk ~ '^AH\d{2}/\d{2}-\d{1,9}$' and x.so_pxk !~ '-0+$'
      and not exists (select 1 from public.so_pxk_san z where z.ky = substring(x.so_pxk from 3 for 5))
  ) then raise exception 'FAIL 8: a month with phiếu has no floor row'; end if;
  -- authenticated must not write the table
  if has_table_privilege('authenticated', 'public.so_pxk_san', 'insert,update,delete') or has_table_privilege('anon', 'public.so_pxk_san', 'select')
     or not has_table_privilege('authenticated', 'public.so_pxk_san', 'select') then
    raise exception 'FAIL 8: so_pxk_san privileges wrong (authenticated select only)';
  end if;
  raise notice 'PASS 8: floor insert idempotent (kept 7 and 900000000, added missing month = %, % rows)', m, c1;
end $$;
set local role authenticated;

-- 9. phieu_nhay_so ignores holes below the floor and reports exactly the holes above it, with rights as before.
do $$
declare
  v_ky text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM');
  a record; m int; f int; k int; g record; r int;
begin
  select loai, min(ma_stt) as ma_stt into a from public.lenh_sx
  where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' group by loai order by loai limit 1;
  m := pg_temp.mx(v_ky); f := m + 3;
  perform pg_temp.set_san(v_ky, f);
  -- typed m+2 (below floor), m+5, m+8 (above): sub-floor holes m+1 and m+3; above-floor holes m+4, m+6..m+7
  foreach k in array array[m + 2, m + 5, m + 8] loop
    insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, pg_temp.fmt(v_ky, k), '012_verify typed');
  end loop;
  select count(*) into r from public.phieu_nhay_so(v_ky);
  if r is distinct from 2 then raise exception 'FAIL 9: % gap ranges reported, want 2 (legacy / sub-floor holes must be ignored)', r; end if;
  if exists (select 1 from public.phieu_nhay_so(v_ky) where tu_so <= f) then raise exception 'FAIL 9: a range at or below the floor % is reported', f; end if;
  select * into g from public.phieu_nhay_so(v_ky) where tu_so = m + 4;
  if g.den_so is distinct from m + 4 or g.so_thieu is distinct from 1 or g.ky is distinct from v_ky or g.mo_ta is distinct from pg_temp.fmt(v_ky, m + 4) then
    raise exception 'FAIL 9: single gap is %', g;
  end if;
  select * into g from public.phieu_nhay_so(v_ky) where tu_so = m + 6;
  if g.den_so is distinct from m + 7 or g.so_thieu is distinct from 2 or g.mo_ta is distinct from pg_temp.fmt(v_ky, m + 6) || ' .. ' || pg_temp.fmt(v_ky, m + 7) then
    raise exception 'FAIL 9: range gap is %', g;
  end if;
  if (select min(tu_so) from public.phieu_nhay_so(v_ky)) is distinct from pg_temp.sm_012(v_ky, f, '{}') then
    raise exception 'FAIL 9: first gap is not the next number to issue %', pg_temp.sm_012(v_ky, f, '{}');
  end if;
  if exists (select 1 from public.phieu_nhay_so('99/99')) then raise exception 'FAIL 9: unknown month returned rows'; end if;
  if has_function_privilege('anon', 'public.phieu_nhay_so(text)', 'execute') or not has_function_privilege('authenticated', 'public.phieu_nhay_so(text)', 'execute') then
    raise exception 'FAIL 9: execute rights wrong (anon must not, authenticated must)';
  end if;
  raise notice 'PASS 9: floor % -> only m+4 and m+6..m+7 reported (m=%), sub-floor holes ignored, first gap = next number', f, m;
end $$;

rollback;

-- 10. No trace: a fresh transaction sees none of the test data and no leftover setting.
begin;
do $$
declare v_ky text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM'); n int;
begin
  select (select count(*) from public.xuat_kho where ghi_chu like '012_verify%' or so_pxk like '#%')
       + (select count(*) from public.app_users where email = 'verify-012@example.invalid')
       + (select count(*) from auth.users where email = 'verify-012@example.invalid') into n;
  if n is distinct from 0 then raise exception 'FAIL 10: % test rows are still there', n; end if;
  if nullif(current_setting('kho.pxk.u' || replace(v_ky, '/', '_'), true), '') is not null then raise exception 'FAIL 10: issued-number setting leaked'; end if;
  raise notice 'PASS 10: no test rows, no leftover setting';
end $$;
rollback;

-- OPTIONAL diagnostic (read-only, safe on real data), as postgres: floor, current max and holes above the floor per month.
-- select z.ky, z.san as san, m.max_so, g.tu_so, g.den_so from public.so_pxk_san z
--   left join (select (regexp_match(so_pxk, '^AH(\d{2}/\d{2})-(\d{1,9})$'))[1] as ky,
--                     max((regexp_match(so_pxk, '^AH(\d{2}/\d{2})-(\d{1,9})$'))[2]::int) as max_so
--              from public.xuat_kho group by 1) m on m.ky = z.ky
--   left join (with p as (select regexp_match(so_pxk, '^AH(\d{2}/\d{2})-(\d{1,9})$') as mm from public.xuat_kho),
--                   n as (select distinct mm[1] as ky, mm[2]::int as s from p where mm is not null and mm[2]::int >= 1),
--                   f as (select n.ky, n.s, coalesce(sf.san, 0) as fl from n left join public.so_pxk_san sf on sf.ky = n.ky),
--                   a as (select * from f where s > fl),
--                   h as (select ky, s, coalesce(lag(s) over (partition by ky order by s), fl) as truoc from a)
--              select ky, truoc + 1 as tu_so, s - 1 as den_so from h where s - truoc > 1) g on g.ky = z.ky
-- order by z.ky, g.tu_so;
-- As the app user the same holes: select * from public.phieu_nhay_so();  and floors: select * from public.so_pxk_san order by ky;
