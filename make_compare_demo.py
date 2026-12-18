"""Build two synthetic Dowsing ZIPs. No host inventory is queried."""
import csv
import io
import json
import sys
import tempfile
from pathlib import Path
from subprocess import CompletedProcess
from unittest.mock import patch
import Dowsing as d


def as_csv(rows):
    stream = io.StringIO(newline='')
    csv.writer(stream, quoting=csv.QUOTE_ALL).writerows(rows)
    return stream.getvalue()


def demo(out, side):
    later = side == 'B'
    label = 'Demo-B-After' if later else 'Demo-A-Before'
    target = out / (label + '.zip')
    if target.exists():
        raise FileExistsError(target)
    with tempfile.TemporaryDirectory(dir=out) as temp:
        folder = Path(temp) / label
        folder.mkdir()
        audio = '20.45.12943.0' if later else '20.45.12927.0'
        wifi = '23.120.0.2' if later else '23.110.0.2'
        audio_inf = 'oem51.inf' if later else 'oem34.inf'
        hub = r'USB\HUB_DEMO\1'
        controller = r'PCI\XHCI_DEMO\1'
        devs = [
            ('MEDIA','Intel Smart Sound Technology',r'INTELAUDIO\DEMO\1','',10 if later else 0,audio_inf,audio),
            ('Mouse','PS/2 Compatible Mouse',r'ACPI\MOUSE_DEMO\1','',10,'mouse.inf','1.0'),
            ('Net','Demo Wi-Fi',r'PCI\NIC_DEMO\1','','0','oem2.inf',wifi),
            ('Bluetooth','Demo Bluetooth',r'USB\BT_DEMO\1','',0 if later else 10,'bt.inf','1.0'),
            ('USB','USB Host Controller',controller,'',0,'usbxhci.inf','1.0'),
            ('Display','Demo Graphics',r'PCI\DISPLAY_DEMO\1','',0,'oem7.inf' if later else 'oem6.inf','32.0.0.1')]
        if not later:
            devs += [('USB','Generic SuperSpeed USB Hub',hub,controller,0,'usbhub3.inf','1.0'),
                     ('Net','USB LAN',r'USB\LAN_DEMO\1',hub,0,'lan.inf','1.0'),
                     ('DiskDrive','USB Storage',r'USB\DISK_DEMO\1',hub,0,'disk.inf','1.0')]
        pnp, parents, details, info = [], [], [], []
        for cls, name, iid, parent, code, inf, ver in devs:
            status = 'Error' if int(code) else 'OK'
            problem = 'CM_PROB_FAILED_START' if int(code) else 'CM_PROB_NONE'
            pnp.append([cls,name,iid,status,problem,code])
            hw = iid.rsplit('\\',1)[0]
            parents.append([cls,name,iid,parent,status,problem,code,'True',inf,ver,hw,hw,''])
            details.append(dict(InstanceId=iid,DriverInfPath=inf,DriverVersion=ver,ProblemCode=int(code),MatchingDeviceId=hw))
            info.append(f'Instance ID: {iid}\nDevice Description: {name}\nClass Name: {cls}\nDriver Name: {inf}\nHardware IDs:\n    {hw}\nMatching Drivers:\n    Driver Name: {inf}\n        Driver Status: Best Ranked / Installed\n')
        drivers = [['Driver','OriginalFileName','Inbox','ClassName','ProviderName','Date','Version','BootCritical'],
                   [audio_inf,'IntcAudioBus.inf','False','MEDIA','Demo','2026',audio,'False'],
                   ['oem2.inf','netdemo.inf','False','Net','Demo','2026',wifi,'False'],
                   ['oem7.inf' if later else 'oem6.inf','displaydemo.inf','False','Display','Demo','2026','32.0.0.1','False']]
        for n in range(54):
            name = f'inbox{n}.inf'
            drivers.append([name,name,'True','System','Demo','2026','10.0.26200.1' if later else '10.0.26100.1','False'])
        def collect(fn, rows):
            with patch.object(d,'cancellable_run',return_value=CompletedProcess([],0,as_csv(rows),'')):
                ok, message = fn(folder)
                if not ok:
                    raise ValueError(message)
        collect(d.collect_pnp_devices_csv,[d.PNP_COLUMNS]+pnp)
        collect(d.collect_pnp_problem_devices_csv,[d.PNP_COLUMNS]+[r for r in pnp if r[3]=='Error'])
        collect(d.collect_pnp_parent_devices,[d.PARENT_COLUMNS]+parents)
        collect(d.collect_windows_driver_csv,drivers)
        stamp = '2026-12-17T10:00:00+08:00' if later else '2026-12-15T10:00:00+08:00'
        def write(name, content):
            (folder/d.OUTPUT_FILES[name]).write_text(content,encoding='utf8')
        write('PnP Devices Info','\n'.join(info))
        write('PnP Device Status JSON',json.dumps({'SchemaVersion':'Precog.PnpDeviceStatus.v1','Devices':details}))
        write('System Summary JSON',json.dumps(dict(Model='Demo Notebook',ComputerName='DEMO-DUT',OSBuild='26200' if later else '26100',BIOSVersion='T05' if later else 'T03',Timestamp=stamp)))
        write('Installed Apps Win32 CSV',as_csv([['DisplayName','DisplayVersion','Publisher'],['Demo Console','1.1' if later else '1.0','Demo']]))
        write('Installed Apps Appx CSV',as_csv([['Name','Version','Publisher'],['DemoApp','1.0','Demo']]))
        names=['PnP Devices CSV','PnP Problem Devices CSV','Parent Device Collection','Windows Driver CSV','PnP Device Status','PnP Devices Info','System Summary JSON','Installed Apps']
        statuses=dict.fromkeys(names,'OK')
        statuses.update({k:'NOT_COLLECTED' for k,_ in d.build_collectors('debug') if k not in names})
        write('Run Log',f'[OK] Dowsing {d.APP_VERSION} started\n[OK] Mode: debug\nSynthetic demo data only')
        d.write_collection_status(folder,'DEMO-DUT',stamp,statuses)
        status_path = folder / d.OUTPUT_FILES['Collection Status']
        lines = status_path.read_text(encoding='utf-8-sig').splitlines()
        status_path.write_text('\n'.join('OutputFolder=' + label if line.startswith('OutputFolder=') else line for line in lines) + '\n', encoding='utf-8-sig')
        with patch.object(d,'build_collectors',return_value=[(n,None) for n in names]):
            d.write_collection_manifest(folder,'debug',stamp,statuses,{'PnP Devices CSV':f'{len(pnp)} rows','PnP Problem Devices CSV':f'{sum(r[3]=="Error" for r in pnp)} rows','Parent Device Collection':f'{len(parents)} rows','Windows Driver CSV':f'{len(drivers)-1} rows'})
        d.zip_output_folder(folder).rename(target)


if __name__ == '__main__':
    output=Path(sys.argv[1])
    output.mkdir(exist_ok=True,parents=True)
    for phase in 'AB':
        demo(output,phase)
