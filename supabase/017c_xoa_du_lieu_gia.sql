-- 017c_xoa_du_lieu_gia.sql : removes exactly the fake rows of 017b and nothing else. NEEDS 021a (summary tables).
-- A fake row = Mã STT starting 'ZT' AND its mark (ghi_chu 'DỮ LIỆU THỬ'; for Bàn giao so_phieu_bg 'ZBG-...').
-- Each Run removes up to 20,000 fake Mã STT (newest first); on the test project a Run took 8-25 s, a few times over 60 s.
-- Run it again until the result says XONG. If the SQL tool says it timed out, the database usually still finishes the Run:
-- wait a minute, then Run again. If it keeps timing out, lower the number after "limit".
-- A fake Lệnh SX on which somebody added their own Bàn giao / Xuất kho line (without the mark) is KEPT together with all its
-- lines; it is counted in "giu_lai" for you to look at.
-- The audit, realtime-delete and summary-delete triggers are off ONLY inside the DO block (no audit_log growth); the summaries
-- are rebuilt once at its end, in the same transaction. Saving in the app waits while a Run is in progress.
set statement_timeout = 0;

do $$
declare
  t text;
begin
  foreach t in array array['xuat_kho', 'ban_giao', 'lenh_sx'] loop
    execute format('alter table public.%I disable trigger audit_row', t);
    execute format('alter table public.%I disable trigger kho_broadcast_del', t);
    execute format('alter table public.%I disable trigger bc_del', t);
  end loop;

  create temp table xoa on commit drop as
  select l.loai, l.ma_stt from public.lenh_sx l
  where l.ma_stt like 'ZT%' and l.ghi_chu = 'DỮ LIỆU THỬ'
    and not exists (select 1 from public.xuat_kho x where x.loai = l.loai and x.ma_stt = l.ma_stt and x.ghi_chu is distinct from 'DỮ LIỆU THỬ')
    and not exists (select 1 from public.ban_giao b where b.loai = l.loai and b.ma_stt = l.ma_stt and coalesce(b.so_phieu_bg, '') not like 'ZBG-%')
  order by l.ma_stt desc
  limit 20000;
  analyze xoa;

  delete from public.xuat_kho x using xoa d where x.loai = d.loai and x.ma_stt = d.ma_stt and x.ghi_chu = 'DỮ LIỆU THỬ';
  delete from public.ban_giao b using xoa d where b.loai = d.loai and b.ma_stt = d.ma_stt and b.so_phieu_bg like 'ZBG-%';
  delete from public.lenh_sx l using xoa d where l.loai = d.loai and l.ma_stt = d.ma_stt and l.ghi_chu = 'DỮ LIỆU THỬ';

  foreach t in array array['xuat_kho', 'ban_giao', 'lenh_sx'] loop
    execute format('alter table public.%I enable trigger audit_row', t);
    execute format('alter table public.%I enable trigger kho_broadcast_del', t);
    execute format('alter table public.%I enable trigger bc_del', t);
  end loop;
  perform private.bc_tinh_lai();
end $$;

-- Check: repeat while con_lai > giu_lai. triggers must all end with =O; tong_hop_lech must be 0.
with c as (
  select (select count(*) from public.lenh_sx where ma_stt like 'ZT%' and ghi_chu = 'DỮ LIỆU THỬ') as con_lai,
         (select count(*) from public.lenh_sx l where l.ma_stt like 'ZT%' and l.ghi_chu = 'DỮ LIỆU THỬ'
            and (exists (select 1 from public.xuat_kho x where x.loai = l.loai and x.ma_stt = l.ma_stt and x.ghi_chu is distinct from 'DỮ LIỆU THỬ')
              or exists (select 1 from public.ban_giao b where b.loai = l.loai and b.ma_stt = l.ma_stt and coalesce(b.so_phieu_bg, '') not like 'ZBG-%'))) as giu_lai
)
select case when c.con_lai > c.giu_lai then 'Bấm Run lần nữa' else 'XONG' end as viec_tiep, c.con_lai, c.giu_lai,
       (select sum(lech) from private.bc_kiem()) as tong_hop_lech,
       (select string_agg(distinct tgname || '=' || tgenabled::text, ', ') from pg_trigger
         where tgname in ('audit_row', 'kho_broadcast_del', 'bc_del') and not tgisinternal) as triggers
from c;

-- When XONG, give the space back. Run these ONE AT A TIME (each locks its table for a while: outside working hours).
-- vacuum full public.xuat_kho;
-- vacuum full public.ban_giao;
-- vacuum full public.lenh_sx;
-- vacuum full private.bc_xk;
-- vacuum full private.bc_ct;
