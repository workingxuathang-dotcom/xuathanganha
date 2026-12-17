-- 021c: the report functions read the summary tables. STEP 3 of 4, only after 021b showed lech = 0.
-- Same names, arguments and results. They are now security definer (the tables are in schema private), so each one filters on
-- private.my_role() itself: a caller who is not an active app user gets the same empty result RLS gave before.
-- In the SQL editor there is no app user, so they return nothing there: see 021_verify.sql.
-- Changes no data. The old functions are first copied to schema bc_cu (for 021_verify.sql and for UNDO).
-- UNDO:
--   do $$ declare f record; begin for f in select oid from pg_proc where pronamespace = 'bc_cu'::regnamespace loop
--     execute replace(pg_get_functiondef(f.oid), 'FUNCTION bc_cu.', 'FUNCTION public.'); end loop; end $$;
-- When 021c has proven itself: drop schema bc_cu cascade;
begin;
set local lock_timeout = '10s';

-- Keep the old definitions. Only functions not yet replaced (security invoker) are copied, so a re-run keeps the old copies.
create schema if not exists bc_cu;
revoke all on schema bc_cu from public, anon, authenticated;
do $$
declare f record;
begin
  for f in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and not p.prosecdef
           and p.proname in ('bc_tinh_hinh', 'bc_xuat_theo_ngay', 'bc_phieu', 'bc_theo_thang', 'bc_tong_quan') loop
    execute replace(pg_get_functiondef(f.oid), 'FUNCTION public.', 'FUNCTION bc_cu.');
  end loop;
end $$;

-- 'ct' / 'so' / 'tong' without a search text come from bc_ct; 'stt' rows and searches still read the lines.
create or replace function public.bc_tinh_hinh(p_loai text default null, p_nhom text default 'ct', p_q text default null,
                                               p_chi_con boolean default false, p_ma_ct text default null)
returns table (
  loai text, ma_ct text, ten_ct text, hang_muc text, ma_stt text, ten_mat_hang text, quy_cach text, dvt text,
  so_dong bigint, sl_lenh numeric, sl_bg numeric, sl_xuat numeric, sl_con numeric,
  kl_lenh numeric, kl_xuat numeric, kl_con numeric
)
language plpgsql stable security definer set search_path = '' set work_mem = '32MB' as $$
#variable_conflict use_column
begin
  if private.my_role() is null then
    if p_nhom = 'tong' then -- as before: the total row of nothing
      return query select null::text, null::text, null::text, null::text, null::text, null::text, null::text, null::text,
        0::bigint, 0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric;
    end if;
    return;
  end if;

  if p_nhom <> 'stt' and coalesce(p_q, '') = '' then
    return query
    with c as (
      select * from private.bc_ct b
      where (p_loai is null or b.loai = p_loai) and (p_ma_ct is null or b.ma_ct = p_ma_ct) and (not p_chi_con or b.con)
    )
    select u.* from (
      select string_agg(distinct c.loai, ', ') as loai, c.ma_ct, max(c.ten_ct) as ten_ct, null::text, null::text as ma_stt, null::text,
             null::text, null::text, sum(c.so_dong)::bigint, sum(c.sl_lenh), sum(c.sl_bg), sum(c.sl_xuat),
             sum(c.sl_lenh) - sum(c.sl_xuat), sum(c.kl_lenh), sum(c.kl_xuat), sum(c.kl_lenh) - sum(c.kl_xuat)
      from c where p_nhom = 'ct' group by c.ma_ct
      union all
      select c.loai, null, null, null, null, null, null, null, sum(c.so_dong)::bigint, sum(c.sl_lenh), sum(c.sl_bg), sum(c.sl_xuat),
             sum(c.sl_lenh) - sum(c.sl_xuat), sum(c.kl_lenh), sum(c.kl_xuat), sum(c.kl_lenh) - sum(c.kl_xuat)
      from c where p_nhom = 'so' group by c.loai
      union all
      select null, null, null, null, null, null, null, null, coalesce(sum(c.so_dong), 0)::bigint,
             coalesce(sum(c.sl_lenh), 0), coalesce(sum(c.sl_bg), 0), coalesce(sum(c.sl_xuat), 0),
             coalesce(sum(c.sl_lenh) - sum(c.sl_xuat), 0), coalesce(sum(c.kl_lenh), 0), coalesce(sum(c.kl_xuat), 0),
             coalesce(sum(c.kl_lenh) - sum(c.kl_xuat), 0)
      from c
      having p_nhom = 'tong'
    ) u
    order by u.ma_ct nulls last, u.loai;
    return;
  end if;

  return query
  with s as (
    select l.loai, l.ma_ct, l.ten_ct, l.hang_muc, l.ma_stt, l.ten_mat_hang, l.quy_cach, l.dvt,
           coalesce(l.so_luong, 0) as sl_lenh,
           coalesce(l.so_luong, 0) * coalesce(b.n, 0) as sl_bg,
           coalesce(l.so_luong, 0) * coalesce(x.n, 0) as sl_xuat,
           coalesce(l.so_luong, 0) * coalesce(l.trong_luong_rieng, 0) as kl_lenh,
           coalesce(l.so_luong, 0) * coalesce(l.trong_luong_rieng, 0) * coalesce(x.n, 0) as kl_xuat
    from public.lenh_sx l
    left join (select bb.loai, bb.ma_stt, count(*) as n from public.ban_giao bb
               where p_loai is null or bb.loai = p_loai group by bb.loai, bb.ma_stt) b on b.loai = l.loai and b.ma_stt = l.ma_stt
    left join (select xx.loai, xx.ma_stt, count(*) as n from public.xuat_kho xx
               where p_loai is null or xx.loai = p_loai group by xx.loai, xx.ma_stt) x on x.loai = l.loai and x.ma_stt = l.ma_stt
    where (p_loai is null or l.loai = p_loai)
      and (p_ma_ct is null or l.ma_ct = p_ma_ct)
      and (coalesce(p_q, '') = '' or concat_ws(' ', l.ma_ct, l.ten_ct, l.hang_muc, l.ma_stt, l.ten_mat_hang) ilike '%' || p_q || '%')
      and (not p_chi_con or coalesce(l.so_luong, 0) * (1 - coalesce(x.n, 0)) > 0)
  )
  select u.* from (
    select s.loai, s.ma_ct, s.ten_ct, s.hang_muc, s.ma_stt, s.ten_mat_hang, s.quy_cach, s.dvt, 1::bigint as so_dong,
           s.sl_lenh, s.sl_bg, s.sl_xuat, s.sl_lenh - s.sl_xuat as sl_con, s.kl_lenh, s.kl_xuat, s.kl_lenh - s.kl_xuat as kl_con
    from s where p_nhom = 'stt'
    union all
    select string_agg(distinct s.loai, ', '), s.ma_ct, max(s.ten_ct), null, null, null, null, null, count(*),
           sum(s.sl_lenh), sum(s.sl_bg), sum(s.sl_xuat), sum(s.sl_lenh - s.sl_xuat), sum(s.kl_lenh), sum(s.kl_xuat), sum(s.kl_lenh - s.kl_xuat)
    from s where p_nhom = 'ct' group by s.ma_ct
    union all
    select s.loai, null, null, null, null, null, null, null, count(*),
           sum(s.sl_lenh), sum(s.sl_bg), sum(s.sl_xuat), sum(s.sl_lenh - s.sl_xuat), sum(s.kl_lenh), sum(s.kl_xuat), sum(s.kl_lenh - s.kl_xuat)
    from s where p_nhom = 'so' group by s.loai
    union all
    select null, null, null, null, null, null, null, null, count(*),
           coalesce(sum(s.sl_lenh), 0), coalesce(sum(s.sl_bg), 0), coalesce(sum(s.sl_xuat), 0), coalesce(sum(s.sl_lenh - s.sl_xuat), 0),
           coalesce(sum(s.kl_lenh), 0), coalesce(sum(s.kl_xuat), 0), coalesce(sum(s.kl_lenh - s.kl_xuat), 0)
    from s
    having p_nhom = 'tong'
  ) u
  order by u.ma_ct nulls last, u.loai, length(u.ma_stt), u.ma_stt;
end $$;

create or replace function public.bc_xuat_theo_ngay(p_loai text default null, p_tu date default null, p_den date default null, p_nhom text default 'ct')
returns table (nhom text, ten text, so_phieu bigint, so_dong bigint, sl numeric, kl numeric)
language sql stable security definer set search_path = '' set work_mem = '32MB' as $$
  select g.k, g.ten, g.so_phieu, g.so_dong, g.sl, g.kl
  from (
    select case p_nhom when 'lhx' then upper(trim(x.lhx)) when 'ngay' then to_char(x.ngay_xk, 'YYYY-MM-DD')
                       when 'so' then x.loai else x.ma_ct end as k,
           case p_nhom when 'ct' then max(x.ten_ct) end as ten,
           count(distinct x.loai || '|' || x.so_pxk) filter (where coalesce(x.so_pxk, '') <> '') as so_phieu,
           sum(x.so_dong)::bigint as so_dong, coalesce(sum(x.sl), 0) as sl, coalesce(sum(x.kl), 0) as kl
    from private.bc_xk x
    where (select private.my_role()) is not null and (p_loai is null or x.loai = p_loai)
      and (p_tu is null or x.ngay_xk >= p_tu)
      and (p_den is null or x.ngay_xk <= p_den)
    group by 1
  ) g
  order by case when p_nhom = 'ngay' then g.k end, g.kl desc, g.k;
$$;

create or replace function public.bc_phieu(p_loai text default null, p_tu date default null, p_den date default null, p_q text default null)
returns table (loai text, so_pxk text, ngay_xk date, tham_chieu text, ma_ct text, ten_ct text, loai_hinh_xuat text, so_dong bigint, sl numeric, kl numeric)
language sql stable security definer set search_path = '' set work_mem = '32MB' as $$
  select g.loai, g.so_pxk, max(g.ngay_xk),
         string_agg(distinct g.tham_chieu, ', '), string_agg(distinct g.ma_ct, ', '),
         string_agg(distinct g.ten_ct, ', '), string_agg(distinct g.lhx, ', '),
         sum(g.so_dong)::bigint, coalesce(sum(g.sl), 0), coalesce(sum(g.kl), 0)
  from private.bc_xk g
  where (select private.my_role()) is not null and (p_loai is null or g.loai = p_loai) and coalesce(g.so_pxk, '') <> ''
  group by g.loai, g.so_pxk
  having (p_tu is null or max(g.ngay_xk) >= p_tu)
     and (p_den is null or max(g.ngay_xk) <= p_den)
     and (coalesce(p_q, '') = '' or bool_or(concat_ws(' ', g.so_pxk, g.tham_chieu, g.ma_ct, g.ten_ct) ilike '%' || p_q || '%'))
  order by max(g.ngay_xk) desc nulls last, g.so_pxk desc, g.loai;
$$;

create or replace function public.bc_theo_thang(p_loai text default null, p_nam int default null)
returns table (thang int, so_phieu bigint, so_dong bigint, sl numeric, kl numeric)
language sql stable security definer set search_path = '' set work_mem = '32MB' as $$
  with x as (
    select extract(month from v.ngay_xk)::int as m, case when coalesce(v.so_pxk, '') <> '' then v.loai || '|' || v.so_pxk end as phieu,
           v.so_dong, v.sl, v.kl
    from private.bc_xk v
    where (select private.my_role()) is not null and (p_loai is null or v.loai = p_loai)
      and v.ngay_xk >= make_date(p_nam, 1, 1) and v.ngay_xk < make_date(p_nam + 1, 1, 1)
  )
  select g.m, count(distinct x.phieu), coalesce(sum(x.so_dong), 0)::bigint, coalesce(sum(x.sl), 0), coalesce(sum(x.kl), 0)
  from generate_series(1, 12) as g(m) left join x on x.m = g.m
  group by g.m order by g.m;
$$;

create or replace function public.bc_tong_quan(p_loai text default null, p_nam int default null, p_hom_nay date default null)
returns jsonb
language sql stable security definer set search_path = '' set work_mem = '32MB' as $$
  with base as materialized ( -- the summary rows: already grouped
    select b.loai, b.ngay_xk, b.so_pxk, b.ma_ct, b.ten_ct, b.lhx as loai_hinh_xuat, b.so_dong as n, b.sl as so_luong, b.kl,
           (case when coalesce(b.so_pxk, '') <> '' then b.loai || '|' || b.so_pxk end) collate "C" as khoa
    from private.bc_xk b
    where (select private.my_role()) is not null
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
  ), tong as ( -- as bc_tinh_hinh 'tong'
    select null::text as loai, null::text as ma_ct, null::text as ten_ct, null::text as hang_muc, null::text as ma_stt,
           null::text as ten_mat_hang, null::text as quy_cach, null::text as dvt, coalesce(sum(c.so_dong), 0)::bigint as so_dong,
           coalesce(sum(c.sl_lenh), 0) as sl_lenh, coalesce(sum(c.sl_bg), 0) as sl_bg, coalesce(sum(c.sl_xuat), 0) as sl_xuat,
           coalesce(sum(c.sl_lenh) - sum(c.sl_xuat), 0) as sl_con, coalesce(sum(c.kl_lenh), 0) as kl_lenh,
           coalesce(sum(c.kl_xuat), 0) as kl_xuat, coalesce(sum(c.kl_lenh) - sum(c.kl_xuat), 0) as kl_con
    from private.bc_ct c
    where (select private.my_role()) is not null and (p_loai is null or c.loai = p_loai)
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

revoke execute on function public.bc_tinh_hinh(text, text, text, boolean, text), public.bc_xuat_theo_ngay(text, date, date, text),
  public.bc_phieu(text, date, date, text), public.bc_theo_thang(text, int), public.bc_tong_quan(text, int, date) from anon, public;
grant execute on function public.bc_tinh_hinh(text, text, text, boolean, text), public.bc_xuat_theo_ngay(text, date, date, text),
  public.bc_phieu(text, date, date, text), public.bc_theo_thang(text, int), public.bc_tong_quan(text, int, date) to authenticated;
commit;
