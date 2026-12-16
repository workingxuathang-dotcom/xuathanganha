-- 017_du_lieu_test.sql : FAKE data for load-speed tests. ONLY for a separate TEST project. Never run it on the real one.
--
-- It refuses to run when lenh_sx holds any row this file did not make (so_lenh_sx not starting with 'TEST-').
-- Each Run adds one batch of 25,000 Mã STT (= 25,000 Lệnh SX + 25,000 Bàn giao + 25,000 Xuất kho rows) and shows the
-- database size. Press Run again until the result says DỪNG. It stops adding at 440 MB (about 450 MB in the end). The insert audit trigger is switched off while adding,
-- so the space is data, not audit log.
-- Paste the WHOLE file into the SQL editor and Run.
set statement_timeout = 0;

do $$
declare
  batch constant int := 25000;
  start int;
begin
  if exists (select 1 from public.lenh_sx where coalesce(so_lenh_sx, '') not like 'TEST-%') then
    raise exception 'DỪNG: database này có dữ liệu thật, không chạy file test ở đây.';
  end if;
  if pg_database_size(current_database()) >= 440 * 1024 * 1024 then
    return; -- full enough
  end if;
  alter table public.lenh_sx disable trigger audit_ins; alter table public.ban_giao disable trigger audit_ins; alter table public.xuat_kho disable trigger audit_ins;
  select count(*) into start from public.lenh_sx;

  insert into public.lenh_sx (loai, ma_stt, so_lenh_sx, ngay_ban_hanh, so_lan_ban_hanh, ma_ct, ten_ct, hang_muc,
    don_vi_gia_cong, loai_hinh_sx, chung_loai, ten_mat_hang, quy_cach, chieu_dai, dvt, so_luong, trong_luong_rieng,
    tong_khoi_luong, ghi_chu)
  select (array['XCT','DC','GCN'])[1 + n % 3], 'T' || (100000 + n), 'TEST-' || (n / 20), date '2024-01-01' + (n % 1080), '1',
    'CT-' || lpad((n % 60)::text, 3, '0'), 'Công trình thử ' || (n % 60), 'Hạng mục ' || (n % 8), 'Xưởng ' || (n % 5),
    'Sản xuất', 'Thép tổ hợp', 'Cấu kiện thử ' || (n % 200), 'PL' || (6 + n % 20) || '*' || (100 + n % 400),
    (1000 + n % 11000)::text, 'Cấu kiện', 1 + n % 40, 10 + (n % 900) / 3.0, (1 + n % 40) * (10 + (n % 900) / 3.0), null
  from generate_series(start + 1, start + batch) n;

  insert into public.ban_giao (loai, ma_stt, so_phieu_bg, muc_dich_bg, ngay_bg, muc_dich, nguoi_giao, nguoi_nhan)
  select (array['XCT','DC','GCN'])[1 + n % 3], 'T' || (100000 + n), 'BG-' || (n / 15), 'Nhập kho', date '2024-01-03' + (n % 1080),
    'Thành phẩm', 'Người giao ' || (n % 12), 'Người nhận ' || (n % 9)
  from generate_series(start + 1, start + batch) n;

  insert into public.xuat_kho (loai, ma_stt, tham_chieu, ngay_xk, so_pxk, loai_hinh_xuat, hinh_thuc_xuat, ghi_chu,
    so_lenh_xuat, bo_phan_nhan, so_xe, nguoi_lap_phieu, thu_kho)
  select (array['XCT','DC','GCN'])[1 + n % 3], 'T' || (100000 + n), 'TC' || (n / 30), date '2024-01-05' + (n % 1080),
    'AH' || to_char(date '2024-01-05' + (n % 1080), 'YY/MM') || '-' || lpad((n % 900 + 1)::text, 3, '0'),
    'Xuất công trình', 'Xuất bán', null, 'LX-' || (n / 30), 'Đội ' || (n % 14), '51C-' || (10000 + n % 90000),
    'Người lập ' || (n % 6), 'Thủ kho ' || (n % 4)
  from generate_series(start + 1, start + batch) n;
  alter table public.lenh_sx enable trigger audit_ins; alter table public.ban_giao enable trigger audit_ins; alter table public.xuat_kho enable trigger audit_ins;
end $$;

analyze public.lenh_sx;
analyze public.ban_giao;
analyze public.xuat_kho;

select case when pg_database_size(current_database()) >= 440 * 1024 * 1024 then 'DỪNG: đủ rồi' else 'Bấm Run lần nữa' end as viec_tiep,
       pg_size_pretty(pg_database_size(current_database())) as dung_luong,
       (select count(*) from public.lenh_sx) as dong_lenh_sx,
       (select count(*) from public.ban_giao) as dong_ban_giao,
       (select count(*) from public.xuat_kho) as dong_xuat_kho;
