-- 016_do_toc_do.sql : MEASURE ONLY. Times the queries behind Báo cáo and the lists. Paste the "Execution Time" lines back.
--
-- WHAT IT DOES
--   Only SELECTs inside EXPLAIN (ANALYZE, BUFFERS). They run the query for real (that is how the timing is measured) and read data;
--   they write nothing, change nothing, need no JWT.
--
-- HOW TO RUN (Supabase > SQL Editor)
--   The editor shows the result of the LAST statement only: select ONE statement (up to its ";") and press Run, one by one.
--   Run the whole set once BEFORE 016_toc_do.sql and once AFTER it, and send both sets of "Execution Time" numbers.
--
-- NOTES
--   * The editor runs as the postgres role, which skips row security (RLS). The app runs as a signed-in user, so the app is a little
--     slower than these numbers (RLS checks per row). The functions are "security invoker" and do not need auth.uid(), so they run here.
--   * A function that is not inlined shows as one "Function Scan": read its "Execution Time". The two direct queries (7, 8) show the
--     real plan of the heaviest part (the view v_xuat_kho joined to lenh_sx, grouped).
--   * SAFE TO RUN any time. UNDO: nothing to undo.

-- 1. Dashboard: all days ever, Tất cả (the biggest call: one row per day, read 1000 at a time by the app)
explain (analyze, buffers) select * from public.bc_xuat_theo_ngay(null, null, null, 'ngay');
-- 2. Dashboard: this year by Mã CT
explain (analyze, buffers) select * from public.bc_xuat_theo_ngay(null, date '2026-01-01', date '2026-12-31', 'ct');
-- 3. Dashboard: last 30 days by Mã CT
explain (analyze, buffers) select * from public.bc_xuat_theo_ngay(null, current_date - 29, current_date, 'ct');
-- 4. Dashboard: % đã xuất total (every lenh_sx row, with the bàn giao and xuất kho counts)
explain (analyze, buffers) select * from public.bc_tinh_hinh(null, 'tong', '', false, null);
-- 5. Danh sách phiếu (one row per phiếu; the app asks 50 at a time plus a count)
explain (analyze, buffers) select * from public.bc_phieu(null, null, null, '') limit 50;
-- 6. Xuất kho theo tháng, one year
explain (analyze, buffers) select * from public.bc_theo_thang(null, 2026);
-- 7. The core of 1-3 written out: the view joined to lenh_sx, one year, grouped by day
explain (analyze, buffers)
select to_char(x.ngay_xk, 'YYYY-MM-DD'), count(*), sum(x.tong_khoi_luong)
from public.v_xuat_kho x where x.ngay_xk >= date '2026-01-01' and x.ngay_xk <= date '2026-12-31' group by 1;
-- 8. Tình hình, one công trình (replace CT-01 by a real Mã CT of yours)
explain (analyze, buffers) select * from public.bc_tinh_hinh(null, 'stt', '', false, 'CT-01') limit 50;
-- 9. The list screens: a page of Xuất kho (newest first) and the exact count
explain (analyze, buffers) select * from public.v_xuat_kho where loai = 'GCN' order by id desc limit 50 offset 1000;
explain (analyze, buffers) select count(*) from public.v_xuat_kho where loai = 'GCN';
explain (analyze, buffers) select * from public.v_ban_giao where loai = 'GCN' order by id desc limit 50 offset 1000;
explain (analyze, buffers) select * from public.lenh_sx where loai = 'GCN' order by id desc limit 50 offset 1000;

-- 10. Sizes and whether the new indexes get used (run after 016_toc_do.sql and some days of use; idx_scan counts uses)
select relname, n_live_tup from pg_stat_user_tables where relname in ('lenh_sx', 'ban_giao', 'xuat_kho') order by relname;
select relname, indexrelname, idx_scan, pg_size_pretty(pg_relation_size(indexrelid)) as size
from pg_stat_user_indexes where relname in ('lenh_sx', 'ban_giao', 'xuat_kho') order by relname, indexrelname;
