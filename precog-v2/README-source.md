# Precog v2 rework preview

This frontend is based on `Precog-2.0-20261016-r2` (v2.0.261016.2). Open `Precog.html` with the accompanying `assets` directory. The older repository-root `Precog.html` is a different, earlier version.

Vue, JSZip and Tailwind are loaded from external CDN URLs. An internet connection to those resources is needed unless they are supplied locally through a separate setup.

The frontend can read Dowsing ZIPs and supported JSON, text and WER evidence. It displays the source and attachment status of dumps, but HTML alone does not analyze binary dump contents. The original distribution also contained Precog-Local.exe, Launch-Precog.cmd and Debugging Tools; those binaries are not included in this repository directory. Their functionality has not been rebuilt as part of the frontend rework.

The interface has been checked with a real Dowsing v0.5.0 ZIP for event, dump inventory and reliability data. That ZIP contained no WER reports, so real-sample WER presentation still needs verification with a report-bearing v0.5 ZIP. Event classifications and displayed summaries assist investigation and do not establish root cause.

For setup and the current collection scope, see the [project README](../README.md) and [Dowsing evidence notes](../DOWSING-EVIDENCE.md).
