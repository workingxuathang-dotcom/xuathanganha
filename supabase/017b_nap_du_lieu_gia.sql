-- 017b_nap_du_lieu_gia.sql : adds FAKE rows to THIS database (the real one) to test load speed. Delete them later with 017c_xoa_du_lieu_gia.sql.
-- NEEDS 021a and 021b (summary tables) to be applied first.
--
-- HOW THE FAKE ROWS ARE MARKED (so 017c removes exactly them and nothing else):
--   lenh_sx.ma_stt 'ZT100001'...  (ban_giao and xuat_kho rows carry the same Mã STT), lenh_sx.so_lenh_sx 'TEST-...',
--   lenh_sx / xuat_kho ghi_chu 'DỮ LIỆU THỬ', ban_giao.so_phieu_bg 'ZBG-...'
--   Their Số PXK is 'ZZyy/mm-NNN' (never 'AH...'), so the real phiếu numbering and the floors in so_pxk_san are NOT touched,
--   and the "Mã STT gợi ý" (T + largest + 1) is not disturbed either.
--   Like real data, 25 lines in a row share one phiếu, day, Mã CT and sổ.
-- SIZE: each Run adds ONE batch of 20,000 Mã STT (= rows in each of the 3 tables, about 25 MB). It adds nothing once the database
--   (indexes and summary tables included) is 420 MB or more, so it ends below about 450 MB (500 MB = read-only).
--   Run it again and again until the result says DỪNG.
-- SPEED: the summary triggers are switched off while adding and the summaries are rebuilt once at the end of the Run (same
--   transaction, so they are never wrong). On the test project a Run took 10-37 s. If the SQL tool says it timed out, the
--   database usually still finishes the Run: wait a minute and check the size before running again. If it keeps timing out, lower "batch".
-- WHILE THE FAKE ROWS EXIST: the Báo cáo numbers (tons, phiếu counts, charts) include them. Tell the staff, then run 017c.
-- AUDIT LOG: the audit_ins trigger (010) logs every INSERT, so it is switched off inside the DO block below and back on at its end
-- (one transaction: an error rolls the switch back). Without this the fake rows also fill audit_log.
-- While a Run is in progress, saving in the app waits for it to finish.
set statement_timeout = 0;

do $$
declare
  batch constant int := 20000;
  start int;
  t text;
begin
  if pg_database_size(current_database()) >= 420 * 1024 * 1024 then
    return; -- full enough
  end if;
  foreach t in array array['lenh_sx', 'ban_giao', 'xuat_kho'] loop
    execute format('alter table public.%I disable trigger audit_ins', t);
    execute format('alter table public.%I disable trigger bc_ins', t);
  end loop;
  select coalesce(max(substr(ma_stt, 3)::int) - 100000, 0) into start from public.lenh_sx where ma_stt ~ '^ZT[0-9]+$';

  insert into public.lenh_sx (loai, ma_stt, so_lenh_sx, ngay_ban_hanh, so_lan_ban_hanh, ma_ct, ten_ct, hang_muc,
    don_vi_gia_cong, loai_hinh_sx, chung_loai, ten_mat_hang, quy_cach, chieu_dai, dvt, so_luong, trong_luong_rieng,
    tong_khoi_luong, ghi_chu)
  select (array['XCT','DC','GCN'])[1 + (n / 25) % 3], 'ZT' || (100000 + n), 'TEST-' || (n / 20), date '2024-01-01' + ((n / 25) % 1000), '1',
    'ZCT-' || lpad(((n / 25) % 60)::text, 3, '0'), 'Công trình thử ' || ((n / 25) % 60), 'Hạng mục ' || (n % 8), 'Xưởng ' || (n % 5),
    'Sản xuất', 'Thép tổ hợp',
    (array['Dầm','Cột','Kèo','Xà gồ','Giằng','Bản mã','Sườn','Cầu thang'])[1 + n % 8] || ' thử ' || (n % 997),
    'PL' || (6 + n % 20) || '*' || (100 + n % 400), (1000 + n % 11000)::text, 'Cấu kiện', 1 + n % 40, 10 + (n % 900) / 3.0,
    (1 + n % 40) * (10 + (n % 900) / 3.0), 'DỮ LIỆU THỬ'
  from generate_series(start + 1, start + batch) n;

  insert into public.ban_giao (loai, ma_stt, so_phieu_bg, muc_dich_bg, ngay_bg, muc_dich, nguoi_giao, nguoi_nhan)
  select (array['XCT','DC','GCN'])[1 + (n / 25) % 3], 'ZT' || (100000 + n), 'ZBG-' || (n / 15), 'Nhập kho', date '2024-01-03' + ((n / 25) % 1000),
    'Thành phẩm', 'Người giao ' || (n % 12), 'Người nhận ' || (n % 9)
  from generate_series(start + 1, start + batch) n;

  insert into public.xuat_kho (loai, ma_stt, tham_chieu, ngay_xk, so_pxk, loai_hinh_xuat, hinh_thuc_xuat, ghi_chu,
    so_lenh_xuat, bo_phan_nhan, so_xe, nguoi_lap_phieu, thu_kho)
  select (array['XCT','DC','GCN'])[1 + (n / 25) % 3], 'ZT' || (100000 + n), 'ZTC' || (n / 25), date '2024-01-05' + ((n / 25) % 1000),
    'ZZ' || to_char(date '2024-01-05' + ((n / 25) % 1000), 'YY/MM') || '-' || lpad(((n / 25) % 900 + 1)::text, 3, '0'),
    'Xuất công trình', 'Xuất bán', 'DỮ LIỆU THỬ', 'ZLX-' || (n / 25), 'Đội ' || (n % 14), '51C-' || (10000 + n % 90000),
    'Người lập ' || (n % 6), 'Thủ kho ' || (n % 4)
  from generate_series(start + 1, start + batch) n;

  foreach t in array array['lenh_sx', 'ban_giao', 'xuat_kho'] loop
    execute format('alter table public.%I enable trigger audit_ins', t);
    execute format('alter table public.%I enable trigger bc_ins', t);
  end loop;
  perform private.bc_tinh_lai();
end $$;

analyze public.lenh_sx;
analyze public.ban_giao;
analyze public.xuat_kho;
analyze private.bc_xk;
analyze private.bc_ct;

select case when pg_database_size(current_database()) >= 420 * 1024 * 1024 then 'DỪNG: đủ rồi' else 'Bấm Run lần nữa' end as viec_tiep,
       pg_size_pretty(pg_database_size(current_database())) as dung_luong,
       (select count(*) from public.lenh_sx where ma_stt like 'ZT%') as dong_gia_lenh_sx,
       (select count(*) from public.lenh_sx) as tong_lenh_sx,
       (select sum(lech) from private.bc_kiem()) as tong_hop_lech; -- must be 0
