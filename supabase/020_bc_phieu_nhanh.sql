-- 020_bc_phieu_nhanh.sql : same bc_phieu() result, about 2.5x faster (348 -> 138 ms on 52,000 lines): the lines are grouped
-- first, the text lists are built from the few groups. Compared with the old function: 0 differing rows.
-- Changes no data. UNDO: run the bc_phieu() definition of 004_bao_cao_tat_ca.sql with "create or replace".
create or replace function public.bc_phieu(p_loai text default null, p_tu date default null, p_den date default null, p_q text default null)
returns table (loai text, so_pxk text, ngay_xk date, tham_chieu text, ma_ct text, ten_ct text, loai_hinh_xuat text, so_dong bigint, sl numeric, kl numeric)
language sql stable security invoker set search_path = '' set work_mem = '64MB' as $$
  with g as materialized (
    select x.loai, x.so_pxk, x.tham_chieu, x.ma_ct, x.ten_ct, x.loai_hinh_xuat, max(x.ngay_xk) as ngay_xk, count(*) as n,
           sum(x.so_luong) as sl, sum(x.tong_khoi_luong) as kl
    from public.v_xuat_kho x
    where (p_loai is null or x.loai = p_loai) and coalesce(x.so_pxk, '') <> ''
    group by x.loai, x.so_pxk, x.tham_chieu, x.ma_ct, x.ten_ct, x.loai_hinh_xuat
  )
  select g.loai, g.so_pxk, max(g.ngay_xk),
         string_agg(distinct g.tham_chieu, ', '), string_agg(distinct g.ma_ct, ', '),
         string_agg(distinct g.ten_ct, ', '), string_agg(distinct g.loai_hinh_xuat, ', '),
         sum(g.n)::bigint, coalesce(sum(g.sl), 0), coalesce(sum(g.kl), 0)
  from g
  group by g.loai, g.so_pxk
  having (p_tu is null or max(g.ngay_xk) >= p_tu)
     and (p_den is null or max(g.ngay_xk) <= p_den)
     and (coalesce(p_q, '') = '' or bool_or(concat_ws(' ', g.so_pxk, g.tham_chieu, g.ma_ct, g.ten_ct) ilike '%' || p_q || '%'))
  order by max(g.ngay_xk) desc nulls last, g.so_pxk desc, g.loai;
$$;
