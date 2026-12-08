# Dowsing 0.1.0 preview

This is an experimental Windows collector based on the repository's earlier Dowsing implementation, not a replacement for Dowsing v26.10.5.3. The existing Precog and Dowsing on main remain unchanged.

## Start

Requires Windows and Python 3.10 or newer with Tkinter. Run python Dowsing.py from a writable directory. Select Default or Debug; administrator approval is requested. The collection folder and ZIP are left beside the working directory. Review files before sharing.

Default gathers system, devices, drivers, applications and power summaries. Debug adds extra reports, event logs, OEM INF, SetupAPI, device status and existing machine-wide WER reports. Reports use short names and DebugEvidence/WER-manifest.json records the source and individual errors. The original WER files are not modified.

## Limitations

- Preview: full Windows collection and Precog v2.0 import have not yet been validated end to end. Do not replace your current working collector.
- No EXE is included. A future release requires building and validating a Windows executable.
- Does not yet reproduce v26.10.5.3 Debug profiles, PrecogJson conversion, full debug evidence categories, or package-size limits. Raw EVTX is collected in Debug but this preview does not convert it to Precog JSON.
- WER scanning covers machine-wide ReportArchive/ReportQueue only; existing files can be absent or inaccessible. A missing report is not proof an incident did not occur.
- Collection can take several minutes and may contain identifying and sensitive information. Do not commit actual output. The output directory is intentionally retained for troubleshooting.

## Test

python -m unittest -v test_dowsing.py
