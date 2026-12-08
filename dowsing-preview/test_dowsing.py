import importlib.util
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('dowsing', Path(__file__).with_name('Dowsing.py'))
dowsing = importlib.util.module_from_spec(spec)
spec.loader.exec_module(dowsing)

class CollectionTests(unittest.TestCase):
    def test_modes_include_expected_collectors(self):
        basic = dict(dowsing.build_collectors('default'))
        debug = dict(dowsing.build_collectors('debug'))
        self.assertIn('Hardware Inventory JSON', basic)
        self.assertNotIn('WER Evidence', basic)
        self.assertIn('WER Evidence', debug)
        self.assertIn('Event Logs', debug)

    def test_wer_long_names_are_flattened_and_recorded(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as root:
            root = Path(root)
            programdata = root / 'programdata'
            source = programdata / 'Microsoft' / 'Windows' / 'WER' / 'ReportArchive' / ('long-name-' * 5)
            source.mkdir(parents=True)
            (source / 'Report.wer').write_text('sample', encoding='utf-8')
            output = root / 'output'
            output.mkdir()
            with patch.dict(os.environ, {'PROGRAMDATA': str(programdata)}):
                ok, detail = dowsing.collect_wer_evidence(output)
            self.assertTrue(ok, detail)
            manifest = json.loads((output / 'DebugEvidence' / 'WER-manifest.json').read_text())
            copied = [r for r in manifest['records'] if r['status'] == 'COPIED']
            self.assertEqual(len(copied), 1)
            self.assertEqual((output / 'DebugEvidence' / copied[0]['destination']).read_text(), 'sample')
            self.assertEqual(copied[0]['source'], str(source / 'Report.wer'))

    def test_zip_contains_expected_relative_paths(self):
        import zipfile
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as root:
            folder = Path(root) / 'capture'
            folder.mkdir()
            (folder / '_OSVersion.txt').write_text('sample')
            result = dowsing.zip_output_folder(folder)
            with zipfile.ZipFile(result) as archive:
                self.assertEqual(archive.namelist(), ['_OSVersion.txt'])
                self.assertEqual(archive.testzip(), None)


class WorkerTests(unittest.TestCase):
    class UI:
        def __init__(self):
            import time
            self.started = time.monotonic()
            self.messages = []
        def post(self, kind, *args):
            self.messages.append((kind, args))

    def setUp(self):
        dowsing.CANCEL_EVENT.clear()
    def tearDown(self):
        dowsing.CANCEL_EVENT.clear()

    def test_success_keeps_only_verified_zip(self):
        import zipfile
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as root:
            output = Path(root) / 'capture'
            output.mkdir()
            def collect(folder):
                (folder / '_OSVersion.txt').write_text('sample')
                return True, 'OK'
            ui = self.UI()
            with patch.object(dowsing, 'build_collectors', return_value=[('OS Version', collect)]):
                dowsing.run_collection('default', output, ui)
            self.assertFalse(output.exists())
            with zipfile.ZipFile(output.with_suffix('.zip')) as z:
                self.assertIsNone(z.testzip())
                self.assertIn('_CollectionStatus.txt', z.namelist())
            self.assertEqual(ui.messages[-1][1][0], 'Collection complete')

    def test_cancel_deletes_only_current_run(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as root:
            output = Path(root) / 'capture'
            output.mkdir()
            other = Path(root) / 'other.txt'
            other.write_text('keep')
            def collect(folder):
                (folder / 'partial.txt').write_text('temporary')
                dowsing.CANCEL_EVENT.set()
                return True, 'OK'
            ui = self.UI()
            with patch.object(dowsing, 'build_collectors', return_value=[('test', collect)]):
                dowsing.run_collection('default', output, ui)
            self.assertFalse(output.exists())
            self.assertFalse(output.with_suffix('.zip').exists())
            self.assertEqual(other.read_text(), 'keep')
            self.assertEqual(ui.messages[-1][1][0], 'Collection cancelled')

    def test_zip_failure_preserves_collected_files(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as root:
            output = Path(root) / 'capture'
            output.mkdir()
            def collect(folder):
                (folder / 'data.txt').write_text('keep')
                return True, 'OK'
            ui = self.UI()
            with patch.object(dowsing, 'build_collectors', return_value=[('test', collect)]), patch.object(dowsing, 'zip_output_folder', side_effect=OSError('archive failure')):
                dowsing.run_collection('default', output, ui)
            self.assertEqual((output / 'data.txt').read_text(), 'keep')
            self.assertEqual(ui.messages[-1][1][0], 'Collection failed')

    def test_output_name_uses_account_and_minute_and_avoids_overwrite(self):
        from datetime import datetime
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as root:
            root = Path(root)
            fixed_time = datetime(2026, 12, 8, 15, 5)
            with patch.object(dowsing, 'datetime') as clock, patch.object(dowsing.getpass, 'getuser', return_value='TestComputer'):
                clock.now.return_value = fixed_time
                first = dowsing.create_output_dir(root)
                second = dowsing.create_output_dir(root)
                self.assertEqual(first.name, 'Logs_TestComputer_261208_1505')
                self.assertEqual(second.name, 'Logs_TestComputer_261208_1505_2')
                first.rmdir()
                (root / (first.name + '.zip')).write_text('previous')
                third = dowsing.create_output_dir(root)
                self.assertEqual(third.name, 'Logs_TestComputer_261208_1505_3')
                self.assertEqual((root / (first.name + '.zip')).read_text(), 'previous')

    def test_child_process_is_interrupted(self):
        import sys, threading, time
        timer = threading.Timer(0.5, dowsing.CANCEL_EVENT.set)
        timer.start()
        start = time.monotonic()
        try:
            with self.assertRaises(dowsing.CollectionCancelled):
                dowsing.cancellable_run([sys.executable, '-c', 'import time; time.sleep(30)'], timeout=35)
        finally:
            timer.cancel()
        self.assertLess(time.monotonic() - start, 10)

if __name__ == '__main__':
    unittest.main()
