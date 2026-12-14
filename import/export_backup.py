"""Back up lenh_sx, ban_giao, xuat_kho (and audit_log if it exists) from Supabase to JSON files.

Usage: python export_backup.py [--out DIR] [--url URL] [--key ANON_KEY]
signs in like import_excel.py (password from env SUPABASE_PASSWORD or a prompt) and writes DIR/YYYYMMDD_HHMM/<table>.json.
"""
import argparse
import datetime as dt
import json
import os
import sys
from pathlib import Path

import import_excel as ie

TABLES = (*ie.TABLES, 'audit_log')
OPTIONAL = {'audit_log'}
PAGE = 1000
DEFAULT_OUT = Path(__file__).resolve().parent.parent / 'backups'


def table_missing(err):
    msg = str(err)
    return 'HTTP 404' in msg or ('relation' in msg and 'does not exist' in msg)


def fetch_all(url, auth, table):
    # keyset paging on id: rows deleted meanwhile cannot shift later pages the way offset paging would
    rows, last = [], 0
    while True:
        _, body = ie.http('GET', f'{url}/rest/v1/{table}?select=*&order=id&id=gt.{last}&limit={PAGE}', auth)
        page = json.loads(body)
        rows += page
        if len(page) < PAGE:
            return rows
        last = page[-1]['id']


def exact_count(url, auth, table):
    headers, _ = ie.http('GET', f'{url}/rest/v1/{table}?select=id&limit=1', {**auth, 'Prefer': 'count=exact'})
    return int(headers['Content-Range'].split('/')[-1])


def export(url, auth, folder):
    """Writes one <table>.json per table into folder; returns {table: row count or None if skipped}."""
    done = {}
    for table in TABLES:
        try:
            rows = fetch_all(url, auth, table)
        except (RuntimeError, ValueError) as e:  # ValueError: a 200 reply that is not JSON
            if table in OPTIONAL and table_missing(e):
                print(f'  {table}: not found in the database, skipped')
                done[table] = None
                continue
            raise RuntimeError(f'{table}: {e}') from e
        except OSError as e:
            raise RuntimeError(f'{table}: network error: {e}') from e
        expected = exact_count(url, auth, table)
        if len(rows) != expected:
            raise RuntimeError(f'{table}: fetched {len(rows)} rows but the database counts {expected} '
                               f'(rows changed during the backup? run it again when nobody is editing)')
        with open(folder / f'{table}.json', 'w', encoding='utf-8') as f:
            json.dump(rows, f, ensure_ascii=False)
        print(f'  {table}: {len(rows)} rows')
        done[table] = len(rows)
    return done


def main():
    ie.utf8_output()
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument('--out', type=Path, default=DEFAULT_OUT, help=f'backup root folder (default {DEFAULT_OUT})')
    p.add_argument('--url', default=ie.DEFAULT_URL)
    p.add_argument('--key', default=os.environ.get('SUPABASE_ANON_KEY') or ie.DEFAULT_KEY)
    args = p.parse_args()
    url = args.url.rstrip('/')

    final = args.out.resolve() / dt.datetime.now().strftime('%Y%m%d_%H%M')
    partial = final.with_name(final.name + '.partial')
    if final.exists() or partial.exists():
        sys.exit(f'FAILED: {final} already exists, wait a minute and run again')
    try:
        auth = ie.sign_in(url, args.key)
    except (RuntimeError, OSError, KeyError, ValueError) as e:
        sys.exit(f'FAILED to sign in: {e}')
    partial.mkdir(parents=True)
    print(f'== backup to {partial}')
    try:
        done = export(url, auth, partial)
    except (RuntimeError, OSError) as e:
        sys.exit(f'FAILED {e}\nBackup is INCOMPLETE, folder left as {partial}')
    partial.rename(final)
    print('== backup done: ' + ', '.join(f'{t}={"skipped" if n is None else n}' for t, n in done.items())
          + f' -> {final}')


if __name__ == '__main__':
    main()
