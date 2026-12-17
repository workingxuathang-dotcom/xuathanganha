-- 021d: fast Tìm box and deep list pages. STEP 4 of 4 (independent of 021a-c). Changes no data. Re-running is harmless.
-- Trigram indexes plus one RPC that picks the ids of one page first and only then joins Lệnh SX.
-- Matching is the same as the old PostgREST or(col ilike "%q%"): same columns, "*", "%" and "_" are wildcards.
-- A search counts at most 10,000 rows (tran = true means "more than that"). The web falls back to the old query without this RPC.
-- Creating an index blocks saves to that table while it runs (about a second each at 52,000 rows). If the SQL tool times out,
-- run the three "create index" statements one at a time.
-- UNDO: drop function public.ds_trang(text, text, text, int, int, boolean);
--       drop index if exists public.lenh_sx_tim_idx, public.ban_giao_tim_idx, public.xuat_kho_tim_idx;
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
