-- Verify 021 (run after 021a, 021b, 021c, 021d). Paste the WHOLE file and Run, outside working hours.
-- THE RESULT APPEARS AS AN ERROR MESSAGE starting "KET QUA": that is on purpose. The script writes test rows, then the error
-- undoes everything, so no row, audit line or realtime message is left. Every number must be 0.
-- While it runs, saves in the app wait for it. If the SQL tool times out, nothing is changed either.
--   tong_hop  : summary rows that differ from the raw data           (before and after the test writes)
--   bao_cao   : report calls whose result differs from the old function in bc_cu
--   tim_kiem  : searches whose first page or count differs from the old or(ilike) query
--   quyen     : wrong permissions (anon may call a function, or the app may read a summary table)
do $verify$
declare
  kq text := '';
  u record;
  ct text;
  l record;
  n bigint;
  vong text;
  goi text;
  lech int;
  q text;
  cu bigint[];
  moi jsonb;
  dk text;
begin
  select a.id, a.email into u from public.app_users p join auth.users a on lower(a.email) = p.email
  where p.active and a.email_confirmed_at is not null limit 1;
  if u.id is null then raise exception 'Không có người dùng app nào để thử'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u.id, 'email', u.email, 'role', 'authenticated')::text, true);
  select ma_ct into ct from public.lenh_sx where ma_ct is not null order by id desc limit 1;

  foreach vong in array array['truoc khi ghi thu', 'sau khi ghi thu'] loop
    if vong = 'sau khi ghi thu' then
      -- random inserts / updates / deletes and a Mã STT rename, on test rows and on a few real rows (all undone at the end)
      insert into public.lenh_sx (loai, ma_stt, ma_ct, ten_ct, so_luong, trong_luong_rieng)
      select (array['XCT','DC','GCN'])[1 + g % 3], 'ZV' || g, case when g % 5 = 0 then null else ct end, 'Thử', case when g % 7 = 0 then null else g end, g / 7.0
      from generate_series(1, 30) g;
      insert into public.ban_giao (loai, ma_stt) select loai, ma_stt from public.lenh_sx where ma_stt like 'ZV%' and random() < 0.5;
      insert into public.xuat_kho (loai, ma_stt, ngay_xk, so_pxk, tham_chieu, loai_hinh_xuat)
      select loai, ma_stt, case when id % 4 = 0 then null else current_date - (id % 9)::int end,
             case when id % 5 = 0 then null else 'ZV-' || (id % 6) end, 'ZVTC' || (id % 3), ' xuất công TRÌNH '
      from public.lenh_sx, generate_series(1, 2) where ma_stt like 'ZV%' and random() < 0.6;
      update public.xuat_kho set ngay_xk = coalesce(ngay_xk, current_date) - 40, tham_chieu = 'ZVSUA', loai_hinh_xuat = null
      where id in (select id from public.xuat_kho order by random() limit 15);
      update public.lenh_sx set so_luong = coalesce(so_luong, 0) + 2, trong_luong_rieng = 1.5
      where id in (select id from public.lenh_sx order by random() limit 8);
      update public.lenh_sx set ma_ct = 'ZCT-DOI', ten_ct = 'Đổi tên' where id in (select id from public.lenh_sx order by random() limit 4);
      update public.lenh_sx set ma_stt = 'ZVR' || id where id in (
        select x.id from public.lenh_sx x where x.ma_stt like 'ZV%' or x.id in (select id from public.lenh_sx order by random() limit 2) limit 6);
      delete from public.xuat_kho where id in (select id from public.xuat_kho order by random() limit 8);
      delete from public.ban_giao where id in (select id from public.ban_giao order by random() limit 4);
      delete from public.lenh_sx x where x.ma_stt like 'ZV%'
        and not exists (select 1 from public.xuat_kho k where k.loai = x.loai and k.ma_stt = x.ma_stt)
        and not exists (select 1 from public.ban_giao b where b.loai = x.loai and b.ma_stt = x.ma_stt);
    end if;

    kq := kq || E'\n' || vong || ':';
    for l in select * from private.bc_kiem() loop kq := kq || ' tong_hop ' || l.bang || '=' || l.lech; end loop;

    lech := 0;
    foreach goi in array array[
      'bc_tinh_hinh(null, ''ct'', '''', false, null)', 'bc_tinh_hinh(''XCT'', ''ct'', '''', true, null)',
      'bc_tinh_hinh(null, ''so'', '''', false, null)', 'bc_tinh_hinh(null, ''tong'', '''', false, null)',
      'bc_tinh_hinh(''DC'', ''tong'', '''', true, null)', format('bc_tinh_hinh(null, ''stt'', '''', false, %L)', ct),
      'bc_tinh_hinh(null, ''ct'', ''a'', false, null)',
      'bc_xuat_theo_ngay(null, null, null, ''ct'')', 'bc_xuat_theo_ngay(''XCT'', null, null, ''lhx'')',
      'bc_xuat_theo_ngay(null, null, null, ''ngay'')', 'bc_xuat_theo_ngay(null, current_date - 60, current_date, ''so'')',
      'bc_theo_thang(null, extract(year from current_date)::int)', 'bc_theo_thang(''GCN'', extract(year from current_date)::int - 1)',
      'bc_phieu(null, null, null, '''')', 'bc_phieu(null, null, null, ''ah'')', 'bc_phieu(''XCT'', current_date - 60, current_date, null)',
      'bc_tong_quan(null, extract(year from current_date)::int, current_date)',
      'bc_tong_quan(''XCT'', extract(year from current_date)::int, current_date)'] loop
      execute format('select count(*) from (select 1 where (select jsonb_agg(to_jsonb(t)) from public.%s t) is distinct from '
        '(select jsonb_agg(to_jsonb(t)) from bc_cu.%s t)) d', goi, goi) into n;
      if n <> 0 then lech := lech + 1; kq := kq || ' [khac: ' || goi || ']'; end if;
    end loop;
    kq := kq || ' bao_cao=' || lech;
  end loop;

  lech := 0;
  for l in select * from (values
      ('lsx', 'lenh_sx', array['ma_stt','so_lenh_sx','ma_ct','ten_ct','ten_mat_hang']),
      ('bg', 'v_ban_giao', array['ma_stt','so_phieu_bg','ma_ct','ten_mat_hang']),
      ('xk', 'v_xuat_kho', array['ma_stt','so_pxk','tham_chieu','ma_ct','ten_mat_hang'])) t(bang, view, cot) loop
    foreach q in array array['a', 'CT', 'T00', 'AH', '2026', 'zz_khong_co', 'ZV', coalesce(ct, 'x')] loop
      select string_agg(format('%I ilike %L', c, '%' || q || '%'), ' or ') into dk from unnest(l.cot) c;
      execute format('select array(select id from public.%I where loai = ''XCT'' and (%s) order by id desc limit 50)', l.view, dk) into cu;
      execute format('select count(*) from public.%I where loai = ''XCT'' and (%s)', l.view, dk) into n;
      moi := public.ds_trang(l.bang, 'XCT', q);
      if cu is distinct from array(select (e->>'id')::bigint from jsonb_array_elements(moi->'rows') with ordinality a(e, i) order by i)
         or (moi->>'count')::bigint <> least(n, 10000) or (moi->>'tran')::boolean <> (n > 10000) then
        lech := lech + 1; kq := kq || ' [khac: ' || l.bang || ' ' || q || ']';
      end if;
    end loop;
  end loop;
  kq := kq || E'\ntim_kiem=' || lech;

  select count(*) into n from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
    and (p.proname like 'bc\_%' or p.proname = 'ds_trang') and has_function_privilege('anon', p.oid, 'execute');
  select n + count(*) into n from (values ('private.bc_xk'), ('private.bc_ct')) t(b) where has_table_privilege('authenticated', b, 'select');
  kq := kq || ' quyen=' || n;

  raise exception 'KET QUA (đã hoàn tác, không lưu gì): %', kq;
end $verify$;
