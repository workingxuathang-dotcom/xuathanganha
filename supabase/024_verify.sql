-- Verify 024 (run after 024_tong_hop_hang_muc.sql; needs schema bc_023 made by it). Paste the WHOLE file and Run, outside working hours.
-- THE RESULT APPEARS AS AN ERROR MESSAGE starting "KET QUA": that is on purpose. The script writes test rows, then the error
-- undoes everything. Every number must be 0.
--   cu : bc_tinh_hinh calls (stt / ct / so / tong, with and without p_hang_muc) whose result differs from the 023 copy in bc_023
--   hm : p_nhom 'hm' rows that differ from a hand-written group-by over the 'stt' rows of the same filter (bc_023), and a 'hm' call
--        without p_ma_ct and p_hang_muc that returns anything
-- Run twice inside: before and after random inserts / updates (hạng mục null, blank, renamed) / deletes.
do $verify$
declare
  kq text := '';
  u record;
  ct text;
  h1 text;
  n bigint;
  vong text;
  goi text;
  args text;
  lech int;
  d boolean;
begin
  select a.id, a.email into u from public.app_users p join auth.users a on lower(a.email) = p.email
  where p.active and a.email_confirmed_at is not null limit 1;
  if u.id is null then raise exception 'Không có người dùng app nào để thử'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u.id, 'email', u.email, 'role', 'authenticated',
    'session_id', (select s.id from auth.sessions s where s.user_id = u.id limit 1))::text, true);
  select ma_ct into ct from public.lenh_sx where ma_ct is not null order by id desc limit 1;
  select hang_muc into h1 from public.lenh_sx where ma_ct = ct and coalesce(hang_muc, '') <> '' limit 1;

  foreach vong in array array['truoc khi ghi thu', 'sau khi ghi thu'] loop
    if vong = 'sau khi ghi thu' then
      insert into public.lenh_sx (loai, ma_stt, ma_ct, ten_ct, hang_muc, so_luong, trong_luong_rieng)
      select (array['XCT','DC','GCN'])[1 + g % 3], 'ZV' || g, case when g % 5 = 0 then null else ct end, 'Thử',
             case g % 4 when 0 then null when 1 then '' else 'ZH-' || (g % 3) end, case when g % 7 = 0 then null else g end, g / 7.0
      from generate_series(1, 30) g;
      insert into public.ban_giao (loai, ma_stt) select loai, ma_stt from public.lenh_sx where ma_stt like 'ZV%' and random() < 0.5;
      insert into public.xuat_kho (loai, ma_stt, ngay_xk, so_pxk, tham_chieu, loai_hinh_xuat)
      select loai, ma_stt, case when id % 4 = 0 then null else current_date - (id % 9)::int end,
             case when id % 5 = 0 then null else 'ZV-' || (id % 6) end, 'ZVTC' || (id % 3), ' xuất công TRÌNH '
      from public.lenh_sx, generate_series(1, 2) where ma_stt like 'ZV%' and random() < 0.6;
      update public.xuat_kho set ngay_xk = coalesce(ngay_xk, current_date) - 40, tham_chieu = 'ZVSUA' where id in (select id from public.xuat_kho order by random() limit 15);
      update public.lenh_sx set so_luong = coalesce(so_luong, 0) + 2, trong_luong_rieng = 1.5 where id in (select id from public.lenh_sx order by random() limit 8);
      update public.lenh_sx set hang_muc = case when random() < .3 then null when random() < .5 then '' else 'ZH-moi' end
        where id in (select id from public.lenh_sx where ma_ct = ct order by random() limit 12);
      update public.lenh_sx set ma_ct = 'ZCT-DOI', ten_ct = 'Đổi tên', hang_muc = 'ZH-DOI' where id in (select id from public.lenh_sx order by random() limit 4);
      update public.lenh_sx set ma_stt = 'ZVR' || id where id in (
        select x.id from public.lenh_sx x where x.ma_stt like 'ZV%' or x.id in (select id from public.lenh_sx order by random() limit 2) limit 6);
      delete from public.xuat_kho where id in (select id from public.xuat_kho order by random() limit 8);
      delete from public.ban_giao where id in (select id from public.ban_giao order by random() limit 4);
      delete from public.lenh_sx x where x.ma_stt like 'ZV%'
        and not exists (select 1 from public.xuat_kho k where k.loai = x.loai and k.ma_stt = x.ma_stt)
        and not exists (select 1 from public.ban_giao b where b.loai = x.loai and b.ma_stt = x.ma_stt);
    end if;

    kq := kq || E'\n' || vong || ':';
    select hang_muc into h1 from public.lenh_sx where ma_ct = ct and coalesce(hang_muc, '') <> '' order by random() limit 1;

    lech := 0;
    foreach goi in array array[
      'bc_tinh_hinh(null, ''stt'', '''', false, null)', format('bc_tinh_hinh(null, ''stt'', '''', false, %L)', ct),
      format('bc_tinh_hinh(null, ''stt'', '''', true, %L, %L)', ct, h1), format('bc_tinh_hinh(''XCT'', ''stt'', ''a'', false, %L)', ct),
      format('bc_tinh_hinh(null, ''stt'', '''', false, null, %L)', h1),
      'bc_tinh_hinh(null, ''ct'', null, false, null)', 'bc_tinh_hinh(null, ''ct'', ''a'', false, null)',
      format('bc_tinh_hinh(null, ''ct'', '''', false, %L)', ct), format('bc_tinh_hinh(null, ''ct'', '''', false, %L, %L)', ct, h1),
      'bc_tinh_hinh(''GCN'', ''ct'', '''', true, null)', 'bc_tinh_hinh(null, ''so'', '''', false, null)',
      format('bc_tinh_hinh(null, ''so'', ''a'', true, %L)', ct), format('bc_tinh_hinh(null, ''so'', '''', false, %L, %L)', ct, h1),
      format('bc_tinh_hinh(null, ''tong'', '''', false, %L)', ct), format('bc_tinh_hinh(null, ''tong'', '''', false, %L, %L)', ct, h1),
      'bc_tinh_hinh(null, ''tong'', ''a'', false, null)', 'bc_tinh_hinh(''XCT'', ''tong'', '''', true, null)'] loop
      execute format('select (select jsonb_agg(to_jsonb(t)) from public.%s t) is distinct from (select jsonb_agg(to_jsonb(t)) from bc_023.%s t)', goi, goi) into d;
      if d then lech := lech + 1; kq := kq || ' [khac: ' || goi || ']'; end if;
    end loop;
    kq := kq || ' cu=' || lech;

    -- 'hm' = the 'stt' rows of the same filter (023 function), grouped by Mã CT and hạng mục (blank = null) and summed, by hand
    lech := 0;
    foreach args in array array[
      format('null, %L, false, %L, null', '', ct), format('''XCT'', %L, false, %L, null', '', ct), format('''GCN'', %L, false, %L, null', '', ct),
      format('null, %L, false, %L, null', 'a', ct), format('null, %L, true, %L, null', '', ct), format('null, %L, false, %L, %L', '', ct, h1),
      format('null, %L, false, %L, null', '', 'ZCT-DOI'), format('null, %L, false, null, %L', '', h1), format('null, %L, true, %L, %L', 'a', ct, h1),
      format('''DC'', %L, false, %L, null', 'ZV', ct), format('null, %L, false, %L, null', '', 'zz-khong-co')] loop
      execute format($q$select (select jsonb_agg(to_jsonb(t)) from public.bc_tinh_hinh(%1$s, 'hm'::text, %2$s) t) is distinct from
        (select jsonb_agg(jsonb_build_object('loai', g.loai, 'ma_ct', g.ma_ct, 'ten_ct', g.ten_ct, 'hang_muc', g.hm, 'ma_stt', null, 'ten_mat_hang', null,
            'quy_cach', null, 'dvt', null, 'so_dong', g.n, 'sl_lenh', g.a, 'sl_bg', g.b, 'sl_xuat', g.c, 'sl_con', g.d, 'kl_lenh', g.e, 'kl_xuat', g.f,
            'kl_con', g.g) order by g.ma_ct nulls last, g.hm nulls last)
         from (select string_agg(distinct t.loai, ', ') as loai, t.ma_ct, max(t.ten_ct) as ten_ct, nullif(btrim(t.hang_muc), '') as hm, count(*) as n,
                 sum(t.sl_lenh) as a, sum(t.sl_bg) as b, sum(t.sl_xuat) as c, sum(t.sl_con) as d, sum(t.kl_lenh) as e, sum(t.kl_xuat) as f, sum(t.kl_con) as g
               from bc_023.bc_tinh_hinh(%1$s, 'stt'::text, %2$s) t group by t.ma_ct, nullif(btrim(t.hang_muc), '')) g)$q$,
        split_part(args, ', ', 1), regexp_replace(args, '^[^,]*, ', ''))
        into d;
      if d then lech := lech + 1; kq := kq || ' [khac hm: ' || args || ']'; end if;
    end loop;
    select count(*) into n from public.bc_tinh_hinh(null, 'hm', '', false, null, null);
    if n <> 0 then lech := lech + 1; kq := kq || ' [hm khong co cong trinh tra ve dong]'; end if;
    kq := kq || ' hm=' || lech;
  end loop;

  select count(*) into n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'bc_tinh_hinh'
    and (has_function_privilege('anon', p.oid, 'execute') or p.pronargs = 5);
  kq := kq || ' quyen=' || n;
  raise exception 'KET QUA (đã hoàn tác, không lưu gì): %', kq;
end $verify$;
