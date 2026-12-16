-- 017c_xoa_du_lieu_gia.sql : removes exactly the fake rows of 017b (Mã STT starting 'ZT', so_lenh_sx 'TEST-...') and nothing else.
-- Paste the WHOLE file, Run once. The audit trigger and the realtime delete broadcast are switched off ONLY inside this transaction,
-- so 30,000 fake deletes do not write 30,000 audit_log rows (that would grow the database again). They are back on at COMMIT.
-- Afterwards the files on disk stay big until the space is reused; to give it back run the 3 "vacuum full" lines, one at a time
-- (each locks its table for a few seconds: do it outside working hours).
set statement_timeout = 0; -- deleting hundreds of thousands of rows takes longer than the editor's default limit
begin;
alter table public.xuat_kho disable trigger audit_row;
alter table public.ban_giao disable trigger audit_row;
alter table public.lenh_sx  disable trigger audit_row;
alter table public.xuat_kho disable trigger kho_broadcast_del;
alter table public.ban_giao disable trigger kho_broadcast_del;
alter table public.lenh_sx  disable trigger kho_broadcast_del;

delete from public.xuat_kho where ma_stt like 'ZT%' and ghi_chu = 'DỮ LIỆU THỬ';
delete from public.ban_giao where ma_stt like 'ZT%';
delete from public.lenh_sx  where ma_stt like 'ZT%' and ghi_chu = 'DỮ LIỆU THỬ';

alter table public.xuat_kho enable trigger audit_row;
alter table public.ban_giao enable trigger audit_row;
alter table public.lenh_sx  enable trigger audit_row;
alter table public.xuat_kho enable trigger kho_broadcast_del;
alter table public.ban_giao enable trigger kho_broadcast_del;
alter table public.lenh_sx  enable trigger kho_broadcast_del;
commit;

-- Check: all three must be 0, and the triggers must be enabled (tgenabled = 'O').
select (select count(*) from public.lenh_sx where ma_stt like 'ZT%') as con_lai_lenh_sx,
       (select count(*) from public.xuat_kho where ma_stt like 'ZT%') as con_lai_xuat_kho,
       (select count(*) from public.ban_giao where ma_stt like 'ZT%') as con_lai_ban_giao,
       (select string_agg(distinct tgname || '=' || tgenabled::text, ', ') from pg_trigger
         where tgname in ('audit_row', 'kho_broadcast_del') and not tgisinternal) as triggers;

-- vacuum full public.xuat_kho;
-- vacuum full public.ban_giao;
-- vacuum full public.lenh_sx;
