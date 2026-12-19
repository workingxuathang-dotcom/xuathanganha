-- Verify 023 (run after 023_cong_trinh_hang_muc.sql; needs schema bc_cu from 021c). Paste the WHOLE file and Run, outside working hours.
-- THE RESULT APPEARS AS AN ERROR MESSAGE starting "KET QUA": that is on purpose. The script writes test rows, then the error
-- undoes everything, so no row, audit line or realtime message is left. Every number must be 0.
--   tinh_hinh : bc_tinh_hinh calls (all sổ / one sổ, p_ma_ct, p_q, p_chi_con, nhom stt/ct/so/tong) whose result differs from the old copy in bc_cu
--   hang_muc  : p_hang_muc filtering that differs from a hand-written query, and bc_hang_muc lists that differ from a plain group by
--   quyen     : the new functions may not be called by anon
-- Run twice inside: before and after random inserts / updates (hạng mục null, empty, renamed) / deletes on the three tables.
do $verify$
declare
  kq text := '';
  u record;
  ct text;
  hm text;
  n bigint;
  vong text;
  goi text;
  lech int;
  loai_ text;
  ja jsonb;
  jb jsonb;
  d boolean;
begin
  select a.id, a.email into u from public.app_users p join auth.users a on lower(a.email) = p.email
  where p.active and a.email_confirmed_at is not null limit 1;
  if u.id is null then raise exception 'Không có người dùng app nào để thử'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u.id, 'email', u.email, 'role', 'authenticated',
    'session_id', (select s.id from auth.sessions s where s.user_id = u.id limit 1))::text, true);
  select ma_ct into ct from public.lenh_sx where ma_ct is not null order by id desc limit 1;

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

    -- 1. every old call: same columns, values and order as the old function (5 arguments; the 6th defaults to null)
    lech := 0;
    foreach goi in array array[
      'bc_tinh_hinh(null, ''stt'', '''', false, null)', format('bc_tinh_hinh(null, ''stt'', '''', false, %L)', ct),
      format('bc_tinh_hinh(''XCT'', ''stt'', '''', false, %L)', ct), format('bc_tinh_hinh(null, ''stt'', '''', true, %L)', ct),
      'bc_tinh_hinh(null, ''stt'', '''', true, null)', 'bc_tinh_hinh(null, ''stt'', ''a'', false, null)',
      'bc_tinh_hinh(''DC'', ''stt'', ''ZV'', false, null)', 'bc_tinh_hinh(null, ''stt'', null, false, ''ZCT-DOI'')',
      'bc_tinh_hinh(null, ''stt'', '''', false, ''zz-khong-co'')',
      'bc_tinh_hinh(null, ''ct'', null, false, null)', 'bc_tinh_hinh(null, ''ct'', ''a'', false, null)',
      format('bc_tinh_hinh(null, ''ct'', '''', false, %L)', ct), 'bc_tinh_hinh(''GCN'', ''ct'', '''', true, null)',
      'bc_tinh_hinh(null, ''so'', '''', false, null)', format('bc_tinh_hinh(null, ''so'', ''a'', true, %L)', ct),
      format('bc_tinh_hinh(null, ''tong'', '''', false, %L)', ct), 'bc_tinh_hinh(null, ''tong'', ''a'', false, null)',
      'bc_tinh_hinh(''XCT'', ''tong'', '''', true, null)', 'bc_tinh_hinh(null, ''tong'', '''', false, null)'] loop
      execute format('select (select jsonb_agg(to_jsonb(t)) from public.%s t) is distinct from (select jsonb_agg(to_jsonb(t)) from bc_cu.%s t)', goi, goi) into d;
      if d then lech := lech + 1; kq := kq || ' [khac: ' || goi || ']'; end if;
    end loop;
    kq := kq || ' tinh_hinh=' || lech;

    -- 2. p_hang_muc = the same công trình's old rows, kept where hang_muc matches; 'tong' = their sums; bc_hang_muc = a plain group by
    lech := 0;
    for hm in select q.h from (select distinct l.hang_muc as h from public.lenh_sx l where l.ma_ct in (ct, 'ZCT-DOI') and l.hang_muc is not null) q
             order by random() limit 4 loop -- 4 random hạng mục (an empty one included when present) keeps the run short
      foreach loai_ in array array['', 'XCT', 'DC', 'GCN'] loop
        for goi in select unnest(array[ct, 'ZCT-DOI']) loop
          select jsonb_agg(to_jsonb(t)) into ja from public.bc_tinh_hinh(nullif(loai_, ''), 'stt', '', false, goi, hm) t;
          select jsonb_agg(to_jsonb(t)) into jb from bc_cu.bc_tinh_hinh(nullif(loai_, ''), 'stt', '', false, goi) t where t.hang_muc = hm;
          if ja is distinct from jb then lech := lech + 1; kq := kq || ' [khac stt: ' || coalesce(loai_, '') || ' ' || goi || ' ' || hm || ']'; end if;
          -- the totals row of the same filter
          select to_jsonb(t) - 'ma_ct' into ja from public.bc_tinh_hinh(nullif(loai_, ''), 'tong', '', false, goi, hm) t;
          select jsonb_build_object('loai', null, 'ten_ct', null, 'hang_muc', null, 'ma_stt', null, 'ten_mat_hang', null, 'quy_cach', null, 'dvt', null,
                   'so_dong', count(*), 'sl_lenh', coalesce(sum(t.sl_lenh), 0), 'sl_bg', coalesce(sum(t.sl_bg), 0), 'sl_xuat', coalesce(sum(t.sl_xuat), 0),
                   'sl_con', coalesce(sum(t.sl_con), 0), 'kl_lenh', coalesce(sum(t.kl_lenh), 0), 'kl_xuat', coalesce(sum(t.kl_xuat), 0),
                   'kl_con', coalesce(sum(t.kl_con), 0)) into jb
            from bc_cu.bc_tinh_hinh(nullif(loai_, ''), 'stt', '', false, goi) t where t.hang_muc = hm;
          if ja is distinct from jb then lech := lech + 1; kq := kq || ' [khac tong: ' || coalesce(loai_, '') || ' ' || goi || ' ' || hm || ']'; end if;
        end loop;
      end loop;
    end loop;
    -- a hạng mục together with a search text and "chỉ dòng còn hàng"
    select jsonb_agg(to_jsonb(t)) into ja from public.bc_tinh_hinh(null, 'stt', 'a', true, ct, (select hang_muc from public.lenh_sx where ma_ct = ct and hang_muc is not null limit 1)) t;
    select jsonb_agg(to_jsonb(t)) into jb from bc_cu.bc_tinh_hinh(null, 'stt', 'a', true, ct) t
      where t.hang_muc = (select hang_muc from public.lenh_sx where ma_ct = ct and hang_muc is not null limit 1);
    if ja is distinct from jb then lech := lech + 1; kq := kq || ' [khac: hang muc + q + con]'; end if;
    -- bc_hang_muc
    foreach goi in array array[ct, 'ZCT-DOI', 'zz-khong-co'] loop
      foreach loai_ in array array['', 'XCT', 'DC', 'GCN'] loop
        select jsonb_agg(to_jsonb(t)) into ja from public.bc_hang_muc(nullif(loai_, ''), goi) t;
        select jsonb_agg(jsonb_build_object('hang_muc', g.hm, 'so_dong', g.n) order by g.hm) into jb
          from (select l.hang_muc as hm, count(*) as n from public.lenh_sx l
                where l.ma_ct = goi and (nullif(loai_, '') is null or l.loai = loai_) and l.hang_muc is not null and l.hang_muc <> '' group by l.hang_muc) g;
        if ja is distinct from jb then lech := lech + 1; kq := kq || ' [khac bc_hang_muc: ' || coalesce(loai_, '') || ' ' || goi || ']'; end if;
      end loop;
    end loop;
    kq := kq || ' hang_muc=' || lech;
  end loop;

  select count(*) into n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('bc_tinh_hinh', 'bc_hang_muc')
    and has_function_privilege('anon', p.oid, 'execute');
  select n + count(*) into n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'bc_tinh_hinh'
    and p.pronargs = 5; -- the 5-argument function must be gone (a call would be ambiguous)
  kq := kq || ' quyen=' || n;

  raise exception 'KET QUA (đã hoàn tác, không lưu gì): %', kq;
end $verify$;
