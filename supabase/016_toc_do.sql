-- 016_toc_do.sql : speed. Five plain btree indexes for the Báo cáo functions (bc_*) and for the list screens.
--
-- WHAT IT DOES
--   Adds indexes only. No table, column, view, function, trigger, policy or data is created, changed or dropped.
--   The numbers the screens show do not change; the database just finds the rows faster.
--     xuat_kho (ngay_xk, loai)  bc_xuat_theo_ngay and bc_theo_thang filter Ngày XK (a year, 30 days, a range), with or without one sổ;
--                               one index serves both because Ngày XK leads.
--     lenh_sx  (ma_ct)          bc_tinh_hinh "Chi tiết Mã STT" of one công trình (p_ma_ct = ...).
--     lenh_sx / ban_giao / xuat_kho (loai, id)
--                               the three list screens: "where loai = <sổ> order by id desc" + the page count, so a deep page (or the
--                               count) reads an index instead of the whole table.
--   Already there and NOT repeated: lenh_sx unique (loai, ma_stt), ban_giao unique (loai, ma_stt), xuat_kho (loai, ma_stt),
--   (loai, so_pxk), (loai, tham_chieu), client_id unique, the primary keys.
--   Not covered (no btree helps): the Tìm boxes, which search with ILIKE '%text%'. Option for later: the pg_trgm extension.
--
-- SAFE TO RUN
--   Yes. "if not exists" makes it safe to run twice. Each index on about 52,000 rows builds in a second or two; saving is blocked for
--   that moment, so run it when nobody is entering rows. Writes after it are very slightly slower (5 more small indexes).
--   Run 016_do_toc_do.sql before and after to see the difference.
--
-- HOW TO UNDO
--   drop index if exists public.xuat_kho_ngay_xk_loai_idx, public.lenh_sx_ma_ct_idx, public.lenh_sx_loai_id_idx,
--     public.ban_giao_loai_id_idx, public.xuat_kho_loai_id_idx;
--   (Nothing else depends on them.)

create index if not exists xuat_kho_ngay_xk_loai_idx on public.xuat_kho (ngay_xk, loai);
create index if not exists lenh_sx_ma_ct_idx         on public.lenh_sx  (ma_ct);
create index if not exists lenh_sx_loai_id_idx       on public.lenh_sx  (loai, id);
create index if not exists ban_giao_loai_id_idx      on public.ban_giao (loai, id);
create index if not exists xuat_kho_loai_id_idx      on public.xuat_kho (loai, id);

-- Fresh statistics so the planner knows the new indexes (harmless, read-mostly).
analyze public.lenh_sx;
analyze public.ban_giao;
analyze public.xuat_kho;
