-- 018_verify.sql : READ-ONLY. Checks that bc_tong_quan() returns what the old report calls return, on the real data.
--
-- HOW TO RUN: after 018_bc_tong_quan.sql, run this WHOLE file. It is ONE query with one result table, so old and new
--   see the same data even while people are saving. It takes a while (about 40 report calls). Run it as the SQL Editor
--   does (postgres, no sign-in). Changes nothing.
-- HOW TO READ: diff_rows must be 0 on EVERY row. Worst rows come first, so a 0 in the top row means all is well.
--   so_choice  = the Sổ filter ('tat ca' = all three);  check_name = the part of the answer ('lhx DC' = lhx, sổ DC)
--   old_rows / new_rows = rows from the old call / from bc_tong_quan
--   diff_rows  = positions where they differ (a column, a type or the order), + 1 if the part is missing altogether
--   Any other number: run the UNDO written in 018_bc_tong_quan.sql and send back this table.
--   Uses this year and today's date.
-- TIMING (optional, run this one line alone, without the dashes):
--   explain (analyze) select public.bc_tong_quan(null, extract(year from current_date)::int, current_date);

with chon as ( -- the four Sổ choices of the app
  select loai, extract(year from current_date)::int as nam, current_date as hom_nay
  from unnest(array[null, 'XCT', 'DC', 'GCN']) as loai
), moi as materialized ( -- the new function
  select coalesce(c.loai, 'tat ca') as so, c.loai, c.hom_nay, make_date(c.nam, 1, 1) as tu, make_date(c.nam, 12, 31) as den,
         public.bc_tong_quan(c.loai, c.nam, c.hom_nay) as j
  from chon c
), cu (so, muc, n, dong) as ( -- the old calls, row by row, with each row's position
  select m.so, 'days', f.ordinality, to_jsonb(f) - 'ordinality'
  from moi m, public.bc_xuat_theo_ngay(m.loai, null, null, 'ngay') with ordinality f
  union all
  select m.so, 'soY', f.ordinality, to_jsonb(f) - 'ordinality'
  from moi m, public.bc_xuat_theo_ngay(null, m.tu, m.den, 'so') with ordinality f
  union all
  select m.so, 'ctY', f.ordinality, to_jsonb(f) - 'ordinality'
  from moi m, public.bc_xuat_theo_ngay(m.loai, m.tu, m.den, 'ct') with ordinality f
  union all
  select m.so, 'lhx ' || s, f.ordinality, to_jsonb(f) - 'ordinality'
  from moi m, unnest(case when m.loai is null then array['XCT', 'DC', 'GCN'] else array[m.loai] end) as s,
       public.bc_xuat_theo_ngay(s, m.tu, m.den, 'lhx') with ordinality f
  union all
  select m.so, 'ct30', f.ordinality, to_jsonb(f) - 'ordinality'
  from moi m, public.bc_xuat_theo_ngay(m.loai, m.hom_nay - 29, m.hom_nay, 'ct') with ordinality f
  union all
  select m.so, 'ct30p', f.ordinality, to_jsonb(f) - 'ordinality'
  from moi m, public.bc_xuat_theo_ngay(m.loai, m.hom_nay - 59, m.hom_nay - 30, 'ct') with ordinality f
  union all
  select m.so, 'tong', f.ordinality, to_jsonb(f) - 'ordinality'
  from moi m, public.bc_tinh_hinh(m.loai, 'tong', '', false, null) with ordinality f
  union all
  select m.so, 'phieu', f.ordinality, to_jsonb(f) - 'ordinality'
  from moi m, public.bc_phieu(m.loai, null, null, '') with ordinality f
  where f.ordinality <= 8
), parts as ( -- every part that must be there, so a part without rows is listed and checked too
  select m.so, p.muc, case when jsonb_typeof(m.j #> string_to_array(p.muc, ' ')) = 'array' then 0 else 1 end as thieu
  from moi m, unnest(array['days', 'soY', 'ctY', 'ct30', 'ct30p', 'tong', 'phieu']
                     || case when m.loai is null then array['lhx XCT', 'lhx DC', 'lhx GCN'] else array['lhx ' || m.loai] end) as p(muc)
), moi_dong (so, muc, n, dong) as ( -- the new function's rows, the same shape as cu
  select p.so, p.muc, e.n, e.dong
  from parts p join moi m on m.so = p.so,
       jsonb_array_elements(m.j #> string_to_array(p.muc, ' ')) with ordinality as e(dong, n)
), so_sanh as (
  select so, muc, count(c.n) as old_rows, count(d.n) as new_rows, count(*) filter (where c.dong is distinct from d.dong) as khac
  from cu c full join moi_dong d using (so, muc, n)
  group by so, muc
)
select p.so as so_choice, p.muc as check_name, coalesce(s.old_rows, 0) as old_rows, coalesce(s.new_rows, 0) as new_rows,
       coalesce(s.khac, 0) + p.thieu as diff_rows
from parts p
left join so_sanh s on s.so = p.so and s.muc = p.muc
order by diff_rows desc, so_choice, check_name;
