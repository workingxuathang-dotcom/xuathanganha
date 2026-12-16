-- 019_bc_tong_quan_nhanh.sql : same bc_tong_quan() as 018, faster. Xuất kho is grouped first (about 2,000 groups), and every
-- figure is computed from the groups. Same arguments, same result (check with 018_verify.sql: every diff_rows 0).
-- Changes no data. UNDO: run 018_bc_tong_quan.sql again.

create or replace function public.bc_tong_quan(p_loai text default null, p_nam int default null, p_hom_nay date default null)
returns jsonb
language sql stable security invoker
set search_path = ''
set work_mem = '64MB'
as $$
  with base as materialized ( -- Xuất kho joined ONCE to Lệnh SX and grouped at once: ~2,000 groups instead of ~52,000 lines
    select x.loai, x.ngay_xk, x.so_pxk, l.ma_ct, l.ten_ct, x.loai_hinh_xuat, count(*) as n,
           sum(l.so_luong) as so_luong,
           sum(coalesce(l.so_luong, 0) * coalesce(l.trong_luong_rieng, 0)) as kl,
           (case when coalesce(x.so_pxk, '') <> '' then x.loai || '|' || x.so_pxk end) collate "C" as khoa
    from public.xuat_kho x
    left join public.lenh_sx l on l.loai = x.loai and l.ma_stt = x.ma_stt
    group by x.loai, x.ngay_xk, x.so_pxk, l.ma_ct, l.ten_ct, x.loai_hinh_xuat
  ), trong_nam as materialized ( -- the groups of the picked year, all sổ
    select * from base where p_nam is null or ngay_xk between make_date(p_nam, 1, 1) and make_date(p_nam, 12, 31)
  ), days as (
    select to_char(ngay_xk, 'YYYY-MM-DD') as nhom, null::text as ten, count(distinct khoa) as so_phieu, sum(n)::bigint as so_dong,
           coalesce(sum(so_luong), 0) as sl, coalesce(sum(kl), 0) as kl
    from base where p_loai is null or loai = p_loai
    group by ngay_xk
  ), so_nam as (
    select loai as nhom, null::text as ten, count(distinct khoa) as so_phieu, sum(n)::bigint as so_dong,
           coalesce(sum(so_luong), 0) as sl, coalesce(sum(kl), 0) as kl
    from trong_nam
    group by loai
  ), ct_nam as (
    select ma_ct as nhom, max(ten_ct) as ten, count(distinct khoa) as so_phieu, sum(n)::bigint as so_dong,
           coalesce(sum(so_luong), 0) as sl, coalesce(sum(kl), 0) as kl
    from trong_nam where p_loai is null or loai = p_loai
    group by ma_ct
  ), lhx_nam as (
    select loai, upper(trim(loai_hinh_xuat)) as nhom, null::text as ten, count(distinct khoa) as so_phieu, sum(n)::bigint as so_dong,
           coalesce(sum(so_luong), 0) as sl, coalesce(sum(kl), 0) as kl
    from trong_nam where p_loai is null or loai = p_loai
    group by loai, upper(trim(loai_hinh_xuat))
  ), ct30 as (
    select ma_ct as nhom, max(ten_ct) as ten, count(distinct khoa) as so_phieu, sum(n)::bigint as so_dong,
           coalesce(sum(so_luong), 0) as sl, coalesce(sum(kl), 0) as kl
    from base
    where (p_loai is null or loai = p_loai) and (p_hom_nay is null or ngay_xk between p_hom_nay - 29 and p_hom_nay)
    group by ma_ct
  ), ct30p as (
    select ma_ct as nhom, max(ten_ct) as ten, count(distinct khoa) as so_phieu, sum(n)::bigint as so_dong,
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
      left join (select xx.loai, xx.ma_stt, count(*) as n from public.xuat_kho xx
                 where p_loai is null or xx.loai = p_loai group by xx.loai, xx.ma_stt) x on x.loai = l.loai and x.ma_stt = l.ma_stt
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
           string_agg(distinct x.tham_chieu, ', ') as tham_chieu, string_agg(distinct l.ma_ct, ', ') as ma_ct,
           string_agg(distinct l.ten_ct, ', ') as ten_ct, string_agg(distinct x.loai_hinh_xuat, ', ') as loai_hinh_xuat,
           count(*) as so_dong, coalesce(sum(l.so_luong), 0) as sl,
           coalesce(sum(coalesce(l.so_luong, 0) * coalesce(l.trong_luong_rieng, 0)), 0) as kl
    from moi_nhat m
    join public.xuat_kho x on x.loai = m.loai and x.so_pxk = m.so_pxk
    left join public.lenh_sx l on l.loai = x.loai and l.ma_stt = x.ma_stt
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
