-- 006_verify: proves what 006_rang_buoc.sql does, then ROLLS BACK (no rows are kept, not even audit rows;
-- only a few id numbers are used up, because sequences do not roll back).
-- Run in the Supabase SQL editor after 006. It runs as role authenticated with a fake signed-in user,
-- so RLS, grants and the audit trigger are exercised as the app sees them.
-- Result: "Success. No rows returned" = every check passed (PASS lines are RAISE NOTICEs, shown by psql).
-- Any failed check stops the script with an error starting "FAIL".
begin;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a6","email":"verify-006@example.invalid","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;

-- 1. A second Bàn giao row for an existing (loai, ma_stt) fails with 23505.
do $$
declare k record;
begin
  select loai, ma_stt into k from public.ban_giao limit 1;
  if not found then raise exception 'FAIL 1: ban_giao is empty, nothing to test with'; end if;
  begin
    insert into public.ban_giao (loai, ma_stt) values (k.loai, k.ma_stt);
    raise exception 'FAIL 1: duplicate ban_giao (%, %) was accepted', k.loai, k.ma_stt;
  exception when unique_violation then
    raise notice 'PASS 1: duplicate ban_giao (%, %) rejected with 23505', k.loai, k.ma_stt;
  end;
end $$;

-- 2. A Xuất kho insert without client_id succeeds and gets one; reusing that client_id fails with 23505.
do $$
declare k record; cid uuid;
begin
  select loai, ma_stt into k from public.lenh_sx limit 1;
  insert into public.xuat_kho (loai, ma_stt, ghi_chu) values (k.loai, k.ma_stt, '006_verify')
  returning client_id into cid;
  if cid is null then raise exception 'FAIL 2: insert without client_id got no client_id'; end if;
  raise notice 'PASS 2a: xuat_kho insert without client_id ok, client_id = %', cid;
  begin
    insert into public.xuat_kho (loai, ma_stt, client_id) values (k.loai, k.ma_stt, cid);
    raise exception 'FAIL 2: a second xuat_kho row with client_id % was accepted', cid;
  exception when unique_violation then
    raise notice 'PASS 2b: repeated client_id rejected with 23505';
  end;
end $$;

-- 3. ma_stt 't1 ' fails with 23514 on all 3 tables; a negative so_luong fails on lenh_sx.
do $$
declare t text; k record;
begin
  select loai into k from public.lenh_sx limit 1;
  foreach t in array array['lenh_sx', 'ban_giao', 'xuat_kho'] loop
    begin
      execute format('insert into public.%I (loai, ma_stt) values ($1, $2)', t) using k.loai, 't1 ';
      raise exception 'FAIL 3: % accepted ma_stt ''t1 ''', t;
    exception when check_violation then
      raise notice 'PASS 3: % rejected ma_stt ''t1 '' with 23514', t;
    end;
  end loop;
  begin
    insert into public.lenh_sx (loai, ma_stt, so_luong) values (k.loai, 'T006VERIFY', -1);
    raise exception 'FAIL 3: lenh_sx accepted so_luong -1';
  exception when check_violation then
    raise notice 'PASS 3: lenh_sx rejected so_luong -1 with 23514';
  end;
end $$;

-- 4. Updating a lenh_sx row writes one audit_log row with old and new; a no-change update writes none.
do $$
declare r record; n int;
begin
  select id, ghi_chu into r from public.lenh_sx
  where (so_luong >= 0) is not false and (trong_luong_rieng >= 0) is not false and (tong_khoi_luong >= 0) is not false
    and ma_stt = upper(btrim(ma_stt)) and ma_stt <> ''
  limit 1; -- a row the new CHECKs accept (not T2775)
  update public.lenh_sx set ghi_chu = coalesce(ghi_chu, '') || ' [006_verify]' where id = r.id;
  -- a.at = now(): only rows written by this transaction (now() is the transaction start time)
  select count(*) into n from public.audit_log a
  where a.at = now() and a.tbl = 'lenh_sx' and a.op = 'UPDATE' and a.row_id = r.id
    and a.uid = '00000000-0000-0000-0000-0000000000a6' and a.email = 'verify-006@example.invalid'
    and a.old->>'ghi_chu' is not distinct from r.ghi_chu
    and a.new->>'ghi_chu' = coalesce(r.ghi_chu, '') || ' [006_verify]';
  if n <> 1 then raise exception 'FAIL 4: expected 1 audit row for the lenh_sx update of id %, found %', r.id, n; end if;
  raise notice 'PASS 4a: lenh_sx update of id % logged with uid, email, old and new', r.id;

  update public.lenh_sx set ghi_chu = ghi_chu where id = r.id;
  select count(*) into n from public.audit_log a where a.at = now() and a.tbl = 'lenh_sx' and a.row_id = r.id;
  if n <> 1 then raise exception 'FAIL 4: a no-change update was logged (% audit rows)', n; end if;
  raise notice 'PASS 4b: no-change update not logged';
end $$;

-- 5. A delete writes one audit_log row with old (and new null). Deletes the row made in check 2.
do $$
declare d bigint; n int;
begin
  delete from public.xuat_kho where ghi_chu = '006_verify' returning id into d;
  if d is null then raise exception 'FAIL 5: the xuat_kho row from check 2 was not found'; end if;
  select count(*) into n from public.audit_log a
  where a.at = now() and a.tbl = 'xuat_kho' and a.op = 'DELETE' and a.row_id = d
    and (a.old->>'id')::bigint = d and a.old->>'ghi_chu' = '006_verify' and a.new is null;
  if n <> 1 then raise exception 'FAIL 5: expected 1 audit row for the xuat_kho delete of id %, found %', d, n; end if;
  raise notice 'PASS 5: xuat_kho delete of id % logged with old', d;
end $$;

-- 6. Users cannot write audit_log themselves.
do $$
begin
  insert into public.audit_log (tbl, op) values ('x', 'x');
  raise exception 'FAIL 6: authenticated could insert into audit_log';
exception when insufficient_privilege then
  raise notice 'PASS 6: insert into audit_log denied (42501)';
end $$;

-- 7. An anonymous sign-in sees no rows and cannot insert.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a7","role":"authenticated","is_anonymous":true}', true);
do $$
declare n bigint; k record;
begin
  select (select count(*) from public.lenh_sx) + (select count(*) from public.ban_giao)
       + (select count(*) from public.xuat_kho) + (select count(*) from public.audit_log) into n;
  if n <> 0 then raise exception 'FAIL 7: anonymous user sees % rows', n; end if;
  begin
    insert into public.lenh_sx (loai, ma_stt) values ('XCT', 'T006ANON');
    raise exception 'FAIL 7: anonymous user could insert into lenh_sx';
  exception when insufficient_privilege then
    raise notice 'PASS 7: anonymous user sees 0 rows and cannot insert (42501)';
  end;
end $$;

rollback;
