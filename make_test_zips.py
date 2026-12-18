"""Generate synthetic cases using real Dowsing collectors, manifests and ZIP packaging."""
from pathlib import Path
import subprocess
import sys
import time
from unittest.mock import patch
import Dowsing as d


class UI:
    started = time.monotonic()

    def post(self, event, *args):
        if event == 'done' and args[0] != 'Collection complete':
            raise RuntimeError(args)


def generate(root):
    root.mkdir(exist_ok=True, parents=True)
    collectors = [('PnP Problem Devices CSV', d.collect_pnp_problem_devices_csv),
                  ('Windows Driver CSV', d.collect_windows_driver_csv),
                  ('Catalog Map', d.collect_catalog_map)]
    problem = ','.join(d.PNP_COLUMNS) + '\nHIDClass,"測試, Device",HID\\DEMO,Error,CM_PROB_FAILED_START,10\n'
    drivers = ('Driver,OriginalFileName,Inbox,ClassName,ProviderName,Date,Version,BootCritical\n'
               'oem1.inf,example.inf,False,HIDClass,Example,2026-01-01,1.2.3.4,False\n'
               'input.inf,input.inf,True,HIDClass,Example,2025-01-01,1.0.0.0,False\n')
    catalog = ('Driver,OriginalFileName,CatalogFile,ClassName,ProviderName,Date,Version\n'
               'oem1.inf,example.inf,example.cat,HIDClass,Example,2026-01-01,1.2.3.4\n')
    for name, code, out, err in [('partial', 1, problem, 'synthetic error'),
                                 ('empty', 0, '', ''), ('failure', 1, '', 'synthetic error')]:
        folder = root / name
        if folder.with_suffix('.zip').exists():
            raise FileExistsError('Use a new directory for each run')
        folder.mkdir()
        results = [subprocess.CompletedProcess([], code, out, err),
                   subprocess.CompletedProcess([], 0, drivers, ''),
                   subprocess.CompletedProcess([], 0, catalog, '')]
        with patch.object(d, 'build_collectors', return_value=collectors), \
                patch.object(d, 'cancellable_run', side_effect=results), \
                patch.object(d.socket, 'gethostname', return_value='DEMO'):
            d.run_collection('debug', folder, UI())


if __name__ == '__main__':
    generate(Path(sys.argv[1]))
