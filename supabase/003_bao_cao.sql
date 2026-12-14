-- 003: report functions for the "Báo cáo" tab. Read-only, run as the caller (RLS applies).
-- Quantities follow the sheets: a Bàn giao or Xuất kho row moves the whole Lệnh SX quantity of its Mã STT;
-- khối lượng = số lượng * trọng lượng riêng (as in v_ban_giao / v_xuat_kho).
-- "Đã xuất" here counts every Xuất kho row of the Mã STT (any date), unlike the phiếu's "SL đã xuất" (dated up to today).
begin;

-- 1. Tình hình: per Mã STT (p_nhom 'stt'), summed per Mã CT ('ct'), or one total row of the 'stt' rows ('tong').
--    p_q: substring search on Mã CT, Tên CT, Hạng mục, Mã STT, Tên mặt hàng. p_ma_ct: exact Mã CT (the "Chi tiết" drill-down).
--    p_chi_con: only Mã STT with quantity still to export (còn lại > 0), decided per Mã STT before grouping.
create or replace function public.bc_tinh_hinh(p_loai text, p_nhom text default 'ct', p_q text default null,
                                               p_chi_con boolean default false, p_ma_ct text default null)
returns table (
  ma_ct text, ten_ct text, hang_muc text, ma_stt text, ten_mat_hang text, quy_cach text, dvt text,
  so_dong bigint, sl_lenh numeric, sl_bg numeric, sl_xuat numeric, sl_con numeric,
  kl_lenh numeric, kl_xuat numeric, kl_con numeric
)
language sql stable security invoker set search_path = '' as $$
  with s as (
    select l.ma_ct, l.ten_ct, l.hang_muc, l.ma_stt, l.ten_mat_hang, l.quy_cach, l.dvt,
           coalesce(l.so_luong, 0) as sl_lenh,
           coalesce(l.so_luong, 0) * coalesce(b.n, 0) as sl_bg,
           coalesce(l.so_luong, 0) * coalesce(x.n, 0) as sl_xuat,
           coalesce(l.so_luong, 0) * coalesce(l.trong_luong_rieng, 0) as kl_lenh,
           coalesce(l.so_luong, 0) * coalesce(l.trong_luong_rieng, 0) * coalesce(x.n, 0) as kl_xuat
    from public.lenh_sx l
    left join (select ma_stt, count(*) as n from public.ban_giao where loai = p_loai group by ma_stt) b on b.ma_stt = l.ma_stt
    left join (select ma_stt, count(*) as n from public.xuat_kho where loai = p_loai group by ma_stt) x on x.ma_stt = l.ma_stt
    where l.loai = p_loai
      and (p_ma_ct is null or l.ma_ct = p_ma_ct)
      and (coalesce(p_q, '') = '' or concat_ws(' ', l.ma_ct, l.ten_ct, l.hang_muc, l.ma_stt, l.ten_mat_hang) ilike '%' || p_q || '%')
      and (not p_chi_con or coalesce(l.so_luong, 0) * (1 - coalesce(x.n, 0)) > 0)
  )
  select u.* from (
    select s.ma_ct, s.ten_ct, s.hang_muc, s.ma_stt, s.ten_mat_hang, s.quy_cach, s.dvt, 1::bigint as so_dong,
           s.sl_lenh, s.sl_bg, s.sl_xuat, s.sl_lenh - s.sl_xuat as sl_con, s.kl_lenh, s.kl_xuat, s.kl_lenh - s.kl_xuat as kl_con
    from s where p_nhom = 'stt'
    union all
    select s.ma_ct, max(s.ten_ct), null, null, null, null, null, count(*),
           sum(s.sl_lenh), sum(s.sl_bg), sum(s.sl_xuat), sum(s.sl_lenh - s.sl_xuat), sum(s.kl_lenh), sum(s.kl_xuat), sum(s.kl_lenh - s.kl_xuat)
    from s where p_nhom = 'ct' group by s.ma_ct
    union all
    select null, null, null, null, null, null, null, count(*),
           coalesce(sum(s.sl_lenh), 0), coalesce(sum(s.sl_bg), 0), coalesce(sum(s.sl_xuat), 0), coalesce(sum(s.sl_lenh - s.sl_xuat), 0),
           coalesce(sum(s.kl_lenh), 0), coalesce(sum(s.kl_xuat), 0), coalesce(sum(s.kl_lenh - s.kl_xuat), 0)
    from s
    having p_nhom = 'tong' -- an aggregate without group by always yields a row: drop it unless asked
  ) u
  order by u.ma_ct nulls last, length(u.ma_stt), u.ma_stt;
$$;

-- 2. Xuất kho in a date range, grouped by Mã CT ('ct'), Loại hình xuất ('lhx') or day ('ngay').
--    A null bound means no limit; rows without Ngày XK only count when both bounds are null.
create or replace function public.bc_xuat_theo_ngay(p_loai text, p_tu date default null, p_den date default null, p_nhom text default 'ct')
returns table (nhom text, ten text, so_phieu bigint, so_dong bigint, sl numeric, kl numeric)
language sql stable security invoker set search_path = '' as $$
  select g.k, g.ten, g.so_phieu, g.so_dong, g.sl, g.kl
  from (
    select case p_nhom when 'lhx' then upper(trim(x.loai_hinh_xuat)) when 'ngay' then to_char(x.ngay_xk, 'YYYY-MM-DD') else x.ma_ct end as k,
           case p_nhom when 'ct' then max(x.ten_ct) end as ten,
           count(distinct x.so_pxk) as so_phieu, count(*) as so_dong,
           coalesce(sum(x.so_luong), 0) as sl, coalesce(sum(x.tong_khoi_luong), 0) as kl
    from public.v_xuat_kho x
    where x.loai = p_loai
      and (p_tu is null or x.ngay_xk >= p_tu)
      and (p_den is null or x.ngay_xk <= p_den)
    group by 1
  ) g
  order by case when p_nhom = 'ngay' then g.k end, g.kl desc, g.k;
$$;

-- 3. One row per Số PXK (newest first). The filters pick whole phiếu, so the totals match what "In phiếu" prints:
--    the date range applies to the phiếu's Ngày XK (latest of its lines), the search keeps a phiếu if any line matches.
create or replace function public.bc_phieu(p_loai text, p_tu date default null, p_den date default null, p_q text default null)
returns table (so_pxk text, ngay_xk date, tham_chieu text, ma_ct text, ten_ct text, loai_hinh_xuat text, so_dong bigint, sl numeric, kl numeric)
language sql stable security invoker set search_path = '' as $$
  select x.so_pxk, max(x.ngay_xk),
         string_agg(distinct x.tham_chieu, ', '), string_agg(distinct x.ma_ct, ', '),
         string_agg(distinct x.ten_ct, ', '), string_agg(distinct x.loai_hinh_xuat, ', '),
         count(*), coalesce(sum(x.so_luong), 0), coalesce(sum(x.tong_khoi_luong), 0)
  from public.v_xuat_kho x
  where x.loai = p_loai and coalesce(x.so_pxk, '') <> ''
  group by x.so_pxk
  having (p_tu is null or max(x.ngay_xk) >= p_tu)
     and (p_den is null or max(x.ngay_xk) <= p_den)
     and (coalesce(p_q, '') = '' or bool_or(concat_ws(' ', x.so_pxk, x.tham_chieu, x.ma_ct, x.ten_ct) ilike '%' || p_q || '%'))
  order by max(x.ngay_xk) desc nulls last, x.so_pxk desc;
$$;

-- 4. The 12 months of one year (months with no export give zeros).
create or replace function public.bc_theo_thang(p_loai text, p_nam int)
returns table (thang int, so_phieu bigint, so_dong bigint, sl numeric, kl numeric)
language sql stable security invoker set search_path = '' as $$
  with x as (
    select extract(month from v.ngay_xk)::int as m, v.so_pxk, v.so_luong, v.tong_khoi_luong
    from public.v_xuat_kho v
    where v.loai = p_loai and v.ngay_xk >= make_date(p_nam, 1, 1) and v.ngay_xk < make_date(p_nam + 1, 1, 1)
  )
  select g.m, count(distinct x.so_pxk), count(x.m), coalesce(sum(x.so_luong), 0), coalesce(sum(x.tong_khoi_luong), 0)
  from generate_series(1, 12) as g(m) left join x on x.m = g.m
  group by g.m order by g.m;
$$;

revoke execute on function public.bc_tinh_hinh(text, text, text, boolean, text), public.bc_xuat_theo_ngay(text, date, date, text),
  public.bc_phieu(text, date, date, text), public.bc_theo_thang(text, int) from anon, public;
grant execute on function public.bc_tinh_hinh(text, text, text, boolean, text), public.bc_xuat_theo_ngay(text, date, date, text),
  public.bc_phieu(text, date, date, text), public.bc_theo_thang(text, int) to authenticated;

commit;
