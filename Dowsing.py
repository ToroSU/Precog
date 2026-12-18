import csv
import io
import ctypes
import getpass
import threading
import queue
import time
import tempfile
import json
import os
import shutil
import socket
import subprocess
import sys
import zipfile

try:
    import tkinter as tk
    from tkinter import messagebox, ttk
except Exception:
    tk = None
    messagebox = None
from datetime import datetime
from pathlib import Path
from typing import Callable, Dict, List, Tuple


APP_NAME = "Dowsing"
APP_VERSION = "v0.7.0-preview"
MODE_NAME = "Default"
KEEP_OUTPUT_FOLDER_AFTER_ZIP = False  # False = only keep the .zip file if compression succeeds.
HIDE_CONSOLE_WHEN_GUI = True  # Hide the legacy console when the Tkinter UI is available.

# Prevent child console applications (PowerShell, cmd, DISM, powercfg, pnputil,
# wevtutil, etc.) from flashing a console window while the GUI is running.
SUBPROCESS_CREATIONFLAGS = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0

OUTPUT_FILES = {
    "OS Version": "_OSVersion.txt",
    "SystemInfo": "_SystemInfo.txt",
    "Windows Version Reg": "_WindowsVersionReg.txt",
    "BCD Info": "_BCDInfo.txt",
    "DISM Driver Info": "_Dism_DriverInfo.txt",
    "PnP Devices Info": "_PnpDeviceInfo.txt",
    "PnP Devices CSV": "_PnpDeviceInfo.csv",
    "PnP Problem Devices": "_PnpProblemDevices.txt",
    "PnP Problem Devices CSV": "_PnpProblemDevices.csv",
    "Driver Query": "_DriverQuery.txt",
    "Driver Query CSV": "_DriverQuery.csv",
    "Windows Driver CSV": "_WindowsDriver.csv",
    "MSInfo32 Report": "_SysInfo.txt",
    "DXDiag Report": "_DxDiag.txt",
    "Catalog Map": "_CatalogMap.csv",
    "System Summary JSON": "_SystemSummary.json",
    "Hardware Inventory JSON": "_HardwareInventory.json",
    "SetupAPI Device Log": "_SetupAPI.dev.log",
    "PowerCfg Available Sleep States": "_PowerCfg_A.txt",
    "PowerCfg Requests": "_PowerCfg_Requests.txt",
    "PowerCfg LastWake": "_PowerCfg_LastWake.txt",
    "PowerCfg Wake Armed": "_PowerCfg_WakeArmed.txt",
    "SleepStudy Report": "_SleepStudy.html",
    "Energy Report": "_EnergyReport.html",
    "Installed Apps Win32 CSV": "_InstalledApps_Win32.csv",
    "Installed Apps Appx CSV": "_InstalledApps_Appx.csv",
    "Provisioned Apps CSV": "_ProvisionedApps.csv",
    "Default Apps XML": "_DefaultAppAssociations.xml",
    "Default Apps TXT": "_DefaultAppAssociations.txt",
    "Scheduled Tasks CSV": "_ScheduledTasks.csv",
    "Scheduled Tasks TXT": "_ScheduledTasks.txt",
    "Display Audio Camera System CSV": "_Display_Audio_Camera_System.csv",
    "USB TypeC UCSI CSV": "_USB_TypeC_UCSI.csv",
    "Vendor Related Devices CSV": "_Vendor_Related_Devices.csv",
    "EventLog System": "_EventLog_System.evtx",
    "EventLog Application": "_EventLog_Application.evtx",
    "EventLog Kernel PnP Configuration": "_EventLog_KernelPnP_Configuration.evtx",
    "EventLog DriverFrameworks UserMode": "_EventLog_DriverFrameworks_UserMode.evtx",
    "Installed Updates CSV": "_InstalledUpdates.csv",
    "Services CSV": "_Services.csv",
    "Startup Apps CSV": "_StartupApps.csv",
    "Power Plan TXT": "_PowerPlan.txt",
    "IPConfig TXT": "_IPConfig.txt",
    "PnP Interfaces TXT": "_PnpInterfaces.txt",
    "PnP Device Status JSON": "_PnpDeviceStatus.json",
    "PnP Parent Devices CSV": "_PnpParentDevices.csv",
    "Collection Status": "_CollectionStatus.txt",
    "Run Log": "_RunLog.txt",
}


def hide_console_window() -> None:
    """Hide the Windows console when Dowsing is running with its GUI.

    This prevents the legacy black console from sitting behind the Tkinter UI.
    When packaged, using PyInstaller --noconsole is still the cleanest option because
    it prevents the console from being created in the first place.
    """
    if not HIDE_CONSOLE_WHEN_GUI or tk is None or sys.platform != "win32":
        return
    try:
        hwnd = ctypes.windll.kernel32.GetConsoleWindow()
        if hwnd:
            ctypes.windll.user32.ShowWindow(hwnd, 0)  # SW_HIDE
    except Exception:
        pass


def get_mode_from_args() -> str | None:
    """Read --mode default/debug from command-line arguments."""
    for index, arg in enumerate(sys.argv):
        lower = arg.lower()
        if lower.startswith("--mode="):
            value = lower.split("=", 1)[1]
            if value in {"default", "debug"}:
                return value
        if lower == "--mode" and index + 1 < len(sys.argv):
            value = sys.argv[index + 1].lower()
            if value in {"default", "debug"}:
                return value
    return None


def remember_mode_for_elevation(mode: str) -> None:
    """Ensure the selected mode survives the UAC relaunch."""
    if get_mode_from_args() is None:
        sys.argv.extend(["--mode", mode])


def select_run_mode() -> str | None:
    """Show a small launcher for Default or Debug collection mode.

    Default:
        Collects the structured and summary data currently consumed by Precog.
        It skips redundant raw reports and the slower deep-debug collectors.

    Debug:
        Runs the complete Dowsing collector set.
    """
    if tk is None:
        safe_print("Select Dowsing mode:")
        safe_print("  1. Default - Required Precog data, faster")
        safe_print("  2. Debug   - Full collection, slower")
        try:
            choice = input("Enter 1 or 2: ").strip()
        except (EOFError, KeyboardInterrupt):
            return None
        return "debug" if choice == "2" else "default" if choice == "1" else None

    selected: dict[str, str | None] = {"mode": None}

    root = tk.Tk()
    root.title(f"Dowsing {APP_VERSION}")
    root.geometry("520x330")
    root.resizable(False, False)
    root.configure(bg="#f8fafc")

    # Center the window.
    root.update_idletasks()
    x = (root.winfo_screenwidth() - 520) // 2
    y = (root.winfo_screenheight() - 330) // 2
    root.geometry(f"520x330+{x}+{y}")

    def choose(mode: str) -> None:
        selected["mode"] = mode
        root.destroy()

    def cancel() -> None:
        selected["mode"] = None
        root.destroy()

    root.protocol("WM_DELETE_WINDOW", cancel)

    tk.Label(
        root,
        text=f"{APP_NAME}  {APP_VERSION}",
        font=("Segoe UI", 22, "bold"),
        bg="#f8fafc",
        fg="#0f172a",
    ).pack(pady=(24, 4))

    tk.Label(
        root,
        text="Select a collection mode",
        font=("Segoe UI", 11),
        bg="#f8fafc",
        fg="#64748b",
    ).pack(pady=(0, 18))

    default_frame = tk.Frame(root, bg="#ffffff", highlightbackground="#cbd5e1", highlightthickness=1)
    default_frame.pack(fill="x", padx=28, pady=5)

    tk.Button(
        default_frame,
        text="Default",
        command=lambda: choose("default"),
        font=("Segoe UI", 11, "bold"),
        bg="#0f172a",
        fg="#ffffff",
        activebackground="#334155",
        activeforeground="#ffffff",
        relief="flat",
        cursor="hand2",
        width=13,
        pady=9,
    ).pack(side="left", padx=14, pady=14)

    tk.Label(
        default_frame,
        text="Required Precog data\nFaster daily collection",
        justify="left",
        font=("Segoe UI", 10),
        bg="#ffffff",
        fg="#334155",
    ).pack(side="left", padx=(2, 10), pady=12)

    debug_frame = tk.Frame(root, bg="#ffffff", highlightbackground="#cbd5e1", highlightthickness=1)
    debug_frame.pack(fill="x", padx=28, pady=5)

    tk.Button(
        debug_frame,
        text="Debug",
        command=lambda: choose("debug"),
        font=("Segoe UI", 11, "bold"),
        bg="#2563eb",
        fg="#ffffff",
        activebackground="#1d4ed8",
        activeforeground="#ffffff",
        relief="flat",
        cursor="hand2",
        width=13,
        pady=9,
    ).pack(side="left", padx=14, pady=14)

    tk.Label(
        debug_frame,
        text="Complete Dowsing collection\nFor deep investigation",
        justify="left",
        font=("Segoe UI", 10),
        bg="#ffffff",
        fg="#334155",
    ).pack(side="left", padx=(2, 10), pady=12)

    tk.Label(
        root,
        text="Default is recommended for normal Precog use.",
        font=("Segoe UI", 9),
        bg="#f8fafc",
        fg="#64748b",
    ).pack(pady=(13, 0))

    root.mainloop()
    return selected["mode"]


def build_collectors(mode: str) -> List[Tuple[str, Callable[[Path], Tuple[bool, str]]]]:
    """Return the collector set for the selected mode."""

    # Required by the current Precog UI and its structured summaries.
    default_collectors: List[Tuple[str, Callable[[Path], Tuple[bool, str]]]] = [
        ("OS Version", collect_os_version),
        ("Windows Version Reg", collect_windows_version_reg),
        ("DISM Driver Info", collect_dism_driverinfo),
        ("PnP Devices Info", collect_pnp_devices),
        ("PnP Devices CSV", collect_pnp_devices_csv),
        ("PnP Problem Devices", collect_pnp_problem_devices),
        ("PnP Problem Devices CSV", collect_pnp_problem_devices_csv),
        ("Windows Driver CSV", collect_windows_driver_csv),
        ("Catalog Map", collect_catalog_map),
        ("System Summary JSON", collect_system_summary),
        ("Hardware Inventory JSON", collect_hardware_inventory),
        ("PowerCfg Available Sleep States", collect_powercfg_a),
        ("PowerCfg Requests", collect_powercfg_requests),
        ("PowerCfg LastWake", collect_powercfg_lastwake),
        ("PowerCfg Wake Armed", collect_powercfg_wake_armed),
        ("SleepStudy Report", collect_sleepstudy),
        ("Installed Apps", collect_installed_apps),
        ("Default Apps", collect_default_apps),
        ("Scheduled Tasks", collect_scheduled_tasks),
        ("Special Device Groups", collect_special_devices),
        ("Installed Updates", collect_installed_updates),
        ("Services", collect_services),
        ("Startup Apps", collect_startup_apps),
        ("Power Plan", collect_power_plan),
        ("IPConfig", collect_ipconfig),
        ("PnP Interfaces", collect_pnp_interfaces),
        ("Parent Device Collection", collect_pnp_parent_devices),
    ]

    if mode == "default":
        return default_collectors

    # Full raw reports and longer-running collectors for deep debugging.
    debug_only_collectors: List[Tuple[str, Callable[[Path], Tuple[bool, str]]]] = [
        ("SystemInfo", collect_systeminfo),
        ("BCD Info", collect_bcdinfo),
        ("Driver Query", collect_driver_query),
        ("Driver Query CSV", collect_driver_query_csv),
        ("MSInfo32", collect_msinfo32),
        ("DXDiag", collect_dxdiag),
        ("SetupAPI Device Log", collect_setupapi_dev_log),
        ("Energy Report", collect_energy_report),
        ("Event Logs", collect_event_logs),
    ]

    # Keep the logical order of the original full collection.
    return [
        ("OS Version", collect_os_version),
        ("SystemInfo", collect_systeminfo),
        ("Windows Version Reg", collect_windows_version_reg),
        ("BCD Info", collect_bcdinfo),
        ("DISM Driver Info", collect_dism_driverinfo),
        ("PnP Devices Info", collect_pnp_devices),
        ("PnP Devices CSV", collect_pnp_devices_csv),
        ("PnP Problem Devices", collect_pnp_problem_devices),
        ("PnP Problem Devices CSV", collect_pnp_problem_devices_csv),
        ("Driver Query", collect_driver_query),
        ("Driver Query CSV", collect_driver_query_csv),
        ("Windows Driver CSV", collect_windows_driver_csv),
        ("OEM INF Collection", collect_oem_inf_files),
        ("MSInfo32", collect_msinfo32),
        ("DXDiag", collect_dxdiag),
        ("Catalog Map", collect_catalog_map),
        ("System Summary JSON", collect_system_summary),
        ("Hardware Inventory JSON", collect_hardware_inventory),
        ("SetupAPI Device Log", collect_setupapi_dev_log),
        ("PowerCfg Available Sleep States", collect_powercfg_a),
        ("PowerCfg Requests", collect_powercfg_requests),
        ("PowerCfg LastWake", collect_powercfg_lastwake),
        ("PowerCfg Wake Armed", collect_powercfg_wake_armed),
        ("SleepStudy Report", collect_sleepstudy),
        ("Energy Report", collect_energy_report),
        ("Installed Apps", collect_installed_apps),
        ("Default Apps", collect_default_apps),
        ("Scheduled Tasks", collect_scheduled_tasks),
        ("Special Device Groups", collect_special_devices),
        ("Event Logs", collect_event_logs),
        ("Precog Event JSON", collect_precog_events),
        ("Installed Updates", collect_installed_updates),
        ("Services", collect_services),
        ("Startup Apps", collect_startup_apps),
        ("Power Plan", collect_power_plan),
        ("IPConfig", collect_ipconfig),
        ("PnP Interfaces", collect_pnp_interfaces),
        ("Parent Device Collection", collect_pnp_parent_devices),
        ("PnP Device Status", collect_pnp_device_status),
        ("WER Evidence", collect_wer_evidence),
        ("Reliability Records", collect_reliability_records),
        ("Stability Index", collect_stability_metrics),
        ("Dump Collection", collect_dump_inventory),
    ]


def decode_wer(data: bytes) -> str:
    if data.startswith((b'\xff\xfe', b'\xfe\xff')):
        return data.decode('utf-16')
    try:
        return data.decode('utf-8-sig')
    except UnicodeDecodeError:
        return data.decode('mbcs' if sys.platform == 'win32' else 'latin-1')


def collect_wer_evidence(out_dir: Path) -> Tuple[bool, str]:
    """Keep raw WER reports and export their fields in Precog's UTF-8 JSON format."""
    evidence = out_dir / 'DebugEvidence'
    reports_dir = evidence / 'WER'
    reports_dir.mkdir(parents=True, exist_ok=True)
    programdata = Path(os.environ.get('PROGRAMDATA', r'C:\ProgramData'))
    roots = [programdata / 'Microsoft' / 'Windows' / 'WER']
    if os.environ.get('LOCALAPPDATA'):
        roots.append(Path(os.environ['LOCALAPPDATA']) / 'Microsoft' / 'Windows' / 'WER')
    records, reports, errors = [], [], []
    for root in roots:
        for group in ('ReportArchive', 'ReportQueue'):
            folder = root / group
            if not folder.is_dir():
                records.append({'source': str(folder), 'status': 'NOT_FOUND'})
                continue
            try:
                files = sorted(folder.glob('*/Report.wer'))
                for source in files:
                    check_cancel()
                    name = f'report_{len(records):05d}.wer'
                    destination = reports_dir / name
                    try:
                        shutil.copy2(source, destination)
                        relative = destination.relative_to(out_dir).as_posix()
                        record = {'source': str(source), 'destination': 'WER/' + name, 'status': 'COPIED'}
                        records.append(record)
                        fields = []
                        for line in decode_wer(destination.read_bytes()).splitlines():
                            if '=' in line:
                                key, value = line.split('=', 1)
                                fields.append({'key': key, 'value': value})
                        if not any(field['key'] == 'EventType' for field in fields):
                            raise ValueError('WER missing EventType')
                        reports.append({'source': relative, 'fields': fields})
                    except (OSError, UnicodeError, ValueError) as exc:
                        if records and records[-1].get('source') == str(source):
                            records[-1].update(status='ERROR', error=str(exc))
                        else:
                            records.append({'source': str(source), 'status': 'ERROR', 'error': str(exc)})
                        errors.append(f'{source}: {exc}')
            except OSError as exc:
                records.append({'source': str(folder), 'status': 'ERROR', 'error': str(exc)})
                errors.append(f'{folder}: {exc}')
    (evidence / 'WER-manifest.json').write_text(json.dumps({'records': records}, ensure_ascii=False, indent=2), encoding='utf-8')
    folder = out_dir / 'PrecogJson'
    folder.mkdir(exist_ok=True)
    doc = {'schema': 'Precog.WER.v1', 'reports': reports, 'errors': errors}
    (folder / 'WerReports.json').write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    return not errors, f'{len(reports)} reports parsed, {len(errors)} failed; see DebugEvidence/WER-manifest.json'


def collect_reliability_records(out_dir: Path) -> Tuple[bool, str]:
    import base64
    from datetime import timedelta, timezone
    end = datetime.now(timezone.utc)
    start = end - timedelta(days=30)
    folder = out_dir / 'PrecogJson'
    folder.mkdir(exist_ok=True)
    doc = {'schema': 'Precog.Reliability.v1', 'window_start_utc': start.isoformat(),
           'window_end_utc': end.isoformat(), 'status': 'ERROR', 'truncated': False, 'records': []}
    ps = r"""
$ErrorActionPreference = 'Stop'
$start = [datetime]::Parse('__START__').ToUniversalTime()
$end = [datetime]::Parse('__END__').ToUniversalTime()
$rows = @(Get-CimInstance -ClassName Win32_ReliabilityRecords -ErrorAction Stop |
  Where-Object { $_.TimeGenerated -and $_.TimeGenerated.ToUniversalTime() -ge $start -and $_.TimeGenerated.ToUniversalTime() -le $end } |
  Sort-Object TimeGenerated -Descending | Select-Object -First 5001)
$truncated = $rows.Count -gt 5000
$records = @($rows | Select-Object -First 5000 | ForEach-Object {
  @{ time_utc=$_.TimeGenerated.ToUniversalTime().ToString('o'); channel=$_.Logfile;
     record_id=[string]$_.RecordNumber; event_id=[string]$_.EventIdentifier;
     provider=$_.SourceName; product=$_.ProductName; message=$_.Message; computer=$_.ComputerName }
})
$json = @{ records=$records; truncated=$truncated } | ConvertTo-Json -Depth 5 -Compress
[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json))
""".replace('__START__', start.isoformat()).replace('__END__', end.isoformat())
    ok, content = run_powershell(ps, timeout=300)
    try:
        if not ok:
            raise RuntimeError(content.strip() or 'reliability query failed')
        payload = json.loads(base64.b64decode(content.strip(), validate=True).decode('utf-8'))
        if not isinstance(payload.get('records'), list):
            raise ValueError('invalid reliability records')
        records = []
        byte_count = 0
        truncated = bool(payload.get('truncated'))
        for record in payload['records']:
            check_cancel()
            size = len(json.dumps(record, ensure_ascii=False).encode('utf-8')) + 1
            if byte_count + size > 20 * 1024 * 1024 - 4096:
                truncated = True
                break
            records.append(record)
            byte_count += size
        doc.update(status='OK', records=records, truncated=truncated)
    except Exception as exc:
        doc['error'] = str(exc)
    (folder / 'Reliability.json').write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    return doc['status'] == 'OK', f"{len(doc['records'])} records" if doc['status'] == 'OK' else doc['error']


def collect_stability_metrics(out_dir: Path) -> Tuple[bool, str]:
    """Collect Windows-provided stability index separately from event records."""
    import base64
    from datetime import timedelta, timezone
    end = datetime.now(timezone.utc)
    start = end - timedelta(days=30)
    folder = out_dir / 'PrecogJson'
    folder.mkdir(exist_ok=True)
    path = folder / 'Reliability.json'
    try:
        doc = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        doc = {'schema': 'Precog.Reliability.v1', 'status': 'ERROR', 'records': [],
               'error': 'Reliability records were unavailable'}
    metrics = {'status': 'ERROR', 'window_start_utc': start.isoformat(),
               'window_end_utc': end.isoformat(), 'records': []}
    ps = r"""
$ErrorActionPreference = 'Stop'
$start = [datetime]::Parse('__START__').ToUniversalTime()
$end = [datetime]::Parse('__END__').ToUniversalTime()
$rows = @(Get-CimInstance -ClassName Win32_ReliabilityStabilityMetrics -ErrorAction Stop |
 Where-Object { $_.TimeGenerated -and $_.TimeGenerated.ToUniversalTime() -ge $start -and $_.TimeGenerated.ToUniversalTime() -le $end } |
 Sort-Object TimeGenerated | ForEach-Object {
   @{ time_utc=$_.TimeGenerated.ToUniversalTime().ToString('o');
      index=$_.SystemStabilityIndex;
      measurement_start_utc=if ($_.StartMeasurementDate) { $_.StartMeasurementDate.ToUniversalTime().ToString('o') } else { $null };
      measurement_end_utc=if ($_.EndMeasurementDate) { $_.EndMeasurementDate.ToUniversalTime().ToString('o') } else { $null } }
 })
$json = @{ records=$rows } | ConvertTo-Json -Depth 5 -Compress
[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json))
""".replace('__START__', start.isoformat()).replace('__END__', end.isoformat())
    ok, content = run_powershell(ps, timeout=300)
    try:
        if not ok:
            raise RuntimeError(content.strip() or 'stability query failed')
        payload = json.loads(base64.b64decode(content.strip(), validate=True).decode('utf-8'))
        if not isinstance(payload.get('records'), list):
            raise ValueError('invalid stability metrics')
        metrics.update(status='OK', records=payload['records'])
    except Exception as exc:
        metrics['error'] = str(exc)
    doc['stability_metrics'] = metrics
    path.write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    return metrics['status'] == 'OK', f"{len(metrics['records'])} stability values" if metrics['status'] == 'OK' else metrics['error']


def copy_dump(source: Path, destination: Path) -> None:
    """Copy incrementally so cancellation can remove only this incomplete output."""
    created = False
    try:
        with source.open('rb') as reader, destination.open('xb') as writer:
            created = True
            while True:
                check_cancel()
                chunk = reader.read(1024 * 1024)
                if not chunk:
                    break
                writer.write(chunk)
        check_cancel()
    except BaseException:
        if created:
            destination.unlink(missing_ok=True)
        raise


def collect_dump_inventory(out_dir: Path) -> Tuple[bool, str]:
    """Collect dump files from common locations and retain their original paths."""
    from datetime import timezone
    windows = Path(os.environ.get('SystemRoot', r'C:\Windows'))
    roots = [(windows / 'MEMORY.DMP', False), (windows / 'Minidump', True),
             (windows / 'LiveKernelReports', True)]
    if os.environ.get('LOCALAPPDATA'):
        roots.append((Path(os.environ['LOCALAPPDATA']) / 'CrashDumps', True))
    records, errors = [], []
    target = out_dir / 'DebugEvidence' / 'Dumps'
    target.mkdir(parents=True, exist_ok=True)
    for root, directory in roots:
        check_cancel()
        try:
            if not root.exists():
                records.append({'source': str(root), 'status': 'NOT_FOUND'})
                continue
            files = sorted(root.rglob('*.dmp')) if directory else [root]
            if not files:
                records.append({'source': str(root), 'status': 'EMPTY'})
            for path in files:
                check_cancel()
                try:
                    stat = path.stat()
                    destination = target / f'{len(records):05d}_{path.name}'
                    copy_dump(path, destination)
                    if destination.stat().st_size != stat.st_size or path.stat().st_mtime_ns != stat.st_mtime_ns:
                        destination.unlink(missing_ok=True)
                        raise OSError('source changed during copying')
                    records.append({'source': str(path), 'destination': destination.relative_to(out_dir).as_posix(),
                                    'status': 'COPIED', 'bytes': stat.st_size,
                                    'modified_utc': datetime.fromtimestamp(stat.st_mtime, timezone.utc).isoformat()})
                except OSError as exc:
                    records.append({'source': str(path), 'status': 'ERROR', 'error': str(exc)})
                    errors.append(f'{path}: {exc}')
        except OSError as exc:
            records.append({'source': str(root), 'status': 'ERROR', 'error': str(exc)})
            errors.append(f'{root}: {exc}')
    folder = out_dir / 'PrecogJson'
    folder.mkdir(exist_ok=True)
    doc = {'schema': 'Precog.Dumps.v1', 'debugger_analysis': False, 'records': records}
    (folder / 'DumpInventory.json').write_text(json.dumps(doc, ensure_ascii=False, indent=2), encoding='utf-8')
    return not errors, f"{sum(r['status'] == 'COPIED' for r in records)} dump files copied" if not errors else ' | '.join(errors)


def is_admin() -> bool:
    try:
        return bool(ctypes.windll.shell32.IsUserAnAdmin())
    except Exception:
        return False


def relaunch_as_admin() -> None:
    script = Path(sys.argv[0]).resolve()
    params = " ".join(f'"{arg}"' for arg in sys.argv[1:])
    rc = ctypes.windll.shell32.ShellExecuteW(
        None,
        "runas",
        sys.executable,
        f'"{script}" {params}',
        None,
        1,
    )
    if rc <= 32:
        raise RuntimeError(f"Failed to elevate process, ShellExecuteW rc={rc}")
    sys.exit(0)


def ensure_admin() -> None:
    if not is_admin():
        safe_print("[INFO] Administrator privilege required. Requesting elevation...")
        relaunch_as_admin()



class CollectionCancelled(BaseException):
    pass


CANCEL_EVENT = threading.Event()


def check_cancel():
    if CANCEL_EVENT.is_set():
        raise CollectionCancelled()


def stop_process_tree(proc):
    if proc.poll() is not None:
        return
    if os.name == 'nt':
        try:
            subprocess.run(['taskkill', '/PID', str(proc.pid), '/T', '/F'],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                           timeout=3, creationflags=SUBPROCESS_CREATIONFLAGS)
        except (OSError, subprocess.TimeoutExpired):
            pass
    if proc.poll() is None:
        proc.kill()
    proc.wait()


def cancellable_run(cmd, *, timeout=None, check=False, capture_output=False,
                    text=False, encoding=None, errors=None, shell=False,
                    creationflags=0):
    check_cancel()
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE if capture_output else subprocess.DEVNULL,
                            stderr=subprocess.PIPE if capture_output else subprocess.DEVNULL,
                            text=text, encoding=encoding, errors=errors, shell=shell,
                            creationflags=creationflags)
    start = time.monotonic()
    try:
        while True:
            if CANCEL_EVENT.is_set():
                stop_process_tree(proc)
                raise CollectionCancelled()
            remaining = None if timeout is None else timeout - (time.monotonic() - start)
            if remaining is not None and remaining <= 0:
                stop_process_tree(proc)
                raise subprocess.TimeoutExpired(cmd, timeout)
            try:
                stdout, stderr = proc.communicate(timeout=min(0.2, remaining) if remaining else 0.2)
                break
            except subprocess.TimeoutExpired:
                continue
        check_cancel()
        result = subprocess.CompletedProcess(cmd, proc.returncode, stdout, stderr)
        if check and result.returncode:
            raise subprocess.CalledProcessError(result.returncode, cmd, stdout, stderr)
        return result
    finally:
        if proc.poll() is None:
            stop_process_tree(proc)

def run_command(
    cmd: List[str],
    output_path: Path,
    timeout: int = 120,
    shell: bool = False,
    encoding: str = "utf-8",
) -> Tuple[bool, str]:
    try:
        result = cancellable_run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout,
            shell=shell,
            encoding=encoding,
            errors="replace",
            creationflags=SUBPROCESS_CREATIONFLAGS,
        )
        content = result.stdout if result.stdout else result.stderr
        output_path.write_text(content or "", encoding="utf-8", errors="replace")

        if result.returncode != 0:
            return False, f"returncode={result.returncode}"

        if not content.strip():
            return False, "empty output"

        return True, "OK"
    except subprocess.TimeoutExpired:
        output_path.write_text("[TIMEOUT]", encoding="utf-8")
        return False, "timeout"
    except Exception as exc:
        output_path.write_text(f"[EXCEPTION] {exc}", encoding="utf-8")
        return False, str(exc)


def run_powershell(script: str, timeout: int = 180) -> Tuple[bool, str]:
    try:
        result = cancellable_run(
            [
                "powershell",
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                script,
            ],
            capture_output=True,
            text=True,
            timeout=timeout,
            encoding="utf-8",
            errors="replace",
            creationflags=SUBPROCESS_CREATIONFLAGS,
        )
        content = result.stdout if result.stdout else result.stderr

        if result.returncode != 0:
            return False, content or f"returncode={result.returncode}"

        if not (content or "").strip():
            return False, "empty output"

        return True, content
    except subprocess.TimeoutExpired:
        return False, "timeout"
    except Exception as exc:
        return False, str(exc)


def run_external_creates_file(
    cmd: List[str],
    output_path: Path,
    timeout: int = 240,
) -> Tuple[bool, str]:
    """Run a tool that writes directly to output_path, such as msinfo32, dxdiag, powercfg."""
    try:
        cancellable_run(
            cmd,
            timeout=timeout,
            check=True,
            creationflags=SUBPROCESS_CREATIONFLAGS,
        )
        if output_path.exists() and output_path.stat().st_size > 0:
            return True, "OK"
        output_path.write_text("[EMPTY OUTPUT]", encoding="utf-8", errors="replace")
        return False, "empty output"
    except subprocess.TimeoutExpired:
        output_path.write_text("[TIMEOUT]", encoding="utf-8")
        return False, "timeout"
    except Exception as exc:
        output_path.write_text(f"[EXCEPTION] {exc}", encoding="utf-8", errors="replace")
        return False, str(exc)


def collect_os_version(out_dir: Path) -> Tuple[bool, str]:
    return run_command(["cmd", "/c", "ver"], out_dir / OUTPUT_FILES["OS Version"])


def collect_systeminfo(out_dir: Path) -> Tuple[bool, str]:
    return run_command(["systeminfo"], out_dir / OUTPUT_FILES["SystemInfo"], timeout=180)


def collect_windows_version_reg(out_dir: Path) -> Tuple[bool, str]:
    return run_command(
        ["reg", "query", r"HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion"],
        out_dir / OUTPUT_FILES["Windows Version Reg"],
    )


def collect_bcdinfo(out_dir: Path) -> Tuple[bool, str]:
    return run_command(["bcdedit", "/enum", "all"], out_dir / OUTPUT_FILES["BCD Info"])


def collect_dism_driverinfo(out_dir: Path) -> Tuple[bool, str]:
    return run_command(
        ["dism", "/online", "/get-drivers", "/format:table"],
        out_dir / OUTPUT_FILES["DISM Driver Info"],
        timeout=180,
    )


def collect_pnp_devices(out_dir: Path) -> Tuple[bool, str]:
    return run_command(
        ["pnputil", "/enum-devices", "/drivers", "/ids"],
        out_dir / OUTPUT_FILES["PnP Devices Info"],
        timeout=180,
    )


def collect_device_csv(path: Path, script: str, columns: tuple, timeout=180, allow_empty=False) -> Tuple[bool, str]:
    """Keep stdout data separate from diagnostics, including partial queries."""
    preamble = "$ErrorActionPreference='Stop'\n[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)\n"
    try:
        result = cancellable_run(
            ["powershell", "-NoProfile", "-Command", preamble + script],
            capture_output=True, text=True, timeout=timeout, encoding="utf-8",
            errors="replace", creationflags=SUBPROCESS_CREATIONFLAGS)
    except subprocess.TimeoutExpired:
        return False, "timeout"
    except Exception as exc:
        return False, f"{type(exc).__name__}: {exc}"
    stdout = (result.stdout or "").lstrip("\ufeff")
    err = (result.stderr or "").strip()
    failure = bool(result.returncode or err)
    reason = f"PowerShell exit code {result.returncode}" + (f"; {err[:1500]}" if err else "")
    rows = []
    if stdout.strip():
        try:
            reader = csv.reader(io.StringIO(stdout, newline=""), strict=True)
            header = next(reader, [])
            if tuple(header) != columns:
                return False, reason + "; unexpected CSV header"
            for row in reader:
                if not row:
                    continue
                if len(row) != len(columns):
                    raise csv.Error("wrong column count")
                rows.append(row)
        except csv.Error as exc:
            failure = True
            reason += f"; invalid CSV: {exc}"
    if not rows:
        if failure:
            return False, reason
        if not allow_empty:
            return False, "empty output"
    with path.open("w", encoding="utf-8-sig", newline="") as fh:
        writer = csv.writer(fh, quoting=csv.QUOTE_ALL)
        writer.writerow(columns)
        writer.writerows(rows)
    if failure:
        return False, f"PARTIAL: {len(rows)} rows saved; {reason}"
    return True, f"{len(rows)} rows"


PNP_COLUMNS = ("Class", "FriendlyName", "InstanceId", "Status", "Problem", "ConfigManagerErrorCode")


def collect_pnp_devices_csv(out_dir: Path) -> Tuple[bool, str]:
    path = out_dir / OUTPUT_FILES["PnP Devices CSV"]
    ps_script = r"""
Get-PnpDevice |
    Sort-Object Class,FriendlyName |
    Select-Object Class,FriendlyName,InstanceId,Status,Problem,ConfigManagerErrorCode |
    ConvertTo-Csv -NoTypeInformation
"""
    return collect_device_csv(path, ps_script, PNP_COLUMNS)


def collect_pnp_problem_devices(out_dir: Path) -> Tuple[bool, str]:
    return run_command(
        ["pnputil", "/enum-devices", "/problem"],
        out_dir / OUTPUT_FILES["PnP Problem Devices"],
        timeout=120,
    )


def collect_pnp_problem_devices_csv(out_dir: Path) -> Tuple[bool, str]:
    path = out_dir / OUTPUT_FILES["PnP Problem Devices CSV"]
    ps_script = r"""
Get-PnpDevice |
    Where-Object { $_.Status -ne 'OK' } |
    Sort-Object Class,FriendlyName |
    Select-Object Class,FriendlyName,InstanceId,Status,Problem,ConfigManagerErrorCode |
    ConvertTo-Csv -NoTypeInformation
"""
    return collect_device_csv(path, ps_script, PNP_COLUMNS, allow_empty=True)


def collect_driver_query(out_dir: Path) -> Tuple[bool, str]:
    return run_command(["driverquery", "/v"], out_dir / OUTPUT_FILES["Driver Query"], timeout=180)


def collect_driver_query_csv(out_dir: Path) -> Tuple[bool, str]:
    return run_command(
        ["driverquery", "/v", "/fo", "csv"],
        out_dir / OUTPUT_FILES["Driver Query CSV"],
        timeout=180,
    )


def collect_windows_driver_csv(out_dir: Path) -> Tuple[bool, str]:
    path = out_dir / OUTPUT_FILES["Windows Driver CSV"]
    ps_script = r"""
Get-WindowsDriver -Online -All |
    Sort-Object ProviderName,ClassName,Driver |
    Select-Object Driver,OriginalFileName,Inbox,ClassName,ProviderName,Date,Version,BootCritical |
    ConvertTo-Csv -NoTypeInformation
"""
    return collect_device_csv(path, ps_script, ("Driver", "OriginalFileName", "Inbox", "ClassName", "ProviderName", "Date", "Version", "BootCritical"), timeout=240)


def collect_oem_inf_files(out_dir: Path) -> Tuple[bool, str]:
    """Collect published OEM INF files for Precog Driver Status deep inspection.

    Debug mode only. Files are copied from %WINDIR%\\INF\\oem*.inf into:
        OEM_INF\\oem0.inf
        OEM_INF\\oem1.inf
        ...

    Only the published INF text files are collected; PNF files and other
    DriverStore payloads are intentionally excluded.
    """
    windows_dir = Path(os.environ.get("WINDIR", r"C:\Windows"))
    source_dir = windows_dir / "INF"
    target_dir = out_dir / "OEM_INF"

    try:
        if not source_dir.exists():
            return False, f"source not found: {source_dir}"

        inf_files = sorted(
            source_dir.glob("oem*.inf"),
            key=lambda p: (
                int(p.stem[3:]) if p.stem[3:].isdigit() else 10**9,
                p.name.lower(),
            ),
        )

        if not inf_files:
            return False, "no OEM INF files found"

        target_dir.mkdir(parents=True, exist_ok=True)

        copied = 0
        failed = []

        for source in inf_files:
            try:
                shutil.copy2(source, target_dir / source.name)
                copied += 1
            except Exception as exc:
                failed.append(f"{source.name}: {exc}")

        if copied == 0:
            return False, "failed to copy OEM INF files"

        if failed:
            return True, f"Copied {copied}/{len(inf_files)} OEM INF files; {len(failed)} failed"

        return True, f"Copied {copied} OEM INF files"

    except Exception as exc:
        return False, str(exc)


def collect_msinfo32(out_dir: Path) -> Tuple[bool, str]:
    path = out_dir / OUTPUT_FILES["MSInfo32 Report"]
    return run_external_creates_file(["msinfo32.exe", "/report", str(path)], path, timeout=240)


def collect_dxdiag(out_dir: Path) -> Tuple[bool, str]:
    path = out_dir / OUTPUT_FILES["DXDiag Report"]
    return run_external_creates_file(["dxdiag.exe", "/t", str(path)], path, timeout=240)


def collect_catalog_map(out_dir: Path) -> Tuple[bool, str]:
    """
    Align with old PS1:
    Get-WindowsDriver -Online |
    Select Driver, OriginalFileName, CatalogFile, ClassName, ProviderName, Date, Version |
    Export-Csv
    """
    path = out_dir / OUTPUT_FILES["Catalog Map"]

    ps_script = r"""
$drivers = Get-WindowsDriver -Online |
    Select-Object Driver, OriginalFileName, CatalogFile, ClassName, ProviderName, Date, Version

if (-not $drivers) {
    throw 'Get-WindowsDriver returned no data.'
}

$drivers | ConvertTo-Csv -NoTypeInformation
"""
    return collect_device_csv(path, ps_script, ("Driver", "OriginalFileName", "CatalogFile", "ClassName", "ProviderName", "Date", "Version"))


def collect_system_summary(out_dir: Path) -> Tuple[bool, str]:
    path = out_dir / OUTPUT_FILES["System Summary JSON"]

    ps_script = r"""
$computer = Get-CimInstance -ClassName Win32_ComputerSystem
$bios = Get-CimInstance -ClassName Win32_BIOS
$os = Get-CimInstance -ClassName Win32_OperatingSystem
$baseboard = Get-CimInstance -ClassName Win32_BaseBoard

$secureBoot = 'Unknown'
try {
    $sb = Confirm-SecureBootUEFI
    $secureBoot = if ($sb) { 'On' } else { 'Off' }
}
catch {
    $secureBoot = 'Unsupported/Unknown'
}

$obj = [ordered]@{
    ComputerName = $env:COMPUTERNAME
    Manufacturer = $computer.Manufacturer
    Model = $computer.Model
    SystemSKU = $computer.SystemSKUNumber
    BaseBoardProduct = $baseboard.Product
    BaseBoardVersion = $baseboard.Version
    BIOSVersion = (($bios.SMBIOSBIOSVersion, $bios.Version -ne $null) | ForEach-Object { $_ }) -join ' | '
    BIOSReleaseDate = $bios.ReleaseDate
    OSName = $os.Caption
    OSVersion = $os.Version
    OSBuild = $os.BuildNumber
    TotalPhysicalMemoryGB = [math]::Round(($computer.TotalPhysicalMemory / 1GB), 2)
    SecureBoot = $secureBoot
    Timestamp = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
}

$obj | ConvertTo-Json -Depth 4
"""
    ok, content = run_powershell(ps_script, timeout=180)

    try:
        if ok:
            json.loads(content)
            path.write_text(content, encoding="utf-8", errors="replace")
            return True, "OK"
        path.write_text(content or "", encoding="utf-8", errors="replace")
        return False, content
    except Exception as exc:
        path.write_text(f"[EXCEPTION] {exc}\n{content}", encoding="utf-8", errors="replace")
        return False, str(exc)


def collect_hardware_inventory(out_dir: Path) -> Tuple[bool, str]:
    """Create _HardwareInventory.json for Precog.

    T06 policy:
    - Display / Panel: use WmiMonitorID and render as vendor + panel model.
      If WmiMonitorID has no UserFriendlyName, fall back to EDID/PnP ID-like code
      such as SHP1589, AUOBB9D, BOE0A3C.
    - Network: use Get-NetAdapter, prefer InterfaceDescription as DisplayName,
      and filter Bluetooth PAN / Virtual / VPN / Wi-Fi Direct / WAN Miniport noise.
    """
    path = out_dir / OUTPUT_FILES["Hardware Inventory JSON"]

    ps_script = r"""
function ConvertTo-SafeArray($value) {
    if ($null -eq $value) { return @() }
    return @($value)
}

function Decode-UInt16Ascii($arr) {
    if ($null -eq $arr) { return '' }
    $chars = @($arr) | Where-Object { $_ -ne 0 } | ForEach-Object { [char][int]$_ }
    return (($chars -join '')).Trim()
}

function Normalize-PanelVendor($vendor) {
    if ([string]::IsNullOrWhiteSpace($vendor)) { return 'Unknown' }

    $v = $vendor.Trim().ToUpperInvariant()

    $map = @{
        'AUO' = 'AUO'
        'BOE' = 'BOE'
        'LGD' = 'LG'
        'LPL' = 'LG'
        'CMN' = 'CMN'
        'CSO' = 'CSO'
        'SDC' = 'SDC'
        'SEC' = 'SEC'
        'SHP' = 'Sharp'
        'IVO' = 'IVO'
        'INX' = 'INX'
        'HKC' = 'HKC'
        'MS_' = 'Microsoft'
    }

    if ($map.ContainsKey($v)) { return $map[$v] }
    return $v
}

function Get-PanelCodeFromInstanceName($instanceName) {
    if ([string]::IsNullOrWhiteSpace($instanceName)) { return '' }

    # Example:
    # DISPLAY\SHP1589\5&...
    # DISPLAY\AUOBB9D\...
    if ($instanceName -match 'DISPLAY\\([^\\]+)\\') {
        return $matches[1]
    }

    return ''
}

function Select-PnpDeviceFields($devices) {
    ConvertTo-SafeArray $devices |
        Where-Object { $_ -ne $null } |
        Sort-Object Class,FriendlyName,InstanceId |
        Select-Object Class,FriendlyName,InstanceId,Status,Problem,ConfigManagerErrorCode
}

function Get-PnpGroup($namePattern, $classPattern, $idPattern, [switch]$OnlyPresent) {
    $all = Get-PnpDevice -ErrorAction SilentlyContinue

    $devices = $all | Where-Object {
        (($namePattern -and $_.FriendlyName -and $_.FriendlyName -match $namePattern) -or
         ($classPattern -and $_.Class -and $_.Class -match $classPattern) -or
         ($idPattern -and $_.InstanceId -and $_.InstanceId -match $idPattern))
    }

    if ($OnlyPresent) {
        $devices = $devices | Where-Object { $_.Status -eq 'OK' }
    }

    Select-PnpDeviceFields $devices
}

function Get-PanelInventory {
    $monitors = @()

    try {
        $wmiMonitors = Get-CimInstance -Namespace root\wmi -ClassName WmiMonitorID -ErrorAction Stop |
            Where-Object { $_.Active -eq $true -or $null -eq $_.Active }

        foreach ($m in $wmiMonitors) {
            $rawVendor = Decode-UInt16Ascii $m.ManufacturerName
            $vendor = Normalize-PanelVendor $rawVendor
            $model = Decode-UInt16Ascii $m.UserFriendlyName
            $serial = Decode-UInt16Ascii $m.SerialNumberID
            $productCode = Decode-UInt16Ascii $m.ProductCodeID
            $panelCode = Get-PanelCodeFromInstanceName $m.InstanceName

            $displayName = ''
            if (-not [string]::IsNullOrWhiteSpace($model)) {
                if ($model -match "^\Q$vendor\E\s+") {
                    $displayName = $model
                }
                else {
                    $displayName = (($vendor, $model) | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }) -join ' '
                }
            }
            elseif (-not [string]::IsNullOrWhiteSpace($panelCode)) {
                # This gives useful output like Sharp SHP1589 / AUO AUOBB9D instead of "Monitor".
                $displayName = (($vendor, $panelCode) | Where-Object { -not [string]::IsNullOrWhiteSpace($_) -and $_ -ne 'Unknown' }) -join ' '
                if ([string]::IsNullOrWhiteSpace($displayName)) { $displayName = $panelCode }
            }
            elseif (-not [string]::IsNullOrWhiteSpace($productCode)) {
                $displayName = (($vendor, $productCode) | Where-Object { -not [string]::IsNullOrWhiteSpace($_) -and $_ -ne 'Unknown' }) -join ' '
                if ([string]::IsNullOrWhiteSpace($displayName)) { $displayName = $productCode }
            }
            else {
                $displayName = $vendor
            }

            $monitors += [PSCustomObject]@{
                DisplayName = $displayName
                Manufacturer = $vendor
                RawManufacturer = $rawVendor
                Model = $model
                ProductCode = $productCode
                PanelCode = $panelCode
                SerialNumber = $serial
                InstanceName = $m.InstanceName
                Active = $m.Active
                Source = 'WmiMonitorID'
            }
        }
    }
    catch {
        # WmiMonitorID may fail on some environments. Fall back to present DISPLAY PnP entries only.
        $pnpMonitors = Get-PnpDevice -ErrorAction SilentlyContinue |
            Where-Object { $_.Class -eq 'Monitor' -and $_.Status -eq 'OK' -and $_.InstanceId -like 'DISPLAY*' }

        foreach ($p in $pnpMonitors) {
            $panelCode = Get-PanelCodeFromInstanceName $p.InstanceId
            $vendor3 = if ($panelCode.Length -ge 3) { $panelCode.Substring(0,3) } else { '' }
            $vendor = Normalize-PanelVendor $vendor3
            $displayName = (($vendor, $panelCode) | Where-Object { -not [string]::IsNullOrWhiteSpace($_) -and $_ -ne 'Unknown' }) -join ' '
            if ([string]::IsNullOrWhiteSpace($displayName)) { $displayName = if ($p.FriendlyName) { $p.FriendlyName } else { $p.InstanceId } }

            $monitors += [PSCustomObject]@{
                DisplayName = $displayName
                Manufacturer = $vendor
                RawManufacturer = $vendor3
                Model = ''
                ProductCode = ''
                PanelCode = $panelCode
                SerialNumber = ''
                InstanceName = $p.InstanceId
                Active = $true
                Source = 'PnPDeviceFallback'
            }
        }
    }

    return ConvertTo-SafeArray $monitors
}

function Get-NetworkInventory {
    $adapters = @()

    try {
        $netAdapters = Get-NetAdapter -ErrorAction Stop |
            Where-Object {
                $_.InterfaceDescription -and
                $_.InterfaceDescription -notmatch 'WAN Miniport|Bluetooth|Personal Area Network|Wi-Fi Direct|Hyper-V|Virtual|VPN|TAP|TUN|Loopback|Microsoft Kernel Debug|QoS Packet Scheduler|Npcap|Packet Capture'
            }

        foreach ($a in $netAdapters) {
            $desc = [string]$a.InterfaceDescription
            $name = [string]$a.Name
            $type = 'Other'

            if ($desc -match 'Wireless|Wi-Fi|WLAN|802\.11|BE200|AX2|Realtek.*Wireless|MediaTek.*Wi|Qualcomm.*Wireless|RZ[0-9]|Killer.*Wi') {
                $type = 'WLAN'
            }
            elseif ($desc -match 'Ethernet|GbE|2\.5G|5G|10G|I219|I225|I226|Realtek PCIe|Intel.*Ethernet|LAN|Gaming.*Controller') {
                $type = 'LAN'
            }
            elseif ($desc -match 'Hyper-V|Virtual|VPN|TAP|TUN|Loopback|Wi-Fi Direct|Bluetooth') {
                $type = 'Virtual'
            }

            if ($type -ne 'Virtual' -and $type -ne 'Other') {
                $adapters += [PSCustomObject]@{
                    DisplayName = $desc
                    Name = $name
                    InterfaceDescription = $desc
                    Type = $type
                    Status = [string]$a.Status
                    MacAddress = $a.MacAddress
                    LinkSpeed = $a.LinkSpeed
                    InterfaceGuid = $a.InterfaceGuid
                    ifIndex = $a.ifIndex
                    Source = 'Get-NetAdapter'
                }
            }
        }
    }
    catch {
        $fallback = Get-PnpGroup 'Ethernet|LAN|GbE|I219|I225|I226|Realtek PCIe|Intel.*Ethernet|Wi-Fi|Wireless|WLAN|802\.11|Intel.*Wireless|Realtek.*Wireless|MediaTek.*Wi' 'Net' 'PCI\\VEN|USB' -OnlyPresent
        foreach ($f in $fallback) {
            $type = 'Other'
            $name = if ($f.FriendlyName) { $f.FriendlyName } else { $f.InstanceId }

            if ($name -match 'Wi-Fi|Wireless|WLAN|802\.11') { $type = 'WLAN' }
            elseif ($name -match 'Ethernet|LAN|GbE|I219|I225|I226') { $type = 'LAN' }

            if ($type -ne 'Other' -and $name -notmatch 'Bluetooth|Virtual|Wi-Fi Direct|WAN Miniport') {
                $adapters += [PSCustomObject]@{
                    DisplayName = $name
                    Name = $name
                    InterfaceDescription = $name
                    Type = $type
                    Status = $f.Status
                    MacAddress = ''
                    LinkSpeed = ''
                    InterfaceGuid = ''
                    ifIndex = ''
                    Source = 'PnPDeviceFallback'
                }
            }
        }
    }

    return ConvertTo-SafeArray $adapters
}

function Get-AudioInventory {
    # Focus on real audio controller/function devices. Avoid AudioEndpoint Speaker/Microphone noise.
    $devices = Get-PnpDevice -ErrorAction SilentlyContinue |
        Where-Object {
            $_.Status -eq 'OK' -and
            (
                ($_.Class -match 'MEDIA|Sound') -or
                ($_.InstanceId -match 'HDAUDIO|INTELAUDIO|ACP|VEN_10EC|VEN_1002|VEN_10DE') -or
                ($_.FriendlyName -match 'Realtek.*Audio|Intel.*Smart Sound|AMD.*Audio|NVIDIA.*Audio|High Definition Audio')
            ) -and
            ($_.Class -notmatch 'AudioEndpoint') -and
            ($_.FriendlyName -notmatch 'Speakers|Speaker|Microphone|Headphones|Headset|Line In|HDMI Output')
        }

    return Select-PnpDeviceFields $devices
}

function Get-BluetoothInventory {
    $devices = Get-PnpDevice -ErrorAction SilentlyContinue |
        Where-Object {
            $_.Status -eq 'OK' -and
            (
                ($_.Class -eq 'Bluetooth') -or
                ($_.FriendlyName -match 'Intel.*Bluetooth|Realtek.*Bluetooth|MediaTek.*Bluetooth|Qualcomm.*Bluetooth|Bluetooth Adapter')
            ) -and
            ($_.FriendlyName -notmatch 'Enumerator|Protocol|Service|RFCOMM|LE Generic Attribute|Personal Area Network')
        }

    return Select-PnpDeviceFields $devices
}

function Get-UsbInventory {
    # Keep USB controller / Type-C / UCSI relevant devices, not every USB child device.
    $devices = Get-PnpDevice -ErrorAction SilentlyContinue |
        Where-Object {
            $_.Status -eq 'OK' -and
            (
                ($_.FriendlyName -match 'USB.*Host Controller|USB.*Root Hub|xHCI|UCSI|UCM|Type-C|Billboard') -or
                ($_.InstanceId -match 'USBC000|UCM|USB\\ROOT|USB\\VID_.*&PID_.*BILLBOARD')
            )
        }

    return Select-PnpDeviceFields $devices
}

$computer = Get-CimInstance -ClassName Win32_ComputerSystem -ErrorAction SilentlyContinue
$bios = Get-CimInstance -ClassName Win32_BIOS -ErrorAction SilentlyContinue
$baseboard = Get-CimInstance -ClassName Win32_BaseBoard -ErrorAction SilentlyContinue
$os = Get-CimInstance -ClassName Win32_OperatingSystem -ErrorAction SilentlyContinue

$cpu = Get-CimInstance -ClassName Win32_Processor -ErrorAction SilentlyContinue |
    Select-Object Name,Manufacturer,NumberOfCores,NumberOfLogicalProcessors,MaxClockSpeed,SocketDesignation,ProcessorId

$memoryModules = Get-CimInstance -ClassName Win32_PhysicalMemory -ErrorAction SilentlyContinue |
    Select-Object BankLabel,DeviceLocator,Manufacturer,PartNumber,SerialNumber,Capacity,Speed,ConfiguredClockSpeed,MemoryType,SMBIOSMemoryType

$physicalDisks = Get-CimInstance -ClassName Win32_DiskDrive -ErrorAction SilentlyContinue |
    Select-Object Model,Manufacturer,SerialNumber,InterfaceType,MediaType,Size,FirmwareRevision,PNPDeviceID

$logicalDisks = Get-CimInstance -ClassName Win32_LogicalDisk -ErrorAction SilentlyContinue |
    Select-Object DeviceID,VolumeName,FileSystem,Size,FreeSpace,DriveType

$graphics = Get-CimInstance -ClassName Win32_VideoController -ErrorAction SilentlyContinue |
    Select-Object Name,AdapterCompatibility,PNPDeviceID,DriverVersion,VideoProcessor,AdapterRAM,CurrentHorizontalResolution,CurrentVerticalResolution

$batteryCim = Get-CimInstance -ClassName Win32_Battery -ErrorAction SilentlyContinue |
    Select-Object Name,DeviceID,Status,BatteryStatus,EstimatedChargeRemaining,DesignVoltage

$tpmCim = Get-CimInstance -Namespace root\CIMV2\Security\MicrosoftTpm -ClassName Win32_Tpm -ErrorAction SilentlyContinue |
    Select-Object SpecVersion,ManufacturerId,ManufacturerIdTxt,ManufacturerVersion,IsEnabled_InitialValue,IsActivated_InitialValue,IsOwned_InitialValue

$secureBoot = 'Unknown'
try {
    $sb = Confirm-SecureBootUEFI
    $secureBoot = if ($sb) { 'On' } else { 'Off' }
} catch {
    $secureBoot = 'Unsupported/Unknown'
}

$displayPanels = Get-PanelInventory
$networkAdapters = Get-NetworkInventory

$obj = [ordered]@{
    SchemaVersion = 'Precog.HardwareInventory.T06'
    Timestamp = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
    System = [ordered]@{
        ComputerName = $env:COMPUTERNAME
        Manufacturer = $computer.Manufacturer
        Model = $computer.Model
        SystemSKU = $computer.SystemSKUNumber
        SystemFamily = $computer.SystemFamily
        BaseBoardProduct = $baseboard.Product
        BaseBoardVersion = $baseboard.Version
        BIOSVersion = (($bios.SMBIOSBIOSVersion, $bios.Version -ne $null) | ForEach-Object { $_ }) -join ' | '
        BIOSReleaseDate = $bios.ReleaseDate
        OSName = $os.Caption
        OSVersion = $os.Version
        OSBuild = $os.BuildNumber
        SecureBoot = $secureBoot
    }
    CPU = ConvertTo-SafeArray $cpu
    Memory = [ordered]@{
        TotalPhysicalMemoryBytes = $computer.TotalPhysicalMemory
        Modules = ConvertTo-SafeArray $memoryModules
    }
    Storage = [ordered]@{
        PhysicalDisks = ConvertTo-SafeArray $physicalDisks
        LogicalDisks = ConvertTo-SafeArray $logicalDisks
    }
    Graphics = ConvertTo-SafeArray $graphics
    Display = [ordered]@{
        Monitors = ConvertTo-SafeArray $displayPanels
        Panel = ConvertTo-SafeArray $displayPanels
    }
    Network = [ordered]@{
        Adapters = ConvertTo-SafeArray $networkAdapters
        WLAN = ConvertTo-SafeArray ($networkAdapters | Where-Object { $_.Type -eq 'WLAN' })
        LAN = ConvertTo-SafeArray ($networkAdapters | Where-Object { $_.Type -eq 'LAN' })
        Bluetooth = ConvertTo-SafeArray (Get-BluetoothInventory)
    }
    Audio = ConvertTo-SafeArray (Get-AudioInventory)
    Camera = ConvertTo-SafeArray (Get-PnpGroup 'Camera|Webcam|IR Camera|RGB Camera' 'Camera|Image' 'USB|ACPI' -OnlyPresent)
    Battery = ConvertTo-SafeArray $batteryCim
    TPM = ConvertTo-SafeArray $tpmCim
    USB = ConvertTo-SafeArray (Get-UsbInventory)
    Security = [ordered]@{
        SecureBoot = $secureBoot
        TPM = ConvertTo-SafeArray $tpmCim
    }
}

$obj | ConvertTo-Json -Depth 10
"""
    ok, content = run_powershell(ps_script, timeout=240)

    try:
        if ok:
            json.loads(content)
            path.write_text(content, encoding="utf-8", errors="replace")
            return True, "OK"
        path.write_text(content or "", encoding="utf-8", errors="replace")
        return False, content
    except Exception as exc:
        path.write_text(f"[EXCEPTION] {exc}\n{content}", encoding="utf-8", errors="replace")
        return False, str(exc)

def collect_setupapi_dev_log(out_dir: Path) -> Tuple[bool, str]:
    return copy_file(Path(r"C:\Windows\INF\setupapi.dev.log"), out_dir / OUTPUT_FILES["SetupAPI Device Log"])


def copy_file(src: Path, dst: Path) -> Tuple[bool, str]:
    try:
        if not src.exists():
            dst.write_text("[NOT FOUND]", encoding="utf-8")
            return False, "source not found"
        shutil.copy2(src, dst)
        if not dst.exists() or dst.stat().st_size == 0:
            return False, "empty output"
        return True, "OK"
    except Exception as exc:
        dst.write_text(f"[EXCEPTION] {exc}", encoding="utf-8")
        return False, str(exc)


def collect_powercfg_a(out_dir: Path) -> Tuple[bool, str]:
    return run_command(["powercfg", "/a"], out_dir / OUTPUT_FILES["PowerCfg Available Sleep States"], timeout=120)


def collect_powercfg_requests(out_dir: Path) -> Tuple[bool, str]:
    return run_command(["powercfg", "/requests"], out_dir / OUTPUT_FILES["PowerCfg Requests"], timeout=120)


def collect_powercfg_lastwake(out_dir: Path) -> Tuple[bool, str]:
    return run_command(["powercfg", "/lastwake"], out_dir / OUTPUT_FILES["PowerCfg LastWake"], timeout=120)


def collect_powercfg_wake_armed(out_dir: Path) -> Tuple[bool, str]:
    return run_command(["powercfg", "/devicequery", "wake_armed"], out_dir / OUTPUT_FILES["PowerCfg Wake Armed"], timeout=120)


def collect_sleepstudy(out_dir: Path) -> Tuple[bool, str]:
    path = out_dir / OUTPUT_FILES["SleepStudy Report"]
    return run_external_creates_file(
        ["powercfg", "/sleepstudy", "/output", str(path), "/duration", "3"],
        path,
        timeout=240,
    )


def collect_energy_report(out_dir: Path) -> Tuple[bool, str]:
    path = out_dir / OUTPUT_FILES["Energy Report"]
    return run_external_creates_file(
        ["powercfg", "/energy", "/output", str(path), "/duration", "60"],
        path,
        timeout=120,
    )


def collect_installed_apps(out_dir: Path) -> Tuple[bool, str]:
    """Collect both classic Win32 uninstall entries and Appx packages."""
    errors: List[str] = []

    win32_path = out_dir / OUTPUT_FILES["Installed Apps Win32 CSV"]
    win32_script = r"""
$paths = @(
    'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
)

$apps = foreach ($path in $paths) {
    Get-ItemProperty $path -ErrorAction SilentlyContinue |
        Where-Object { $_.DisplayName } |
        Select-Object @{Name='Source';Expression={$path}},DisplayName,DisplayVersion,Publisher,InstallDate,InstallLocation,UninstallString,QuietUninstallString,SystemComponent,ReleaseType,WindowsInstaller,PSChildName
}

if (-not $apps) {
    '"Source","DisplayName","DisplayVersion","Publisher","InstallDate","InstallLocation","UninstallString","QuietUninstallString","SystemComponent","ReleaseType","WindowsInstaller","PSChildName"'
}
else {
    $apps | Sort-Object DisplayName,DisplayVersion,Publisher | ConvertTo-Csv -NoTypeInformation
}
"""
    ok, content = run_powershell(win32_script, timeout=180)
    win32_path.write_text(content or "", encoding="utf-8-sig", errors="replace")
    if not ok:
        errors.append(f"Win32 apps: {content}")

    appx_path = out_dir / OUTPUT_FILES["Installed Apps Appx CSV"]
    appx_script = r"""
Get-AppxPackage -AllUsers |
    Sort-Object Name,PackageFullName |
    Select-Object Name,PackageFullName,PackageFamilyName,Publisher,Version,Architecture,ResourceId,InstallLocation,SignatureKind,Status,IsFramework,NonRemovable |
    ConvertTo-Csv -NoTypeInformation
"""
    ok, content = run_powershell(appx_script, timeout=240)
    appx_path.write_text(content or "", encoding="utf-8-sig", errors="replace")
    if not ok:
        errors.append(f"Appx apps: {content}")

    provisioned_path = out_dir / OUTPUT_FILES["Provisioned Apps CSV"]
    provisioned_script = r"""
Get-AppxProvisionedPackage -Online |
    Sort-Object DisplayName,PackageName |
    Select-Object DisplayName,PackageName,Version,Architecture,ResourceId,InstallLocation,Regions |
    ConvertTo-Csv -NoTypeInformation
"""
    ok, content = run_powershell(provisioned_script, timeout=240)
    provisioned_path.write_text(content or "", encoding="utf-8-sig", errors="replace")
    if not ok:
        errors.append(f"Provisioned apps: {content}")

    return (len(errors) == 0), "OK" if not errors else " | ".join(errors)


def collect_default_apps(out_dir: Path) -> Tuple[bool, str]:
    """Export default app associations. DISM writes XML directly; TXT is a readable fallback."""
    xml_path = out_dir / OUTPUT_FILES["Default Apps XML"]
    txt_path = out_dir / OUTPUT_FILES["Default Apps TXT"]

    ok, detail = run_external_creates_file(
        ["dism", "/online", f"/Export-DefaultAppAssociations:{xml_path}"],
        xml_path,
        timeout=180,
    )

    if xml_path.exists() and xml_path.stat().st_size > 0:
        try:
            txt_path.write_text(xml_path.read_text(encoding="utf-8", errors="replace"), encoding="utf-8", errors="replace")
        except Exception as exc:
            txt_path.write_text(f"[EXCEPTION] {exc}", encoding="utf-8", errors="replace")
        return True, "OK"

    txt_path.write_text(detail or "[NO DEFAULT APP ASSOCIATIONS EXPORTED]", encoding="utf-8", errors="replace")
    return ok, detail


def collect_scheduled_tasks(out_dir: Path) -> Tuple[bool, str]:
    errors: List[str] = []

    csv_path = out_dir / OUTPUT_FILES["Scheduled Tasks CSV"]
    ps_script = r"""
Get-ScheduledTask |
    ForEach-Object {
        $task = $_
        $info = $null
        try { $info = $task | Get-ScheduledTaskInfo -ErrorAction Stop } catch {}

        $actionsText = ''
        try {
            $actionsText = @($task.Actions) |
                Where-Object { $_ -ne $null } |
                ForEach-Object {
                    $execute = if ($_.PSObject.Properties.Name -contains 'Execute') { $_.Execute } else { '' }
                    $arguments = if ($_.PSObject.Properties.Name -contains 'Arguments') { $_.Arguments } else { '' }
                    (($execute, $arguments) | Where-Object { -not [string]::IsNullOrWhiteSpace([string]$_) }) -join ' '
                } |
                Where-Object { -not [string]::IsNullOrWhiteSpace([string]$_) }
            $actionsText = @($actionsText) -join ' | '
        } catch { $actionsText = '' }

        $triggersText = ''
        try {
            $triggersText = @($task.Triggers) |
                Where-Object { $_ -ne $null } |
                ForEach-Object { $_.ToString() }
            $triggersText = @($triggersText) -join ' | '
        } catch { $triggersText = '' }

        [PSCustomObject]@{
            TaskPath = $task.TaskPath
            TaskName = $task.TaskName
            State = $task.State
            Author = $task.Author
            Description = $task.Description
            LastRunTime = if ($info) { $info.LastRunTime } else { $null }
            LastTaskResult = if ($info) { $info.LastTaskResult } else { $null }
            NextRunTime = if ($info) { $info.NextRunTime } else { $null }
            NumberOfMissedRuns = if ($info) { $info.NumberOfMissedRuns } else { $null }
            Actions = $actionsText
            Triggers = $triggersText
        }
    } |
    Sort-Object TaskPath,TaskName |
    ConvertTo-Csv -NoTypeInformation
"""
    ok, content = run_powershell(ps_script, timeout=240)
    csv_path.write_text(content or "", encoding="utf-8-sig", errors="replace")
    if not ok:
        errors.append(f"ScheduledTasks CSV: {content}")

    txt_path = out_dir / OUTPUT_FILES["Scheduled Tasks TXT"]
    ok, detail = run_command(["schtasks", "/query", "/fo", "LIST", "/v"], txt_path, timeout=240)
    if not ok:
        errors.append(f"schtasks: {detail}")

    return (len(errors) == 0), "OK" if not errors else " | ".join(errors)


def collect_special_devices(out_dir: Path) -> Tuple[bool, str]:
    scripts = {
        "Display Audio Camera System CSV": r"""
Get-PnpDevice |
    Where-Object { $_.Class -match 'Display|Monitor|Media|Audio|Camera|Image|System' } |
    Sort-Object Class,FriendlyName |
    Select-Object Class,FriendlyName,InstanceId,Status,Problem,ConfigManagerErrorCode |
    ConvertTo-Csv -NoTypeInformation
""",
        "USB TypeC UCSI CSV": r"""
Get-PnpDevice |
    Where-Object { $_.FriendlyName -match 'UCSI|UCM|USB|Type-C|Billboard' -or $_.InstanceId -match 'USBC000|USB|UCM' } |
    Sort-Object Class,FriendlyName |
    Select-Object Class,FriendlyName,InstanceId,Status,Problem,ConfigManagerErrorCode |
    ConvertTo-Csv -NoTypeInformation
""",
        "Vendor Related Devices CSV": r"""
Get-PnpDevice |
    Where-Object { $_.FriendlyName -match 'AMD|NVIDIA|Realtek|MediaTek|Intel|Dolby|Camera|Microphone|Audio|ACP|PSP|SMBus|UCSI|UCM' -or $_.InstanceId -match 'AMDI|NVDA|VEN_1022|VEN_10DE|VEN_10EC|USBC000' } |
    Sort-Object Class,FriendlyName |
    Select-Object Class,FriendlyName,InstanceId,Status,Problem,ConfigManagerErrorCode |
    ConvertTo-Csv -NoTypeInformation
""",
    }

    errors: List[str] = []
    for key, script in scripts.items():
        path = out_dir / OUTPUT_FILES[key]
        ok, content = run_powershell(script, timeout=180)
        path.write_text(content or "", encoding="utf-8-sig", errors="replace")
        if not ok:
            errors.append(f"{key}: {content}")
    return (len(errors) == 0), "OK" if not errors else " | ".join(errors)


def export_event_log(log_name: str, output_path: Path) -> Tuple[bool, str]:
    try:
        result = cancellable_run(
            ["wevtutil", "epl", log_name, str(output_path)],
            capture_output=True,
            text=True,
            timeout=180,
            encoding="utf-8",
            errors="replace",
            creationflags=SUBPROCESS_CREATIONFLAGS,
        )
        if result.returncode != 0:
            output_path.with_suffix(output_path.suffix + ".txt").write_text(
                result.stderr or result.stdout or f"returncode={result.returncode}",
                encoding="utf-8",
                errors="replace",
            )
            return False, f"returncode={result.returncode}"
        if output_path.exists() and output_path.stat().st_size > 0:
            return True, "OK"
        return False, "empty output"
    except subprocess.TimeoutExpired:
        output_path.with_suffix(output_path.suffix + ".txt").write_text("[TIMEOUT]", encoding="utf-8")
        return False, "timeout"
    except Exception as exc:
        output_path.with_suffix(output_path.suffix + ".txt").write_text(f"[EXCEPTION] {exc}", encoding="utf-8")
        return False, str(exc)


def collect_event_logs(out_dir: Path) -> Tuple[bool, str]:
    logs = [
        ("System", "EventLog System"),
        ("Application", "EventLog Application"),
        ("Microsoft-Windows-Kernel-PnP/Configuration", "EventLog Kernel PnP Configuration"),
        ("Microsoft-Windows-DriverFrameworks-UserMode/Operational", "EventLog DriverFrameworks UserMode"),
    ]

    errors: List[str] = []
    for log_name, file_key in logs:
        ok, detail = export_event_log(log_name, out_dir / OUTPUT_FILES[file_key])
        if not ok:
            errors.append(f"{log_name}: {detail}")
    return (len(errors) == 0), "OK" if not errors else " | ".join(errors)



EVENT_LOGS = [
    ("System", "EventLog System"),
    ("Application", "EventLog Application"),
    ("Microsoft-Windows-Kernel-PnP/Configuration", "EventLog Kernel PnP Configuration"),
    ("Microsoft-Windows-DriverFrameworks-UserMode/Operational", "EventLog DriverFrameworks UserMode"),
]
EVENT_WINDOW_DAYS = 3
EVENT_MAX_RECORDS = 5000
EVENT_MAX_JSON_BYTES = 20 * 1024 * 1024


def parse_event_xml(xml_text: str) -> dict:
    """Convert Windows event XML into the existing Precog.EventLog.v1 shape."""
    import xml.etree.ElementTree as ET
    root = ET.fromstring(xml_text)
    ns = {'e': 'http://schemas.microsoft.com/win/2004/08/events/event'}
    system = root.find('e:System', ns)
    if system is None:
        raise ValueError('Event XML has no System element')
    def element(name):
        return system.find('e:' + name, ns)
    def value(name):
        node = element(name)
        return node.text if node is not None else None
    def attrs(name):
        node = element(name)
        return dict(node.attrib) if node is not None else {}
    event_data = root.find('e:EventData', ns)
    user_data = root.find('e:UserData', ns)
    return {
        'provider': attrs('Provider'), 'event_id': value('EventID'),
        'version': value('Version'), 'level': value('Level'), 'task': value('Task'),
        'opcode': value('Opcode'), 'keywords': value('Keywords'),
        'time_utc': attrs('TimeCreated').get('SystemTime'),
        'record_id': value('EventRecordID'), 'channel': value('Channel'),
        'computer': value('Computer'), 'execution': attrs('Execution'),
        'correlation': attrs('Correlation'), 'security': attrs('Security'),
        'event_data': [{'name': node.get('Name'), 'value': ''.join(node.itertext())}
                       for node in event_data.findall('e:Data', ns)] if event_data is not None else [],
        'user_data_xml': ET.tostring(user_data, encoding='unicode') if user_data is not None else None,
    }


def read_event_xml_records(evtx_path: Path) -> list:
    """Read recent events from the exported file; stdout contains only ASCII base64."""
    import base64
    encoded_path = base64.b64encode(str(evtx_path.resolve()).encode('utf-8')).decode('ascii')
    ps = r"""
$ErrorActionPreference = 'Stop'
$logPath = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('__PATH__'))
try {
    $query = @{Path=$logPath; StartTime=(Get-Date).AddDays(-__DAYS__)}
    Get-WinEvent -FilterHashtable $query -MaxEvents __MAX__ -ErrorAction Stop | ForEach-Object {
        [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($_.ToXml()))
    }
} catch {
    if ($_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound*') { throw }
}
Write-Output '__END__'
""".replace('__PATH__', encoded_path).replace('__DAYS__', str(EVENT_WINDOW_DAYS)).replace('__MAX__', str(EVENT_MAX_RECORDS + 1))
    ok, content = run_powershell(ps, timeout=300)
    if not ok:
        raise RuntimeError(content.strip() or 'event query failed')
    lines = content.splitlines()
    if not lines or lines[-1].strip() != '__END__':
        raise ValueError('incomplete event query output')
    return [base64.b64decode(line, validate=True).decode('utf-8') for line in lines[:-1] if line.strip()]


def collect_precog_events(out_dir: Path) -> Tuple[bool, str]:
    """Create browser-readable event data while retaining the original EVTX files."""
    from datetime import timezone
    folder = out_dir / 'PrecogJson'
    folder.mkdir(exist_ok=True)
    sources, errors = [], []
    for i, (channel, file_key) in enumerate(EVENT_LOGS):
        check_cancel()
        raw = out_dir / OUTPUT_FILES[file_key]
        relative = f'PrecogJson/events-{i}.json'
        item = {'source': raw.name, 'json': relative, 'status': 'ERROR',
                'count': 0, 'truncated': False}
        try:
            if not raw.is_file() or not raw.stat().st_size:
                raise FileNotFoundError('EVTX export unavailable')
            records = read_event_xml_records(raw)
            truncated = len(records) > EVENT_MAX_RECORDS
            events = []
            total_bytes = 0
            for xml in records[:EVENT_MAX_RECORDS]:
                check_cancel()
                event = parse_event_xml(xml)
                size = len(json.dumps(event, ensure_ascii=False).encode('utf-8')) + 1
                if total_bytes + size > EVENT_MAX_JSON_BYTES - 4096:
                    truncated = True
                    break
                events.append(event)
                total_bytes += size
            doc = {'schema': 'Precog.EventLog.v1', 'source': raw.name,
                   'order': 'newest_first', 'truncated': truncated,
                   'parse_errors': [], 'events': events}
            (out_dir / relative).write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
            item.update(status='OK', count=len(events), truncated=truncated)
        except Exception as exc:
            item['error'] = str(exc)
            errors.append(f'{channel}: {exc}')
        sources.append(item)
    index = {'schema': 'Precog.Diagnostics.v1',
             'generated_utc': datetime.now(timezone.utc).isoformat(),
             'event_window_days': EVENT_WINDOW_DAYS, 'sources': sources,
             'limitations': ['Event JSON contains the newest 5000 events/channel from the last 3 days, at most 20 MB/channel; all levels included.',
                             'Raw EVTX files contain the exported Windows event logs.']}
    (folder / 'Index.json').write_text(json.dumps(index, ensure_ascii=False, indent=2), encoding='utf-8')
    return not errors, 'OK' if not errors else ' | '.join(errors)


def collect_installed_updates(out_dir: Path) -> Tuple[bool, str]:
    path = out_dir / OUTPUT_FILES["Installed Updates CSV"]
    ps = r"""
$ErrorActionPreference = 'Stop'
Get-CimInstance -ClassName Win32_QuickFixEngineering |
    Select-Object HotFixID,Description,InstalledBy,InstalledOn |
    ConvertTo-Csv -NoTypeInformation
"""
    # Keep the CSV separate from diagnostics even if PowerShell partially fails.
    try:
        result = cancellable_run(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps],
            capture_output=True, text=True, timeout=120, encoding="utf-8",
            errors="replace", creationflags=SUBPROCESS_CREATIONFLAGS,
        )
        content = result.stdout or ""
        path.write_text(content, encoding="utf-8-sig", errors="replace")
        if result.returncode != 0:
            stderr = (result.stderr or "").strip()
            detail = f"PowerShell exit code {result.returncode}"
            detail += f"; stderr: {stderr}" if stderr else "; no stderr was reported"
            if content.strip():
                detail += "; output was saved and may be incomplete"
            return False, detail
        if not content.strip():
            return False, "empty output"
        return True, "OK"
    except subprocess.TimeoutExpired:
        return False, "timeout"
    except Exception as exc:
        return False, f"{type(exc).__name__}: {exc}"


def collect_services(out_dir: Path) -> Tuple[bool, str]:
    path = out_dir / OUTPUT_FILES["Services CSV"]
    ps = r"""
Get-Service |
    Sort-Object DisplayName |
    Select Name,DisplayName,Status,StartType |
    ConvertTo-Csv -NoTypeInformation
"""
    ok, content = run_powershell(ps, timeout=120)
    path.write_text(content or "", encoding="utf-8-sig", errors="replace")
    return (ok and path.stat().st_size > 0), ("OK" if ok else content)


def collect_startup_apps(out_dir: Path) -> Tuple[bool, str]:
    path = out_dir / OUTPUT_FILES["Startup Apps CSV"]
    ps = r"""
Get-CimInstance Win32_StartupCommand |
    Select Name,Command,Location,User |
    ConvertTo-Csv -NoTypeInformation
"""
    ok, content = run_powershell(ps, timeout=120)
    path.write_text(content or "", encoding="utf-8-sig", errors="replace")
    return (ok and path.stat().st_size > 0), ("OK" if ok else content)


def collect_power_plan(out_dir: Path) -> Tuple[bool, str]:
    path = out_dir / OUTPUT_FILES["Power Plan TXT"]
    ok1, d1 = run_command(["powercfg", "/list"], path)
    try:
        existing = path.read_text(encoding="utf-8", errors="replace")
    except:
        existing = ""
    ok2, d2 = run_powershell("powercfg /query")
    path.write_text(existing + "\n\n===== powercfg /query =====\n" + (d2 or ""), encoding="utf-8", errors="replace")
    return (ok1 or ok2), "OK"


def collect_ipconfig(out_dir: Path) -> Tuple[bool, str]:
    return run_command(["ipconfig", "/all"], out_dir / OUTPUT_FILES["IPConfig TXT"], timeout=120)


def collect_pnp_interfaces(out_dir: Path) -> Tuple[bool, str]:
    path = out_dir / OUTPUT_FILES["PnP Interfaces TXT"]
    return run_command(["pnputil", "/enum-interfaces"], path, timeout=180)


PARENT_COLUMNS = ("Class", "FriendlyName", "InstanceId", "ParentInstanceId", "Status",
                  "Problem", "ConfigManagerErrorCode", "Present", "DriverInfPath",
                  "DriverVersion", "MatchingDeviceId", "HardwareId", "LocationPath")


def collect_pnp_parent_devices(out_dir: Path) -> Tuple[bool, str]:
    """Capture topology and binding fields in both collection modes."""
    path = out_dir / OUTPUT_FILES["PnP Parent Devices CSV"]
    ps_script = r"""
$present = @{}
Get-PnpDevice -PresentOnly -ErrorAction Stop | ForEach-Object { $present[$_.InstanceId] = $true }
$keys = @('DEVPKEY_Device_Parent','DEVPKEY_Device_DriverInfPath',
          'DEVPKEY_Device_DriverVersion','DEVPKEY_Device_MatchingDeviceId',
          'DEVPKEY_Device_HardwareIds','DEVPKEY_Device_LocationPaths')
Get-PnpDevice -ErrorAction Stop | Sort-Object Class,FriendlyName,InstanceId | ForEach-Object {
    $device = $_
    $props = @{}
    # Optional properties vary by device. Leave absent values blank.
    Get-PnpDeviceProperty -InstanceId $device.InstanceId -KeyName $keys -ErrorAction SilentlyContinue |
        ForEach-Object { if ($_.KeyName) { $props[$_.KeyName] = $_.Data } }
    [PSCustomObject]@{
        Class                  = [string]$device.Class
        FriendlyName           = [string]$device.FriendlyName
        InstanceId             = [string]$device.InstanceId
        ParentInstanceId       = [string]$props['DEVPKEY_Device_Parent']
        Status                 = [string]$device.Status
        Problem                = [string]$device.Problem
        ConfigManagerErrorCode = [string]$device.ConfigManagerErrorCode
        Present                = $present.ContainsKey($device.InstanceId)
        DriverInfPath          = [string]$props['DEVPKEY_Device_DriverInfPath']
        DriverVersion          = [string]$props['DEVPKEY_Device_DriverVersion']
        MatchingDeviceId       = [string]$props['DEVPKEY_Device_MatchingDeviceId']
        HardwareId             = [string](@($props['DEVPKEY_Device_HardwareIds'])[0])
        LocationPath           = [string](@($props['DEVPKEY_Device_LocationPaths'])[0])
    }
} | ConvertTo-Csv -NoTypeInformation
"""
    return collect_device_csv(path, ps_script, PARENT_COLUMNS, timeout=420)


def collect_pnp_device_status(out_dir: Path) -> Tuple[bool, str]:
    """Collect detailed Configuration Manager status for every PnP device.

    The JSON is pre-decoded for Precog:
    - ProblemCode / ProblemName
    - ProblemStatus as hexadecimal NTSTATUS
    - DevNodeStatus raw value and decoded DN_* flags
    - ConfigFlags raw value and decoded CONFIGFLAG_* flags
    - DriverLoaded / DeviceStarted convenience booleans
    """
    path = out_dir / OUTPUT_FILES["PnP Device Status JSON"]

    ps_script = r"""
$problemNames = @{
    0  = 'CM_PROB_NONE'
    1  = 'CM_PROB_NOT_CONFIGURED'
    2  = 'CM_PROB_DEVLOADER_FAILED'
    3  = 'CM_PROB_OUT_OF_MEMORY'
    4  = 'CM_PROB_ENTRY_IS_WRONG_TYPE'
    5  = 'CM_PROB_LACKED_ARBITRATOR'
    6  = 'CM_PROB_BOOT_CONFIG_CONFLICT'
    7  = 'CM_PROB_FAILED_FILTER'
    8  = 'CM_PROB_DEVLOADER_NOT_FOUND'
    9  = 'CM_PROB_INVALID_DATA'
    10 = 'CM_PROB_FAILED_START'
    11 = 'CM_PROB_LIAR'
    12 = 'CM_PROB_NORMAL_CONFLICT'
    13 = 'CM_PROB_NOT_VERIFIED'
    14 = 'CM_PROB_NEED_RESTART'
    15 = 'CM_PROB_REENUMERATION'
    16 = 'CM_PROB_PARTIAL_LOG_CONF'
    17 = 'CM_PROB_UNKNOWN_RESOURCE'
    18 = 'CM_PROB_REINSTALL'
    19 = 'CM_PROB_REGISTRY'
    20 = 'CM_PROB_VXDLDR'
    21 = 'CM_PROB_WILL_BE_REMOVED'
    22 = 'CM_PROB_DISABLED'
    23 = 'CM_PROB_DEVLOADER_NOT_READY'
    24 = 'CM_PROB_DEVICE_NOT_THERE'
    25 = 'CM_PROB_MOVED'
    26 = 'CM_PROB_TOO_EARLY'
    27 = 'CM_PROB_NO_VALID_LOG_CONF'
    28 = 'CM_PROB_FAILED_INSTALL'
    29 = 'CM_PROB_HARDWARE_DISABLED'
    30 = 'CM_PROB_CANT_SHARE_IRQ'
    31 = 'CM_PROB_FAILED_ADD'
    32 = 'CM_PROB_DISABLED_SERVICE'
    33 = 'CM_PROB_TRANSLATION_FAILED'
    34 = 'CM_PROB_NO_SOFTCONFIG'
    35 = 'CM_PROB_BIOS_TABLE'
    36 = 'CM_PROB_IRQ_TRANSLATION_FAILED'
    37 = 'CM_PROB_FAILED_DRIVER_ENTRY'
    38 = 'CM_PROB_DRIVER_FAILED_PRIOR_UNLOAD'
    39 = 'CM_PROB_DRIVER_FAILED_LOAD'
    40 = 'CM_PROB_DRIVER_SERVICE_KEY_INVALID'
    41 = 'CM_PROB_LEGACY_SERVICE_NO_DEVICES'
    42 = 'CM_PROB_DUPLICATE_DEVICE'
    43 = 'CM_PROB_FAILED_POST_START'
    44 = 'CM_PROB_HALTED'
    45 = 'CM_PROB_PHANTOM'
    46 = 'CM_PROB_SYSTEM_SHUTDOWN'
    47 = 'CM_PROB_HELD_FOR_EJECT'
    48 = 'CM_PROB_DRIVER_BLOCKED'
    49 = 'CM_PROB_REGISTRY_TOO_LARGE'
    50 = 'CM_PROB_SETPROPERTIES_FAILED'
    51 = 'CM_PROB_WAITING_ON_DEPENDENCY'
    52 = 'CM_PROB_UNSIGNED_DRIVER'
    53 = 'CM_PROB_USED_BY_DEBUGGER'
    54 = 'CM_PROB_DEVICE_RESET'
    55 = 'CM_PROB_CONSOLE_LOCKED'
    56 = 'CM_PROB_NEED_CLASS_CONFIG'
    57 = 'CM_PROB_GUEST_ASSIGNMENT_FAILED'
    58 = 'CM_PROB_FAILED_DRIVER_INTEGRITY_CHECK'
    59 = 'CM_PROB_INSUFFICIENT_POWER'
    60 = 'CM_PROB_FIRMWARE_RESOURCE_CONFLICT'
}

$dnFlags = [ordered]@{
    0x00000001 = 'DN_ROOT_ENUMERATED'
    0x00000002 = 'DN_DRIVER_LOADED'
    0x00000004 = 'DN_ENUM_LOADED'
    0x00000008 = 'DN_STARTED'
    0x00000010 = 'DN_MANUAL'
    0x00000020 = 'DN_NEED_TO_ENUM'
    0x00000040 = 'DN_NOT_FIRST_TIME'
    0x00000080 = 'DN_HARDWARE_ENUM'
    0x00000100 = 'DN_LIAR'
    0x00000200 = 'DN_HAS_MARK'
    0x00000400 = 'DN_HAS_PROBLEM'
    0x00000800 = 'DN_FILTERED'
    0x00001000 = 'DN_MOVED'
    0x00002000 = 'DN_DISABLEABLE'
    0x00004000 = 'DN_REMOVABLE'
    0x00008000 = 'DN_PRIVATE_PROBLEM'
    0x00010000 = 'DN_MF_PARENT'
    0x00020000 = 'DN_MF_CHILD'
    0x00040000 = 'DN_WILL_BE_REMOVED'
    0x00080000 = 'DN_NOT_FIRST_TIMEE'
    0x00100000 = 'DN_STOP_FREE_RES'
    0x00200000 = 'DN_REBAL_CANDIDATE'
    0x00400000 = 'DN_BAD_PARTIAL'
    0x00800000 = 'DN_NT_ENUMERATOR'
    0x01000000 = 'DN_NT_DRIVER'
    0x02000000 = 'DN_NEEDS_LOCKING'
    0x04000000 = 'DN_ARM_WAKEUP'
    0x08000000 = 'DN_APM_ENUMERATOR'
    0x10000000 = 'DN_APM_DRIVER'
    0x20000000 = 'DN_SILENT_INSTALL'
    0x40000000 = 'DN_NO_SHOW_IN_DM'
    0x80000000 = 'DN_BOOT_LOG_PROB'
}

$configFlags = [ordered]@{
    0x00000001 = 'CONFIGFLAG_DISABLED'
    0x00000002 = 'CONFIGFLAG_REMOVED'
    0x00000004 = 'CONFIGFLAG_MANUAL_INSTALL'
    0x00000008 = 'CONFIGFLAG_IGNORE_BOOT_LC'
    0x00000010 = 'CONFIGFLAG_NET_BOOT'
    0x00000020 = 'CONFIGFLAG_REINSTALL'
    0x00000040 = 'CONFIGFLAG_FAILEDINSTALL'
    0x00000080 = 'CONFIGFLAG_CANTSTOPACHILD'
    0x00000100 = 'CONFIGFLAG_OKREMOVEROM'
    0x00000200 = 'CONFIGFLAG_NOREMOVEEXIT'
    0x00000400 = 'CONFIGFLAG_FINISH_INSTALL'
    0x00000800 = 'CONFIGFLAG_NEEDS_FORCED_CONFIG'
    0x00001000 = 'CONFIGFLAG_NETBOOT_CARD'
    0x00002000 = 'CONFIGFLAG_PARTIAL_LOG_CONF'
    0x00004000 = 'CONFIGFLAG_SUPPRESS_SURPRISE'
    0x00008000 = 'CONFIGFLAG_VERIFY_HARDWARE'
    0x00010000 = 'CONFIGFLAG_FINISHINSTALL_UI'
    0x00020000 = 'CONFIGFLAG_FINISHINSTALL_ACTION'
    0x00040000 = 'CONFIGFLAG_BOOT_DEVICE'
}

function Get-PropertyValue {
    param(
        [object[]]$Properties,
        [string]$KeyName,
        $DefaultValue = $null
    )

    $match = $Properties | Where-Object { $_.KeyName -eq $KeyName } | Select-Object -First 1
    if ($null -eq $match -or $null -eq $match.Data) {
        return $DefaultValue
    }
    return $match.Data
}

function Convert-Flags {
    param(
        [UInt64]$Value,
        [System.Collections.IDictionary]$Map
    )

    $names = @()
    foreach ($entry in $Map.GetEnumerator()) {
        $mask = [UInt64]$entry.Key
        if (($Value -band $mask) -eq $mask) {
            $names += [string]$entry.Value
        }
    }
    return @($names)
}

$result = foreach ($device in (Get-PnpDevice -ErrorAction SilentlyContinue)) {
    $properties = @()
    try {
        $properties = @(Get-PnpDeviceProperty `
            -InstanceId $device.InstanceId `
            -KeyName @(
                'DEVPKEY_Device_ProblemCode',
                'DEVPKEY_Device_ProblemStatus',
                'DEVPKEY_Device_DevNodeStatus',
                'DEVPKEY_Device_ConfigFlags',
                'DEVPKEY_Device_DriverInfPath',
                'DEVPKEY_Device_DriverVersion',
                'DEVPKEY_Device_MatchingDeviceId'
            ) `
            -ErrorAction SilentlyContinue)
    }
    catch {
        $properties = @()
    }

    $fallbackCode = 0
    if ($null -ne $device.ConfigManagerErrorCode) {
        $fallbackCode = [int]$device.ConfigManagerErrorCode
    }
    elseif ($null -ne $device.Problem) {
        try { $fallbackCode = [int]$device.Problem } catch { $fallbackCode = 0 }
    }

    $problemCodeRaw = Get-PropertyValue $properties 'DEVPKEY_Device_ProblemCode' $fallbackCode
    try { $problemCode = [int]$problemCodeRaw } catch { $problemCode = $fallbackCode }

    $problemStatusRaw = Get-PropertyValue $properties 'DEVPKEY_Device_ProblemStatus' 0
    try { $problemStatusUInt = [UInt32]$problemStatusRaw } catch { $problemStatusUInt = [UInt32]0 }

    $devNodeRaw = Get-PropertyValue $properties 'DEVPKEY_Device_DevNodeStatus' 0
    try { $devNodeStatus = [UInt32]$devNodeRaw } catch { $devNodeStatus = [UInt32]0 }

    $configRaw = Get-PropertyValue $properties 'DEVPKEY_Device_ConfigFlags' 0
    try { $configStatus = [UInt32]$configRaw } catch { $configStatus = [UInt32]0 }

    $problemName = if ($problemNames.ContainsKey($problemCode)) {
        $problemNames[$problemCode]
    }
    else {
        "CM_PROB_UNKNOWN_$problemCode"
    }

    [PSCustomObject]@{
        Class = $device.Class
        FriendlyName = $device.FriendlyName
        InstanceId = $device.InstanceId
        Status = [string]$device.Status
        Present = ($device.Status -ne 'Unknown')
        DriverInfPath = (Get-PropertyValue $properties 'DEVPKEY_Device_DriverInfPath' $null)
        DriverVersion = (Get-PropertyValue $properties 'DEVPKEY_Device_DriverVersion' $null)
        MatchingDeviceId = (Get-PropertyValue $properties 'DEVPKEY_Device_MatchingDeviceId' $null)
        ProblemCode = $problemCode
        ProblemName = $problemName
        ProblemStatus = ('0x{0:X8}' -f $problemStatusUInt)
        ProblemStatusRaw = [UInt32]$problemStatusUInt
        DevNodeStatusRaw = [UInt32]$devNodeStatus
        DevNodeStatusHex = ('0x{0:X8}' -f $devNodeStatus)
        DevNodeFlags = @(Convert-Flags $devNodeStatus $dnFlags)
        ConfigFlagsRaw = [UInt32]$configStatus
        ConfigFlagsHex = ('0x{0:X8}' -f $configStatus)
        ConfigFlags = @(Convert-Flags $configStatus $configFlags)
        DriverLoaded = (($devNodeStatus -band 0x00000002) -ne 0)
        DeviceStarted = (($devNodeStatus -band 0x00000008) -ne 0)
    }
}

[ordered]@{
    SchemaVersion = 'Precog.PnpDeviceStatus.v1'
    GeneratedTime = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
    DeviceCount = @($result).Count
    PresentDeviceCount = @($result | Where-Object { $_.Present -eq $true }).Count
    ProblemDeviceCount = @($result | Where-Object { $_.Present -eq $true -and $_.ProblemCode -ne 0 }).Count
    GhostDeviceCount = @($result | Where-Object { $_.Present -eq $false }).Count
    Devices = @($result | Sort-Object Class,FriendlyName,InstanceId)
} | ConvertTo-Json -Depth 8
"""
    ok, content = run_powershell(ps_script, timeout=600)

    try:
        if ok:
            json.loads(content)
            path.write_text(content, encoding="utf-8", errors="replace")
            return True, "OK"
        path.write_text(content or "", encoding="utf-8", errors="replace")
        return False, content
    except Exception as exc:
        path.write_text(f"[EXCEPTION] {exc}\n{content}", encoding="utf-8", errors="replace")
        return False, str(exc)


class CollectionProgressUI:
    """Tk lives on the main thread; worker messages arrive through a queue."""
    def __init__(self, mode_name: str, total: int, output_dir: Path):
        self.root = tk.Tk()
        self.root.title(f'Dowsing {APP_VERSION} - Collection')
        self.root.geometry('720x560')
        self.root.minsize(680, 520)
        self.root.configure(bg='#f8fafc')
        self.root.protocol('WM_DELETE_WINDOW', self.request_close)
        self.total = max(total, 1)
        self.messages = queue.Queue()
        self.finished = False
        self.started = time.monotonic()
        self.final_elapsed = None
        header = tk.Frame(self.root, bg='#f8fafc')
        header.pack(fill='x', padx=28, pady=(22, 10))
        tk.Label(header, text=f'{APP_NAME}  {APP_VERSION}', font=('Segoe UI', 22, 'bold'), bg='#f8fafc').pack(side='left')
        tk.Label(header, text=mode_name, font=('Segoe UI', 9, 'bold'), bg='#e2e8f0', padx=10, pady=5).pack(side='right')
        card = tk.Frame(self.root, bg='white', highlightbackground='#cbd5e1', highlightthickness=1)
        card.pack(fill='x', padx=28, pady=(0, 12))
        self.step_label = tk.Label(card, text='Preparing collection...', anchor='w', font=('Segoe UI', 11, 'bold'), bg='white')
        self.step_label.pack(fill='x', padx=18, pady=(14, 3))
        self.count_label = tk.Label(card, text=f'0 / {total}', anchor='w', bg='white')
        self.count_label.pack(fill='x', padx=18)
        self.progress = ttk.Progressbar(card, mode='determinate', maximum=self.total)
        self.progress.pack(fill='x', padx=18, pady=8)
        self.output_label = tk.Label(card, text=f'Output: {output_dir}', anchor='w', justify='left', wraplength=640, bg='white')
        self.output_label.pack(fill='x', padx=18)
        self.elapsed_label = tk.Label(card, text='Elapsed: 00:00:00', anchor='w', bg='white', font=('Segoe UI', 10, 'bold'))
        self.elapsed_label.pack(fill='x', padx=18, pady=(5, 12))
        footer = tk.Frame(self.root, bg='#f8fafc')
        footer.pack(side='bottom', fill='x', padx=28, pady=(0, 16))
        self.status_label = tk.Label(footer, text='Collecting platform data...', anchor='w', bg='#f8fafc')
        self.status_label.pack(side='left', fill='x', expand=True)
        self.close_btn = tk.Button(footer, text='Cancel', command=self.request_close, padx=18, pady=7)
        self.close_btn.pack(side='right')
        self.log_text = tk.Text(self.root, height=10, wrap='word', font=('Consolas', 9), bg='#0f172a', fg='#cbd5e1')
        self.log_text.pack(fill='both', expand=True, padx=28, pady=(0, 12))
        self.log_text.configure(state='disabled')

    def request_close(self):
        if self.finished:
            self.root.destroy()
        elif not CANCEL_EVENT.is_set():
            if messagebox.askyesno('Cancel collection', 'Stop collection and delete the data collected during this run?', parent=self.root):
                CANCEL_EVENT.set()
                self.status_label.configure(text='Cancelling and cleaning up...')
                self.close_btn.configure(state='disabled')

    def post(self, kind, *args):
        self.messages.put((kind, args))

    def _log(self, message):
        self.log_text.configure(state='normal')
        self.log_text.insert('end', message + '\n')
        self.log_text.see('end')
        self.log_text.configure(state='disabled')

    def poll(self):
        try:
            while True:
                kind, args = self.messages.get_nowait()
                if kind == 'start':
                    index, name = args
                    self.step_label.configure(text=name)
                    self.count_label.configure(text=f'{index} / {self.total}')
                    self.progress['value'] = index - 1
                    self._log(f'[RUN] {name}')
                elif kind == 'step':
                    index, name, ok, detail = args
                    self.progress['value'] = index
                    self._log(f'[OK] {name}' if ok else f'[FAIL] {name} ({detail})')
                elif kind == 'log':
                    self._log(args[0])
                elif kind == 'phase':
                    self.step_label.configure(text=args[0])
                elif kind == 'done':
                    state, detail, elapsed = args
                    self.finished = True
                    self.final_elapsed = elapsed
                    self.step_label.configure(text=state)
                    self.status_label.configure(text=detail)
                    self._log(detail)
                    self.close_btn.configure(text='Close', state='normal')
        except queue.Empty:
            pass
        elapsed = self.final_elapsed if self.finished else time.monotonic() - self.started
        seconds = int(elapsed)
        self.elapsed_label.configure(text=f'Elapsed: {seconds // 3600:02d}:{seconds % 3600 // 60:02d}:{seconds % 60:02d}')
        self.root.after(100, self.poll)

    def run(self, target):
        self.root.after(100, self.poll)
        threading.Thread(target=target, daemon=False).start()
        self.root.mainloop()



def console_available() -> bool:
    """Return True when a writable console stdout exists.

    PyInstaller --windowed/--noconsole sets sys.stdout/sys.stderr to None on
    Windows. Console output must therefore be treated as optional.
    """
    return sys.stdout is not None and hasattr(sys.stdout, "write")


def safe_print(*args, **kwargs) -> None:
    """Best-effort console print; no-op for windowed builds."""
    if not console_available():
        return
    try:
        print(*args, **kwargs)
    except Exception:
        pass


def print_progress(current: int, total: int, item: str) -> None:
    """Render one replaceable progress line when a console is available."""
    if not console_available():
        return

    message = f"[{current}/{total}] {item}"
    try:
        width = shutil.get_terminal_size(fallback=(100, 24)).columns
    except Exception:
        width = 100

    visible_width = max(20, width - 1)
    if len(message) > visible_width:
        message = message[: max(0, visible_width - 3)] + "..."

    try:
        sys.stdout.write("\r" + message.ljust(visible_width))
        sys.stdout.flush()
    except Exception:
        pass


def finish_progress(message: str) -> None:
    """Finish console progress when a console is available."""
    if not console_available():
        return

    try:
        width = shutil.get_terminal_size(fallback=(100, 24)).columns
    except Exception:
        width = 100
    visible_width = max(20, width - 1)

    try:
        sys.stdout.write("\r" + message[:visible_width].ljust(visible_width) + "\n")
        sys.stdout.flush()
    except Exception:
        pass


def write_runlog(run_log_path: Path, lines: List[str]) -> None:
    run_log_path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def write_collection_status(
    out_dir: Path,
    computer_name: str,
    timestamp_compact: str,
    statuses: Dict[str, str],
) -> None:
    path = out_dir / OUTPUT_FILES["Collection Status"]
    output_folder = str(out_dir.resolve())

    lines = [
        f"{APP_NAME} Python",
        f"Version={APP_VERSION}",
        f"ComputerName={computer_name}",
        f"Timestamp={timestamp_compact}",
        f"OutputFolder={output_folder}",
        f"KeepOutputFolderAfterZip={KEEP_OUTPUT_FOLDER_AFTER_ZIP}",
        "",
        "[Collection Status]",
    ]
    for key, value in statuses.items():
        lines.append(f"{key}={value}")

    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


CSV_OUTPUTS = {k: k for k in ('PnP Devices CSV', 'PnP Problem Devices CSV', 'Windows Driver CSV', 'Catalog Map')}
CSV_OUTPUTS['Installed Updates'] = 'Installed Updates CSV'


CSV_OUTPUTS['Parent Device Collection'] = 'PnP Parent Devices CSV'


def write_collection_manifest(out_dir: Path, mode: str, started_at: str, statuses: Dict[str, str], details: Dict[str, str]) -> None:
    """Describe actual collection outcomes and files before ZIP packaging."""
    selected = {name for name, _ in build_collectors(mode)}
    all_names = dict.fromkeys(name for name, _ in build_collectors('debug'))
    all_names.update(dict.fromkeys(selected))
    all_names.update(dict.fromkeys(name for name in statuses if name not in {'Collection Status', 'Zip'}))
    collectors = []
    for name in all_names:
        result = statuses.get(name, 'NOT_COLLECTED' if name not in selected else 'NOT_RUN')
        item = {'name': name, 'selected': name in selected, 'status': result}
        if name in CSV_OUTPUTS and name in selected:
            item['outputs'] = [OUTPUT_FILES[CSV_OUTPUTS[name]]]
            if result in ('OK', 'PARTIAL'):
                count = details.get(name, '').removeprefix('PARTIAL: ').split(' ')[0]
                if count.isdigit():
                    item['count'] = int(count)
        if name in details and result != 'OK':
            item['detail'] = details[name]
        collectors.append(item)
    files = []
    for item in sorted(out_dir.rglob('*')):
        if item.is_file() and item.name != '_CollectionManifest.json':
            files.append({'path': item.relative_to(out_dir).as_posix(), 'size_bytes': item.stat().st_size})
    manifest = {'schema': 'Dowsing.CollectionManifest.v1', 'dowsing_version': APP_VERSION,
                'mode': mode, 'started_local': started_at,
                'completed_collection_local': datetime.now().astimezone().isoformat(),
                'collectors': collectors, 'files': files,
                'files_note': 'Inventory before packaging; this manifest is excluded.'}
    (out_dir / '_CollectionManifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def zip_output_folder(out_dir: Path) -> Path:
    zip_path = out_dir.with_suffix('.zip')
    temp_zip = zip_path.with_suffix('.zip.partial')
    try:
        with zipfile.ZipFile(temp_zip, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
            for file in out_dir.rglob('*'):
                check_cancel()
                if file.is_file():
                    with file.open('rb') as source, zf.open(str(file.relative_to(out_dir)).replace(os.sep, '/'), 'w', force_zip64=True) as target:
                        while True:
                            check_cancel()
                            data = source.read(1024 * 1024)
                            if not data:
                                break
                            target.write(data)
        with zipfile.ZipFile(temp_zip, 'r') as zf:
            for info in zf.infolist():
                check_cancel()
                with zf.open(info) as member:
                    while member.read(1024 * 1024):
                        check_cancel()
        check_cancel()
        os.replace(temp_zip, zip_path)
    finally:
        if temp_zip.exists():
            temp_zip.unlink()
    return zip_path


def normalize_status(ok: bool, detail: str) -> str:
    if ok:
        return "OK"
    if detail.startswith("PARTIAL: "):
        return "PARTIAL"
    if detail == "empty output":
        return "EMPTY"
    if detail == "timeout":
        return "TIMEOUT"
    if detail == "source not found":
        return "NOT_FOUND"
    return "FAIL"


def create_output_dir(base_dir: Path | None = None) -> Path:
    root = base_dir or Path.cwd()
    account = ''.join(c if c.isalnum() or c in '-_' else '_' for c in getpass.getuser()).strip(' ._') or 'User'
    stem = f"Logs_{account}_{datetime.now():%y%m%d_%H%M}"
    for index in range(1, 10000):
        name = stem if index == 1 else f'{stem}_{index}'
        out_dir = root / name
        if out_dir.with_suffix('.zip').exists() or out_dir.with_suffix('.zip.partial').exists():
            continue
        try:
            out_dir.mkdir()
        except FileExistsError:
            continue
        if out_dir.with_suffix('.zip').exists() or out_dir.with_suffix('.zip.partial').exists():
            out_dir.rmdir()
            continue
        return out_dir
    raise FileExistsError('Unable to find an unused output name')


def run_collection(mode: str, out_dir: Path, ui: CollectionProgressUI) -> None:
    run_lines = [f'[OK] {APP_NAME} {APP_VERSION} started', f'[OK] Mode: {mode}']
    statuses = {'PnP Device Status': 'NOT_COLLECTED'} if mode == 'default' else {}
    details = {}
    started_at = datetime.now().astimezone().isoformat()
    run_log_path = out_dir / OUTPUT_FILES['Run Log']
    computer_name = socket.gethostname()
    timestamp_compact = datetime.now().strftime('%Y%m%d_%H%M%S')
    zip_path = out_dir.with_suffix('.zip')
    try:
        collectors = build_collectors(mode)
        for index, (name, collector) in enumerate(collectors, 1):
            check_cancel()
            ui.post('start', index, name)
            run_lines.append(f'[RUN] {name}')
            write_runlog(run_log_path, run_lines)
            try:
                ok, detail = collector(out_dir)
            except Exception as exc:
                ok, detail = False, f'{type(exc).__name__}: {exc}'
            check_cancel()
            statuses[name] = normalize_status(ok, detail)
            details[name] = str(detail)
            run_lines.append(f'[OK] {name}' if ok else f'[FAIL] {name} ({detail})')
            write_runlog(run_log_path, run_lines)
            ui.post('step', index, name, ok, detail)
        failed_count = sum(value not in {'OK', 'NOT_COLLECTED'} for value in statuses.values())
        check_cancel()
        statuses['Collection Status'] = 'OK'
        run_lines.append('[OK] Collection finished; packaging ZIP')
        write_collection_status(out_dir, computer_name, timestamp_compact, statuses)
        write_runlog(run_log_path, run_lines)
        write_collection_manifest(out_dir, mode, started_at, statuses, details)
        ui.post('phase', 'Compressing and verifying ZIP...')
        zip_output_folder(out_dir)
        check_cancel()
        shutil.rmtree(out_dir)
        check_cancel()
        ui.post('done', 'Collection complete', f'Done - {failed_count} failed. ZIP: {zip_path}', time.monotonic() - ui.started)
    except CollectionCancelled:
        failures = []
        for target in (zip_path.with_suffix('.zip.partial'), zip_path):
            try:
                if target.exists():
                    target.unlink()
            except OSError as exc:
                failures.append(f'{target}: {exc}')
        try:
            if out_dir.exists():
                shutil.rmtree(out_dir)
        except OSError as exc:
            failures.append(f'{out_dir}: {exc}')
        detail = 'Cancelled; collected data deleted.' if not failures else 'Cancelled, but cleanup failed: ' + '; '.join(failures)
        ui.post('done', 'Collection cancelled', detail, time.monotonic() - ui.started)
    except Exception as exc:
        ui.post('done', 'Collection failed', f'{type(exc).__name__}: {exc}. Data retained at {out_dir}', time.monotonic() - ui.started)


def self_test() -> int:
    """Smoke-test the bundled GUI, UTF-8 CSV and ZIP without elevation or collection."""
    try:
        root = tk.Tk()
        root.withdraw()
        root.update_idletasks()
        root.destroy()
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "Sample"
            path.mkdir()
            with (path / "sample.csv").open("w", encoding="utf-8-sig", newline="") as f:
                csv.writer(f).writerow(["測試", "", "A,B"])
            archive = zip_output_folder(path)
            with zipfile.ZipFile(archive) as z:
                if next(csv.reader(io.StringIO(z.read("sample.csv").decode("utf-8-sig")))) != ["測試", "", "A,B"]:
                    return 2
        return 0
    except Exception:
        return 1


def main() -> int:
    global MODE_NAME
    if '--self-test' in sys.argv:
        return self_test()
    hide_console_window()
    mode = get_mode_from_args()
    if mode is None:
        mode = select_run_mode()
        if mode is None:
            return 0
        remember_mode_for_elevation(mode)
    MODE_NAME = 'Default' if mode == 'default' else 'Debug (Full Collection)'
    ensure_admin()
    CANCEL_EVENT.clear()
    out_dir = create_output_dir()
    ui = CollectionProgressUI(MODE_NAME, len(build_collectors(mode)), out_dir)
    ui.run(lambda: run_collection(mode, out_dir, ui))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
