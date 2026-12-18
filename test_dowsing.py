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
            (source / 'Report.wer').write_text('EventType=AppCrash\nFriendlyEventName=測試', encoding='utf-16')
            output = root / 'output'
            output.mkdir()
            with patch.dict(os.environ, {'PROGRAMDATA': str(programdata)}):
                ok, detail = dowsing.collect_wer_evidence(output)
            self.assertTrue(ok, detail)
            manifest = json.loads((output / 'DebugEvidence' / 'WER-manifest.json').read_text())
            copied = [r for r in manifest['records'] if r['status'] == 'COPIED']
            self.assertEqual(len(copied), 1)
            self.assertEqual((output / 'DebugEvidence' / copied[0]['destination']).read_text(encoding='utf-16'), 'EventType=AppCrash\nFriendlyEventName=測試')
            report = json.loads((output / 'PrecogJson' / 'WerReports.json').read_text(encoding='utf-8'))['reports'][0]
            self.assertEqual(report['fields'][1]['value'], '測試')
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




class EventJsonTests(unittest.TestCase):
    XML = '''<Event xmlns="http://schemas.microsoft.com/win/2004/08/events/event"><System><Provider Name="SampleProvider"/><EventID>42</EventID><Level>2</Level><TimeCreated SystemTime="2026-12-08T00:00:00Z"/><EventRecordID>10</EventRecordID><Channel>System</Channel><Computer>TEST</Computer></System><EventData><Data Name="Device">USB</Data></EventData></Event>'''

    @unittest.skipUnless(os.environ.get('DOWSING_EVENT_INTEGRATION') == '1', 'Windows event integration is enabled in CI')
    def test_real_windows_event_export_and_conversion(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as root:
            root = Path(root)
            evtx = root / dowsing.OUTPUT_FILES['EventLog Application']
            ok, detail = dowsing.export_event_log('Application', evtx)
            self.assertTrue(ok, detail)
            records = dowsing.read_event_xml_records(evtx)
            self.assertGreater(len(records), 0, 'CI Application log should contain recent events')
            event = dowsing.parse_event_xml(records[0])
            self.assertTrue(event['event_id'])
            with patch.object(dowsing, 'EVENT_LOGS', [('Application', 'EventLog Application')]):
                ok, detail = dowsing.collect_precog_events(root)
            self.assertTrue(ok, detail)
            doc = json.loads((root / 'PrecogJson' / 'events-0.json').read_text(encoding='utf8'))
            self.assertGreater(len(doc['events']), 0)

    def test_event_xml_preserves_precog_fields(self):
        event = dowsing.parse_event_xml(self.XML)
        self.assertEqual(event['provider']['Name'], 'SampleProvider')
        self.assertEqual(event['event_id'], '42')
        self.assertEqual(event['time_utc'], '2026-12-08T00:00:00Z')
        self.assertEqual(event['event_data'], [{'name': 'Device', 'value': 'USB'}])

    def test_index_records_success_empty_and_missing(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as root:
            root = Path(root)
            logs = [('System', 'EventLog System'), ('Application', 'EventLog Application'), ('Missing', 'EventLog Kernel PnP Configuration')]
            for _, key in logs[:2]:
                (root / dowsing.OUTPUT_FILES[key]).write_bytes(b'evtx')
            with patch.object(dowsing, 'EVENT_LOGS', logs), patch.object(dowsing, 'read_event_xml_records', side_effect=[[self.XML], []]):
                ok, detail = dowsing.collect_precog_events(root)
            self.assertFalse(ok)
            index = json.loads((root / 'PrecogJson' / 'Index.json').read_text(encoding='utf8'))
            self.assertEqual([s['status'] for s in index['sources']], ['OK', 'OK', 'ERROR'])
            self.assertEqual([s['count'] for s in index['sources']], [1, 0, 0])
            doc = json.loads((root / 'PrecogJson' / 'events-0.json').read_text(encoding='utf8'))
            self.assertEqual(doc['schema'], 'Precog.EventLog.v1')
            self.assertEqual(doc['events'][0]['event_id'], '42')
            self.assertEqual(json.loads((root / 'PrecogJson' / 'events-1.json').read_text(encoding='utf8'))['events'], [])

    def test_truncation_is_recorded(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as root:
            root = Path(root)
            (root / dowsing.OUTPUT_FILES['EventLog System']).write_bytes(b'evtx')
            with patch.object(dowsing, 'EVENT_LOGS', [('System', 'EventLog System')]), patch.object(dowsing, 'EVENT_MAX_RECORDS', 1), patch.object(dowsing, 'read_event_xml_records', return_value=[self.XML, self.XML]):
                ok, detail = dowsing.collect_precog_events(root)
            self.assertTrue(ok, detail)
            doc = json.loads((root / 'PrecogJson' / 'events-0.json').read_text(encoding='utf8'))
            self.assertTrue(doc['truncated'])
            self.assertEqual(len(doc['events']), 1)



class NewEvidenceTests(unittest.TestCase):
    def test_reliability_json_preserves_unicode_and_empty_list(self):
        import base64
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as root:
            data = {'records': [{'time_utc': '2026-12-09T00:00:00Z', 'message': '測試', 'provider': 'Sample', 'channel': 'Application', 'record_id': '9'}], 'truncated': False}
            payload = base64.b64encode(json.dumps(data, ensure_ascii=False).encode('utf8')).decode('ascii')
            with patch.object(dowsing, 'run_powershell', return_value=(True, payload)):
                ok, detail = dowsing.collect_reliability_records(Path(root))
            self.assertTrue(ok, detail)
            doc = json.loads((Path(root) / 'PrecogJson' / 'Reliability.json').read_text(encoding='utf8'))
            self.assertEqual(doc['records'][0]['message'], '測試')
            self.assertEqual(doc['status'], 'OK')

    def test_reliability_failure_not_confused_with_empty(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as root:
            with patch.object(dowsing, 'run_powershell', return_value=(False, 'access denied')):
                ok, detail = dowsing.collect_reliability_records(Path(root))
            doc = json.loads((Path(root) / 'PrecogJson' / 'Reliability.json').read_text(encoding='utf8'))
            self.assertFalse(ok)
            self.assertEqual(doc['status'], 'ERROR')
            self.assertEqual(doc['records'], [])
            self.assertIn('access denied', doc['error'])

    def test_dump_inventory_copies_files_and_keeps_original(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as root:
            root = Path(root)
            windows = root / 'Windows'
            mini = windows / 'Minidump'
            mini.mkdir(parents=True)
            (mini / 'test.dmp').write_bytes(b'dump')
            output = root / 'output'
            output.mkdir()
            with patch.dict(os.environ, {'SystemRoot': str(windows), 'LOCALAPPDATA': str(root / 'User') }):
                ok, detail = dowsing.collect_dump_inventory(output)
            self.assertTrue(ok, detail)
            doc = json.loads((output / 'PrecogJson' / 'DumpInventory.json').read_text(encoding='utf8'))
            found = [r for r in doc['records'] if r['status'] == 'COPIED']
            self.assertEqual(found[0]['source'], str(mini / 'test.dmp'))
            self.assertEqual(found[0]['bytes'], 4)
            self.assertEqual((output / found[0]['destination']).read_bytes(), b'dump')
            self.assertEqual((mini / 'test.dmp').read_bytes(), b'dump')

    def test_stability_preserves_records(self):
        import base64
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as root:
            root = Path(root); folder = root / 'PrecogJson'; folder.mkdir()
            (folder / 'Reliability.json').write_text(json.dumps({'schema':'Precog.Reliability.v1', 'status':'OK', 'records':[{'event_id':'42'}]}), encoding='utf-8')
            payload = base64.b64encode(json.dumps({'records':[{'time_utc':'2026-12-08T00:00:00Z', 'index':8.1}]}).encode()).decode()
            with patch.object(dowsing, 'run_powershell', return_value=(True, payload)):
                ok, detail = dowsing.collect_stability_metrics(root)
            self.assertTrue(ok, detail)
            doc = json.loads((folder / 'Reliability.json').read_text(encoding='utf-8'))
            self.assertEqual(doc['records'][0]['event_id'], '42')
            self.assertEqual(doc['stability_metrics']['records'][0]['index'], 8.1)

    def test_stability_failure_does_not_erase_events(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as root:
            root = Path(root); folder = root / 'PrecogJson'; folder.mkdir()
            (folder / 'Reliability.json').write_text(json.dumps({'schema':'Precog.Reliability.v1','status':'OK','records':[{'event_id':'42'}]}), encoding='utf-8')
            with patch.object(dowsing, 'run_powershell', return_value=(False, 'unavailable')):
                ok, detail = dowsing.collect_stability_metrics(root)
            doc = json.loads((folder / 'Reliability.json').read_text(encoding='utf-8'))
            self.assertFalse(ok)
            self.assertEqual(doc['records'][0]['event_id'], '42')
            self.assertEqual(doc['stability_metrics']['status'], 'ERROR')

    def test_cancel_removes_partial_dump_and_keeps_source(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as root:
            root = Path(root); source = root / 'original.dmp'; source.write_bytes(b'example'); dest = root / 'partial.dmp'
            try:
                dowsing.CANCEL_EVENT.set()
                with self.assertRaises(dowsing.CollectionCancelled): dowsing.copy_dump(source, dest)
            finally:
                dowsing.CANCEL_EVENT.clear()
            self.assertFalse(dest.exists())
            self.assertEqual(source.read_bytes(), b'example')

    @unittest.skipUnless(os.environ.get('DOWSING_EVENT_INTEGRATION') == '1', 'Windows integration is enabled in CI')
    def test_real_stability_query(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as root:
            ok, detail = dowsing.collect_stability_metrics(Path(root))
            self.assertTrue(ok, detail)
            doc = json.loads((Path(root) / 'PrecogJson' / 'Reliability.json').read_text(encoding='utf8'))
            self.assertIsInstance(doc['stability_metrics']['records'], list)

    @unittest.skipUnless(os.environ.get('DOWSING_EVENT_INTEGRATION') == '1', 'Windows integration is enabled in CI')
    def test_real_reliability_query(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as root:
            ok, detail = dowsing.collect_reliability_records(Path(root))
            self.assertTrue(ok, detail)
            doc = json.loads((Path(root) / 'PrecogJson' / 'Reliability.json').read_text(encoding='utf8'))
            self.assertIsInstance(doc['records'], list)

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
                manifest = json.loads(z.read('_CollectionManifest.json').decode('utf8'))
                self.assertEqual(manifest['mode'], 'default')
                self.assertEqual(next(x for x in manifest['collectors'] if x['name'] == 'OS Version')['status'], 'OK')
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


    def test_manifest_records_modes_failures_and_inventory(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as root:
            folder = Path(root)
            (folder / '_OSVersion.txt').write_text('sample', encoding='utf8')
            dowsing.write_collection_manifest(folder, 'default', '2026-12-11T12:00:00+08:00',
                {'OS Version': 'OK', 'PnP Devices Info': 'TIMEOUT'}, {'PnP Devices Info': 'timeout'})
            doc = json.loads((folder / '_CollectionManifest.json').read_text(encoding='utf8'))
            rows = {entry['name']: entry for entry in doc['collectors']}
            self.assertEqual(doc['mode'], 'default')
            self.assertEqual(rows['OS Version']['status'], 'OK')
            self.assertEqual(rows['PnP Devices Info']['status'], 'TIMEOUT')
            self.assertEqual(rows['PnP Devices Info']['detail'], 'timeout')
            self.assertEqual(rows['Event Logs']['status'], 'NOT_COLLECTED')
            self.assertFalse(rows['Event Logs']['selected'])
            self.assertIn('_OSVersion.txt', [entry['path'] for entry in doc['files']])
            self.assertNotIn('_CollectionManifest.json', [entry['path'] for entry in doc['files']])

    def test_manifest_debug_selects_debug_collectors(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as root:
            folder = Path(root)
            dowsing.write_collection_manifest(folder, 'debug', 'start', {'Event Logs': 'OK'}, {})
            doc = json.loads((folder / '_CollectionManifest.json').read_text(encoding='utf8'))
            rows = {entry['name']: entry for entry in doc['collectors']}
            self.assertTrue(rows['Event Logs']['selected'])
            self.assertEqual(rows['Event Logs']['status'], 'OK')
            self.assertEqual(rows['WER Evidence']['status'], 'NOT_RUN')


    def test_installed_updates_preserves_partial_csv_and_stderr(self):
        import subprocess
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as root:
            result = subprocess.CompletedProcess(['powershell'], 1, 'HotFixID\nKB123\n', 'Access denied')
            with patch.object(dowsing, 'cancellable_run', return_value=result):
                ok, detail = dowsing.collect_installed_updates(Path(root))
            self.assertFalse(ok)
            self.assertIn('exit code 1', detail)
            self.assertIn('Access denied', detail)
            self.assertIn('may be incomplete', detail)
            csv_text = (Path(root) / '_InstalledUpdates.csv').read_text(encoding='utf-8-sig')
            self.assertEqual(csv_text, 'HotFixID\nKB123\n')
            self.assertNotIn('Access denied', csv_text)

    def test_installed_updates_success_and_missing_stderr(self):
        import subprocess
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as root:
            with patch.object(dowsing, 'cancellable_run', return_value=subprocess.CompletedProcess([], 0, 'HotFixID\nKB123\n', '')) as mock_run:
                self.assertEqual(dowsing.collect_installed_updates(Path(root)), (True, 'OK'))
                script = mock_run.call_args.args[0][-1]
                self.assertIn('Win32_QuickFixEngineering', script)
                self.assertNotIn('Get-HotFix', script)
                self.assertNotIn('Sort-Object InstalledOn', script)
            with patch.object(dowsing, 'cancellable_run', return_value=subprocess.CompletedProcess([], 7, '', '')):
                ok, detail = dowsing.collect_installed_updates(Path(root))
                self.assertFalse(ok)
                self.assertIn('exit code 7', detail)
                self.assertIn('no stderr', detail)

    def test_installed_updates_timeout_and_cancel(self):
        import subprocess
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as root:
            with patch.object(dowsing, 'cancellable_run', side_effect=subprocess.TimeoutExpired('powershell', 120)):
                self.assertEqual(dowsing.collect_installed_updates(Path(root)), (False, 'timeout'))
            with patch.object(dowsing, 'cancellable_run', side_effect=dowsing.CollectionCancelled()):
                with self.assertRaises(dowsing.CollectionCancelled):
                    dowsing.collect_installed_updates(Path(root))

class DeviceCsvTests(unittest.TestCase):
    def setUp(self):
        import subprocess
        tmp = tempfile.TemporaryDirectory(dir=Path(__file__).parent)
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.path = self.folder / '_PnpProblemDevices.csv'
        self.header = ','.join(dowsing.PNP_COLUMNS) + '\n'
        self.row = 'HID,"A, B",HID01,Error,CM_PROB_FAILED_START,10\n'
        self.result = subprocess.CompletedProcess

    def collect(self, code, stdout, stderr=''):
        with patch.object(dowsing, 'cancellable_run', return_value=self.result([],code,stdout,stderr)):
            return dowsing.collect_pnp_problem_devices_csv(self.folder)

    def test_denied(self):
        ok, reason = self.collect(1,'','Access denied')
        self.assertFalse(ok)
        self.assertIn('Access denied',reason)
        self.assertFalse(self.path.exists())

    def test_timeout(self):
        import subprocess
        with patch.object(dowsing,'cancellable_run',side_effect=subprocess.TimeoutExpired('powershell',180)):
            self.assertEqual(dowsing.normalize_status(*dowsing.collect_pnp_problem_devices_csv(self.folder)),'TIMEOUT')
            self.assertFalse(self.path.exists())

    def test_empty_and_manifest_count(self):
        ok, detail = self.collect(0,'')
        self.assertTrue(ok)
        self.assertEqual(len(self.path.read_text(encoding='utf-8-sig').splitlines()),1)
        key = 'PnP Problem Devices CSV'
        dowsing.write_collection_manifest(self.folder,'default','start',{key:'OK'},{key:detail})
        data = json.loads((self.folder/'_CollectionManifest.json').read_text(encoding='utf8'))
        record = next(x for x in data['collectors'] if x['name']==key)
        self.assertEqual((record['count'],record['outputs']),(0,[self.path.name]))

    def test_partial(self):
        ok, detail = self.collect(1,self.header+self.row,'error detail')
        self.assertEqual(dowsing.normalize_status(ok,detail),'PARTIAL')
        self.assertIn('error detail',detail)
        data = self.path.read_text(encoding='utf-8-sig')
        self.assertNotIn('error detail',data)
        self.assertIn('A, B',data)

    def test_no_fake_data(self):
        self.assertFalse(self.collect(0,'error text')[0])
        self.assertFalse(self.path.exists())

    def test_success_multiline(self):
        ok, detail = self.collect(0,self.header+self.row.replace('A, B','測試\n第二行'))
        self.assertEqual((ok,detail),(True,'1 rows'))
        self.assertIn('測試\n第二行',self.path.read_text(encoding='utf-8-sig'))

    def test_invalid_row_truncated(self):
        ok, detail = self.collect(0,self.header+self.row+'wrong,row\n')
        self.assertEqual(dowsing.normalize_status(ok,detail),'PARTIAL')
        self.assertNotIn('wrong',self.path.read_text(encoding='utf-8-sig'))


if __name__ == '__main__':
    unittest.main()
