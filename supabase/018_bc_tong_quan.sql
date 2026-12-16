-- 018_bc_tong_quan.sql : Báo cáo > Tổng quan in ONE call instead of 8 to 10.
--
-- WHY
--   The screen asked for its parts separately (bc_xuat_theo_ngay 6 to 8 times, bc_tinh_hinh 'tong', bc_phieu), all at once,
--   and every call read and joined the whole Xuất kho table again. On the small database server that adds up to seconds.
--
-- WHAT IT DOES
--   Adds one function, public.bc_tong_quan(p_loai, p_nam, p_hom_nay), that joins Xuất kho to Lệnh SX once and returns one jsonb
--   with the same rows as the old calls, computed live (no summary table, so nothing can be out of date):
--     days  = bc_xuat_theo_ngay(p_loai, null, null, 'ngay')   every day ever, + one row with nhom null (no Ngày XK)
--     soY   = bc_xuat_theo_ngay(null, year p_nam, 'so')       all three sổ, whatever p_loai
--     ctY   = bc_xuat_theo_ngay(p_loai, year p_nam, 'ct')
--     lhx   = { sổ : bc_xuat_theo_ngay(sổ, year p_nam, 'lhx') }   XCT, DC and GCN when p_loai is null, else only p_loai
--     ct30  = bc_xuat_theo_ngay(p_loai, p_hom_nay - 29, p_hom_nay, 'ct')
--     ct30p = bc_xuat_theo_ngay(p_loai, p_hom_nay - 59, p_hom_nay - 30, 'ct')
--     tong  = bc_tinh_hinh(p_loai, 'tong')                    one row
--     phieu = the first 8 rows of bc_phieu(p_loai)            the newest phiếu
--   p_hom_nay is the app's own "today" (Vietnam), not the server's. A null p_nam / p_hom_nay means no date limit.
--   The old functions stay as they are (the other reports use them). No data, table, index or policy changes.
--   SECURITY INVOKER: the caller's row rules apply, as for the other reports. Signed-in users only.
--
-- HOW TO RUN: Supabase > SQL Editor, paste the WHOLE file, Run. Then run 018_verify.sql (every diff_rows must be 0).
--   Safe to run again. While this function is missing the web app uses the old calls; a page that was already open
--   keeps using them until it is reloaded.
-- UNDO (any time):  drop function public.bc_tong_quan(text, int, date);

create or replace function public.bc_tong_quan(p_loai text default null, p_nam int default null, p_hom_nay date default null)
returns jsonb
language sql stable security invoker
set search_path = ''
set work_mem = '64MB'
set enable_nestloop = off
as $$
  with base as materialized ( -- every Xuất kho line, joined ONCE to its Lệnh SX line (the columns of v_xuat_kho the reports use)
    select x.loai, x.ma_stt, x.ngay_xk, x.so_pxk, x.tham_chieu, x.loai_hinh_xuat, l.ma_ct, l.ten_ct, l.so_luong,
           coalesce(l.so_luong, 0) * coalesce(l.trong_luong_rieng, 0) as kl,
           -- one key per phiếu, null without Số PXK (count(distinct) skips nulls). "C": the same count, faster to sort
           (case when coalesce(x.so_pxk, '') <> '' then x.loai || '|' || x.so_pxk end) collate "C" as khoa
    from public.xuat_kho x
    left join public.lenh_sx l on l.loai = x.loai and l.ma_stt = x.ma_stt
  ), trong_nam as materialized ( -- the lines of the picked year, all sổ
    select * from base where p_nam is null or ngay_xk between make_date(p_nam, 1, 1) and make_date(p_nam, 12, 31)
  ), days as (
    select to_char(ngay_xk, 'YYYY-MM-DD') as nhom, null::text as ten, count(distinct khoa) as so_phieu, count(*) as so_dong,
           coalesce(sum(so_luong), 0) as sl, coalesce(sum(kl), 0) as kl
    from base where p_loai is null or loai = p_loai
    group by ngay_xk
  ), so_nam as (
    select loai as nhom, null::text as ten, count(distinct khoa) as so_phieu, count(*) as so_dong,
           coalesce(sum(so_luong), 0) as sl, coalesce(sum(kl), 0) as kl
    from trong_nam
    group by loai
  ), ct_nam as (
    select ma_ct as nhom, max(ten_ct) as ten, count(distinct khoa) as so_phieu, count(*) as so_dong,
           coalesce(sum(so_luong), 0) as sl, coalesce(sum(kl), 0) as kl
    from trong_nam where p_loai is null or loai = p_loai
    group by ma_ct
  ), lhx_nam as (
    select loai, upper(trim(loai_hinh_xuat)) as nhom, null::text as ten, count(distinct khoa) as so_phieu, count(*) as so_dong,
           coalesce(sum(so_luong), 0) as sl, coalesce(sum(kl), 0) as kl
    from trong_nam where p_loai is null or loai = p_loai
    group by loai, upper(trim(loai_hinh_xuat))
  ), ct30 as (
    select ma_ct as nhom, max(ten_ct) as ten, count(distinct khoa) as so_phieu, count(*) as so_dong,
           coalesce(sum(so_luong), 0) as sl, coalesce(sum(kl), 0) as kl
    from base
    where (p_loai is null or loai = p_loai) and (p_hom_nay is null or ngay_xk between p_hom_nay - 29 and p_hom_nay)
    group by ma_ct
  ), ct30p as (
    select ma_ct as nhom, max(ten_ct) as ten, count(distinct khoa) as so_phieu, count(*) as so_dong,
           coalesce(sum(so_luong), 0) as sl, coalesce(sum(kl), 0) as kl
    from base
    where (p_loai is null or loai = p_loai) and (p_hom_nay is null or ngay_xk between p_hom_nay - 59 and p_hom_nay - 30)
    group by ma_ct
  ), tong as ( -- as bc_tinh_hinh 'tong': each Lệnh SX line, its quantity counted once per Bàn giao / Xuất kho line
    select null::text as loai, null::text as ma_ct, null::text as ten_ct, null::text as hang_muc, null::text as ma_stt,
           null::text as ten_mat_hang, null::text as quy_cach, null::text as dvt, count(*) as so_dong,
           coalesce(sum(s.sl_lenh), 0) as sl_lenh, coalesce(sum(s.sl_bg), 0) as sl_bg, coalesce(sum(s.sl_xuat), 0) as sl_xuat,
           coalesce(sum(s.sl_lenh - s.sl_xuat), 0) as sl_con, coalesce(sum(s.kl_lenh), 0) as kl_lenh,
           coalesce(sum(s.kl_xuat), 0) as kl_xuat, coalesce(sum(s.kl_lenh - s.kl_xuat), 0) as kl_con
    from (
      select coalesce(l.so_luong, 0) as sl_lenh,
             coalesce(l.so_luong, 0) * coalesce(b.n, 0) as sl_bg,
             coalesce(l.so_luong, 0) * coalesce(x.n, 0) as sl_xuat,
             coalesce(l.so_luong, 0) * coalesce(l.trong_luong_rieng, 0) as kl_lenh,
             coalesce(l.so_luong, 0) * coalesce(l.trong_luong_rieng, 0) * coalesce(x.n, 0) as kl_xuat
      from public.lenh_sx l
      left join (select bb.loai, bb.ma_stt, count(*) as n from public.ban_giao bb
                 where p_loai is null or bb.loai = p_loai group by bb.loai, bb.ma_stt) b on b.loai = l.loai and b.ma_stt = l.ma_stt
      left join (select loai, ma_stt, count(*) as n from base
                 where p_loai is null or loai = p_loai group by loai, ma_stt) x on x.loai = l.loai and x.ma_stt = l.ma_stt
      where p_loai is null or l.loai = p_loai
    ) s
  ), moi_nhat as ( -- the 8 newest phiếu, picked by bc_phieu's sort keys first, so only their lines are glued together below
    select loai, so_pxk, max(ngay_xk) as ngay_xk
    from base
    where (p_loai is null or loai = p_loai) and coalesce(so_pxk, '') <> ''
    group by loai, so_pxk
    order by max(ngay_xk) desc nulls last, so_pxk desc, loai
    limit 8
  ), phieu as (
    select m.loai, m.so_pxk, m.ngay_xk,
           string_agg(distinct b.tham_chieu, ', ') as tham_chieu, string_agg(distinct b.ma_ct, ', ') as ma_ct,
           string_agg(distinct b.ten_ct, ', ') as ten_ct, string_agg(distinct b.loai_hinh_xuat, ', ') as loai_hinh_xuat,
           count(*) as so_dong, coalesce(sum(b.so_luong), 0) as sl, coalesce(sum(b.kl), 0) as kl
    from moi_nhat m
    join base b on b.loai = m.loai and b.so_pxk = m.so_pxk
    group by m.loai, m.so_pxk, m.ngay_xk
  )
  select jsonb_build_object(
    'days',  (select coalesce(jsonb_agg(to_jsonb(r) order by r.nhom), '[]') from days r),
    'soY',   (select coalesce(jsonb_agg(to_jsonb(r) order by r.kl desc, r.nhom), '[]') from so_nam r),
    'ctY',   (select coalesce(jsonb_agg(to_jsonb(r) order by r.kl desc, r.nhom), '[]') from ct_nam r),
    'lhx',   (select jsonb_object_agg(s.loai, (select coalesce(jsonb_agg(to_jsonb(r) - 'loai' order by r.kl desc, r.nhom), '[]')
                                              from lhx_nam r where r.loai = s.loai))
              from unnest(case when p_loai is null then array['XCT', 'DC', 'GCN'] else array[p_loai] end) as s(loai)),
    'ct30',  (select coalesce(jsonb_agg(to_jsonb(r) order by r.kl desc, r.nhom), '[]') from ct30 r),
    'ct30p', (select coalesce(jsonb_agg(to_jsonb(r) order by r.kl desc, r.nhom), '[]') from ct30p r),
    'tong',  (select jsonb_agg(to_jsonb(r)) from tong r),
    'phieu', (select coalesce(jsonb_agg(to_jsonb(r) order by r.ngay_xk desc nulls last, r.so_pxk desc, r.loai), '[]') from phieu r)
  );
$$;

revoke execute on function public.bc_tong_quan(text, int, date) from anon, public;
grant execute on function public.bc_tong_quan(text, int, date) to authenticated;
