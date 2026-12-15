-- 007_verify: proves what 007_dong_thoi.sql does, then ROLLS BACK (no rows are kept, not even audit rows;
-- only a few id numbers are used up, because sequences do not roll back).
-- Run in the Supabase SQL editor after 007. Check 0 runs as postgres (catalog, temp table); the rest run as
-- role authenticated with a fake signed-in user, so RLS, grants and the triggers are exercised as the app sees them.
-- Result: "Success. No rows returned" = every check passed (PASS lines are RAISE NOTICEs, shown by psql).
-- Any failed check stops the script with an error starting "FAIL".
begin;

-- 0a. bump_version is a BEFORE INSERT OR UPDATE row trigger on exactly the 3 tables.
do $$
declare n int;
begin
  select count(*) into n from pg_trigger t
  where t.tgfoid = 'private.bump_version()'::regprocedure and not t.tgisinternal
    and t.tgtype & 1 = 1    -- row level
    and t.tgtype & 2 = 2    -- before
    and t.tgtype & 28 = 20  -- insert (4) + update (16), not delete (8)
    and t.tgrelid in ('public.lenh_sx'::regclass, 'public.ban_giao'::regclass, 'public.xuat_kho'::regclass);
  if n is distinct from 3 then raise exception 'FAIL 0a: expected 3 BEFORE INSERT OR UPDATE row triggers bump_version, found %', n; end if;
  raise notice 'PASS 0a: bump_version is BEFORE INSERT OR UPDATE FOR EACH ROW on lenh_sx, ban_giao, xuat_kho';
end $$;

-- 0b. Postgres rejects transition tables on a trigger with more than one event. This is why 008 needs
--     9 triggers (insert / update / delete x 3 tables) instead of 3. Uses a temp table: no lock on live tables.
do $$
begin
  create temp table verify_007_t (id int) on commit drop; -- created and used inside this one statement
  begin
    create trigger t after insert or update on pg_temp.verify_007_t referencing new table as new_rows
      for each statement execute function private.bump_version();
    raise exception 'FAIL 0b: a 2-event trigger with a transition table was accepted';
  exception when others then
    if sqlerrm like '%more than one event%' then
      raise notice 'PASS 0b: rejected (%): %', sqlstate, sqlerrm;
    else
      raise; -- any other error (including FAIL 0b) is shown as is
    end if;
  end;
  drop table pg_temp.verify_007_t;
end $$;

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a7","email":"verify-007@example.invalid","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;

-- 1-4 on a lenh_sx row the 006 CHECKs accept (not T2775).
do $$
declare r record; v int; n int;
begin
  select id, version, ghi_chu into r from public.lenh_sx
  where (so_luong >= 0) is not false and (trong_luong_rieng >= 0) is not false and (tong_khoi_luong >= 0) is not false
    and ma_stt = upper(btrim(ma_stt)) and ma_stt <> ''
  limit 1;
  if not found then raise exception 'FAIL 1: no usable lenh_sx row'; end if;

  -- 1. A real change bumps version by exactly 1, and the audit row (AFTER trigger) already sees it.
  update public.lenh_sx set ghi_chu = coalesce(ghi_chu, '') || ' [007_verify]' where id = r.id returning version into v;
  if v is distinct from r.version + 1 then raise exception 'FAIL 1: version % -> %, want %', r.version, v, r.version + 1; end if;
  select count(*) into n from public.audit_log a
  where a.at = now() and a.tbl = 'lenh_sx' and a.row_id = r.id
    and (a.old->>'version')::int = r.version and (a.new->>'version')::int = r.version + 1;
  if n is distinct from 1 then raise exception 'FAIL 1: expected 1 audit row with old/new version %/%, found %', r.version, r.version + 1, n; end if;
  raise notice 'PASS 1: update bumped version % -> %, audit_log new holds the bumped version', r.version, v;

  -- 2. A no-op update keeps version and writes no audit row.
  update public.lenh_sx set ghi_chu = ghi_chu where id = r.id returning version into v;
  if v is distinct from r.version + 1 then raise exception 'FAIL 2: no-op update changed version to %', v; end if;
  select count(*) into n from public.audit_log a where a.at = now() and a.tbl = 'lenh_sx' and a.row_id = r.id;
  if n is distinct from 1 then raise exception 'FAIL 2: no-op update was logged (% audit rows, want 1)', n; end if;
  raise notice 'PASS 2: no-op update kept version % and wrote no audit row', v;

  -- 3a. An explicit version = 999 together with a real change still ends at old + 1.
  update public.lenh_sx set ghi_chu = ghi_chu || '+', version = 999 where id = r.id returning version into v;
  if v is distinct from r.version + 2 then raise exception 'FAIL 3: set version = 999 gave %, want %', v, r.version + 2; end if;
  -- 3b. Setting only version changes nothing: version stays, no audit row.
  update public.lenh_sx set version = 999 where id = r.id returning version into v;
  if v is distinct from r.version + 2 then raise exception 'FAIL 3: version-only update gave %, want %', v, r.version + 2; end if;
  select count(*) into n from public.audit_log a where a.at = now() and a.tbl = 'lenh_sx' and a.row_id = r.id;
  if n is distinct from 2 then raise exception 'FAIL 3: expected 2 audit rows so far, found %', n; end if;
  raise notice 'PASS 3: client-supplied version 999 ignored (version %)', v;

  -- 4. An update with a stale version changes 0 rows; the current version still works.
  update public.lenh_sx set ghi_chu = 'stale' where id = r.id and version = r.version;
  get diagnostics n = row_count;
  if n is distinct from 0 then raise exception 'FAIL 4: stale-version update changed % rows', n; end if;
  update public.lenh_sx set ghi_chu = 'fresh' where id = r.id and version = r.version + 2;
  get diagnostics n = row_count;
  if n is distinct from 1 then raise exception 'FAIL 4: current-version update changed % rows, want 1', n; end if;
  raise notice 'PASS 4: where version = stale -> 0 rows, where version = current -> 1 row';
end $$;

-- 1 on the other two tables. A new xuat_kho row starts at 0 even if the client sends the int maximum
-- (else the next update would fail with 22003), then bumps to 1; a ban_giao row bumps by 1.
do $$
declare k record; v int; b record;
begin
  select loai, ma_stt into k from public.lenh_sx where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' limit 1;
  insert into public.xuat_kho (loai, ma_stt, ghi_chu, version) values (k.loai, k.ma_stt, '007_verify', 2147483647)
  returning version into v;
  if v is distinct from 0 then raise exception 'FAIL 1x: insert with version 2147483647 stored %, want 0', v; end if;
  update public.xuat_kho set ghi_chu = '007_verify 2' where ghi_chu = '007_verify' returning version into v;
  if v is distinct from 1 then raise exception 'FAIL 1x: xuat_kho update gave version %, want 1', v; end if;

  select id, version into b from public.ban_giao where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' limit 1;
  if not found then raise exception 'FAIL 1b: ban_giao is empty, nothing to test with'; end if;
  update public.ban_giao set nguoi_nhan = coalesce(nguoi_nhan, '') || '+' where id = b.id returning version into v;
  if v is distinct from b.version + 1 then raise exception 'FAIL 1b: ban_giao version % -> %', b.version, v; end if;
  raise notice 'PASS 1x: xuat_kho insert with version 2147483647 -> 0, update -> 1; ban_giao +1';
end $$;

-- 5. Both views expose version, equal to the table's.
do $$
declare n int;
begin
  select count(*) into n from pg_attribute
  where attrelid in ('public.v_ban_giao'::regclass, 'public.v_xuat_kho'::regclass) and attname = 'version' and not attisdropped;
  if n is distinct from 2 then raise exception 'FAIL 5: % of the 2 views have a version column', n; end if;
  select count(*) into n from public.v_xuat_kho v join public.xuat_kho x using (id) where v.version = x.version and x.ghi_chu = '007_verify 2';
  if n is distinct from 1 then raise exception 'FAIL 5: v_xuat_kho.version does not match the table (% rows)', n; end if;
  raise notice 'PASS 5: v_xuat_kho and v_ban_giao expose version';
end $$;

rollback;
