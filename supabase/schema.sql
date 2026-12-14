-- Cấu kiện TP-BTP: schema for Supabase (Postgres).
-- Applied migrations are frozen; every change is a new numbered file mirrored here. (Mirrors up to 006.)
-- One "loai" per original Excel file: XCT = Xuất công trình, DC = Điều chuyển, GCN = Gia công ngoài.
-- Tables keep only the input columns of each sheet; looked-up columns (INDEX/MATCH by Mã STT in Excel)
-- come from views that join lenh_sx.

create table public.lenh_sx (
  id                bigint generated always as identity primary key,
  loai              text not null check (loai in ('XCT','DC','GCN')),
  ma_stt            text not null,          -- K: Mã STT (T0001...)
  so_lenh_sx        text,                   -- C
  ngay_ban_hanh     date,                   -- D
  so_lan_ban_hanh   text,                   -- E
  ma_ct             text,                   -- F
  ten_ct            text,                   -- G
  hang_muc          text,                   -- H
  don_vi_gia_cong   text,                   -- I
  loai_hinh_sx      text,                   -- J
  chung_loai        text,                   -- L
  ten_mat_hang      text,                   -- M
  quy_cach         text,                    -- N
  chieu_dai         text,                   -- O (text: some cells hold sizes like PL10*320)
  dvt               text,                   -- P
  so_luong          numeric,                -- Q
  trong_luong_rieng numeric,                -- R
  tong_khoi_luong   numeric,                -- S (stored as entered in Excel)
  ghi_chu           text,                   -- T
  unique (loai, ma_stt),
  -- 006 added these NOT VALID in production (lenh_sx id 3959, T2775, holds old negative values from Excel).
  constraint lenh_sx_ma_stt_chuan check (ma_stt = upper(btrim(ma_stt)) and ma_stt <> ''),
  constraint lenh_sx_so_luong_khong_am check (so_luong >= 0),
  constraint lenh_sx_trong_luong_rieng_khong_am check (trong_luong_rieng >= 0),
  constraint lenh_sx_tong_khoi_luong_khong_am check (tong_khoi_luong >= 0)
);

create table public.ban_giao (
  id             bigint generated always as identity primary key,
  loai           text not null,
  ma_stt         text not null,             -- L
  so_phieu_bg    text,                      -- E
  muc_dich_bg    text,                      -- J
  ngay_bg        date,                      -- K
  muc_dich       text,                      -- U
  nguoi_giao     text,                      -- V
  nguoi_nhan     text,                      -- W
  foreign key (loai, ma_stt) references public.lenh_sx (loai, ma_stt) on update cascade,
  constraint ban_giao_ma_stt_chuan check (ma_stt = upper(btrim(ma_stt)) and ma_stt <> '')
);
create unique index ban_giao_loai_ma_stt_key on public.ban_giao (loai, ma_stt); -- one Bàn giao row per Mã STT

create table public.xuat_kho (
  id                 bigint generated always as identity primary key,
  loai               text not null,
  ma_stt             text not null,         -- K
  tham_chieu         text,                  -- C (key of BẢNG KÊ)
  ngay_xk            date,                  -- D
  so_pxk             text,                  -- E (key of IN PHIEU)
  loai_hinh_xuat     text,                  -- F
  hinh_thuc_xuat     text,                  -- G
  ghi_chu            text,                  -- T
  so_lenh_xuat       text,                  -- V
  so_lenh_van_chuyen text,                  -- W
  bo_phan_nhan       text,                  -- X
  so_xe              text,                  -- Y
  nguoi_lap_phieu    text,                  -- Z
  nguoi_van_chuyen   text,                  -- AA
  bao_ve             text,                  -- AB
  thu_kho            text,                  -- AC
  ghi_chu_2          text,                  -- AD
  client_id          uuid not null default gen_random_uuid()  -- set by the app so a retried insert is not saved twice
                     constraint xuat_kho_client_id_key unique,
  foreign key (loai, ma_stt) references public.lenh_sx (loai, ma_stt) on update cascade,
  constraint xuat_kho_ma_stt_chuan check (ma_stt = upper(btrim(ma_stt)) and ma_stt <> '')
);
create index on public.xuat_kho (loai, ma_stt);
create index on public.xuat_kho (loai, so_pxk);
create index on public.xuat_kho (loai, tham_chieu);

-- Views: sheet rows with the looked-up columns, like the Excel formulas.
create view public.v_ban_giao with (security_invoker = on) as
select b.*, l.so_lenh_sx, l.so_lan_ban_hanh, l.ma_ct, l.ten_ct, l.hang_muc, l.don_vi_gia_cong,
       l.chung_loai, l.ten_mat_hang, l.quy_cach, l.chieu_dai, l.dvt, l.so_luong, l.trong_luong_rieng,
       coalesce(l.so_luong,0) * coalesce(l.trong_luong_rieng,0) as tong_khoi_luong
from public.ban_giao b left join public.lenh_sx l using (loai, ma_stt);

create view public.v_xuat_kho with (security_invoker = on) as
select x.*, l.ma_ct, l.ten_ct, l.hang_muc, l.chung_loai, l.ten_mat_hang, l.quy_cach, l.chieu_dai,
       l.dvt, l.so_luong, l.trong_luong_rieng,
       coalesce(l.so_luong,0) * coalesce(l.trong_luong_rieng,0) as tong_khoi_luong
from public.xuat_kho x left join public.lenh_sx l using (loai, ma_stt);

-- IN PHIEU lines for one Số PXK. Mirrors the sheet formulas:
--   H SL PKL     = SUMIF(Lenh SX qty, same Mã CT+STT)
--   I SL đã BG   = SUMIF(BG qty, same Mã CT+STT)          (BG qty is looked up from Lenh SX)
--   J SL đã xuất = XK qty of same item dated up to today (VN time), excluding rows of this PXK
--   K SL thực xuất = XK qty;  L = đơn trọng * K;  M = H - J - K
create function public.phieu_xuat_kho(p_loai text, p_so_pxk text)
returns table (
  id bigint, ma_stt text, ten_mat_hang text, quy_cach text, chieu_dai text, dvt text,
  trong_luong_rieng numeric, sl_pkl numeric, sl_da_bg numeric, sl_da_xuat numeric,
  sl_thuc_xuat numeric, sl_quy_doi numeric, sl_con_lai numeric, ghi_chu text
)
language sql stable security invoker set search_path = '' as $$
  select x.id, x.ma_stt, x.ten_mat_hang, x.quy_cach, x.chieu_dai, x.dvt, x.trong_luong_rieng,
         p.sl_pkl, bg.sl, dx.sl,
         coalesce(x.so_luong,0),
         coalesce(x.trong_luong_rieng,0) * coalesce(x.so_luong,0),
         p.sl_pkl - dx.sl - coalesce(x.so_luong,0),
         x.ghi_chu
  from public.v_xuat_kho x
  cross join lateral (select coalesce(sum(l.so_luong),0) as sl_pkl from public.lenh_sx l
                      where l.loai = x.loai and l.ma_stt = x.ma_stt) p
  cross join lateral (select coalesce(sum(b.so_luong),0) as sl from public.v_ban_giao b
                      where b.loai = x.loai and b.ma_stt = x.ma_stt) bg
  cross join lateral (select coalesce(sum(o.so_luong),0) as sl from public.v_xuat_kho o
                      where o.loai = x.loai and o.ma_stt = x.ma_stt
                        and o.ngay_xk <= (now() at time zone 'Asia/Ho_Chi_Minh')::date
                        and o.so_pxk is distinct from p_so_pxk) dx
  where x.loai = p_loai and x.so_pxk = p_so_pxk
  order by x.id;
$$;

-- Only signed-in, non-anonymous users can read or write.
alter table public.lenh_sx  enable row level security;
alter table public.ban_giao enable row level security;
alter table public.xuat_kho enable row level security;
create policy "authenticated all" on public.lenh_sx for all to authenticated
  using      ((select coalesce((auth.jwt()->>'is_anonymous')::boolean, false)) = false)
  with check ((select coalesce((auth.jwt()->>'is_anonymous')::boolean, false)) = false);
create policy "authenticated all" on public.ban_giao for all to authenticated
  using      ((select coalesce((auth.jwt()->>'is_anonymous')::boolean, false)) = false)
  with check ((select coalesce((auth.jwt()->>'is_anonymous')::boolean, false)) = false);
create policy "authenticated all" on public.xuat_kho for all to authenticated
  using      ((select coalesce((auth.jwt()->>'is_anonymous')::boolean, false)) = false)
  with check ((select coalesce((auth.jwt()->>'is_anonymous')::boolean, false)) = false);
revoke all on public.lenh_sx, public.ban_giao, public.xuat_kho, public.v_ban_giao, public.v_xuat_kho from anon;
revoke execute on function public.phieu_xuat_kho(text, text) from anon, public;
grant execute on function public.phieu_xuat_kho(text, text) to authenticated;
-- This project does not auto-grant new tables to API roles: grant explicitly.
grant select, insert, update, delete on public.lenh_sx, public.ban_giao, public.xuat_kho to authenticated;
grant select on public.v_ban_giao, public.v_xuat_kho to authenticated;
grant select on public.v_xuat_kho to service_role;

-- ===== Reports (Báo cáo tab), same as 004_bao_cao_tat_ca.sql (without its drops) =====
-- 004: reports over all three sổ at once (p_loai null = Tất cả), with the sổ (loai) in the output.
-- Mã STT and Số PXK repeat across sổ, so everything is keyed by (loai, ma_stt) / (loai, so_pxk).
-- Return types change, so the 003 functions are dropped first.


-- 1. Tình hình. p_nhom: 'stt' one row per (sổ, Mã STT); 'ct' per Mã CT (all sổ summed, loai = the sổ it appears in);
--    'so' per sổ; 'tong' one total row of the 'stt' rows. p_chi_con: only Mã STT with còn lại > 0.
create function public.bc_tinh_hinh(p_loai text default null, p_nhom text default 'ct', p_q text default null,
                                    p_chi_con boolean default false, p_ma_ct text default null)
returns table (
  loai text, ma_ct text, ten_ct text, hang_muc text, ma_stt text, ten_mat_hang text, quy_cach text, dvt text,
  so_dong bigint, sl_lenh numeric, sl_bg numeric, sl_xuat numeric, sl_con numeric,
  kl_lenh numeric, kl_xuat numeric, kl_con numeric
)
language sql stable security invoker set search_path = '' as $$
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
    having p_nhom = 'tong' -- an aggregate without group by always yields a row: drop it unless asked
  ) u
  order by u.ma_ct nulls last, u.loai, length(u.ma_stt), u.ma_stt;
$$;

-- 2. Xuất kho in a date range, grouped by Mã CT ('ct'), Loại hình xuất ('lhx'), day ('ngay') or sổ ('so').
--    A null bound means no limit; rows without Ngày XK only count when both bounds are null.
create function public.bc_xuat_theo_ngay(p_loai text default null, p_tu date default null, p_den date default null, p_nhom text default 'ct')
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

-- 3. One row per (sổ, Số PXK), newest first. Filters pick whole phiếu: dates on the phiếu's latest Ngày XK,
--    the search keeps a phiếu if any line matches.
create function public.bc_phieu(p_loai text default null, p_tu date default null, p_den date default null, p_q text default null)
returns table (loai text, so_pxk text, ngay_xk date, tham_chieu text, ma_ct text, ten_ct text, loai_hinh_xuat text, so_dong bigint, sl numeric, kl numeric)
language sql stable security invoker set search_path = '' as $$
  select x.loai, x.so_pxk, max(x.ngay_xk),
         string_agg(distinct x.tham_chieu, ', '), string_agg(distinct x.ma_ct, ', '),
         string_agg(distinct x.ten_ct, ', '), string_agg(distinct x.loai_hinh_xuat, ', '),
         count(*), coalesce(sum(x.so_luong), 0), coalesce(sum(x.tong_khoi_luong), 0)
  from public.v_xuat_kho x
  where (p_loai is null or x.loai = p_loai) and coalesce(x.so_pxk, '') <> ''
  group by x.loai, x.so_pxk
  having (p_tu is null or max(x.ngay_xk) >= p_tu)
     and (p_den is null or max(x.ngay_xk) <= p_den)
     and (coalesce(p_q, '') = '' or bool_or(concat_ws(' ', x.so_pxk, x.tham_chieu, x.ma_ct, x.ten_ct) ilike '%' || p_q || '%'))
  order by max(x.ngay_xk) desc nulls last, x.so_pxk desc, x.loai;
$$;

-- 4. The 12 months of one year (months with no export give zeros).
create function public.bc_theo_thang(p_loai text default null, p_nam int default null)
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

revoke execute on function public.bc_tinh_hinh(text, text, text, boolean, text), public.bc_xuat_theo_ngay(text, date, date, text),
  public.bc_phieu(text, date, date, text), public.bc_theo_thang(text, int) from anon, public;
grant execute on function public.bc_tinh_hinh(text, text, text, boolean, text), public.bc_xuat_theo_ngay(text, date, date, text),
  public.bc_phieu(text, date, date, text), public.bc_theo_thang(text, int) to authenticated;

-- ===== Audit log (006): every UPDATE / DELETE on the 3 tables; inserts are not logged =====
create table public.audit_log (
  id     bigint generated always as identity primary key,
  at     timestamptz not null default now(),
  uid    uuid,
  email  text,
  tbl    text not null,
  op     text not null,
  row_id bigint,
  old    jsonb,
  new    jsonb
);
create index audit_log_tbl_row_id_idx on public.audit_log (tbl, row_id);
create index audit_log_at_idx on public.audit_log (at);
alter table public.audit_log enable row level security;
create policy "authenticated read" on public.audit_log for select to authenticated
  using ((select coalesce((auth.jwt()->>'is_anonymous')::boolean, false)) = false);
revoke all on public.audit_log from anon, authenticated, public;
grant select on public.audit_log to authenticated;

-- Security definer (users cannot insert into audit_log), so kept out of the API-exposed schema.
-- A trigger needs neither EXECUTE on its function nor USAGE on its schema from the user who fires it.
create schema private;
revoke all on schema private from public, anon, authenticated;

create function private.audit_row()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old is not distinct from new then
    return null; -- nothing changed
  end if;
  insert into public.audit_log (uid, email, tbl, op, row_id, old, new)
  values (auth.uid(), auth.jwt()->>'email', tg_table_name, tg_op, old.id,
          to_jsonb(old), case when tg_op = 'UPDATE' then to_jsonb(new) end);
  return null; -- AFTER trigger: return value ignored
end;
$$;
revoke execute on function private.audit_row() from public, anon, authenticated;

create trigger audit_row after update or delete on public.lenh_sx  for each row execute function private.audit_row();
create trigger audit_row after update or delete on public.ban_giao for each row execute function private.audit_row();
create trigger audit_row after update or delete on public.xuat_kho for each row execute function private.audit_row();

