-- Make lenh_sx.chieu_dai text (some Excel cells hold sizes like PL10*320). Run once in Supabase SQL Editor.
-- Views and the function depend on the column, so they are dropped and recreated unchanged.
begin;
drop function public.phieu_xuat_kho(text, text);
drop view public.v_xuat_kho;
drop view public.v_ban_giao;
alter table public.lenh_sx alter column chieu_dai type text using chieu_dai::text;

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
revoke all on public.v_ban_giao, public.v_xuat_kho from anon;
revoke execute on function public.phieu_xuat_kho(text, text) from anon, public;
grant execute on function public.phieu_xuat_kho(text, text) to authenticated;
commit;
