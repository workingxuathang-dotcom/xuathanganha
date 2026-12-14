import json
import sys
from urllib.parse import parse_qs

import pytest

import export_backup as eb
import import_excel as ie

PASSWORD = 'pw-SECRET-123'
TOKEN = 'eyJ-TOKEN-SECRET'


class FakeSupabase:
    """Stands in for ie.http: auth endpoint plus PostgREST paging (id=gt., limit) and exact counts."""

    def __init__(self, tables, counts=None):
        self.tables, self.counts, self.pages = tables, counts or {}, []

    def __call__(self, method, url, headers, body=None):
        if '/auth/v1/token' in url:
            return {}, json.dumps({'access_token': TOKEN}).encode()
        assert headers['Authorization'] == f'Bearer {TOKEN}'
        path, _, qs = url.partition('?')
        table, q = path.rsplit('/', 1)[1], parse_qs(qs)
        if table not in self.tables:
            raise RuntimeError(f'GET {path} -> HTTP 404: {{"code":"PGRST205","message":"Could not find '
                               f'the table \'public.{table}\' in the schema cache"}}')
        rows = self.tables[table]
        if headers.get('Prefer') == 'count=exact':
            return {'Content-Range': f'0-0/{self.counts.get(table, len(rows))}'}, b'[]'
        gt, limit = int(q['id'][0].removeprefix('gt.')), int(q['limit'][0])
        page = [r for r in rows if r['id'] > gt][:limit]
        self.pages.append((table, len(page)))
        return {}, json.dumps(page, ensure_ascii=False).encode()


def rows(n, start=1):
    return [{'id': i, 'loai': 'XCT', 'ten_mat_hang': f'Dầm {i}'} for i in range(start, start + n)]


@pytest.fixture
def run(monkeypatch, tmp_path, capsys):
    def run(fake):
        monkeypatch.setattr(ie, 'http', fake)
        monkeypatch.setattr('builtins.input', lambda prompt='': 'a@b.c')
        monkeypatch.setenv('SUPABASE_PASSWORD', PASSWORD)
        monkeypatch.setattr(sys, 'argv', ['export_backup.py', '--out', str(tmp_path)])
        code = 0
        try:
            eb.main()
        except SystemExit as e:
            code = 1 if isinstance(e.code, str) else e.code
            if isinstance(e.code, str):
                print(e.code, file=sys.stderr)
        out = capsys.readouterr()
        return code, out.out + out.err, [p for p in tmp_path.iterdir()]
    return run


def test_pages_are_stitched_in_id_order(run):
    fake = FakeSupabase({'lenh_sx': rows(2500), 'ban_giao': rows(1000), 'xuat_kho': [], 'audit_log': rows(3)})
    code, out, folders = run(fake)
    assert code == 0, out
    [folder] = folders
    saved = json.loads((folder / 'lenh_sx.json').read_text(encoding='utf-8'))
    assert [r['id'] for r in saved] == list(range(1, 2501))
    assert saved[0]['ten_mat_hang'] == 'Dầm 1'
    assert [n for t, n in fake.pages if t == 'lenh_sx'] == [1000, 1000, 500]
    assert [n for t, n in fake.pages if t == 'ban_giao'] == [1000, 0]
    assert json.loads((folder / 'xuat_kho.json').read_text(encoding='utf-8')) == []
    assert len(json.loads((folder / 'audit_log.json').read_text(encoding='utf-8'))) == 3
    assert 'lenh_sx=2500' in out and 'ban_giao=1000' in out and 'xuat_kho=0' in out and str(folder) in out


def test_count_mismatch_exits_1_and_marks_folder_incomplete(run):
    fake = FakeSupabase({'lenh_sx': rows(5), 'ban_giao': rows(2), 'xuat_kho': rows(2)}, counts={'ban_giao': 3})
    code, out, folders = run(fake)
    assert code == 1
    assert 'ban_giao' in out and '2' in out and '3' in out
    [folder] = folders
    assert folder.name.endswith('.partial')
    assert not (folder / 'ban_giao.json').exists()


def test_missing_audit_log_is_skipped_with_note(run):
    code, out, folders = run(FakeSupabase({'lenh_sx': rows(1), 'ban_giao': [], 'xuat_kho': []}))
    assert code == 0, out
    assert 'audit_log' in out and 'skip' in out.lower()
    assert sorted(p.name for p in folders[0].iterdir()) == ['ban_giao.json', 'lenh_sx.json', 'xuat_kho.json']


def test_missing_main_table_is_an_error(run):
    code, out, _ = run(FakeSupabase({'lenh_sx': rows(1), 'xuat_kho': []}))
    assert code == 1
    assert 'ban_giao' in out and 'HTTP 404' in out


def test_network_error_exits_1_with_message(run):
    def fake(method, url, headers, body=None):
        if '/auth/' in url:
            return {}, json.dumps({'access_token': TOKEN}).encode()
        raise OSError('getaddrinfo failed')
    code, out, folders = run(fake)
    assert code == 1
    assert 'getaddrinfo failed' in out and 'lenh_sx' in out
    assert all(f.name.endswith('.partial') for f in folders)


def test_no_secrets_in_output(run):
    code, out, _ = run(FakeSupabase({'lenh_sx': rows(1), 'ban_giao': [], 'xuat_kho': []}, counts={'lenh_sx': 9}))
    assert code == 1
    assert PASSWORD not in out and TOKEN not in out
