"""Load the 3 Cấu kiện workbooks into Supabase tables lenh_sx, ban_giao, xuat_kho.

python import_excel.py [--loai XCT DC GCN] [--dry-run] [--replace] [--url URL] [--key ANON_KEY]
"""
import argparse
import datetime as dt
import getpass
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

from openpyxl import load_workbook
from openpyxl.utils import column_index_from_string

FILES = {
    'XCT': 'Xuất công trình TP-BTB.xlsx',
    'DC': 'Điều chuyển TP-BTB.xlsx',
    'GCN': 'Gia công ngoài TP-BTP.xlsx',
}
DEFAULT_URL = 'https://anysihaoxravcfskasqj.supabase.co'
DEFAULT_KEY = 'sb_publishable_fB1uMyaswxWN2QGH4xmRIw_nNKowNx2'  # publishable, RLS blocks anon
BATCH = 1000
TABLES = ('lenh_sx', 'ban_giao', 'xuat_kho')  # insert order (FK: children after lenh_sx)

# (sheet, first data row, [(field, column, kind)])
LENH = ('Lenh SX (NM)', 3, [
    ('ma_stt', 'K', 'text'), ('so_lenh_sx', 'C', 'text'), ('ngay_ban_hanh', 'D', 'date'),
    ('so_lan_ban_hanh', 'E', 'text'), ('ma_ct', 'F', 'text'), ('ten_ct', 'G', 'text'),
    ('hang_muc', 'H', 'text'), ('don_vi_gia_cong', 'I', 'text'), ('loai_hinh_sx', 'J', 'text'),
    ('chung_loai', 'L', 'text'), ('ten_mat_hang', 'M', 'text'), ('quy_cach', 'N', 'text'),
    ('chieu_dai', 'O', 'lentext'), ('dvt', 'P', 'text'), ('so_luong', 'Q', 'num'),
    ('trong_luong_rieng', 'R', 'num'), ('tong_khoi_luong', 'S', 'num'), ('ghi_chu', 'T', 'text'),
])
BG = ('BG (SX)', 6, [
    ('ma_stt', 'L', 'text'), ('so_phieu_bg', 'E', 'text'), ('muc_dich_bg', 'J', 'text'),
    ('ngay_bg', 'K', 'date'), ('muc_dich', 'U', 'text'), ('nguoi_giao', 'V', 'text'),
    ('nguoi_nhan', 'W', 'text'),
])
XK = ('Chi tiet XK (Kho)', 6, [
    ('ma_stt', 'K', 'text'), ('tham_chieu', 'C', 'text'), ('ngay_xk', 'D', 'date'),
    ('so_pxk', 'E', 'text'), ('loai_hinh_xuat', 'F', 'text'), ('hinh_thuc_xuat', 'G', 'text'),
    ('ghi_chu', 'T', 'text'), ('so_lenh_xuat', 'V', 'text'), ('so_lenh_van_chuyen', 'W', 'text'),
    ('bo_phan_nhan', 'X', 'text'), ('so_xe', 'Y', 'text'), ('nguoi_lap_phieu', 'Z', 'text'),
    ('nguoi_van_chuyen', 'AA', 'text'), ('bao_ve', 'AB', 'text'), ('thu_kho', 'AC', 'text'),
    ('ghi_chu_2', 'AD', 'text'),
])
LENH_DATA = [c for _, c, _ in LENH[2] if c != 'K']  # C-J, L-T
XK_DATA = ['D', 'E', 'T', 'V', 'W', 'X', 'Y', 'Z', 'AA', 'AB', 'AD']  # C, F, G, AC alone = template
MAX_COL = 30  # AD

WARNINGS = []


def warn(msg):
    WARNINGS.append(msg)


def to_text(v):
    s = '' if v is None else str(v).strip()
    return s or None


def to_len_text(v):
    """chieu_dai is text (sizes like 'PL6*433' too); whole numbers lose the '.0'."""
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return to_text(v)


def to_date(v, where):
    if isinstance(v, (dt.datetime, dt.date)):
        return v.strftime('%Y-%m-%d')
    s = to_text(v)
    if s is None:
        return None
    for fmt in ('%d/%m/%Y', '%d-%m-%Y'):
        try:
            return dt.datetime.strptime(s, fmt).strftime('%Y-%m-%d')
        except ValueError:
            pass
    warn(f'{where}: not a date {s!r}, stored as empty')
    return None


def to_num(v, where):
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return v
    s = to_text(v)
    if s is None:
        return None
    try:
        return float(s.replace(',', '.') if '.' not in s else s)
    except ValueError:
        warn(f'{where}: not a number {s!r}, stored as empty')
        return None


def cell(row, letter):
    i = column_index_from_string(letter) - 1
    return row[i] if i < len(row) else None


def any_value(row, letters):
    return any(to_text(cell(row, c)) is not None for c in letters)


def convert(loai, spec, rownum, row):
    sheet, _, cols = spec
    rec = {'loai': loai}
    for field, c, kind in cols:
        v = cell(row, c)
        where = f'{loai} {sheet} row {rownum} col {c}'
        rec[field] = (to_date(v, where) if kind == 'date' else to_num(v, where) if kind == 'num'
                      else to_len_text(v) if kind == 'lentext' else to_text(v))
    return rec


def select_rows(loai, lenh, bg, xk):
    """lenh/bg/xk: lists of (sheet row number, row tuple). Returns {table: [records]} in sheet order."""
    stt = lambda row, c: to_text(cell(row, c))
    xk = [(n, r) for n, r in xk if stt(r, 'K') and any_value(r, XK_DATA)]
    all_lenh = {stt(r, 'K') for _, r in lenh}
    for n, r in xk:
        if stt(r, 'K') not in all_lenh:
            warn(f'{loai} {XK[0]} row {n}: Mã STT {stt(r, "K")} not in {LENH[0]}, row skipped')
    xk = [(n, r) for n, r in xk if stt(r, 'K') in all_lenh]
    xk_stts = {stt(r, 'K') for _, r in xk}
    lenh = [(n, r) for n, r in lenh if stt(r, 'K') and (any_value(r, LENH_DATA) or stt(r, 'K') in xk_stts)]
    kept = {stt(r, 'K') for _, r in lenh}
    bg = [(n, r) for n, r in bg if stt(r, 'L') in kept]
    return {
        'lenh_sx': [convert(loai, LENH, n, r) for n, r in lenh],
        'ban_giao': [convert(loai, BG, n, r) for n, r in bg],
        'xuat_kho': [convert(loai, XK, n, r) for n, r in xk],
    }


def read_workbook(loai, path):
    wb = load_workbook(path, read_only=True, data_only=True)
    try:
        sheets = [list(enumerate(wb[name].iter_rows(min_row=first, max_col=MAX_COL, values_only=True), first))
                  for name, first, _ in (LENH, BG, XK)]
    finally:
        wb.close()
    return select_rows(loai, *sheets)


def batches(rows):
    for i in range(0, len(rows), BATCH):
        yield rows[i:i + BATCH]


# ---- network ----

def http(method, url, headers, body=None):
    data = None if body is None else json.dumps(body, ensure_ascii=False).encode('utf-8')
    req = urllib.request.Request(url, data=data, method=method, headers={'Content-Type': 'application/json', **headers})
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            return resp.headers, resp.read()
    except urllib.error.HTTPError as e:
        raise RuntimeError(f'{method} {url.split("?")[0]} -> HTTP {e.code}: {e.read().decode("utf-8", "replace")[:500]}')


def sign_in(url, key):
    email = input('Email: ').strip()
    # env var: getpass on Windows can drop keys like '#' when a Vietnamese IME is on
    password = os.environ.get('SUPABASE_PASSWORD') or getpass.getpass('Password: ')
    _, body = http('POST', f'{url}/auth/v1/token?grant_type=password', {'apikey': key},
                   {'email': email, 'password': password})
    return {'apikey': key, 'Authorization': f'Bearer {json.loads(body)["access_token"]}'}


def count(url, auth, table, loai):
    headers, _ = http('GET', f'{url}/rest/v1/{table}?loai=eq.{loai}&select=id&limit=1',
                      {**auth, 'Prefer': 'count=exact'})
    return int(headers['Content-Range'].split('/')[-1])


def confirm_replace(loai, have, ask=input):
    print(f'  {loai} already in the database: ' + ', '.join(f'{t}={n}' for t, n in have.items()))
    print('  --replace DELETES ALL these rows, including rows entered in the web app.')
    return ask(f'  Type {loai} to delete and re-import, anything else to skip: ').strip() == loai


def delete_loai(url, auth, loai, have):
    for table in reversed(TABLES):  # xuat_kho, ban_giao, lenh_sx
        http('DELETE', f'{url}/rest/v1/{table}?loai=eq.{loai}', {**auth, 'Prefer': 'return=minimal'})
        print(f'  deleted {have[table]} rows from {table} (loai={loai})')


def insert(url, auth, loai, table, rows):
    for i, chunk in enumerate(batches(rows), 1):
        try:  # no retry: a batch that timed out may still have been saved, retrying could duplicate rows
            http('POST', f'{url}/rest/v1/{table}', {**auth, 'Prefer': 'return=minimal'}, chunk)
        except (RuntimeError, OSError) as e:
            sys.exit(f'\nFAILED loai={loai} table={table} batch={i} (rows {(i - 1) * BATCH + 1}-'
                     f'{(i - 1) * BATCH + len(chunk)}): {e}\n'
                     f'{loai} is now partly imported: chạy lại với --replace --loai {loai}')
        print(f'  {table}: {min(i * BATCH, len(rows))}/{len(rows)}', end='\r')
    print()


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument('--loai', nargs='+', choices=list(FILES), default=list(FILES))
    p.add_argument('--dry-run', action='store_true', help='parse and filter only, no network')
    p.add_argument('--replace', action='store_true',
                   help='DELETE ALL rows of each chosen loai in all 3 tables, including rows entered in the '
                        'web app, then re-import (meant for the first migration; asks you to type the loai)')
    p.add_argument('--url', default=DEFAULT_URL)
    p.add_argument('--key', default=os.environ.get('SUPABASE_ANON_KEY') or DEFAULT_KEY)
    args = p.parse_args()
    url = args.url.rstrip('/')

    auth = None if args.dry_run else sign_in(url, args.key)
    folder = Path(__file__).resolve().parent.parent.parent
    done = {}
    for loai in args.loai:
        path = folder / FILES[loai]
        print(f'== {loai}: reading {path.name}')
        start = len(WARNINGS)
        data = read_workbook(loai, path)
        for w in WARNINGS[start:]:
            print('  WARNING', w)
        for table in TABLES:
            print(f'  {table}: {len(data[table])} rows')
        if args.dry_run:
            for table in TABLES:
                print(f'  -- first rows of {table}:')
                for r in data[table][:2]:
                    print('  ', json.dumps(r, ensure_ascii=False))
            continue
        have = {t: count(url, auth, t, loai) for t in TABLES}
        if any(have.values()):
            if not args.replace:
                print(f'  SKIP {loai}: already has rows ' + ', '.join(f'{t}={n}' for t, n in have.items())
                      + ' (use --replace)')
                continue
            if not confirm_replace(loai, have):
                print(f'  SKIP {loai}: not confirmed')
                continue
            delete_loai(url, auth, loai, have)
        for table in TABLES:
            insert(url, auth, loai, table, data[table])
        done[loai] = {t: len(data[t]) for t in TABLES}

    if not args.dry_run:
        print('== inserted')
        for loai, counts in done.items():
            print(f'  {loai}: ' + ', '.join(f'{t}={n}' for t, n in counts.items()))


if __name__ == '__main__':
    main()
