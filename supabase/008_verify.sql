-- 008_verify: proves what 008_realtime.sql does, then ROLLS BACK. Nothing is broadcast: Realtime reads
-- realtime.messages from the WAL, so only committed messages go out, and this script never commits.
-- Run in the Supabase SQL editor (role postgres) after 008.
--
-- realtime.messages is partitioned by day (on inserted_at). The parent is queryable, and rows this transaction
-- inserted are visible to it, so the checks read it directly. Messages of THIS transaction are picked by
-- inserted_at = now() at whole-second precision (the column keeps only seconds), so they are found with a one-second
-- window around the transaction start (localtimestamp), not with an exact = now().
-- Each case runs inside a SAVEPOINT that is rolled back afterwards, so every case sees only its own messages.
-- If today's partition is missing, realtime.send() only raises a WARNING "ErrorSendingBroadcastMessage" and
-- the counts below are 0: the FAIL then comes with that WARNING above it.
--
-- The writes run as role authenticated with a fake signed-in user (as the app does); the message checks run
-- as postgres again (RESET ROLE), because reading realtime.messages is not something the app user may do.
-- Result: "Success. No rows returned" = every check passed. Any failed check stops the script with "FAIL".
begin;

-- 1. Policies exist with the expected definitions, and no other policy is on realtime.messages
--    (permissive policies are OR-ed: one broad leftover policy would open everything).
do $$
declare p record; n int := 0;
begin
  for p in select * from pg_policies where schemaname = 'realtime' and tablename = 'messages'
                                      and policyname not in ('kho receive', 'kho send') loop
    raise exception 'FAIL 1: unexpected policy "%" on realtime.messages: % to % using % check %',
      p.policyname, p.cmd, p.roles, p.qual, p.with_check;
  end loop;
  for p in select * from pg_policies where schemaname = 'realtime' and tablename = 'messages'
                                      and policyname in ('kho receive', 'kho send') loop
    n := n + 1;
    if p.roles <> '{authenticated}' or p.permissive <> 'PERMISSIVE'
       or (p.policyname = 'kho receive' and (p.cmd <> 'SELECT' or p.qual is null or p.with_check is not null))
       or (p.policyname = 'kho send'    and (p.cmd <> 'INSERT' or p.with_check is null)) then
      raise exception 'FAIL 1: policy "%" is % to % using % check %', p.policyname, p.cmd, p.roles, p.qual, p.with_check;
    end if;
    if not (coalesce(p.qual, p.with_check) like '%realtime.topic()%'
        and coalesce(p.qual, p.with_check) like '%''kho:presence''%'
        and coalesce(p.qual, p.with_check) like '%''kho:live''%'
        and coalesce(p.qual, p.with_check) like '%extension%''broadcast''%''presence''%'
        and coalesce(p.qual, p.with_check) like '%is_anonymous%') then
      raise exception 'FAIL 1: policy "%" has an unexpected expression: %', p.policyname, coalesce(p.qual, p.with_check);
    end if;
    raise notice 'PASS 1: policy "%" % to authenticated: %', p.policyname, p.cmd, coalesce(p.qual, p.with_check);
  end loop;
  if n is distinct from 2 then raise exception 'FAIL 1: found % of the 2 policies on realtime.messages', n; end if;
  raise notice 'PASS 1: no other policy on realtime.messages';
end $$;

-- 2. The 9 triggers exist: AFTER, statement level, one event each, with the right transition tables.
do $$
declare n int;
begin
  select count(*) into n from pg_trigger t
  where t.tgfoid = 'private.kho_broadcast()'::regprocedure and not t.tgisinternal
    and t.tgrelid in ('public.lenh_sx'::regclass, 'public.ban_giao'::regclass, 'public.xuat_kho'::regclass)
    and t.tgtype & 1 = 0 and t.tgtype & 2 = 0 and t.tgtype & 64 = 0   -- statement level, not BEFORE, not INSTEAD OF
    and ((t.tgname = 'kho_broadcast_ins' and t.tgtype & 28 = 4  and t.tgoldtable is null       and t.tgnewtable = 'new_rows')
      or (t.tgname = 'kho_broadcast_upd' and t.tgtype & 28 = 16 and t.tgoldtable = 'old_rows' and t.tgnewtable = 'new_rows')
      or (t.tgname = 'kho_broadcast_del' and t.tgtype & 28 = 8  and t.tgoldtable = 'old_rows' and t.tgnewtable is null));
  if n is distinct from 9 then raise exception 'FAIL 2: expected 9 statement-level kho_broadcast triggers, found %', n; end if;
  raise notice 'PASS 2: 9 AFTER ... FOR EACH STATEMENT triggers (ins/upd/del x 3 tables) with transition tables';
end $$;

-- Test data: the first 2 sổ (A, B) that have a lenh_sx row the 006 CHECK accepts.
-- The same query is repeated in every block below (it returns the same rows each time).
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a8","email":"verify-008@example.invalid","role":"authenticated","is_anonymous":false}', true);

-- 3. INSERT of 2 rows in one sổ = exactly 1 message.
savepoint c3;
set local role authenticated;
do $$
declare k record;
begin
  select loai, min(ma_stt) as ma_stt into k from public.lenh_sx
  where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' group by loai order by loai limit 1;
  insert into public.xuat_kho (loai, ma_stt, ghi_chu) values (k.loai, k.ma_stt, '008_verify'), (k.loai, k.ma_stt, '008_verify');
end $$;
reset role;
do $$
declare a text; n int;
begin
  select loai into a from public.lenh_sx where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' group by loai order by loai limit 1;
  select count(*) into n from realtime.messages m where m.inserted_at between date_trunc('second', localtimestamp) and date_trunc('second', localtimestamp) + interval '1 second';
  if n is distinct from 1 then raise exception 'FAIL 3: 2-row insert produced % messages, want 1', n; end if;
  select count(*) into n from realtime.messages m
  where m.inserted_at between date_trunc('second', localtimestamp) and date_trunc('second', localtimestamp) + interval '1 second' and m.topic = 'kho:live' and m.event = 'db' and m.extension = 'broadcast' and m.private
    and m.payload->>'t' = 'xuat_kho' and m.payload->>'op' = 'INSERT' and m.payload->>'loai' = a and not m.payload ? 'ids';
  if n is distinct from 1 then raise exception 'FAIL 3: the message is not {t: xuat_kho, op: INSERT, loai: %} on private kho:live / db', a; end if;
  raise notice 'PASS 3: 2-row insert in sổ % -> 1 message on kho:live, event db', a;
end $$;
rollback to savepoint c3;

-- 4. Statements touching 0 rows (insert, update, delete) send nothing.
savepoint c4;
set local role authenticated;
do $$
begin
  insert into public.xuat_kho (loai, ma_stt) select loai, ma_stt from public.lenh_sx where false;
  update public.xuat_kho set ghi_chu = 'x' where false;
  delete from public.xuat_kho where false;
end $$;
reset role;
do $$
declare n int;
begin
  select count(*) into n from realtime.messages m where m.inserted_at between date_trunc('second', localtimestamp) and date_trunc('second', localtimestamp) + interval '1 second';
  if n is distinct from 0 then raise exception 'FAIL 4: 0-row statements produced % messages', n; end if;
  raise notice 'PASS 4: 0-row insert / update / delete -> no message';
end $$;
rollback to savepoint c4;

-- 5. INSERT, UPDATE, DELETE touching 2 sổ = 2 messages each (one per sổ).
-- One top-level DO block per operation: messages written inside a DO block are read back by a LATER statement,
-- exactly like check 3 (reading them inside the same DO block that wrote them finds none).
savepoint c5;
set local role authenticated;
do $$
begin
  insert into public.xuat_kho (loai, ma_stt, ghi_chu)
  select loai, min(ma_stt), '008_verify' from public.lenh_sx
  where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' group by loai order by loai limit 2;
end $$;
reset role;
do $$
declare ab text[]; n int;
begin
  select array_agg(loai order by loai) into ab from (
    select loai from public.lenh_sx where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' group by loai order by loai limit 2) t;
  if cardinality(ab) < 2 then raise exception 'FAIL 5: need 2 sổ in lenh_sx, found %', ab; end if;
  select count(*) into n from realtime.messages m
  where m.inserted_at between date_trunc('second', localtimestamp) and date_trunc('second', localtimestamp) + interval '1 second' and m.topic = 'kho:live' and m.event = 'db'
    and m.payload->>'t' = 'xuat_kho' and m.payload->>'op' = 'INSERT' and m.payload->>'loai' = any (ab);
  if n is distinct from 2 then raise exception 'FAIL 5: INSERT touching sổ % produced % messages, want 2', ab, n; end if;
  raise notice 'PASS 5a: insert over sổ % -> 2 messages (one per sổ)', ab;
end $$;
set local role authenticated;
do $$
begin
  update public.xuat_kho set ghi_chu = '008_verify 2' where ghi_chu = '008_verify';
end $$;
reset role;
do $$
declare ab text[]; n int;
begin
  select array_agg(loai order by loai) into ab from (
    select loai from public.lenh_sx where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' group by loai order by loai limit 2) t;
  select count(*) into n from realtime.messages m
  where m.inserted_at between date_trunc('second', localtimestamp) and date_trunc('second', localtimestamp) + interval '1 second' and m.topic = 'kho:live' and m.event = 'db'
    and m.payload->>'t' = 'xuat_kho' and m.payload->>'op' = 'UPDATE' and m.payload->>'loai' = any (ab);
  if n is distinct from 2 then raise exception 'FAIL 5: UPDATE touching sổ % produced % messages, want 2', ab, n; end if;
  raise notice 'PASS 5b: update over sổ % -> 2 messages (one per sổ)', ab;
end $$;
set local role authenticated;
do $$
begin
  delete from public.xuat_kho where ghi_chu = '008_verify 2';
end $$;
reset role;
do $$
declare ab text[]; n int;
begin
  select array_agg(loai order by loai) into ab from (
    select loai from public.lenh_sx where ma_stt = upper(btrim(ma_stt)) and ma_stt <> '' group by loai order by loai limit 2) t;
  select count(*) into n from realtime.messages m
  where m.inserted_at between date_trunc('second', localtimestamp) and date_trunc('second', localtimestamp) + interval '1 second' and m.topic = 'kho:live' and m.event = 'db'
    and m.payload->>'t' = 'xuat_kho' and m.payload->>'op' = 'DELETE' and m.payload->>'loai' = any (ab);
  if n is distinct from 2 then raise exception 'FAIL 5: DELETE touching sổ % produced % messages, want 2', ab, n; end if;
  select count(*) into n from realtime.messages m where m.inserted_at between date_trunc('second', localtimestamp) and date_trunc('second', localtimestamp) + interval '1 second';
  if n is distinct from 6 then raise exception 'FAIL 5: % messages in total, want 6', n; end if;
  raise notice 'PASS 5c: delete over sổ % -> 2 messages; 6 messages in total', ab;
end $$;
rollback to savepoint c5;

-- 6-9. The access rule itself, as Realtime applies it: Realtime sets realtime.topic for the channel and runs
-- the check as the user (INSERT = send / track, SELECT = receive). Each case in its own savepoint.
-- An insert needs today's partition of realtime.messages (Realtime creates them ahead).

-- 6. Signed-in, non-anonymous user on kho:live: can send, and can receive.
savepoint a6;
select set_config('realtime.topic', 'kho:live', true);
set local role authenticated;
do $$
declare n int;
begin
  insert into realtime.messages (topic, extension, event, payload, private)
  values ('kho:live', 'broadcast', '008_verify', '{}', true);
  select count(*) into n from realtime.messages m where m.inserted_at between date_trunc('second', localtimestamp) and date_trunc('second', localtimestamp) + interval '1 second' and m.event = '008_verify';
  if n is distinct from 1 then raise exception 'FAIL 6: the user cannot read back its own message (% rows)', n; end if;
  raise notice 'PASS 6: authenticated user on kho:live can send and receive';
end $$;
rollback to savepoint a6;

-- 7. The same user on another topic: refused (42501).
savepoint a7;
select set_config('realtime.topic', 'kho:other', true);
set local role authenticated;
do $$
begin
  insert into realtime.messages (topic, extension, event, payload, private)
  values ('kho:other', 'broadcast', '008_verify', '{}', true);
  raise exception 'FAIL 7: authenticated user could send on topic kho:other';
exception when insufficient_privilege then
  raise notice 'PASS 7: topic kho:other refused (42501)';
end $$;
rollback to savepoint a7;

-- 8. Role anon (not signed in) on kho:live: refused.
savepoint a8;
select set_config('realtime.topic', 'kho:live', true);
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
do $$
begin
  insert into realtime.messages (topic, extension, event, payload, private)
  values ('kho:live', 'broadcast', '008_verify', '{}', true);
  raise exception 'FAIL 8: anon could send on kho:live';
exception when insufficient_privilege then
  raise notice 'PASS 8: anon refused on kho:live (42501)';
end $$;
rollback to savepoint a8;

-- 9. Anonymous sign-in (role authenticated, is_anonymous true) on kho:live: cannot send, receives nothing.
savepoint a9;
select set_config('realtime.topic', 'kho:live', true);
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a9","role":"authenticated","is_anonymous":true}', true);
set local role authenticated;
do $$
declare n int;
begin
  select count(*) into n from realtime.messages;
  if n is distinct from 0 then raise exception 'FAIL 9: anonymous user can read % messages', n; end if;
  begin
    insert into realtime.messages (topic, extension, event, payload, private)
    values ('kho:live', 'broadcast', '008_verify', '{}', true);
    raise exception 'FAIL 9: anonymous user could send on kho:live';
  exception when insufficient_privilege then
    raise notice 'PASS 9: anonymous user reads 0 messages and cannot send (42501)';
  end;
end $$;
rollback to savepoint a9;

rollback;
