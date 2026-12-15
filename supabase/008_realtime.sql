-- 008: private Realtime channels for working together. Needs 006 (schema private) and Supabase Realtime
-- (schema realtime with realtime.messages, realtime.topic(), realtime.send()).
-- Exactly two fixed topics:
--   kho:presence  Presence only (who is online / on which sổ)
--   kho:live      Broadcast: client events "focus" and "lock", and the server event "db" sent below.
--   1. RLS on realtime.messages: only signed-in, non-anonymous users may receive (SELECT policy) and
--      send / track (INSERT policy) on those two topics, for extensions broadcast and presence.
--   2. Broadcast from the database (Supabase's recommended way, instead of Postgres Changes): after every
--      INSERT / UPDATE / DELETE statement on lenh_sx, ban_giao, xuat_kho, ONE message per sổ (loai) touched:
--        realtime.send({"t": <table>, "op": <INSERT|UPDATE|DELETE>, "loai": <loai>}, 'db', 'kho:live', true)
--      No ids: clients just reload the page they show. A statement that touches 0 rows sends nothing.
--      An UPDATE counts the sổ of the old and the new rows (a row moved between sổ notifies both).
--      9 statement-level AFTER triggers (insert / update / delete x 3 tables), one shared function
--      private.kho_broadcast(). Postgres refuses transition tables on a trigger with more than one event
--      (proved in 007_verify check 0b), hence one trigger per event.
--      Statement-level AFTER triggers fire after all row-level AFTER triggers (audit_row) of the statement.
--      The function is security definer: the user firing it has no right to insert into realtime.messages
--      for itself (its INSERT policy needs realtime.topic(), which only the Realtime server sets).
--      A broadcast can never break a save: realtime.send() catches its own errors, and the whole send loop is
--      wrapped once more (missing function, Realtime not enabled, changed signature): any error becomes a
--      WARNING "kho_broadcast: ..." and the insert / update / delete goes on.
--      Messages leave only when the transaction commits (Realtime reads realtime.messages from the WAL).
--
-- OWNER, after applying:
--   * REQUIRED: Dashboard -> Realtime -> Settings: "Allow public access to channels" must be OFF. While it is
--     ON, anyone with the anon key can open a PUBLIC channel named kho:live and the policies below do not apply.
--     With it OFF only private channels work, and they obey these policies.
--   * Every channel in the app must be created with config: { private: true }, e.g.
--       supabase.channel('kho:live', { config: { private: true } })
--     and the client must be signed in (supabase.realtime.setAuth() is called by supabase-js on sign-in).
--   * realtime.messages is partitioned by day and Supabase keeps it about 72 h (3 days), then drops old
--     partitions. It is a delivery queue, not history: use audit_log for history.
--
-- LOCKS: CREATE TRIGGER briefly blocks writes on each of the 3 tables; the policies lock realtime.messages briefly.
-- Big statements: the transition tables hold every affected row of the statement (spills to disk if large);
-- only one message per sổ is sent, whatever the row count.
-- How to verify: run 008_verify.sql (proves the behaviour, rolls back), then smoke.sql (read-only).
-- Safe to re-run. Run in the Supabase SQL editor (role postgres).
begin;
set local lock_timeout = '5s';

-- 1. Who may receive / send on the two topics. (select ...) is evaluated once per statement.
drop policy if exists "kho receive" on realtime.messages;
create policy "kho receive" on realtime.messages for select to authenticated
  using (
    (select realtime.topic()) in ('kho:presence', 'kho:live')
    and realtime.messages.extension in ('broadcast', 'presence')
    and coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false) = false
  );
drop policy if exists "kho send" on realtime.messages;
create policy "kho send" on realtime.messages for insert to authenticated
  with check (
    (select realtime.topic()) in ('kho:presence', 'kho:live')
    and realtime.messages.extension in ('broadcast', 'presence')
    and coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false) = false
  );

-- 2. Broadcast from the database. new_rows / old_rows exist only in the triggers that declare them,
--    so each branch reads only the transition table(s) its own trigger has.
create or replace function private.kho_broadcast()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ds text[];
  l  text;
begin
  if tg_op = 'INSERT' then
    select array_agg(distinct n.loai) into ds from new_rows n;
  elsif tg_op = 'DELETE' then
    select array_agg(distinct o.loai) into ds from old_rows o;
  else
    select array_agg(distinct u.loai) into ds
    from (select o.loai from old_rows o union all select n.loai from new_rows n) u;
  end if;
  begin -- a broadcast must never break a save
    foreach l in array coalesce(ds, '{}') loop -- 0 rows: array_agg gives null, nothing is sent
      perform realtime.send(jsonb_build_object('t', tg_table_name, 'op', tg_op, 'loai', l), 'db', 'kho:live', true);
    end loop;
  exception when others then
    raise warning 'kho_broadcast: %', sqlerrm;
  end;
  return null; -- AFTER trigger: return value ignored
end;
$$;
revoke execute on function private.kho_broadcast() from public, anon, authenticated;

create or replace trigger kho_broadcast_ins after insert on public.lenh_sx  referencing new table as new_rows                     for each statement execute function private.kho_broadcast();
create or replace trigger kho_broadcast_upd after update on public.lenh_sx  referencing old table as old_rows new table as new_rows for each statement execute function private.kho_broadcast();
create or replace trigger kho_broadcast_del after delete on public.lenh_sx  referencing old table as old_rows                     for each statement execute function private.kho_broadcast();
create or replace trigger kho_broadcast_ins after insert on public.ban_giao referencing new table as new_rows                     for each statement execute function private.kho_broadcast();
create or replace trigger kho_broadcast_upd after update on public.ban_giao referencing old table as old_rows new table as new_rows for each statement execute function private.kho_broadcast();
create or replace trigger kho_broadcast_del after delete on public.ban_giao referencing old table as old_rows                     for each statement execute function private.kho_broadcast();
create or replace trigger kho_broadcast_ins after insert on public.xuat_kho referencing new table as new_rows                     for each statement execute function private.kho_broadcast();
create or replace trigger kho_broadcast_upd after update on public.xuat_kho referencing old table as old_rows new table as new_rows for each statement execute function private.kho_broadcast();
create or replace trigger kho_broadcast_del after delete on public.xuat_kho referencing old table as old_rows                     for each statement execute function private.kho_broadcast();

commit;
