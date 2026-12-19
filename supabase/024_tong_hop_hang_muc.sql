-- 024: Báo cáo > Tình hình, Gom theo "Hạng mục": one row per hạng mục of the chosen công trình, summed (like the Công trình view).
-- bc_tinh_hinh gets p_nhom = 'hm' (same 6 arguments, so create or replace). It reads the lines through the 023 per-line branch, so it needs
-- p_ma_ct or p_hang_muc (without both it returns nothing). Grouped by Mã CT and hạng mục (blank = null, one row); so_dong = Mã STT count;
-- loai = the sổ it appears in; ordered by Mã CT, then hạng mục (null last). Respects p_loai, p_q, p_chi_con, p_hang_muc.
-- Every other call is unchanged (proved by 024_verify.sql against the 023 copy in bc_023). Changes no data. A re-run is harmless.
-- UNDO:
--   do $$ declare f record; begin for f in select oid from pg_proc where pronamespace = 'bc_023'::regnamespace loop
--     execute replace(pg_get_functiondef(f.oid), 'FUNCTION bc_023.', 'FUNCTION public.'); end loop; end $$;
-- When 024 has proven itself: drop schema bc_023 cascade;
begin;
set local lock_timeout = '10s';

-- Keep the 023 definition (UNDO and 024_verify.sql). Only copied while it has no 'hm' yet, so a re-run keeps the first copy.
create schema if not exists bc_023;
revoke all on schema bc_023 from public, anon, authenticated;
do $$
declare f oid := to_regprocedure('public.bc_tinh_hinh(text, text, text, boolean, text, text)');
begin
  if f is not null and pg_get_functiondef(f) not like '%''hm''%' then
    execute replace(pg_get_functiondef(f), 'FUNCTION public.', 'FUNCTION bc_023.');
  end if;
end $$;

create or replace function public.bc_tinh_hinh(p_loai text default null, p_nhom text default 'ct', p_q text default null,
                                    p_chi_con boolean default false, p_ma_ct text default null, p_hang_muc text default null)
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

  -- 'hm' (one row per hạng mục) needs a công trình or a hạng mục: nothing otherwise
  if p_nhom = 'hm' and p_ma_ct is null and p_hang_muc is null then
    return;
  end if;

  -- 'ct' / 'so' / 'tong' without a search text and without a hạng mục come from bc_ct (it has no hạng mục).
  if p_nhom not in ('stt', 'hm') and coalesce(p_q, '') = '' and p_hang_muc is null then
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

  -- With p_ma_ct or p_hang_muc: the Bàn giao / Xuất kho lines of each Lệnh SX line that passes the filters are counted one by one
  -- (index on loai, ma_stt), so the cost follows the công trình, not the whole tables. Without them (all lines, or only a search text)
  -- the two tables are counted once, grouped, as before: that is faster when most lines are read. Same numbers either way.
  -- The branch that does not apply has a false one-time filter, so it is not run.
  return query
  with s as (
    select l.loai, l.ma_ct, l.ten_ct, l.hang_muc, l.ma_stt, l.ten_mat_hang, l.quy_cach, l.dvt,
           coalesce(l.so_luong, 0) as sl_lenh,
           coalesce(l.so_luong, 0) * b.n as sl_bg,
           coalesce(l.so_luong, 0) * x.n as sl_xuat,
           coalesce(l.so_luong, 0) * coalesce(l.trong_luong_rieng, 0) as kl_lenh,
           coalesce(l.so_luong, 0) * coalesce(l.trong_luong_rieng, 0) * x.n as kl_xuat
    from public.lenh_sx l
    cross join lateral (select count(*) as n from public.ban_giao bb where bb.loai = l.loai and bb.ma_stt = l.ma_stt) b
    cross join lateral (select count(*) as n from public.xuat_kho xx where xx.loai = l.loai and xx.ma_stt = l.ma_stt) x
    where (p_ma_ct is not null or p_hang_muc is not null)
      and (p_loai is null or l.loai = p_loai)
      and (p_ma_ct is null or l.ma_ct = p_ma_ct)
      and (p_hang_muc is null or l.hang_muc = p_hang_muc)
      and (coalesce(p_q, '') = '' or concat_ws(' ', l.ma_ct, l.ten_ct, l.hang_muc, l.ma_stt, l.ten_mat_hang) ilike '%' || p_q || '%')
      and (not p_chi_con or coalesce(l.so_luong, 0) * (1 - x.n) > 0)
    union all
    select l.loai, l.ma_ct, l.ten_ct, l.hang_muc, l.ma_stt, l.ten_mat_hang, l.quy_cach, l.dvt,
           coalesce(l.so_luong, 0),
           coalesce(l.so_luong, 0) * coalesce(b.n, 0),
           coalesce(l.so_luong, 0) * coalesce(x.n, 0),
           coalesce(l.so_luong, 0) * coalesce(l.trong_luong_rieng, 0),
           coalesce(l.so_luong, 0) * coalesce(l.trong_luong_rieng, 0) * coalesce(x.n, 0)
    from public.lenh_sx l
    left join (select bb.loai, bb.ma_stt, count(*) as n from public.ban_giao bb
               where p_loai is null or bb.loai = p_loai group by bb.loai, bb.ma_stt) b on b.loai = l.loai and b.ma_stt = l.ma_stt
    left join (select xx.loai, xx.ma_stt, count(*) as n from public.xuat_kho xx
               where p_loai is null or xx.loai = p_loai group by xx.loai, xx.ma_stt) x on x.loai = l.loai and x.ma_stt = l.ma_stt
    where p_ma_ct is null and p_hang_muc is null
      and (p_loai is null or l.loai = p_loai)
      and (coalesce(p_q, '') = '' or concat_ws(' ', l.ma_ct, l.ten_ct, l.hang_muc, l.ma_stt, l.ten_mat_hang) ilike '%' || p_q || '%')
      and (not p_chi_con or coalesce(l.so_luong, 0) * (1 - coalesce(x.n, 0)) > 0)
  )
  select u.* from (
    select s.loai, s.ma_ct, s.ten_ct, s.hang_muc, s.ma_stt, s.ten_mat_hang, s.quy_cach, s.dvt, 1::bigint as so_dong,
           s.sl_lenh, s.sl_bg, s.sl_xuat, s.sl_lenh - s.sl_xuat as sl_con, s.kl_lenh, s.kl_xuat, s.kl_lenh - s.kl_xuat as kl_con
    from s where p_nhom = 'stt'
    union all
    select string_agg(distinct s.loai, ', '), s.ma_ct, max(s.ten_ct), nullif(btrim(s.hang_muc), ''), null, null, null, null, count(*),
           sum(s.sl_lenh), sum(s.sl_bg), sum(s.sl_xuat), sum(s.sl_lenh - s.sl_xuat), sum(s.kl_lenh), sum(s.kl_xuat), sum(s.kl_lenh - s.kl_xuat)
    from s where p_nhom = 'hm' group by s.ma_ct, nullif(btrim(s.hang_muc), '')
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
  order by u.ma_ct nulls last, case when p_nhom = 'hm' then u.hang_muc end nulls last, u.loai, length(u.ma_stt), u.ma_stt;
end $$;

revoke execute on function public.bc_tinh_hinh(text, text, text, boolean, text, text) from anon, public;
grant execute on function public.bc_tinh_hinh(text, text, text, boolean, text, text) to authenticated;
commit;
