import contextlib
import datetime as dt
import io
import sys
import unittest
from unittest import mock

from openpyxl.utils import column_index_from_string

import import_excel as ie


def row(**cells):
    """Synthetic sheet row: row(K='T0001', C='x') -> 30-cell tuple."""
    r = [None] * 30
    for letter, v in cells.items():
        r[column_index_from_string(letter) - 1] = v
    return tuple(r)


class TextTests(unittest.TestCase):
    def test_strips(self):
        self.assertEqual(ie.to_text('  ab '), 'ab')

    def test_empty_is_none(self):
        self.assertIsNone(ie.to_text('   '))
        self.assertIsNone(ie.to_text(None))

    def test_number_becomes_text(self):
        self.assertEqual(ie.to_text(2), '2')


class LengthTextTests(unittest.TestCase):
    def setUp(self):
        ie.WARNINGS.clear()

    def test_whole_float_has_no_trailing_zero(self):
        self.assertEqual(ie.to_len_text(2699.0), '2699')
        self.assertEqual(ie.to_len_text(2699), '2699')

    def test_fraction_kept(self):
        self.assertEqual(ie.to_len_text(12.5), '12.5')

    def test_text_kept_stripped_without_warning(self):
        self.assertEqual(ie.to_len_text(' PL6*433 '), 'PL6*433')
        self.assertIsNone(ie.to_len_text('  '))
        self.assertEqual(ie.WARNINGS, [])

    def test_lenh_chieu_dai_column_is_text(self):
        out = ie.select_rows('DC', [(3, row(K='T0001', O='PL10*320')), (4, row(K='T0002', O=1825.0))], [], [])
        self.assertEqual([r['chieu_dai'] for r in out['lenh_sx']], ['PL10*320', '1825'])
        self.assertEqual(ie.WARNINGS, [])


class DateTests(unittest.TestCase):
    def setUp(self):
        ie.WARNINGS.clear()

    def test_datetime(self):
        self.assertEqual(ie.to_date(dt.datetime(2026, 1, 6, 13, 5), 'w'), '2026-01-06')

    def test_date(self):
        self.assertEqual(ie.to_date(dt.date(2026, 2, 3), 'w'), '2026-02-03')

    def test_slash_and_dash_strings(self):
        self.assertEqual(ie.to_date(' 06/01/2026 ', 'w'), '2026-01-06')
        self.assertEqual(ie.to_date('6-1-2026', 'w'), '2026-01-06')
        self.assertEqual(ie.WARNINGS, [])

    def test_empty_is_none_without_warning(self):
        self.assertIsNone(ie.to_date(None, 'w'))
        self.assertIsNone(ie.to_date(' ', 'w'))
        self.assertEqual(ie.WARNINGS, [])

    def test_bad_string_is_none_with_warning(self):
        self.assertIsNone(ie.to_date('31/02/2026', 'Sheet row 9 col D'))
        self.assertIsNone(ie.to_date('hôm qua', 'w'))
        self.assertEqual(len(ie.WARNINGS), 2)
        self.assertIn('Sheet row 9 col D', ie.WARNINGS[0])


class NumberTests(unittest.TestCase):
    def setUp(self):
        ie.WARNINGS.clear()

    def test_int_and_float_kept(self):
        self.assertEqual(ie.to_num(8, 'w'), 8)
        self.assertEqual(ie.to_num(5.61, 'w'), 5.61)

    def test_numeric_strings(self):
        self.assertEqual(ie.to_num(' 12.5 ', 'w'), 12.5)
        self.assertEqual(ie.to_num('12,5', 'w'), 12.5)
        self.assertEqual(ie.WARNINGS, [])

    def test_empty_is_none_without_warning(self):
        self.assertIsNone(ie.to_num(None, 'w'))
        self.assertIsNone(ie.to_num('', 'w'))
        self.assertEqual(ie.WARNINGS, [])

    def test_bad_string_is_none_with_warning(self):
        self.assertIsNone(ie.to_num('abc', 'XK row 7 col O'))
        self.assertEqual(len(ie.WARNINGS), 1)
        self.assertIn('XK row 7 col O', ie.WARNINGS[0])


class SelectTests(unittest.TestCase):
    def setUp(self):
        ie.WARNINGS.clear()

    def select(self, lenh, bg=(), xk=()):
        number = lambda rows, start: list(enumerate(rows, start))
        return ie.select_rows('XCT', number(lenh, 3), number(bg, 6), number(xk, 6))

    def test_lenh_kept_only_with_data(self):
        out = self.select([row(K='T0001', M='Dầm'), row(K='T0002'), row(C='x')])
        self.assertEqual([r['ma_stt'] for r in out['lenh_sx']], ['T0001'])

    def test_lenh_blank_kept_when_referenced_by_xk(self):
        out = self.select([row(K='T0001'), row(K='T0002')],
                          xk=[row(K='T0002', D=dt.datetime(2026, 1, 6))])
        self.assertEqual([r['ma_stt'] for r in out['lenh_sx']], ['T0002'])
        self.assertEqual(out['xuat_kho'][0]['ngay_xk'], '2026-01-06')

    def test_xk_template_defaults_alone_skipped(self):
        out = self.select([row(K='T0001', M='a')],
                          xk=[row(K='T0001', C='A1', F=' XUẤT ĐI ', G='PKL', AC='Hiệp')])
        self.assertEqual(out['xuat_kho'], [])

    def test_xk_kept_by_any_data_column(self):
        lenh = [row(K='T%04d' % i, M='a') for i in range(1, 13)]
        cols = ['D', 'E', 'T', 'V', 'W', 'X', 'Y', 'Z', 'AA', 'AB', 'AD']
        xk = [row(K='T%04d' % (i + 1), **{c: 'v'}) for i, c in enumerate(cols)]
        out = self.select(lenh, xk=xk)
        self.assertEqual(len(out['xuat_kho']), len(cols))

    def test_xk_without_stt_skipped(self):
        out = self.select([row(K='T0001', M='a')], xk=[row(D=dt.date(2026, 1, 1))])
        self.assertEqual(out['xuat_kho'], [])

    def test_bg_kept_only_for_kept_lenh(self):
        out = self.select([row(K='T0001', M='a'), row(K='T0002')],
                          bg=[row(L='T0002', E='BG1'), row(L='T0001', E='BG2', K='01/02/2026')])
        self.assertEqual(out['ban_giao'], [{
            'loai': 'XCT', 'ma_stt': 'T0001', 'so_phieu_bg': 'BG2', 'muc_dich_bg': None,
            'ngay_bg': '2026-02-01', 'muc_dich': None, 'nguoi_giao': None, 'nguoi_nhan': None}])

    def test_order_kept_and_fields_mapped(self):
        out = self.select([row(K='T0002', C='L2', E=1, O='2.699', Q=8),
                           row(K='T0001', C='L1', D=dt.datetime(2026, 1, 2))])
        first, second = out['lenh_sx']
        self.assertEqual([first['ma_stt'], second['ma_stt']], ['T0002', 'T0001'])
        self.assertEqual(first['so_lan_ban_hanh'], '1')
        self.assertEqual(first['chieu_dai'], '2.699')
        self.assertEqual(first['so_luong'], 8)
        self.assertEqual(first['loai'], 'XCT')
        self.assertEqual(second['ngay_ban_hanh'], '2026-01-02')

    def test_warning_names_sheet_and_row(self):
        self.select([row(K='T0001', M='a', Q='nhiều')])
        self.assertEqual(len(ie.WARNINGS), 1)
        self.assertIn('Lenh SX (NM) row 3 col Q', ie.WARNINGS[0])

    def test_xk_with_stt_missing_from_lenh_dropped_with_warning(self):
        out = self.select([row(K='T0001', M='a')], xk=[row(K='T9999', E='PXK1')])
        self.assertEqual(out['xuat_kho'], [])
        self.assertEqual(len(ie.WARNINGS), 1)
        self.assertIn('T9999', ie.WARNINGS[0])


class BatchTests(unittest.TestCase):
    def test_batches_of_1000(self):
        self.assertEqual([len(b) for b in ie.batches(list(range(2500)))], [1000, 1000, 500])
        self.assertEqual(list(ie.batches([])), [])


class InsertTests(unittest.TestCase):
    def setUp(self):
        self.real_http = ie.http
        self.calls = []

    def tearDown(self):
        ie.http = self.real_http

    def test_failed_batch_stops_once_without_retry(self):
        def http(method, url, headers, body=None):
            self.calls.append(len(body))
            if len(self.calls) == 2:
                raise RuntimeError('HTTP 500')
        ie.http = http
        with self.assertRaises(SystemExit) as cm, contextlib.redirect_stdout(io.StringIO()):
            ie.insert('u', {}, 'GCN', 'xuat_kho', [{}] * 2500)
        msg = str(cm.exception.code)
        self.assertEqual(self.calls, [1000, 1000])  # batch 3 never sent, batch 2 not retried
        for part in ('loai=GCN', 'table=xuat_kho', 'batch=2', 'HTTP 500', 'partly imported'):
            self.assertIn(part, msg)
        self.assertNotIn('--replace', msg)


class MainTests(unittest.TestCase):
    data = {'lenh_sx': [{'loai': 'DC', 'ma_stt': 'T0001', 'ten_mat_hang': 'Dầm thép'}], 'ban_giao': [], 'xuat_kho': []}

    def run_main(self, *argv, stdout=None):
        with mock.patch.object(sys, 'argv', ['import_excel.py', *argv]), \
                mock.patch.object(ie, 'read_workbook', lambda loai, path: self.data), \
                mock.patch.object(sys, 'stdout', stdout or io.StringIO()):
            ie.main()

    def test_replace_option_is_gone(self):
        with self.assertRaises(SystemExit) as cm, contextlib.redirect_stderr(io.StringIO()):
            self.run_main('--replace', '--dry-run')
        self.assertEqual(cm.exception.code, 2)
        self.assertFalse(hasattr(ie, 'confirm_replace') or hasattr(ie, 'delete_loai'))

    def test_dry_run_to_cp1252_stdout_does_not_crash(self):
        out = io.TextIOWrapper(io.BytesIO(), encoding='cp1252')
        self.run_main('--dry-run', '--loai', 'DC', stdout=out)
        out.flush()
        self.assertIn('Điều chuyển', out.buffer.getvalue().decode('utf-8'))

    def test_loai_with_rows_is_skipped_without_writes(self):
        calls = []

        def http(method, url, headers, body=None):
            calls.append(method)
            if '/auth/' in url:
                return {}, b'{"access_token": "tok"}'
            return {'Content-Range': '0-0/7'}, b'[]'
        out = io.StringIO()
        with mock.patch.object(ie, 'http', http), mock.patch('builtins.input', lambda _: 'a@b.c'), \
                mock.patch.dict('os.environ', {'SUPABASE_PASSWORD': 'pw'}):
            self.run_main('--loai', 'DC', stdout=out)
        self.assertEqual(set(calls), {'POST', 'GET'})
        self.assertEqual(calls.count('POST'), 1)  # sign-in only, no insert, no DELETE
        self.assertIn('SKIP DC', out.getvalue())
        self.assertNotIn('--replace', out.getvalue())


if __name__ == '__main__':
    unittest.main()


def test_convert_uppercases_ma_stt():
    # migration 006 rejects lower-case or padded Mã STT, so the importer must send it normalised
    import import_excel as ie
    spec = ('Lenh SX (NM)', 3, [('ma_stt', 'A', 'text')])
    rec = ie.convert('XCT', spec, 3, (' t0001 ',))
    assert rec['ma_stt'] == 'T0001'
