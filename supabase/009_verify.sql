-- 009_verify: proves what 009_so_pxk.sql does, then ROLLS BACK (no row and no number is kept; only a few
-- id numbers are used up, because sequences do not roll back). Run in the Supabase SQL editor after 009.
-- It runs as role authenticated with a fake signed-in user, as the app does.
-- NOT provable here: two people saving at the same moment (needs two sessions). See the 009_so_pxk.sql header
-- for why the counter row lock serialises them and how to try it by hand with two SQL editor tabs.
-- Result: "Success. No rows returned" = every check passed. Any failed check stops the script with "FAIL".
begin;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a9","email":"verify-009@example.invalid","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;

do $$
declare
  v_ky text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM');
  a   record; b record;            -- a lenh_sx row in 2 different sổ
  m0  int;  c0 int;  e int;        -- existing max of the month, counter, expected first number
  p1  text := '#' || gen_random_uuid();  p2 text := '#' || gen_random_uuid();
  p3  text := '#' || gen_random_uuid();  p4 text := '#' || gen_random_uuid();
  p5  text := '#' || gen_random_uuid();  p6 text := '#' || gen_random_uuid();
  p7  text := '#' || gen_random_uuid();
  cid uuid := gen_random_uuid();  cid2 uuid := gen_random_uuid();
  n1  text; n2 text; n4 text; n5 text; n6 text; n7 text; s text; n int; r int; h int;
begin
  select loai, min(ma_stt) as ma_stt into a from public.lenh_sx
  where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' group by loai order by loai limit 1;
  select loai, min(ma_stt) as ma_stt into b from public.lenh_sx
  where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' and loai <> a.loai group by loai order by loai limit 1;
  if b.loai is null then raise exception 'FAIL 0: need lenh_sx rows in 2 sổ'; end if;

  select coalesce(max((regexp_match(so_pxk, '^AH\d{2}/\d{2}-(\d{1,9})$'))[1]::int), 0) into m0
  from public.xuat_kho where so_pxk like ('AH' || v_ky || '-%');
  select coalesce((select d.so from public.so_pxk_dem d where d.ky = v_ky), 0) into c0;
  e := greatest(m0, c0) + 1;

  -- 1. Same placeholder = same number: 2 lines in one statement, a 3rd line in a later statement.
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu)
  values (a.loai, a.ma_stt, p1, '009_verify'), (a.loai, a.ma_stt, p1, '009_verify');
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, p1, '009_verify');
  select min(so_pxk), count(distinct so_pxk), count(*) into n1, n, r from public.xuat_kho where ghi_chu = '009_verify';
  if n is distinct from 1 or r is distinct from 3 then raise exception 'FAIL 1: 3 lines of one placeholder got % numbers on % rows', n, r; end if;
  if n1 is distinct from 'AH' || v_ky || '-' || lpad(e::text, greatest(3, length(e::text)), '0') or (n1 ~ '^AH\d{2}/\d{2}-\d{3,}$') is not true then
    raise exception 'FAIL 1: got %, want AH%-% (3+ digits)', n1, v_ky, e;
  end if;
  raise notice 'PASS 1: one placeholder, 3 lines over 2 statements -> one number %', n1;

  -- 2. A second placeholder (another sổ: one series for all sổ) gets the next, different number.
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (b.loai, b.ma_stt, p2, '009_verify') returning so_pxk into n2;
  if n2 is not distinct from n1 or (regexp_match(n2, '-(\d+)$'))[1]::int is distinct from e + 1 then
    raise exception 'FAIL 2: second placeholder got % (first %), want sequence %', n2, n1, e + 1;
  end if;
  raise notice 'PASS 2: second placeholder (sổ %) -> % , different from %', b.loai, n2, n1;

  -- 3. The number is above every existing number of the month in any sổ.
  if ((regexp_match(n1, '-(\d+)$'))[1]::int > m0) is not true then raise exception 'FAIL 3: % is not above the month max %', n1, m0; end if;
  raise notice 'PASS 3: % > existing max % of AH%', n1, m0, v_ky;

  -- 4. No placeholder is stored, and one cannot be written by an UPDATE.
  select count(*) into n from public.xuat_kho where so_pxk like '#%';
  if n is distinct from 0 then raise exception 'FAIL 4: % rows store a placeholder', n; end if;
  begin
    update public.xuat_kho set so_pxk = '#x' where ghi_chu = '009_verify';
    raise exception 'FAIL 4: update to a placeholder was accepted';
  exception when check_violation then
    raise notice 'PASS 4: no placeholder stored; update to ''#x'' rejected with 23514';
  end;

  -- 5. A rolled-back insert does not consume a number (and its remembered number is rolled back too).
  begin
    insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, p3, '009_verify');
    raise exception 'undo';
  exception when raise_exception then null; -- the block's savepoint rolls the insert back
  end;
  if (select d.so from public.so_pxk_dem d where d.ky = v_ky) is distinct from e + 1 then
    raise exception 'FAIL 5: counter moved to % after a rolled-back insert, want %', (select d.so from public.so_pxk_dem d where d.ky = v_ky), e + 1;
  end if;
  if nullif(current_setting('kho.pxk.h' || md5(p3), true), '') is not null then
    raise exception 'FAIL 5: the rolled-back placeholder is still remembered';
  end if;
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, p4, '009_verify') returning so_pxk into n4;
  if (regexp_match(n4, '-(\d+)$'))[1]::int is distinct from e + 2 then raise exception 'FAIL 5: next number is %, want sequence %', n4, e + 2; end if;
  raise notice 'PASS 5: rolled-back insert consumed nothing; next phiếu got %', n4;

  -- 6a. A retried save as upsert ... DO UPDATE (onConflict client_id) keeps the stored number.
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu, client_id) values (a.loai, a.ma_stt, p5, '009_verify', cid)
  returning so_pxk into n5;
  perform set_config('kho.pxk.h' || md5(p5), '', true); -- a retry comes in a new transaction: forget the group
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu, client_id) values (a.loai, a.ma_stt, p5, '009_verify retry', cid)
  on conflict (client_id) do update set so_pxk = excluded.so_pxk, ghi_chu = excluded.ghi_chu
  returning so_pxk into s;
  if s is distinct from n5 then raise exception 'FAIL 6a: retry renumbered % to %', n5, s; end if;
  if (select d.so from public.so_pxk_dem d where d.ky = v_ky) is distinct from e + 3 then raise exception 'FAIL 6a: retry consumed a number'; end if;
  raise notice 'PASS 6a: retried upsert (do update) kept % and consumed no number', n5;

  -- 6b. The app's retry: insert ... ON CONFLICT (client_id) DO NOTHING (supabase-js ignoreDuplicates).
  --     It stores nothing, returns no row, and the counter does not move.
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu, client_id) values (a.loai, a.ma_stt, p6, '009_verify', cid2)
  returning so_pxk into n6;
  perform set_config('kho.pxk.h' || md5(p6), '', true); -- a retry comes in a new transaction: forget the group
  s := null;
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu, client_id) values (a.loai, a.ma_stt, p6, '009_verify retry', cid2)
  on conflict (client_id) do nothing
  returning so_pxk into s;
  get diagnostics n = row_count;
  if n is distinct from 0 or s is not null then raise exception 'FAIL 6b: do-nothing retry returned % row(s) (%)', n, s; end if;
  if (select x.so_pxk from public.xuat_kho x where x.client_id = cid2) is distinct from n6 then
    raise exception 'FAIL 6b: stored line changed from %', n6;
  end if;
  if (select d.so from public.so_pxk_dem d where d.ky = v_ky) is distinct from e + 4 then raise exception 'FAIL 6b: retry consumed a number'; end if;
  raise notice 'PASS 6b: retried insert (do nothing) returned no row, kept %, consumed no number', n6;

  -- 7. A number typed by hand above the counter: the next placeholder goes above it.
  h := e + 100;
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (b.loai, b.ma_stt, 'AH' || v_ky || '-' || h, '009_verify');
  insert into public.xuat_kho (loai, ma_stt, so_pxk, ghi_chu) values (a.loai, a.ma_stt, p7, '009_verify') returning so_pxk into n7;
  if (regexp_match(n7, '-(\d+)$'))[1]::int is distinct from h + 1 then
    raise exception 'FAIL 7: after hand-typed AH%-% the next number is %, want sequence %', v_ky, h, n7, h + 1;
  end if;
  raise notice 'PASS 7: hand-typed AH%-% -> next placeholder got %', v_ky, h, n7;
end $$;

rollback;
