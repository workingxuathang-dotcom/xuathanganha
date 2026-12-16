-- 016b_tinh_chinh_ham.sql : make the four heavy report functions faster. Measured in the SQL editor (Execution Time):
--   bc_xuat_theo_ngay (all days)  369 ms -> 187 ms   (work_mem + no nested loop)
--   bc_theo_thang                 446 ms -> 176 ms   (no nested loop)
--   bc_tinh_hinh ('tong')         640 ms -> 578 ms   (work_mem only: the sort no longer spills to disk)
--   bc_phieu                      403 ms -> 375 ms   (work_mem only)
--
-- WHAT IT DOES
--   ALTER FUNCTION ... SET: gives each function its own planner settings, used ONLY while that function runs. Nothing else
--   (other queries, the lists, writes) is affected. No data, no table, no policy changes. Re-running it is harmless.
--   * work_mem = 64MB      : sort / hash of the 52,000 rows stays in memory instead of spilling to a temp file.
--   * enable_nestloop = off: bc_xuat_theo_ngay and bc_theo_thang join every Xuất kho row to its Lệnh SX; a hash join does it in one
--                            pass instead of 52,000 index lookups (158,000 buffers -> 3,500). Only those two functions get it.
--
-- HOW TO RUN: Supabase > SQL Editor, paste the WHOLE file, Run. Then run the check at the bottom (4 rows, all with settings).
-- UNDO (any time), run these four:
--   alter function public.bc_xuat_theo_ngay(text, date, date, text) reset work_mem;  -- and: reset enable_nestloop;
--   alter function public.bc_theo_thang(text, int) reset work_mem;                  -- and: reset enable_nestloop;
--   alter function public.bc_tinh_hinh(text, text, text, boolean, text) reset work_mem;
--   alter function public.bc_phieu(text, date, date, text) reset work_mem;

alter function public.bc_xuat_theo_ngay(text, date, date, text) set work_mem = '64MB';
alter function public.bc_xuat_theo_ngay(text, date, date, text) set enable_nestloop = off;
alter function public.bc_theo_thang(text, int)                  set work_mem = '64MB';
alter function public.bc_theo_thang(text, int)                  set enable_nestloop = off;
alter function public.bc_tinh_hinh(text, text, text, boolean, text) set work_mem = '64MB';
alter function public.bc_phieu(text, date, date, text)          set work_mem = '64MB';

-- Check: 4 rows; each proconfig must list work_mem (the first two also enable_nestloop) and still search_path.
select p.proname, p.proconfig
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('bc_xuat_theo_ngay', 'bc_theo_thang', 'bc_tinh_hinh', 'bc_phieu')
order by p.proname;
