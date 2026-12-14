-- 005: phiếu counts skip lines without Số PXK (same as bc_phieu). Same signatures and return types: safe to re-run.
begin;

create or replace function public.bc_xuat_theo_ngay(p_loai text default null, p_tu date default null, p_den date default null, p_nhom text default 'ct')
returns table (nhom text, ten text, so_phieu bigint, so_dong bigint, sl numeric, kl numeric)
language sql stable security invoker set search_path = '' as $$
  select g.k, g.ten, g.so_phieu, g.so_dong, g.sl, g.kl
  from (
    select case p_nhom when 'lhx' then upper(trim(x.loai_hinh_xuat)) when 'ngay' then to_char(x.ngay_xk, 'YYYY-MM-DD')
                       when 'so' then x.loai else x.ma_ct end as k,
           case p_nhom when 'ct' then max(x.ten_ct) end as ten,
           count(distinct x.loai || '|' || x.so_pxk) filter (where coalesce(x.so_pxk, '') <> '') as so_phieu, count(*) as so_dong,
           coalesce(sum(x.so_luong), 0) as sl, coalesce(sum(x.tong_khoi_luong), 0) as kl
    from public.v_xuat_kho x
    where (p_loai is null or x.loai = p_loai)
      and (p_tu is null or x.ngay_xk >= p_tu)
      and (p_den is null or x.ngay_xk <= p_den)
    group by 1
  ) g
  order by case when p_nhom = 'ngay' then g.k end, g.kl desc, g.k;
$$;

create or replace function public.bc_theo_thang(p_loai text default null, p_nam int default null)
returns table (thang int, so_phieu bigint, so_dong bigint, sl numeric, kl numeric)
language sql stable security invoker set search_path = '' as $$
  with x as (
    select extract(month from v.ngay_xk)::int as m, case when coalesce(v.so_pxk, '') <> '' then v.loai || '|' || v.so_pxk end as phieu, v.so_luong, v.tong_khoi_luong -- lines without Số PXK are no phiếu
    from public.v_xuat_kho v
    where (p_loai is null or v.loai = p_loai) and v.ngay_xk >= make_date(p_nam, 1, 1) and v.ngay_xk < make_date(p_nam + 1, 1, 1)
  )
  select g.m, count(distinct x.phieu), count(x.m), coalesce(sum(x.so_luong), 0), coalesce(sum(x.tong_khoi_luong), 0)
  from generate_series(1, 12) as g(m) left join x on x.m = g.m
  group by g.m order by g.m;
$$;

commit;
