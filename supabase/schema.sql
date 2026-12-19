-- Cấu kiện TP-BTP: schema for Supabase (Postgres).
-- Applied migrations are frozen; every change is a new numbered file mirrored here, in its FINAL form, so a fresh install
-- equals production. Contains: base tables / views / phieu_xuat_kho, 002 (chieu_dai text), 003-004 (reports), 005 (phiếu counts skip lines without Số PXK),
-- 006 (constraints, audit_log), 007 (version / optimistic concurrency), 008 (realtime), 009 (Số PXK placeholder),
-- 010 (users, roles, activity log), 011 (Số PXK without gaps, phieu_nhay_so), 012 (per-month floor so_pxk_san, final cap_so_pxk),
-- 013 (root invisible: audit_log / nhat_ky 'root read', app_users 'xem theo vai tro', v_nhat_ky root filter, nguoi_dung_* bodies),
-- 013b (created_by constant 'hệ thống', service_role may log refused adds). The bodies of the 010 functions below are the 013b ones.
-- NOT here: the one-off pre-flight / lock-out guards and backfills of the migrations, and the *_verify.sql files.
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
  version           int not null default 0, -- 007: bumped by trigger bump_version on every real change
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
  version        int not null default 0,    -- 007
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
  version            int not null default 0,  -- 007
  foreign key (loai, ma_stt) references public.lenh_sx (loai, ma_stt) on update cascade,
  constraint xuat_kho_ma_stt_chuan check (ma_stt = upper(btrim(ma_stt)) and ma_stt <> ''),
  constraint xuat_kho_so_pxk_khong_tam check (so_pxk not like '#%')  -- 009 (NOT VALID in production): no placeholder stored
);
create index on public.xuat_kho (loai, ma_stt);
create index on public.xuat_kho (loai, so_pxk);
create index on public.xuat_kho (loai, tham_chieu);

-- 016 (speed, see 016_toc_do.sql): Báo cáo date filters, the Mã CT drill-down, and the list screens (order by id within a sổ + page count)
create index if not exists xuat_kho_ngay_xk_loai_idx on public.xuat_kho (ngay_xk, loai);
create index if not exists lenh_sx_ma_ct_idx         on public.lenh_sx  (ma_ct);
create index if not exists lenh_sx_loai_id_idx       on public.lenh_sx  (loai, id);
create index if not exists ban_giao_loai_id_idx      on public.ban_giao (loai, id);
create index if not exists xuat_kho_loai_id_idx      on public.xuat_kho (loai, id);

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
grant select on public.v_ban_giao, public.v_xuat_kho to service_role;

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

-- ===== Optimistic concurrency (007): version + 1 on every real change; a client-supplied version is ignored =====
-- The app saves with "where id = :id and version = :version"; 0 rows = someone else saved first.
-- BEFORE row trigger, so audit_row (AFTER) logs the bumped version; a no-op update keeps version (not logged).
-- An insert always starts at version 0 (a client value near the int maximum would break the next update).
create function private.bump_version()
returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.version := 0;                -- a client-supplied version is ignored
    return new;
  end if;
  new.version := old.version;        -- a client-supplied version is ignored
  if new is distinct from old then   -- version is equal on both sides now, so this compares the other columns
    new.version := old.version + 1;
  end if;
  return new;
end;
$$;
revoke execute on function private.bump_version() from public, anon, authenticated;

create trigger bump_version before insert or update on public.lenh_sx  for each row execute function private.bump_version();
create trigger bump_version before insert or update on public.ban_giao for each row execute function private.bump_version();
create trigger bump_version before insert or update on public.xuat_kho for each row execute function private.bump_version();

-- ===== Realtime (008) =====
-- NEEDS the Supabase realtime schema (realtime.messages, realtime.topic(), realtime.send()): on a plain Postgres
-- without it, skip this section. Two private topics: kho:presence (Presence), kho:live (Broadcast: client events
-- focus / lock, server event db). Realtime setting "Allow public access to channels" must be OFF and every
-- channel created with config: { private: true }.
create policy "kho receive" on realtime.messages for select to authenticated
  using (
    (select realtime.topic()) in ('kho:presence', 'kho:live')
    and realtime.messages.extension in ('broadcast', 'presence')
    and coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false) = false
  );
create policy "kho send" on realtime.messages for insert to authenticated
  with check (
    (select realtime.topic()) in ('kho:presence', 'kho:live')
    and realtime.messages.extension in ('broadcast', 'presence')
    and coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false) = false
  );

-- One "db" message on kho:live per statement per sổ touched: {"t": table, "op": INSERT|UPDATE|DELETE, "loai": sổ}.
-- 0 rows touched = no message. One trigger per event: Postgres refuses transition tables on multi-event triggers.
create function private.kho_broadcast()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ds text[];
  l  text;
begin
  if tg_op = 'INSERT' then
    select array_agg(distinct n.loai) into ds from new_rows n;
  elsif tg_op = 'DELETE' then
    select array_agg(distinct o.loai) into ds from old_rows o;
  else
    select array_agg(distinct u.loai) into ds
    from (select o.loai from old_rows o union all select n.loai from new_rows n) u;
  end if;
  begin -- a broadcast must never break a save
    foreach l in array coalesce(ds, '{}') loop -- 0 rows: array_agg gives null, nothing is sent
      perform realtime.send(jsonb_build_object('t', tg_table_name, 'op', tg_op, 'loai', l), 'db', 'kho:live', true);
    end loop;
  exception when others then
    raise warning 'kho_broadcast: %', sqlerrm;
  end;
  return null; -- AFTER trigger: return value ignored
end;
$$;
revoke execute on function private.kho_broadcast() from public, anon, authenticated;

create trigger kho_broadcast_ins after insert on public.lenh_sx  referencing new table as new_rows                     for each statement execute function private.kho_broadcast();
create trigger kho_broadcast_upd after update on public.lenh_sx  referencing old table as old_rows new table as new_rows for each statement execute function private.kho_broadcast();
create trigger kho_broadcast_del after delete on public.lenh_sx  referencing old table as old_rows                     for each statement execute function private.kho_broadcast();
create trigger kho_broadcast_ins after insert on public.ban_giao referencing new table as new_rows                     for each statement execute function private.kho_broadcast();
create trigger kho_broadcast_upd after update on public.ban_giao referencing old table as old_rows new table as new_rows for each statement execute function private.kho_broadcast();
create trigger kho_broadcast_del after delete on public.ban_giao referencing old table as old_rows                     for each statement execute function private.kho_broadcast();
create trigger kho_broadcast_ins after insert on public.xuat_kho referencing new table as new_rows                     for each statement execute function private.kho_broadcast();
create trigger kho_broadcast_upd after update on public.xuat_kho referencing old table as old_rows new table as new_rows for each statement execute function private.kho_broadcast();
create trigger kho_broadcast_del after delete on public.xuat_kho referencing old table as old_rows                     for each statement execute function private.kho_broadcast();

-- ===== Số PXK issued by the database (009) =====
-- AH + YY/MM (Asia/Ho_Chi_Minh) + '-' + sequence (3+ digits), one series per month for all sổ.
-- The app sends so_pxk = '#' || <uuid of the new phiếu>; the trigger gives every line of that placeholder in the
-- transaction one number. The counter row lock serialises concurrent creators; a failed insert consumes nothing.
-- A placeholder is valid only in the one save transaction that sends it; later lines use the real number.
create table public.so_pxk_dem (
  ky text primary key,    -- 'YY/MM', month in Asia/Ho_Chi_Minh
  so int  not null        -- last sequence issued for that month
);
alter table public.so_pxk_dem enable row level security;
create policy "authenticated read" on public.so_pxk_dem for select to authenticated
  using ((select coalesce((auth.jwt()->>'is_anonymous')::boolean, false)) = false);
revoke all on public.so_pxk_dem from anon, authenticated, public;
grant select on public.so_pxk_dem to authenticated;

create function private.cap_so_pxk()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_key text := 'kho.pxk.h' || md5(new.so_pxk);
  v_so  text;
  v_ky  text;
  v_n   int;
begin
  perform pg_advisory_xact_lock(hashtextextended('kho.pxk', 0)); -- see header: waits for an in-flight duplicate
  -- a retried upsert of a stored line keeps its number
  select x.so_pxk into v_so from public.xuat_kho x where x.client_id = new.client_id;
  -- another line of the same phiếu already got one in this transaction
  if v_so is null then
    v_so := nullif(current_setting(v_key, true), '');
  end if;
  if v_so is null then
    v_ky := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM');
    insert into public.so_pxk_dem as d (ky, so)
    select v_ky, coalesce(max((regexp_match(x.so_pxk, '^AH\d{2}/\d{2}-(\d{1,9})$'))[1]::int), 0) + 1
    from public.xuat_kho x
    where x.so_pxk like ('AH' || v_ky || '-%')
    on conflict (ky) do update set so = greatest(d.so + 1, excluded.so)
    returning d.so into v_n;
    v_so := 'AH' || v_ky || '-' || lpad(v_n::text, greatest(3, length(v_n::text)), '0');
  end if;
  perform set_config(v_key, v_so, true); -- transaction-local; rolled back with a failed savepoint
  new.so_pxk := v_so;
  return new;
end;
$$;
revoke execute on function private.cap_so_pxk() from public, anon, authenticated;

create trigger cap_so_pxk before insert on public.xuat_kho
  for each row when (new.so_pxk like '#%') execute function private.cap_so_pxk();

-- ===== User management, roles, activity log (010) — appended section; mirrors 010_nguoi_dung.sql =====
-- Needs Supabase Auth (auth.users, auth.jwt(), auth.uid()). The pre-flight and lock-out guards of 010 are NOT
-- repeated here (they protect a live database); the "authenticated all" policies above are replaced by name.
-- Before using: both seed accounts must exist and be confirmed in Auth; sign-ups OFF, Confirm email ON, anonymous OFF.

-- 1. Who may use the app. Policies call private functions: authenticated needs USAGE on the schema
--    (functions there stay unreachable unless EXECUTE is granted; the API does not expose schema private).
grant usage on schema private to authenticated;

create table if not exists public.app_users (
  email      text primary key check (email = lower(btrim(email)) and email <> ''),
  ten        text,
  role       text not null check (role in ('root', 'admin', 'user')),
  active     boolean not null default true,
  created_at timestamptz default now(),
  created_by text
);
alter table public.app_users enable row level security;
revoke all on public.app_users from anon, authenticated, public;
grant select on public.app_users to authenticated; -- writes only through the RPCs below

-- SEED. Add every other staff account that signs in today here (section 1b lists the ones you forgot).
insert into public.app_users (email, ten, role, created_by) values
  ('thaibao06061997@gmail.com', 'Thái Bảo', 'root',  'seed 010'),
  ('workingxuathang@gmail.com', 'Quản trị', 'admin', 'seed 010')
  -- , ('nhanvien@example.com', 'Tên nhân viên', 'user', 'seed 010')
on conflict do nothing;

-- 2. Role of the caller. security definer: reads app_users past its own RLS (and past recursion in its policy).
create or replace function private.my_email()
returns text
language sql stable set search_path = '' as $$
  select lower(btrim(auth.jwt()->>'email'));
$$;

create or replace function private.my_role()
returns text
language sql stable security definer set search_path = '' as $$
  select u.role
  from public.app_users u
  where u.email = private.my_email()
    and u.active
    and coalesce((auth.jwt()->>'is_anonymous')::boolean, false) = false
    -- the e-mail must belong to THIS Auth user, confirmed and not banned (a JWT e-mail alone is not enough)
    and exists (select 1 from auth.users a
                where a.id = auth.uid() and lower(a.email) = u.email and a.email_confirmed_at is not null
                  and (a.banned_until is null or a.banned_until <= now()));
$$;
revoke execute on function private.my_email(), private.my_role() from public, anon;
grant execute on function private.my_email(), private.my_role() to authenticated;

-- 3. Policies of the 3 data tables (dropped by name, so it does not matter whether 007-009 ran).
drop policy if exists "authenticated all" on public.lenh_sx;
drop policy if exists "kho select" on public.lenh_sx;
drop policy if exists "kho insert" on public.lenh_sx;
drop policy if exists "kho update" on public.lenh_sx;
drop policy if exists "kho delete" on public.lenh_sx;
create policy "kho select" on public.lenh_sx for select to authenticated using ((select private.my_role()) is not null);
create policy "kho insert" on public.lenh_sx for insert to authenticated with check ((select private.my_role()) is not null);
create policy "kho update" on public.lenh_sx for update to authenticated
  using ((select private.my_role()) is not null) with check ((select private.my_role()) is not null);
create policy "kho delete" on public.lenh_sx for delete to authenticated using ((select private.my_role()) in ('root', 'admin'));

drop policy if exists "authenticated all" on public.ban_giao;
drop policy if exists "kho select" on public.ban_giao;
drop policy if exists "kho insert" on public.ban_giao;
drop policy if exists "kho update" on public.ban_giao;
drop policy if exists "kho delete" on public.ban_giao;
create policy "kho select" on public.ban_giao for select to authenticated using ((select private.my_role()) is not null);
create policy "kho insert" on public.ban_giao for insert to authenticated with check ((select private.my_role()) is not null);
create policy "kho update" on public.ban_giao for update to authenticated
  using ((select private.my_role()) is not null) with check ((select private.my_role()) is not null);
create policy "kho delete" on public.ban_giao for delete to authenticated using ((select private.my_role()) in ('root', 'admin'));

drop policy if exists "authenticated all" on public.xuat_kho;
drop policy if exists "kho select" on public.xuat_kho;
drop policy if exists "kho insert" on public.xuat_kho;
drop policy if exists "kho update" on public.xuat_kho;
drop policy if exists "kho delete" on public.xuat_kho;
create policy "kho select" on public.xuat_kho for select to authenticated using ((select private.my_role()) is not null);
create policy "kho insert" on public.xuat_kho for insert to authenticated with check ((select private.my_role()) is not null);
create policy "kho update" on public.xuat_kho for update to authenticated
  using ((select private.my_role()) is not null) with check ((select private.my_role()) is not null);
create policy "kho delete" on public.xuat_kho for delete to authenticated using ((select private.my_role()) in ('root', 'admin'));

-- audit_log: root only (010 had root / admin; 013 narrowed it: only root reads the log).
drop policy if exists "authenticated read" on public.audit_log;
drop policy if exists "root admin read" on public.audit_log;
drop policy if exists "root read" on public.audit_log;
create policy "root read" on public.audit_log for select to authenticated
  using ((select private.my_role()) = 'root');

-- app_users (013): root sees all, admin sees all but root (and itself), a member sees own row. No insert / update / delete policy (and no grant).
drop policy if exists "xem ban than hoac admin xem tat ca" on public.app_users;
drop policy if exists "xem theo vai tro" on public.app_users;
create policy "xem theo vai tro" on public.app_users for select to authenticated
  using ((select private.my_role()) = 'root'
         or ((select private.my_role()) = 'admin' and role <> 'root')
         or (email = (select private.my_email()) and (select private.my_role()) is not null));

-- 4. Operations log + helpers.
create table if not exists public.nhat_ky (
  id        bigint generated always as identity primary key,
  at        timestamptz default now(),
  uid       uuid,
  email     text,
  ten       text,
  hanh_dong text not null,
  doi_tuong text,
  chi_tiet  jsonb
);
create index if not exists nhat_ky_at_idx on public.nhat_ky (at);
create index if not exists nhat_ky_email_at_idx on public.nhat_ky (email, at);
alter table public.nhat_ky enable row level security;
drop policy if exists "root admin read" on public.nhat_ky;
drop policy if exists "root read" on public.nhat_ky;
create policy "root read" on public.nhat_ky for select to authenticated
  using ((select private.my_role()) = 'root'); -- 013: root only
revoke all on public.nhat_ky from anon, authenticated, public;
grant select on public.nhat_ky to authenticated;
grant select, insert on public.nhat_ky to service_role; -- 013b: the Edge Function logs refused adds by an admin

-- Text from a client or a form: control characters removed, trimmed, cut to p_n characters.
create or replace function private.sach(p text, p_n int)
returns text
language sql immutable set search_path = '' as $$
  select left(btrim(regexp_replace(p, '[[:cntrl:]]', '', 'g')), p_n);
$$;
revoke execute on function private.sach(text, int) from public, anon, authenticated;

-- Writes one operations row for the caller (uid / e-mail from the JWT, name from app_users). Used by the RPCs.
create or replace function private.nd_ghi(p_hanh_dong text, p_doi_tuong text, p_chi_tiet jsonb)
returns void
language sql security definer set search_path = '' as $$
  insert into public.nhat_ky (uid, email, ten, hanh_dong, doi_tuong, chi_tiet)
  select auth.uid(), private.my_email(), (select u.ten from public.app_users u where u.email = private.my_email()),
         p_hanh_dong, p_doi_tuong, p_chi_tiet;
$$;
revoke execute on function private.nd_ghi(text, text, jsonb) from public, anon, authenticated;

-- 5. Data audit: nguon + INSERT.
alter table public.audit_log add column if not exists nguon text not null default 'app';

create or replace function private.audit_nguon()
returns text
language plpgsql stable set search_path = '' as $$
declare h text;
begin
  begin
    h := current_setting('request.headers', true)::json ->> 'x-nguon';
  exception when others then
    h := null; -- header JSON missing or malformed
  end;
  if h = 'import' then return 'import'; end if;
  if auth.uid() is null then return 'sql'; end if;
  return 'app';
end;
$$;
revoke execute on function private.audit_nguon() from public, anon, authenticated;

-- Same as 006 plus nguon.
create or replace function private.audit_row()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old is not distinct from new then
    return null; -- nothing changed
  end if;
  insert into public.audit_log (uid, email, tbl, op, row_id, old, new, nguon)
  values (auth.uid(), auth.jwt()->>'email', tg_table_name, tg_op, old.id,
          to_jsonb(old), case when tg_op = 'UPDATE' then to_jsonb(new) end, private.audit_nguon());
  return null; -- AFTER trigger: return value ignored
end;
$$;
revoke execute on function private.audit_row() from public, anon, authenticated;

create or replace function private.audit_ins()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.audit_log (uid, email, tbl, op, row_id, old, new, nguon)
  values (auth.uid(), auth.jwt()->>'email', tg_table_name, 'INSERT', new.id, null, to_jsonb(new), private.audit_nguon());
  return null; -- AFTER trigger: return value ignored
end;
$$;
revoke execute on function private.audit_ins() from public, anon, authenticated;

create or replace trigger audit_ins after insert on public.lenh_sx  for each row execute function private.audit_ins();
create or replace trigger audit_ins after insert on public.ban_giao for each row execute function private.audit_ins();
create or replace trigger audit_ins after insert on public.xuat_kho for each row execute function private.audit_ins();

-- 6. RPCs.
create or replace function public.vai_tro_cua_toi()
returns text
language sql stable security definer set search_path = '' as $$
  select private.my_role();
$$;

create or replace function public.nguoi_dung_ds()
returns setof public.app_users
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me text := private.my_role();
begin
  if v_me is null or v_me not in ('root', 'admin') then
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;
  return query select * from public.app_users u
    where v_me = 'root' or u.role <> 'root' -- nobody but root gets a root row, so no root is in any list or count
    order by case u.role when 'root' then 0 when 'admin' then 1 else 2 end, u.email;
end;
$$;

create or replace function public.nguoi_dung_them(p_email text, p_ten text, p_role text)
returns public.app_users
language plpgsql security definer set search_path = '' as $$
declare
  v_me text;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_old public.app_users;
  v_new public.app_users;
  v_co boolean;
begin
  perform pg_advisory_xact_lock(hashtext('public.app_users'));
  v_me := private.my_role();
  if v_me is null or v_me not in ('root', 'admin') then
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    raise exception 'Email không hợp lệ' using errcode = '22023';
  end if;
  if p_role is null or p_role not in ('root', 'admin', 'user') then
    raise exception 'Vai trò không hợp lệ' using errcode = '22023';
  end if;
  if v_me = 'admin' and p_role <> 'user' then
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;

  select * into v_old from public.app_users u where u.email = v_email for update;
  v_co := found;
  if v_co then
    -- a root row is root's business only: the refusal is the generic one (never "đã tồn tại", which would confirm it)
    if v_me <> 'root' and v_old.role = 'root' then
      raise exception 'Không đủ quyền' using errcode = '42501';
    end if;
    if v_old.active then
      raise exception 'Người dùng đã tồn tại' using errcode = '23505';
    end if;
    if v_me = 'admin' and v_old.role <> 'user' then -- admin cannot touch a root / admin row, even a locked one
      raise exception 'Không đủ quyền' using errcode = '42501';
    end if;
    update public.app_users u
    set ten = coalesce(nullif(private.sach(p_ten, 100), ''), u.ten), role = p_role, active = true
    where u.email = v_email returning * into v_new;
  else
    insert into public.app_users (email, ten, role, created_by)
    values (v_email, nullif(private.sach(p_ten, 100), ''), p_role, case when v_me = 'root' then 'hệ thống' else private.my_email() end)
    returning * into v_new;
  end if;
  if v_new.role = 'root' then -- a new root must not stay named as somebody's creator
    update public.app_users u set created_by = 'hệ thống' where u.created_by = v_email;
  end if;

  perform private.nd_ghi('nguoi_dung_tao', v_email,
    jsonb_build_object('cu', case when v_co then to_jsonb(v_old) end, 'moi', to_jsonb(v_new)));
  return v_new;
end;
$$;

create or replace function public.nguoi_dung_doi(p_email text, p_ten text, p_role text, p_active boolean)
returns public.app_users
language plpgsql security definer set search_path = '' as $$
declare
  v_me text;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_old public.app_users;
  v_new public.app_users;
  v_role text;
  v_active boolean;
begin
  perform pg_advisory_xact_lock(hashtext('public.app_users'));
  v_me := private.my_role();
  if v_me is null or v_me not in ('root', 'admin') then
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;
  -- for a caller who is not root a root row does not exist: same P0002 and message as an unknown e-mail
  select * into v_old from public.app_users u where u.email = v_email and (v_me = 'root' or u.role <> 'root') for update;
  if not found then
    raise exception 'Không tìm thấy người dùng' using errcode = 'P0002';
  end if;
  if p_role is not null and p_role not in ('root', 'admin', 'user') then
    raise exception 'Vai trò không hợp lệ' using errcode = '22023';
  end if;
  v_role := coalesce(p_role, v_old.role);
  v_active := coalesce(p_active, v_old.active);

  if v_me = 'admin' and (v_old.role <> 'user' or v_role <> 'user') then -- not above 'user', not a root / admin row
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;
  if v_old.role = 'root' and v_old.active and (v_role <> 'root' or not v_active)
     and not exists (select 1 from public.app_users u where u.role = 'root' and u.active and u.email <> v_email) then
    raise exception 'Không thể hạ quyền hoặc khóa root cuối cùng' using errcode = 'ND002';
  end if;
  if v_email = private.my_email() and (v_role <> v_old.role or v_active <> v_old.active) then
    raise exception 'Không thể tự đổi vai trò hoặc khóa chính mình' using errcode = 'ND001';
  end if;

  update public.app_users u
  set ten = coalesce(nullif(private.sach(p_ten, 100), ''), u.ten), role = v_role, active = v_active
  where u.email = v_email returning * into v_new;
  if v_new.role = 'root' then -- somebody made root must not stay named as a creator
    update public.app_users u set created_by = 'hệ thống' where u.created_by = v_email;
  end if;

  perform private.nd_ghi('nguoi_dung_doi', v_email, jsonb_build_object('cu', to_jsonb(v_old), 'moi', to_jsonb(v_new)));
  return v_new;
end;
$$;

-- Called by the Edge Function BEFORE it changes a password: same matrix as nguoi_dung_doi, plus the activity row.
create or replace function public.nguoi_dung_dat_lai_mk(p_email text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me text;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_old public.app_users;
begin
  v_me := private.my_role();
  if v_me is null or v_me not in ('root', 'admin') then
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;
  select * into v_old from public.app_users u where u.email = v_email and (v_me = 'root' or u.role <> 'root'); -- root hidden, as above
  if not found then
    raise exception 'Không tìm thấy người dùng' using errcode = 'P0002';
  end if;
  if v_me = 'admin' and v_old.role <> 'user' then
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;
  if v_email = private.my_email() then
    raise exception 'Không thể tự đặt lại mật khẩu của chính mình ở đây' using errcode = 'ND001';
  end if;
  perform private.nd_ghi('nguoi_dung_dat_lai_mk', v_email, jsonb_build_object('role', v_old.role));
end;
$$;

-- Edge Function only (service_role): the Auth user id of an e-mail, or NULL.
create or replace function public.nguoi_dung_auth_id(p_email text)
returns uuid
language sql stable security definer set search_path = '' as $$
  select u.id from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1;
$$;

create or replace function public.ghi_nhat_ky(p_hanh_dong text, p_doi_tuong text default null, p_chi_tiet jsonb default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.my_role() is null then
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;
  if p_hanh_dong is null or p_hanh_dong not in ('dang_nhap', 'dang_xuat', 'in_phieu', 'in_bang_ke') then
    raise exception 'Hành động không hợp lệ' using errcode = '22023';
  end if;
  if p_chi_tiet is not null and octet_length(p_chi_tiet::text) > 2048 then
    raise exception 'Chi tiết quá dài (tối đa 2 KB)' using errcode = '22023';
  end if;
  -- throttle: at most 30 rows per e-mail per minute (any action), so one member cannot flood the log
  if (select count(*) from public.nhat_ky n where n.email = private.my_email() and n.at > now() - interval '1 minute') >= 30 then
    raise exception 'Quá nhiều thao tác' using errcode = '54000';
  end if;
  perform private.nd_ghi(p_hanh_dong, private.sach(p_doi_tuong, 200), p_chi_tiet);
end;
$$;

create or replace function public.nhat_ky_don(p_giu_thang int default 12)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_cutoff timestamptz;
  v_n1 bigint;
  v_n2 bigint;
  v_ct jsonb;
begin
  if private.my_role() is distinct from 'root' then
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;
  if p_giu_thang is null or p_giu_thang < 3 then
    raise exception 'Phải giữ nhật ký ít nhất 3 tháng' using errcode = '22023';
  end if;
  v_cutoff := now() - make_interval(months => p_giu_thang);
  select count(*) into v_n1 from public.nhat_ky where at < v_cutoff;
  select count(*) into v_n2 from public.audit_log where at < v_cutoff;
  v_ct := jsonb_build_object('giu_thang', p_giu_thang, 'cutoff', to_char(v_cutoff at time zone 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD'),
                             'nhat_ky', v_n1, 'audit_log', v_n2);
  perform private.nd_ghi('nhat_ky_don', null, v_ct); -- first, so it exists even if the delete fails (it is newer than the cutoff)
  delete from public.nhat_ky where at < v_cutoff;
  delete from public.audit_log where at < v_cutoff;
  return v_ct;
end;
$$;

-- Not callable by anon / public; the first seven by authenticated (the checks are inside), the last by service_role only.
revoke execute on function public.vai_tro_cua_toi(), public.nguoi_dung_ds(), public.nguoi_dung_them(text, text, text),
  public.nguoi_dung_doi(text, text, text, boolean), public.nguoi_dung_dat_lai_mk(text),
  public.ghi_nhat_ky(text, text, jsonb), public.nhat_ky_don(int), public.nguoi_dung_auth_id(text)
  from public, anon;
grant execute on function public.vai_tro_cua_toi(), public.nguoi_dung_ds(), public.nguoi_dung_them(text, text, text),
  public.nguoi_dung_doi(text, text, text, boolean), public.nguoi_dung_dat_lai_mk(text),
  public.ghi_nhat_ky(text, text, jsonb), public.nhat_ky_don(int) to authenticated;
revoke execute on function public.nguoi_dung_auth_id(text) from authenticated;
grant execute on function public.nguoi_dung_auth_id(text) to service_role;

-- 7. One readable log. Helpers are in schema private (they run as the invoker, so authenticated needs EXECUTE).
-- Changed columns of an UPDATE as {"col": {"tu": old, "den": new}}, without version (always bumped).
create or replace function private.json_khac(p_old jsonb, p_new jsonb)
returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_object_agg(k, jsonb_build_object('tu', p_old->k, 'den', p_new->k))
  from jsonb_object_keys(p_new) as k
  where k <> 'version' and (p_old->k) is distinct from (p_new->k);
$$;

-- 'Thêm dòng Lệnh SX T0123 (sổ GCN)', 'Sửa Xuất kho T0123 (sổ XCT): so_luong 12 → 10', 'Xóa dòng Bàn giao T0456 (sổ DC)'
create or replace function private.mo_ta_du_lieu(p_tbl text, p_op text, p_old jsonb, p_new jsonb)
returns text
language sql immutable set search_path = '' as $$
  with b as (
    select case p_tbl when 'lenh_sx' then 'Lệnh SX' when 'ban_giao' then 'Bàn giao' when 'xuat_kho' then 'Xuất kho' else p_tbl end as bang,
           coalesce(p_new->>'ma_stt', p_old->>'ma_stt', '?')
             || coalesce(' (sổ ' || coalesce(p_new->>'loai', p_old->>'loai') || ')', '') as dong
  ), ch as (
    select e.key as k, coalesce(left((e.value->'tu') #>> '{}', 40), '∅') as o,
           coalesce(left((e.value->'den') #>> '{}', 40), '∅') as n
    from jsonb_each(private.json_khac(p_old, p_new)) e
  )
  select case p_op
    when 'INSERT' then 'Thêm dòng ' || b.bang || ' ' || b.dong
    when 'DELETE' then 'Xóa dòng ' || b.bang || ' ' || b.dong
    else 'Sửa ' || b.bang || ' ' || b.dong
         || coalesce(': ' || ((select string_agg(c.k || ' ' || c.o || ' → ' || c.n, ', ' order by c.k)
                               from (select * from ch order by k limit 3) c)
                              || case when (select count(*) from ch) > 3 then ' …' else '' end), '')
  end
  from b;
$$;

create or replace function private.mo_ta_thao_tac(p_hanh_dong text, p_doi_tuong text, p_chi_tiet jsonb)
returns text
language sql immutable set search_path = '' as $$
  select case p_hanh_dong
    when 'dang_nhap'  then 'Đăng nhập'
    when 'dang_xuat'  then 'Đăng xuất'
    when 'in_phieu'   then 'In phiếu' || coalesce(' ' || p_doi_tuong, '')
    when 'in_bang_ke' then 'In bảng kê' || coalesce(' ' || p_doi_tuong, '')
    when 'nguoi_dung_tao' then 'Thêm người dùng ' || coalesce(p_doi_tuong, '?')
                               || coalesce(' (' || (p_chi_tiet #>> '{moi,role}') || ')', '')
    when 'nguoi_dung_doi' then
      case
        when (p_chi_tiet #>> '{cu,role}') is distinct from (p_chi_tiet #>> '{moi,role}')
          then 'Đổi vai trò ' || coalesce(p_doi_tuong, '?') || ': ' || coalesce(p_chi_tiet #>> '{cu,role}', '?')
               || ' → ' || coalesce(p_chi_tiet #>> '{moi,role}', '?')
        when (p_chi_tiet #>> '{cu,active}') is distinct from (p_chi_tiet #>> '{moi,active}')
          then case when (p_chi_tiet #>> '{moi,active}') = 'true' then 'Mở khóa ' else 'Khóa ' end || coalesce(p_doi_tuong, '?')
        else 'Cập nhật ' || coalesce(p_doi_tuong, '?')
      end
    when 'nguoi_dung_dat_lai_mk' then 'Đặt lại mật khẩu ' || coalesce(p_doi_tuong, '?')
    when 'nhat_ky_don' then 'Dọn nhật ký: xóa ' || coalesce(p_chi_tiet->>'nhat_ky', '0') || ' dòng thao tác và '
                            || coalesce(p_chi_tiet->>'audit_log', '0') || ' dòng dữ liệu cũ hơn ' || coalesce(p_chi_tiet->>'cutoff', '?')
    else p_hanh_dong
  end;
$$;
revoke execute on function private.json_khac(jsonb, jsonb), private.mo_ta_du_lieu(text, text, jsonb, jsonb),
  private.mo_ta_thao_tac(text, text, jsonb) from public, anon;
grant execute on function private.json_khac(jsonb, jsonb), private.mo_ta_du_lieu(text, text, jsonb, jsonb),
  private.mo_ta_thao_tac(text, text, jsonb) to authenticated;

create or replace view public.v_nhat_ky with (security_invoker = on) as
select 'd' || a.id as id, a.at, lower(a.email) as email, u.ten, 'du_lieu'::text as loai_nguon,
       a.op as hanh_dong, a.tbl as bang, a.row_id,
       private.mo_ta_du_lieu(a.tbl, a.op, a.old, a.new) as mo_ta,
       case a.op when 'INSERT' then a.new when 'DELETE' then a.old else private.json_khac(a.old, a.new) end as chi_tiet,
       a.nguon
from public.audit_log a
left join public.app_users u on u.email = lower(a.email)
where (select private.my_role()) = 'root'
union all
select 't' || n.id, n.at, n.email, coalesce(u.ten, n.ten), 'thao_tac',
       n.hanh_dong, null::text, null::bigint,
       private.mo_ta_thao_tac(n.hanh_dong, n.doi_tuong, n.chi_tiet),
       n.chi_tiet, 'app'
from public.nhat_ky n
left join public.app_users u on u.email = n.email
where (select private.my_role()) = 'root';
revoke all on public.v_nhat_ky from anon, public;
grant select on public.v_nhat_ky to authenticated;

-- ===== Số PXK without gaps and with a per-month floor (011 + 012, final) — mirrors 011_so_pxk_lap_day.sql, 012_so_pxk_san.sql =====
-- so_pxk_dem (009) is no longer used by the trigger; it stays (read-only, harmless). The seed of the floors of 012 is kept: on a
-- fresh install it adds nothing, on an install with imported xuat_kho rows it floors each month at its highest AHyy/mm number.
create table if not exists public.so_pxk_san (
  ky  text primary key,   -- 'YY/MM', month in Asia/Ho_Chi_Minh
  san int  not null check (san >= 0)  -- floor: new numbers of that month are > san
);
alter table public.so_pxk_san enable row level security;
drop policy if exists "authenticated read" on public.so_pxk_san;
create policy "authenticated read" on public.so_pxk_san for select to authenticated
  using ((select coalesce((auth.jwt()->>'is_anonymous')::boolean, false)) = false);
revoke all on public.so_pxk_san from anon, authenticated, public;
grant select on public.so_pxk_san to authenticated;

insert into public.so_pxk_san (ky, san)
select p.m[1], max(p.m[2]::int)
from (select regexp_match(x.so_pxk, '^AH(\d{2}/\d{2})-(\d{1,9})$') as m from public.xuat_kho x) p
where p.m is not null and p.m[2]::int >= 1
group by p.m[1]
on conflict (ky) do nothing;

create or replace function private.cap_so_pxk()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_key  text := 'kho.pxk.h' || md5(new.so_pxk);
  v_so   text;
  v_ky   text;
  v_ukey text;
  v_u    text;
  v_f    int;
  v_n    int;
begin
  perform pg_advisory_xact_lock(hashtextextended('kho.pxk', 0)); -- waits for an in-flight duplicate / other issuer
  -- a retried upsert of a stored line keeps its number
  select x.so_pxk into v_so from public.xuat_kho x where x.client_id = new.client_id;
  -- another line of the same phiếu already got one in this transaction
  if v_so is null then
    v_so := nullif(current_setting(v_key, true), '');
  end if;
  if v_so is null then
    v_ky   := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YY/MM');
    v_ukey := 'kho.pxk.u' || replace(v_ky, '/', '_');           -- numbers issued so far in this transaction
    v_u    := coalesce(current_setting(v_ukey, true), '');
    -- first issue in a month without a floor row: floor 0, remembered so a later re-run of 012 cannot add a floor
    insert into public.so_pxk_san (ky, san) values (v_ky, 0) on conflict (ky) do nothing;
    select s.san into v_f from public.so_pxk_san s where s.ky = v_ky;
    -- smallest unused number above the floor: candidates are floor+1 and (every used number above the floor + 1)
    with used as (
      select (regexp_match(x.so_pxk, '^AH\d{2}/\d{2}-(\d{1,9})$'))[1]::int as s
      from public.xuat_kho x
      where x.so_pxk like ('AH' || v_ky || '-%')
      union
      select t::int from unnest(string_to_array(nullif(v_u, ''), ',')) as t
    ), u as (select s from used where s >= 1)
    select min(c.n) into v_n
    from (select v_f + 1 as n union select s + 1 from u where s > v_f) c
    where c.n > v_f and not exists (select 1 from u where u.s = c.n);
    v_so := 'AH' || v_ky || '-' || lpad(v_n::text, greatest(3, length(v_n::text)), '0');
    perform set_config(v_ukey, case when v_u = '' then v_n::text else v_u || ',' || v_n end, true);
  end if;
  perform set_config(v_key, v_so, true); -- transaction-local; rolled back with a failed savepoint
  new.so_pxk := v_so;
  return new;
end;
$$;
revoke execute on function private.cap_so_pxk() from public, anon, authenticated;
-- the trigger cap_so_pxk (009) already points at this function name: nothing else to change.

-- Gap RANGES per month, only above the month's floor (p_ky 'YY/MM', null = all months). Legacy holes below the floor
-- are not reported. A month with no floor row counts from 0. security invoker (RLS applies, so_pxk_san is readable
-- by authenticated) + private.my_role() check; authenticated only.
create or replace function public.phieu_nhay_so(p_ky text default null)
returns table (ky text, tu_so int, den_so int, so_thieu int, mo_ta text)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if private.my_role() is null then
    raise exception 'Không đủ quyền' using errcode = '42501';
  end if;
  return query
  with p as (
    select regexp_match(x.so_pxk, '^AH(\d{2}/\d{2})-(\d{1,9})$') as m from public.xuat_kho x
  ), n as (
    select distinct p.m[1] as k, p.m[2]::int as s
    from p
    where p.m is not null and p.m[2]::int >= 1 and (p_ky is null or p.m[1] = p_ky)
  ), f as (
    select n.k, n.s, coalesce(sf.san, 0) as fl
    from n left join public.so_pxk_san sf on sf.ky = n.k
  ), a as (
    select f.k, f.s, f.fl from f where f.s > f.fl            -- numbers above the floor only
  ), g as (
    select a.k, a.s, coalesce(lag(a.s) over (partition by a.k order by a.s), a.fl) as truoc from a
  )
  select g.k, g.truoc + 1, g.s - 1, g.s - g.truoc - 1,
         'AH' || g.k || '-' || lpad((g.truoc + 1)::text, greatest(3, length((g.truoc + 1)::text)), '0')
         || case when g.s - g.truoc - 1 > 1
                 then ' .. AH' || g.k || '-' || lpad((g.s - 1)::text, greatest(3, length((g.s - 1)::text)), '0') else '' end
  from g
  where g.s - g.truoc > 1
  order by g.k, g.truoc;
end;
$$;
revoke execute on function public.phieu_nhay_so(text) from public, anon;
grant execute on function public.phieu_nhay_so(text) to authenticated;

-- 016b: planner settings of the four heavy report functions (see 016b_tinh_chinh_ham.sql)
alter function public.bc_xuat_theo_ngay(text, date, date, text) set work_mem = '64MB';
alter function public.bc_xuat_theo_ngay(text, date, date, text) set enable_nestloop = off;
alter function public.bc_theo_thang(text, int) set work_mem = '64MB';
alter function public.bc_theo_thang(text, int) set enable_nestloop = off;
alter function public.bc_tinh_hinh(text, text, text, boolean, text) set work_mem = '64MB';
alter function public.bc_phieu(text, date, date, text) set work_mem = '64MB';

-- 018: Báo cáo > Tổng quan in one call: the same rows as the calls it replaces (see 018_bc_tong_quan.sql)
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

-- ===== Speed (021): summary tables + triggers, reports read them, search RPC (mirrors 021a-021d, without the bc_cu copy) =====
create table if not exists private.bc_xk (
  loai text not null, ngay_xk date, so_pxk text, tham_chieu text, ma_ct text, ten_ct text, lhx text,
  so_dong bigint not null, sl numeric, kl numeric not null);
create index if not exists bc_xk_ngay_idx on private.bc_xk (ngay_xk, loai);
create table if not exists private.bc_ct (
  loai text not null, khoi bigint not null, ma_ct text, ten_ct text, con boolean not null, so_dong bigint not null,
  sl_lenh numeric not null, sl_bg numeric not null, sl_xuat numeric not null, kl_lenh numeric not null, kl_xuat numeric not null);
create index if not exists bc_ct_khoi_idx on private.bc_ct (khoi, loai);
create index if not exists lenh_sx_khoi_idx on public.lenh_sx ((id / 250), loai);
revoke all on private.bc_xk, private.bc_ct from public, anon, authenticated;

-- The one definition of each summary: used to recompute a group, to rebuild and to verify.
create or replace view private.v_bc_xk as
select x.loai, x.ngay_xk, x.so_pxk, x.tham_chieu, l.ma_ct, l.ten_ct, x.loai_hinh_xuat as lhx,
       count(*) as so_dong, sum(l.so_luong) as sl, sum(coalesce(l.so_luong, 0) * coalesce(l.trong_luong_rieng, 0)) as kl
from public.xuat_kho x left join public.lenh_sx l on l.loai = x.loai and l.ma_stt = x.ma_stt
group by x.loai, x.ngay_xk, x.so_pxk, x.tham_chieu, l.ma_ct, l.ten_ct, x.loai_hinh_xuat;

create or replace view private.v_bc_ct as
select s.loai, s.khoi, s.ma_ct, s.ten_ct, s.con, count(*) as so_dong, sum(s.sl) as sl_lenh, sum(s.sl * s.nbg) as sl_bg,
       sum(s.sl * s.nxk) as sl_xuat, sum(s.sl * s.tlr) as kl_lenh, sum(s.sl * s.tlr * s.nxk) as kl_xuat
from (select l.loai, l.id / 250 as khoi, l.ma_ct, l.ten_ct, coalesce(l.so_luong, 0) as sl, coalesce(l.trong_luong_rieng, 0) as tlr, b.n as nbg, x.n as nxk,
             coalesce(l.so_luong, 0) * (1 - x.n) > 0 as con
      from public.lenh_sx l
      cross join lateral (select count(*) as n from public.ban_giao bb where bb.loai = l.loai and bb.ma_stt = l.ma_stt) b
      cross join lateral (select count(*) as n from public.xuat_kho xx where xx.loai = l.loai and xx.ma_stt = l.ma_stt) x) s
group by s.loai, s.khoi, s.ma_ct, s.ten_ct, s.con;
revoke all on private.v_bc_xk, private.v_bc_ct from public, anon, authenticated;

-- Recompute groups. p_ngay: [[loai, day or null], ...]; p_ct: [[loai, Lệnh SX id / 250], ...].
create or replace function private.bc_tinh(p_ngay jsonb, p_ct jsonb)
returns void
language plpgsql security definer set search_path = '' set plan_cache_mode = force_custom_plan as $$
declare r record;
begin
  if p_ngay is null and p_ct is null then return; end if;
  perform pg_advisory_xact_lock(hashtextextended('kho.bc', 0)); -- the statements below see what the previous holder committed
  for r in select j->>0 as loai, (j->>1)::date as ngay from jsonb_array_elements(p_ngay) j loop
    delete from private.bc_xk b where b.loai = r.loai and (b.ngay_xk = r.ngay or (r.ngay is null and b.ngay_xk is null));
    insert into private.bc_xk
    select * from private.v_bc_xk v where v.loai = r.loai and (v.ngay_xk = r.ngay or (r.ngay is null and v.ngay_xk is null));
  end loop;
  for r in select j->>0 as loai, (j->>1)::bigint as khoi from jsonb_array_elements(p_ct) j loop
    delete from private.bc_ct b where b.loai = r.loai and b.khoi = r.khoi;
    insert into private.bc_ct select * from private.v_bc_ct v where v.loai = r.loai and v.khoi = r.khoi;
  end loop;
end $$;

-- Full rebuild (first fill, or after triggers were switched off).
create or replace function private.bc_tinh_lai()
returns void
language plpgsql security definer set search_path = '' set work_mem = '64MB' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('kho.bc', 0));
  delete from private.bc_xk;
  insert into private.bc_xk select * from private.v_bc_xk;
  delete from private.bc_ct;
  insert into private.bc_ct select * from private.v_bc_ct;
end $$;

-- Verify: 0 rows different in each table means the summaries equal the raw data.
create or replace function private.bc_kiem()
returns table (bang text, lech bigint)
language sql stable security definer set search_path = '' set work_mem = '64MB' as $$
  select 'bc_xk', count(*) from (
    (select * from private.bc_xk except all select * from private.v_bc_xk)
    union all (select * from private.v_bc_xk except all select * from private.bc_xk)) d
  union all
  select 'bc_ct', count(*) from (
    (select * from private.bc_ct except all select * from private.v_bc_ct)
    union all (select * from private.v_bc_ct except all select * from private.bc_ct)) d;
$$;

-- The keys of the rows a statement touched. Updates that change no summarised column are skipped.
create or replace function private.bc_trg()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_ngay jsonb; v_ct jsonb;
begin
  if tg_op = 'TRUNCATE' then
    perform private.bc_tinh_lai();
    return null;
  end if;

  if tg_table_name = 'xuat_kho' then
    if tg_op = 'INSERT' then
      select jsonb_agg(distinct jsonb_build_array(n.loai, n.ngay_xk)), jsonb_agg(distinct jsonb_build_array(n.loai, l.id / 250))
      into v_ngay, v_ct from new_rows n join public.lenh_sx l on l.loai = n.loai and l.ma_stt = n.ma_stt;
    elsif tg_op = 'DELETE' then
      select jsonb_agg(distinct jsonb_build_array(o.loai, o.ngay_xk)), jsonb_agg(distinct jsonb_build_array(o.loai, l.id / 250))
      into v_ngay, v_ct from old_rows o left join public.lenh_sx l on l.loai = o.loai and l.ma_stt = o.ma_stt;
    else
      with o as (select id, loai, ma_stt, ngay_xk, so_pxk, tham_chieu, loai_hinh_xuat from old_rows),
           n as (select id, loai, ma_stt, ngay_xk, so_pxk, tham_chieu, loai_hinh_xuat from new_rows),
           d as ((select * from o except select * from n) union all (select * from n except select * from o))
      select jsonb_agg(distinct jsonb_build_array(d.loai, d.ngay_xk)), jsonb_agg(distinct jsonb_build_array(d.loai, l.id / 250))
      into v_ngay, v_ct from d left join public.lenh_sx l on l.loai = d.loai and l.ma_stt = d.ma_stt;
    end if;

  elsif tg_table_name = 'ban_giao' then
    if tg_op = 'INSERT' then
      select jsonb_agg(distinct jsonb_build_array(n.loai, l.id / 250))
      into v_ct from new_rows n join public.lenh_sx l on l.loai = n.loai and l.ma_stt = n.ma_stt;
    elsif tg_op = 'DELETE' then
      select jsonb_agg(distinct jsonb_build_array(o.loai, l.id / 250))
      into v_ct from old_rows o join public.lenh_sx l on l.loai = o.loai and l.ma_stt = o.ma_stt;
    else
      with o as (select id, loai, ma_stt from old_rows), n as (select id, loai, ma_stt from new_rows),
           d as ((select * from o except select * from n) union all (select * from n except select * from o))
      select jsonb_agg(distinct jsonb_build_array(d.loai, l.id / 250))
      into v_ct from d join public.lenh_sx l on l.loai = d.loai and l.ma_stt = d.ma_stt;
    end if;

  else -- lenh_sx
    if tg_op = 'INSERT' then
      select jsonb_agg(distinct jsonb_build_array(n.loai, n.id / 250)) into v_ct from new_rows n;
    elsif tg_op = 'DELETE' then
      select jsonb_agg(distinct jsonb_build_array(o.loai, o.id / 250)) into v_ct from old_rows o;
    else
      with o as (select id, loai, ma_stt, ma_ct, ten_ct, so_luong, trong_luong_rieng from old_rows),
           n as (select id, loai, ma_stt, ma_ct, ten_ct, so_luong, trong_luong_rieng from new_rows),
           d as ((select * from o except select * from n) union all (select * from n except select * from o))
      select (select jsonb_agg(distinct jsonb_build_array(d.loai, d.id / 250)) from d),
             (select jsonb_agg(distinct jsonb_build_array(x.loai, x.ngay_xk))
              from d join public.xuat_kho x on x.loai = d.loai and x.ma_stt = d.ma_stt)
      into v_ct, v_ngay;
    end if;
  end if;

  perform private.bc_tinh(v_ngay, v_ct);
  return null;
end $$;
revoke execute on function private.bc_tinh(jsonb, jsonb), private.bc_tinh_lai(), private.bc_kiem(), private.bc_trg()
  from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['lenh_sx', 'ban_giao', 'xuat_kho'] loop
    execute format('create or replace trigger bc_ins after insert on public.%I referencing new table as new_rows for each statement execute function private.bc_trg()', t);
    execute format('create or replace trigger bc_upd after update on public.%I referencing old table as old_rows new table as new_rows for each statement execute function private.bc_trg()', t);
    execute format('create or replace trigger bc_del after delete on public.%I referencing old table as old_rows for each statement execute function private.bc_trg()', t);
    execute format('create or replace trigger bc_trunc after truncate on public.%I for each statement execute function private.bc_trg()', t);
  end loop;
end $$;
select private.bc_tinh_lai(); -- 021b

-- 'ct' / 'so' / 'tong' without a search text and without a hạng mục come from bc_ct; 'stt' rows and searches still read the lines (023: p_hang_muc).
-- The 5-argument function (earlier in this file) is dropped first: with a 6th argument that has a default, a 5-argument call would be ambiguous.
drop function if exists public.bc_tinh_hinh(text, text, text, boolean, text);
create function public.bc_tinh_hinh(p_loai text default null, p_nhom text default 'ct', p_q text default null,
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

-- The hạng mục of one công trình (exact Mã CT) in the chosen sổ (null = all three), for the second drop-down.
create or replace function public.bc_hang_muc(p_loai text default null, p_ma_ct text default null)
returns table (hang_muc text, so_dong bigint)
language sql stable security definer set search_path = '' as $$
  select l.hang_muc, count(*)::bigint
  from public.lenh_sx l
  where (select private.my_role()) is not null and l.ma_ct = p_ma_ct and (p_loai is null or l.loai = p_loai) and coalesce(l.hang_muc, '') <> ''
  group by l.hang_muc
  order by l.hang_muc;
$$;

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

revoke execute on function public.bc_tinh_hinh(text, text, text, boolean, text, text), public.bc_hang_muc(text, text), public.bc_xuat_theo_ngay(text, date, date, text),
  public.bc_phieu(text, date, date, text), public.bc_theo_thang(text, int), public.bc_tong_quan(text, int, date) from anon, public;
grant execute on function public.bc_tinh_hinh(text, text, text, boolean, text, text), public.bc_hang_muc(text, text), public.bc_xuat_theo_ngay(text, date, date, text),
  public.bc_phieu(text, date, date, text), public.bc_theo_thang(text, int), public.bc_tong_quan(text, int, date) to authenticated;

create extension if not exists pg_trgm with schema extensions;
create index if not exists lenh_sx_tim_idx on public.lenh_sx using gin
  (ma_stt extensions.gin_trgm_ops, so_lenh_sx extensions.gin_trgm_ops, ma_ct extensions.gin_trgm_ops,
   ten_ct extensions.gin_trgm_ops, ten_mat_hang extensions.gin_trgm_ops);
create index if not exists ban_giao_tim_idx on public.ban_giao using gin
  (ma_stt extensions.gin_trgm_ops, so_phieu_bg extensions.gin_trgm_ops);
create index if not exists xuat_kho_tim_idx on public.xuat_kho using gin
  (ma_stt extensions.gin_trgm_ops, so_pxk extensions.gin_trgm_ops, tham_chieu extensions.gin_trgm_ops);

-- One list page, newest first. p_bang: 'lsx' | 'bg' | 'xk'. p_dem: also count the unfiltered list (a search is always counted).
-- security definer: row level security would keep ilike away from the indexes. Returns nothing to a caller who is not an app user.
create or replace function public.ds_trang(p_bang text, p_loai text, p_q text default '', p_from int default 0,
                                           p_limit int default 50, p_dem boolean default true)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  tran_dem constant int := 10000;
  v_tbl text := case p_bang when 'lsx' then 'lenh_sx' when 'bg' then 'ban_giao' when 'xk' then 'xuat_kho' end;
  v_view text := case p_bang when 'lsx' then 'lenh_sx' when 'bg' then 'v_ban_giao' when 'xk' then 'v_xuat_kho' end;
  v_q text := translate(coalesce(p_q, ''), '"\', '');
  v_from int := greatest(coalesce(p_from, 0), 0);
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_pat text;
  v_max int;
  v_sql text;
  v_ids bigint[];
  v_count bigint;
  v_rows jsonb;
begin
  if private.my_role() is null then
    return jsonb_build_object('rows', '[]'::jsonb, 'count', 0, 'tran', false);
  end if;
  if v_tbl is null then
    raise exception 'Bảng không hợp lệ' using errcode = '22023';
  end if;

  if coalesce(p_q, '') = '' then
    execute format('select array(select t.id from public.%I t where t.loai = $1 order by t.id desc offset $2 limit $3)', v_tbl)
      into v_ids using p_loai, v_from, v_limit;
    if p_dem then
      execute format('select count(*) from public.%I t where t.loai = $1', v_tbl) into v_count using p_loai;
    end if;
  else
    v_pat := '%' || replace(v_q, '*', '%') || '%';
    v_max := greatest(tran_dem, v_from + v_limit) + 1;
    -- The pattern is written into the statement (%L) so the planner can choose per search: walk the newest ids (common text)
    -- or use the trigram index (rare text). The newest v_max of the union = the newest v_max of each half.
    v_sql := format('(select t.id from public.%I t where t.loai = %L and (%s) order by t.id desc limit %s)', v_tbl, p_loai,
      (select string_agg(format('t.%I ilike %L', c, v_pat), ' or ')
       from unnest(case p_bang when 'lsx' then array['ma_stt', 'so_lenh_sx', 'ma_ct', 'ten_ct', 'ten_mat_hang']
                               when 'bg' then array['ma_stt', 'so_phieu_bg'] else array['ma_stt', 'so_pxk', 'tham_chieu'] end) c), v_max);
    if p_bang <> 'lsx' then -- Mã CT and Tên mặt hàng live in Lệnh SX
      v_sql := v_sql || format(' union (select t.id from public.%I t join public.lenh_sx l on l.loai = t.loai and l.ma_stt = t.ma_stt '
        'where t.loai = %L and l.loai = %L and (l.ma_ct ilike %L or l.ten_mat_hang ilike %L) order by t.id desc limit %s)',
        v_tbl, p_loai, p_loai, v_pat, v_pat, v_max);
    end if;
    execute format('select array(select u.id from (%s) u order by u.id desc limit %s)', v_sql, v_max) into v_ids;
    v_count := cardinality(v_ids);
    v_ids := v_ids[v_from + 1 : v_from + v_limit];
  end if;

  execute format('select coalesce(jsonb_agg(to_jsonb(v) order by v.id desc), ''[]'') from public.%I v where v.id = any($1)', v_view)
    into v_rows using v_ids;
  return jsonb_build_object('rows', v_rows,
    'count', case when coalesce(p_q, '') = '' then v_count else least(v_count, tran_dem) end,
    'tran', coalesce(p_q, '') <> '' and v_count > tran_dem);
end $$;
revoke execute on function public.ds_trang(text, text, text, int, int, boolean) from public, anon;
grant execute on function public.ds_trang(text, text, text, int, int, boolean) to authenticated;
