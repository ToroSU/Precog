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

if __name__ == '__main__':
    unittest.main()
