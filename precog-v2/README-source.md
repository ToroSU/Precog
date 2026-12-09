# Precog v2 rework preview

This frontend is based on Precog v2.0.261016.2 from Precog-2.0-20261016-r2. The prior commit records the unmodified supplied frontend for comparison. The older repository-root Precog.html is a different, earlier version.

The original distribution also contained Precog-Local.exe, Launch-Precog.cmd and Debugging Tools. These binaries and their source are not included in this directory. To test the full distribution, use the supplied original release package, keeping its local helper and debugger intact, and replace its HTML and assets with the files in this directory.

This preview adjusts the welcome page, common layouts, overview attention, device version search, Installed Apps and System Power. WHQL classification is unchanged. BSOD and event indicators reflect only the supplied parsed event data and do not establish root cause.

Vue, JSZip and Tailwind remain referenced by the original external URLs; offline behavior is unchanged. The supplied Debug sample produces four pre-existing raw WER import notices. The binary helper and full interactive UI have not been rebuilt or end-to-end tested by this change.
