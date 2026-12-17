-- 021a: summary tables for the reports, kept up to date by statement triggers. STEP 1 of 4 (021a, 021b, 021c, 021d).
-- Changes no data. Re-running is harmless. Writes made between this step and 021b are already recorded.
--   private.bc_xk : Xuất kho grouped by sổ + day + Số PXK + Tham chiếu + Mã CT + Tên CT + loại hình (dashboard, day, month, phiếu)
--   private.bc_ct : Lệnh SX grouped by sổ + block of 250 ids + Mã CT + Tên CT + "còn lại > 0" (Tình hình). The block keeps a save
--                   cheap however many lines one Mã CT has.
-- A write deletes and recomputes only the groups it touched: (sổ, day) of bc_xk and (sổ, id block) of bc_ct.
-- All writers take ONE advisory lock before recomputing, so two saves cannot overwrite each other's groups or deadlock on them.
-- UNDO (after running the UNDO of 021c):
--   do $$ declare t text; o text; begin foreach t in array array['lenh_sx','ban_giao','xuat_kho'] loop
--     foreach o in array array['ins','upd','del','trunc'] loop execute format('drop trigger if exists bc_%s on public.%I', o, t); end loop; end loop; end $$;
--   drop function private.bc_trg(), private.bc_tinh(jsonb, jsonb), private.bc_tinh_lai(), private.bc_kiem();
--   drop view private.v_bc_xk, private.v_bc_ct; drop table private.bc_xk, private.bc_ct;
--   drop index public.lenh_sx_khoi_idx;
begin;
set local lock_timeout = '10s';

create table if not exists private.bc_xk (
  loai text not null, ngay_xk date, so_pxk text, tham_chieu text, ma_ct text, ten_ct text, lhx text,
  so_dong bigint not null, sl numeric, kl numeric not null);
create index if not exists bc_xk_ngay_idx on private.bc_xk (ngay_xk, loai);
create table if not exists private.bc_ct (
  loai text not null, khoi bigint not null, ma_ct text, ten_ct text, con boolean not null, so_dong bigint not null,
  sl_lenh numeric not null, sl_bg numeric not null, sl_xuat numeric not null, kl_lenh numeric not null, kl_xuat numeric not null);
create index if not exists bc_ct_khoi_idx on private.bc_ct (khoi, loai);
create index if not exists lenh_sx_khoi_idx on public.lenh_sx ((id / 250), loai);
revoke all on private.bc_xk, private.bc_ct from public, anon, authenticated;

-- The one definition of each summary: used to recompute a group, to rebuild and to verify.
create or replace view private.v_bc_xk as
select x.loai, x.ngay_xk, x.so_pxk, x.tham_chieu, l.ma_ct, l.ten_ct, x.loai_hinh_xuat as lhx,
       count(*) as so_dong, sum(l.so_luong) as sl, sum(coalesce(l.so_luong, 0) * coalesce(l.trong_luong_rieng, 0)) as kl
from public.xuat_kho x left join public.lenh_sx l on l.loai = x.loai and l.ma_stt = x.ma_stt
group by x.loai, x.ngay_xk, x.so_pxk, x.tham_chieu, l.ma_ct, l.ten_ct, x.loai_hinh_xuat;

create or replace view private.v_bc_ct as
select s.loai, s.khoi, s.ma_ct, s.ten_ct, s.con, count(*) as so_dong, sum(s.sl) as sl_lenh, sum(s.sl * s.nbg) as sl_bg,
       sum(s.sl * s.nxk) as sl_xuat, sum(s.sl * s.tlr) as kl_lenh, sum(s.sl * s.tlr * s.nxk) as kl_xuat
from (select l.loai, l.id / 250 as khoi, l.ma_ct, l.ten_ct, coalesce(l.so_luong, 0) as sl, coalesce(l.trong_luong_rieng, 0) as tlr, b.n as nbg, x.n as nxk,
             coalesce(l.so_luong, 0) * (1 - x.n) > 0 as con
      from public.lenh_sx l
      cross join lateral (select count(*) as n from public.ban_giao bb where bb.loai = l.loai and bb.ma_stt = l.ma_stt) b
      cross join lateral (select count(*) as n from public.xuat_kho xx where xx.loai = l.loai and xx.ma_stt = l.ma_stt) x) s
group by s.loai, s.khoi, s.ma_ct, s.ten_ct, s.con;
revoke all on private.v_bc_xk, private.v_bc_ct from public, anon, authenticated;

-- Recompute groups. p_ngay: [[loai, day or null], ...]; p_ct: [[loai, Lệnh SX id / 250], ...].
create or replace function private.bc_tinh(p_ngay jsonb, p_ct jsonb)
returns void
language plpgsql security definer set search_path = '' set plan_cache_mode = force_custom_plan as $$
declare r record;
begin
  if p_ngay is null and p_ct is null then return; end if;
  perform pg_advisory_xact_lock(hashtextextended('kho.bc', 0)); -- the statements below see what the previous holder committed
  for r in select j->>0 as loai, (j->>1)::date as ngay from jsonb_array_elements(p_ngay) j loop
    delete from private.bc_xk b where b.loai = r.loai and (b.ngay_xk = r.ngay or (r.ngay is null and b.ngay_xk is null));
    insert into private.bc_xk
    select * from private.v_bc_xk v where v.loai = r.loai and (v.ngay_xk = r.ngay or (r.ngay is null and v.ngay_xk is null));
  end loop;
  for r in select j->>0 as loai, (j->>1)::bigint as khoi from jsonb_array_elements(p_ct) j loop
    delete from private.bc_ct b where b.loai = r.loai and b.khoi = r.khoi;
    insert into private.bc_ct select * from private.v_bc_ct v where v.loai = r.loai and v.khoi = r.khoi;
  end loop;
end $$;

-- Full rebuild (first fill, or after triggers were switched off).
create or replace function private.bc_tinh_lai()
returns void
language plpgsql security definer set search_path = '' set work_mem = '64MB' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('kho.bc', 0));
  delete from private.bc_xk;
  insert into private.bc_xk select * from private.v_bc_xk;
  delete from private.bc_ct;
  insert into private.bc_ct select * from private.v_bc_ct;
end $$;

-- Verify: 0 rows different in each table means the summaries equal the raw data.
create or replace function private.bc_kiem()
returns table (bang text, lech bigint)
language sql stable security definer set search_path = '' set work_mem = '64MB' as $$
  select 'bc_xk', count(*) from (
    (select * from private.bc_xk except all select * from private.v_bc_xk)
    union all (select * from private.v_bc_xk except all select * from private.bc_xk)) d
  union all
  select 'bc_ct', count(*) from (
    (select * from private.bc_ct except all select * from private.v_bc_ct)
    union all (select * from private.v_bc_ct except all select * from private.bc_ct)) d;
$$;

-- The keys of the rows a statement touched. Updates that change no summarised column are skipped.
create or replace function private.bc_trg()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_ngay jsonb; v_ct jsonb;
begin
  if tg_op = 'TRUNCATE' then
    perform private.bc_tinh_lai();
    return null;
  end if;

  if tg_table_name = 'xuat_kho' then
    if tg_op = 'INSERT' then
      select jsonb_agg(distinct jsonb_build_array(n.loai, n.ngay_xk)), jsonb_agg(distinct jsonb_build_array(n.loai, l.id / 250))
      into v_ngay, v_ct from new_rows n join public.lenh_sx l on l.loai = n.loai and l.ma_stt = n.ma_stt;
    elsif tg_op = 'DELETE' then
      select jsonb_agg(distinct jsonb_build_array(o.loai, o.ngay_xk)), jsonb_agg(distinct jsonb_build_array(o.loai, l.id / 250))
      into v_ngay, v_ct from old_rows o left join public.lenh_sx l on l.loai = o.loai and l.ma_stt = o.ma_stt;
    else
      with o as (select id, loai, ma_stt, ngay_xk, so_pxk, tham_chieu, loai_hinh_xuat from old_rows),
           n as (select id, loai, ma_stt, ngay_xk, so_pxk, tham_chieu, loai_hinh_xuat from new_rows),
           d as ((select * from o except select * from n) union all (select * from n except select * from o))
      select jsonb_agg(distinct jsonb_build_array(d.loai, d.ngay_xk)), jsonb_agg(distinct jsonb_build_array(d.loai, l.id / 250))
      into v_ngay, v_ct from d left join public.lenh_sx l on l.loai = d.loai and l.ma_stt = d.ma_stt;
    end if;

  elsif tg_table_name = 'ban_giao' then
    if tg_op = 'INSERT' then
      select jsonb_agg(distinct jsonb_build_array(n.loai, l.id / 250))
      into v_ct from new_rows n join public.lenh_sx l on l.loai = n.loai and l.ma_stt = n.ma_stt;
    elsif tg_op = 'DELETE' then
      select jsonb_agg(distinct jsonb_build_array(o.loai, l.id / 250))
      into v_ct from old_rows o join public.lenh_sx l on l.loai = o.loai and l.ma_stt = o.ma_stt;
    else
      with o as (select id, loai, ma_stt from old_rows), n as (select id, loai, ma_stt from new_rows),
           d as ((select * from o except select * from n) union all (select * from n except select * from o))
      select jsonb_agg(distinct jsonb_build_array(d.loai, l.id / 250))
      into v_ct from d join public.lenh_sx l on l.loai = d.loai and l.ma_stt = d.ma_stt;
    end if;

  else -- lenh_sx
    if tg_op = 'INSERT' then
      select jsonb_agg(distinct jsonb_build_array(n.loai, n.id / 250)) into v_ct from new_rows n;
    elsif tg_op = 'DELETE' then
      select jsonb_agg(distinct jsonb_build_array(o.loai, o.id / 250)) into v_ct from old_rows o;
    else
      with o as (select id, loai, ma_stt, ma_ct, ten_ct, so_luong, trong_luong_rieng from old_rows),
           n as (select id, loai, ma_stt, ma_ct, ten_ct, so_luong, trong_luong_rieng from new_rows),
           d as ((select * from o except select * from n) union all (select * from n except select * from o))
      select (select jsonb_agg(distinct jsonb_build_array(d.loai, d.id / 250)) from d),
             (select jsonb_agg(distinct jsonb_build_array(x.loai, x.ngay_xk))
              from d join public.xuat_kho x on x.loai = d.loai and x.ma_stt = d.ma_stt)
      into v_ct, v_ngay;
    end if;
  end if;

  perform private.bc_tinh(v_ngay, v_ct);
  return null;
end $$;
revoke execute on function private.bc_tinh(jsonb, jsonb), private.bc_tinh_lai(), private.bc_kiem(), private.bc_trg()
  from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['lenh_sx', 'ban_giao', 'xuat_kho'] loop
    execute format('create or replace trigger bc_ins after insert on public.%I referencing new table as new_rows for each statement execute function private.bc_trg()', t);
    execute format('create or replace trigger bc_upd after update on public.%I referencing old table as old_rows new table as new_rows for each statement execute function private.bc_trg()', t);
    execute format('create or replace trigger bc_del after delete on public.%I referencing old table as old_rows for each statement execute function private.bc_trg()', t);
    execute format('create or replace trigger bc_trunc after truncate on public.%I for each statement execute function private.bc_trg()', t);
  end loop;
end $$;
commit;
