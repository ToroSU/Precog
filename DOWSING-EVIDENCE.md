# Dowsing debug evidence

Debug (Full Collection) includes:

- Event Log: original EVTX and Precog.EventLog.v1 JSON for the most recent three days, up to 5,000 events and 20 MB per channel.
- WER: ReportArchive and ReportQueue for ProgramData and the account running Dowsing. Raw Report.wer files are preserved under DebugEvidence/WER, with source and collection status in WER-manifest.json. PrecogJson/WerReports.json contains decoded Precog.WER.v1 fields. Reports outside these locations are not included.
- Reliability: PrecogJson/Reliability.json contains Win32_ReliabilityRecords for the most recent three days, newest first, up to 5,000 records and 20 MB. A successful empty result and an ERROR are different. Availability depends on the Windows reliability WMI provider.
- Dump inventory: PrecogJson/DumpInventory.json records paths and metadata from Windows MEMORY.DMP, Minidump, LiveKernelReports and the current account's CrashDumps. It does not copy or analyze dumps and does not search custom locations.

All evidence is stored in the same collection ZIP. Windows source logs can contain personal or confidential information; review before sharing.
