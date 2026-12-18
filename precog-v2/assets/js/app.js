window.addEventListener('dragover', function (e) { e.preventDefault(); });
window.addEventListener('drop', function (e) { e.preventDefault(); });

const { createApp, ref, computed, nextTick } = Vue;

createApp({
  components: {CopyValue: window.PrecogUi.CopyValue},
  setup() {
    function closeSettingsBackdrop(event) {
      if (event.target !== event.currentTarget) return;
      const r=event.currentTarget.getBoundingClientRect();
      if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom) event.currentTarget.close();
    }

    const darkTheme = Vue.ref(document.documentElement.dataset.theme === 'dark');
    function toggleTheme() {
      darkTheme.value = !darkTheme.value;
      document.documentElement.dataset.theme = darkTheme.value ? 'dark' : 'light';
      try { localStorage.setItem('precog-theme', document.documentElement.dataset.theme); } catch(e) {}
    }

    const {
      asArray, cleanText, joinDetails, bytesToGB, normalizeAppKey,
      appDisplayName, appPublisher, isMicrosoftApp, appVersion,
      parseWindowsVersionReg, parseCsv, splitCsvLine, normalizeProblem,
      isProblemStatus, firstMeaningfulLine, getDxDiagHeadline, getDeviceHuntInfo
    } = window.PrecogUtils;

    const importNotice=ref(''),importing=ref(false);
    const dragOver = ref(false);
    const dragCounter = ref(0);
    const loadedFileNames = ref([]);
    const loadedSourceName = ref('');
    const selectedPanel = ref('system');
    const deviceManagerView = ref('devices');
    const keyword = ref('');
    const driverFilterInput = ref(null);
    const filterProvider = ref('All');
    const filterStatus = ref('All');
    const selectedOem = ref(null);
    const selectedDevice = ref(null);
    const deviceKeyword = ref('');
    const deviceFilterInput = ref(null);
    const deviceOnlyProblem = ref(false);
    const deviceOnlyHighlighted = ref(false);
    const deviceOnlyOem = ref(false);
    const attentionTab = ref('Device');
    const selectedProblemTab = ref('problem');
    const collapsedDeviceClasses = ref({});
    const jsonFilter = ref('');
    const regFilter = ref('');

    const data = window.PrecogData;
    const legacyDrivers = ref([]), windowsDrivers = ref([]), driverScope = ref('OEM'), fileSizes=ref({});
    const dismDrivers = computed(()=>windowsDrivers.value.length ? windowsDrivers.value : legacyDrivers.value);
    const packageCounts = computed(()=>{
      const counts = new Map();
      for(const d of dismDrivers.value)counts.set(d.publishedName,(counts.get(d.publishedName)||0)+1);
      return counts;
    });
    const pnpDevices = ref([]);
    const pnpCsvDevices = ref([]);
    const problemDevices = ref([]);
    const pnpProblemDevices = ref([]);
    const pnpProblemCsvDevices = ref([]);
    const catalogMap = ref({});
    const sysInfo = ref({});
    const systemSummary = ref({});
    const collectionStatus = ref({});
    const collectionManifest = ref(null);
    const collectionManifestError = ref('');
    const runLogText = ref('');
    const rawWindowsVersionReg = ref('');
    const rawOSVersion = ref('');
    const showDecodedReg = ref(true);

    const rawDxDiagText = ref('');
    const rawPowerCfgA = ref('');
    const rawPowerCfgRequests = ref('');
    const rawPowerCfgLastWake = ref('');
    const rawPowerCfgWakeArmed = ref('');
    const rawSleepStudyText = ref('');
    const rawEnergyReportText = ref('');
    const displayAudioCameraRows = ref([]);
    const usbTypecRows = ref([]);
    const vendorRows = ref([]);
    const hardwareInventory = ref({});
    const installedAppsWin32 = ref([]);
    const installedAppsAppx = ref([]);
    const provisionedApps = ref([]);
    const startupApps = ref([]);
    const installedUpdates = ref([]);
    const servicesRows = ref([]);
    const scheduledTasksRows = ref([]);
    const showMicrosoftApps = ref(false); // Legacy compatibility; Apps v2 uses appAudienceFilter.
    const appFilterKeyword = ref('');
    const appFilterInput = ref(null);
    const appPublisherFilter = ref('All');
    const appAudienceFilter = ref('Non-Microsoft');
    const startupAppsExpanded = ref(true);
    const rawDefaultAppsText = ref('');
    const rawPowerPlanText = ref('');
    const rawIPConfigText = ref('');
    const rawPnpInterfacesText = ref('');
    const rawScheduledTasksText = ref('');
    const pnpDeviceStatus = ref([]);
    const parentDeviceRows = ref([]);
    const expandedConnectionNodes = ref({});
    const activeSystemSection = ref('overview');

    // Debug evidence: raw published OEM INF text collected by Dowsing.
    // Keyed by published name, e.g. "oem0.inf".
    const oemInfContents = ref({});
    const infViewerOpen = ref(false);
    const infViewerName = ref('');
    const infViewerContent = ref('');
    const infViewerSearch = ref('');
    const infViewerCopyLabel = ref('Copy');


    const statusOptions = ['All', 'Installed', 'No Match', 'Problem'];

    const hasData = computed(() => !!(loadedFileNames.value.length || dismDrivers.value.length || pnpDevices.value.length || pnpCsvDevices.value.length || Object.keys(systemSummary.value).length || Object.keys(sysInfo.value).length || Object.keys(hardwareInventory.value).length));

    function navClass(panel) {
      return ['px-4 py-2 rounded-xl border text-sm font-semibold', selectedPanel.value === panel ? 'bg-slate-900 text-white border-slate-900' : 'bg-white hover:bg-slate-50'].join(' ');
    }

    function normalizedOemInfName(value) {
      const name = String(value || '').split('/').pop().trim().toLowerCase();
      return /^oem\d+\.inf$/i.test(name) ? name : '';
    }

    function hasOriginalInfContent(driver) {
      const key = normalizedOemInfName(driver && driver.publishedName);
      return !!(key && Object.prototype.hasOwnProperty.call(oemInfContents.value, key));
    }

    function openInfViewer(driver) {
      const key = normalizedOemInfName(driver && driver.publishedName);
      if (!key || !Object.prototype.hasOwnProperty.call(oemInfContents.value, key)) return;
      infViewerName.value = key;
      infViewerContent.value = oemInfContents.value[key] || '';
      infViewerSearch.value = '';
      infViewerCopyLabel.value = 'Copy';
      infViewerOpen.value = true;
      nextTick(() => {
        const input = document.getElementById('infViewerSearchInput');
        if (input) input.focus();
      });
    }

    function closeInfViewer() {
      infViewerOpen.value = false;
      infViewerSearch.value = '';
    }

    async function copyInfContent() {
      const text = infViewerContent.value || '';
      if (!text) return;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        }
        infViewerCopyLabel.value = 'Copied';
      } catch (err) {
        console.error('Copy INF content failed', err);
        infViewerCopyLabel.value = 'Copy failed';
      }
      window.setTimeout(() => { infViewerCopyLabel.value = 'Copy'; }, 1400);
    }

    function escapeHtml(value) {
      return String(value || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
    }

    const infViewerRenderedContent = computed(() => {
      const raw = infViewerContent.value || '';
      const query = (infViewerSearch.value || '').trim();
      if (!query) return escapeHtml(raw);

      const escapedRaw = escapeHtml(raw);
      const escapedQuery = escapeHtml(query).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (!escapedQuery) return escapedRaw;

      try {
        return escapedRaw.replace(new RegExp(escapedQuery, 'gi'), match => `<mark class="inf-search-hit">${match}</mark>`);
      } catch (_) {
        return escapedRaw;
      }
    });

    const infViewerMatchCount = computed(() => {
      const raw = infViewerContent.value || '';
      const query = (infViewerSearch.value || '').trim();
      if (!raw || !query) return 0;
      let count = 0;
      let pos = 0;
      const haystack = raw.toLowerCase();
      const needle = query.toLowerCase();
      while ((pos = haystack.indexOf(needle, pos)) !== -1) {
        count += 1;
        pos += Math.max(needle.length, 1);
      }
      return count;
    });

    const providers = computed(() => [...new Set(dismDrivers.value.map(d => d.providerName).filter(Boolean))].sort((a, b) => a.localeCompare(b)));
    const winRegParsed = computed(() => parseWindowsVersionReg(rawWindowsVersionReg.value));
    const hiddenWinRegKeys = new Set(['DigitalProductId', 'DigitalProductId4']);

    const filteredSystemSummary = computed(() => {
      const q = jsonFilter.value.toLowerCase();
      return Object.fromEntries(Object.entries(systemSummary.value).filter(([k, v]) => !q || k.toLowerCase().includes(q) || String(v).toLowerCase().includes(q)));
    });

    const filteredWinReg = computed(() => {
      const q = regFilter.value.toLowerCase();
      return Object.fromEntries(Object.entries(winRegParsed.value).filter(([k, v]) => !hiddenWinRegKeys.has(k) && (!q || k.toLowerCase().includes(q) || String(v).toLowerCase().includes(q))));
    });

    const systemHeadline = computed(() => {
      const src = Object.keys(systemSummary.value).length ? systemSummary.value : sysInfo.value;
      return {
        model: src.SystemModel || src.Model || src.ComputerModel || src.systemModel || '',
        sku: src.SystemSKU || src.SKU || src.systemSKU || '',
        bios: src.BIOSVersion || src.BIOS || src.biosVersion || '',
        os: src.OSName || src.OSVersion || src.osName || rawOSVersion.value.split(/\r?\n/).find(Boolean) || '',
        secureBoot: src.SecureBoot || src.SecureBootState || src.secureBoot || '',
        build: [winRegParsed.value.DisplayVersion || winRegParsed.value.ReleaseId, winRegParsed.value.CurrentBuild || src.OSBuild, winRegParsed.value.UBR].filter(Boolean).join(' / ')
      };
    });

    const windowsReleaseLabel = computed(() => {
      const displayVersion = winRegParsed.value.DisplayVersion || winRegParsed.value.ReleaseId || '';
      const build = winRegParsed.value.CurrentBuild || systemSummary.value.OSBuild || '';
      const ubrRaw = winRegParsed.value.UBR || '';
      const ubr = ubrRaw ? formatRegValue('UBR', ubrRaw) : '';
      const fullBuild = [build, ubr].filter(Boolean).join('.');
      if (displayVersion && fullBuild) return `${displayVersion} · Build ${fullBuild}`;
      if (displayVersion) return displayVersion;
      if (fullBuild) return `Build ${fullBuild}`;
      return systemHeadline.value.build || 'N/A';
    });

    const secureBootClass = computed(() => {
      const v = (systemHeadline.value.secureBoot || '').toLowerCase();
      if (v.includes('on')) return 'text-emerald-600';
      if (v.includes('off')) return 'text-amber-600';
      return 'text-slate-700';
    });

    const pnpDeviceStatusMap = computed(() => {
      const map = new Map();
      pnpDeviceStatus.value.forEach(item => {
        const id = item.InstanceId || item.instanceId || item.DeviceInstanceId || '';
        if (id) map.set(id.toLowerCase(), item);
      });
      return map;
    });

    function getDeviceStatus(instanceId) {
      if (!instanceId) return null;
      return pnpDeviceStatusMap.value.get(String(instanceId).toLowerCase()) || null;
    }

    function scrollSystemSection(sectionId) {
      activeSystemSection.value = sectionId;
      requestAnimationFrame(() => {
        const el = document.getElementById('system-section-' + sectionId);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }

    const problemDevicesCombined = computed(() => {
      const map = new Map();
      const realProblemRows = pnpProblemCsvDevices.value.filter(d => !isGhostProblemRecord(d));
      [...problemDevices.value, ...pnpProblemDevices.value, ...realProblemRows].forEach((d, idx) => {
        const baseId = (d.pnpId || d.instanceId || d.InstanceId || '').toLowerCase().trim();
        const name = (d.name || d.description || d.FriendlyName || '').toLowerCase().trim();
        const problem = (d.error || d.problem || d.Problem || d.ConfigManagerErrorCode || '').toLowerCase().trim();
        const key = baseId || [name, problem].filter(Boolean).join('|') || String(idx);
        if (!map.has(key)) map.set(key, d);
      });
      return [...map.values()];
    });

    const ghostDevices = computed(() => {
      const map = new Map();
      pnpProblemCsvDevices.value.filter(isGhostProblemRecord).forEach((d, idx) => {
        const baseId = (d.pnpId || d.instanceId || d.InstanceId || '').toLowerCase().trim();
        const key = baseId || `${d.FriendlyName || d.name || d.description || 'ghost'}-${idx}`;
        if (!map.has(key)) map.set(key, d);
      });
      return [...map.values()].sort((a, b) => (a.Class || '').localeCompare(b.Class || '') || (a.FriendlyName || '').localeCompare(b.FriendlyName || ''));
    });

    const summaryCards = computed(() => {
      const packages=dismDrivers.value;
      const installed=packages.filter(d=>checkOemStatus(d).isInstalled).length;
      const inbox=packages.filter(d=>d.inbox).length;
      return {totalDrivers:packages.length,installed,inbox,problem:problemDevicesCombined.value.length};
    });


    const collectionOkCount = computed(() => Object.values(collectionStatus.value).filter(v => String(v).toUpperCase() === 'OK').length);
    const collectionMissingCount = computed(() => Object.values(collectionStatus.value).filter(v => String(v).toUpperCase() !== 'OK').length);
    const systemHealthLoadedCount = computed(() => [rawPowerCfgA.value, rawPowerCfgRequests.value, rawPowerCfgLastWake.value, rawPowerCfgWakeArmed.value, rawSleepStudyText.value].filter(Boolean).length);
    const systemInfoGeneratedTime = computed(() => {
      const hw = hardwareInventory.value || {};
      return hw.GeneratedAt || systemSummary.value.Timestamp || systemSummary.value.TimeStamp || 'N/A';
    });

    function firstConfigValue(sectionTitle) {
      const section = platformConfigurationSections.value.find(s => s.title === sectionTitle);
      if (!section || !section.rows || !section.rows.length) return 'N/A';
      const row = section.rows[0];
      return [row.name, row.detail].filter(Boolean).join(' | ') || 'N/A';
    }

    const hardwareSummaryRows = computed(() => [
      { label: 'CPU', value: firstConfigValue('CPU') },
      { label: 'Memory', value: firstConfigValue('Memory') || (systemSummary.value.TotalPhysicalMemoryGB ? `${systemSummary.value.TotalPhysicalMemoryGB} GB` : 'N/A') },
      { label: 'Storage', value: firstConfigValue('Storage') },
      { label: 'Graphics', value: firstConfigValue('Graphics') },
      { label: 'Display', value: firstConfigValue('Display / Panel') },
      { label: 'Battery', value: firstConfigValue('Battery') }
    ]);

    const finalFilteredDrivers = computed(() => {
      const q = keyword.value.toLowerCase();
      return dismDrivers.value.filter(d => {
        if(driverScope.value==='OEM'&&d.inbox||driverScope.value==='Inbox'&&!d.inbox)return false;
        const providerMatch = filterProvider.value === 'All' || d.providerName === filterProvider.value;
        const st = checkOemStatus(d);
        const signer = getSignerSummary(d).toLowerCase();
        const matched = getMatchedPnpDevices(d);
        const searchText = [getCatalogFileName(d),d.publishedName, d.originalName, d.providerName, d.version, signer, ...matched.map(m => [m.description, m.instanceId, m.deviceClass, (m.hwids || []).join(' ')].join(' '))].join(' ').toLowerCase();
        const keywordMatch = !q || searchText.includes(q);
        let statusMatch = true;
        if (filterStatus.value === 'Installed') statusMatch = st.isInstalled;
        if (filterStatus.value === 'No Match') statusMatch = !st.hasDevice;
        if (filterStatus.value === 'Problem') statusMatch = st.isProblem;
        return providerMatch && keywordMatch && statusMatch;
      }).sort((a, b) => {
        const na = parseInt((a.publishedName || '').replace(/\D/g, ''), 10);
        const nb = parseInt((b.publishedName || '').replace(/\D/g, ''), 10);
        if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
        return (a.publishedName || '').localeCompare(b.publishedName || '');
      });
    });

    const matchedPnpDevices = computed(() => selectedOem.value ? getMatchedPnpDevices(selectedOem.value) : []);

    const fullDeviceList = computed(() => {
      const map = new Map();
      pnpCsvDevices.value.forEach(r => {
        const id = r.InstanceId || r.instanceId || '';
        if (!id) return;
        const ghost = isGhostProblemRecord(r);
        map.set(id.toLowerCase(), {
          name: r.FriendlyName || r.Name || 'Unknown Device',
          instanceId: id,
          className: r.Class || 'Unknown',
          status: r.Status || '',
          problem: normalizeProblem(r.Problem || r.ConfigManagerErrorCode || ''),
          isProblem: !ghost && isProblemStatus(r.Status, r.Problem, r.ConfigManagerErrorCode),
          isGhost: ghost,
          hwids: [],
          matchingDrivers: [],
          activeDriver: '',
          activeDriverStatus: '',
          signer: '',
          version: '',
          deviceStatus: getDeviceStatus(id)
        });
      });

      pnpProblemCsvDevices.value.filter(isGhostProblemRecord).forEach(r => {
        const id = r.InstanceId || r.instanceId || '';
        if (!id) return;
        const old = map.get(id.toLowerCase()) || {};
        map.set(id.toLowerCase(), {
          ...old,
          name: old.name || r.FriendlyName || r.Name || 'Unknown Device',
          instanceId: old.instanceId || id,
          className: old.className || r.Class || 'Ghost Device',
          status: old.status || r.Status || 'Unknown',
          problem: old.problem || r.Problem || r.ConfigManagerErrorCode || 'CM_PROB_PHANTOM',
          isProblem: old.isProblem || false,
          isGhost: true,
          hwids: old.hwids || [],
          matchingDrivers: old.matchingDrivers || [],
          activeDriver: old.activeDriver || '',
          activeDriverStatus: old.activeDriverStatus || '',
          signer: old.signer || '',
          version: old.version || '',
          deviceStatus: getDeviceStatus(old.instanceId || id)
        });
      });
      pnpDevices.value.forEach(dev => {
        const id = dev.instanceId || '';
        if (!id) return;
        const active = data.resolve(dev,getDeviceStatus(id));
        const problem = getProblemData(id);
        const base = map.get(id.toLowerCase()) || {};
        map.set(id.toLowerCase(), {
          name: dev.description || base.name || 'Unknown Device',
          instanceId: id,
          className: dev.deviceClass || base.className || 'Unknown',
          status: base.status || '',
          problem: problem ? (problem.error || problem.problem || problem.Problem || problem.ConfigManagerErrorCode || '') : (base.problem || ''),
          isProblem: !!problem || !!base.isProblem,
          isGhost: !!base.isGhost,
          hwids: dev.hwids || base.hwids || [],
          matchingDrivers: dev.matchingDrivers || [],
          activeDriver: active.name,
          publishedDriverName: dev.publishedDriverName || '',
          activeDriverStatus: active.status,
          bindingConflict: active.conflict, bindingReason: active.reason, bestDriver: active.best,
          signer: active.signer || '',
          version: active.ver || '',
          deviceStatus: getDeviceStatus(id)
        });
      });
      for (const item of map.values()) {
        if (!item.activeDriverStatus && item.deviceStatus?.DriverInfPath) {
          const binding=data.resolve(item,item.deviceStatus);
          Object.assign(item,{activeDriver:binding.name,version:binding.ver,activeDriverStatus:binding.status});
        }
      }
      return [...map.values()].sort((a, b) => (a.className || '').localeCompare(b.className || '') || (a.name || '').localeCompare(b.name || ''));
    });

    const filteredDeviceGroups = computed(() => {
      const q = deviceKeyword.value.toLowerCase();
      const groups = new Map();
      fullDeviceList.value.forEach(dev => {
        if (deviceOnlyProblem.value && !dev.isProblem) return;
        if (deviceOnlyHighlighted.value && !isHighlightedDevice(dev)) return;
        if (deviceOnlyOem.value && !isOemInstalled(dev)) return;
        const text = [dev.name, dev.instanceId, dev.className, dev.status, dev.problem, dev.activeDriver, dev.signer, dev.version, (dev.matchingDrivers || []).map(d => d.ver || d.version || '').join(' '), (dev.hwids || []).join(' ')].join(' ').toLowerCase();
        if (q && !text.includes(q)) return;
        const cls = dev.className || 'Unknown';
        if (!groups.has(cls)) groups.set(cls, []);
        groups.get(cls).push(dev);
      });
      return [...groups.entries()].map(([className, devices]) => ({ className, devices })).sort((a, b) => a.className.localeCompare(b.className));
    });


    const connectionTopology = computed(() => {
      const detailsById = new Map(
        fullDeviceList.value
          .filter(dev => dev && dev.instanceId)
          .map(dev => [String(dev.instanceId).toLowerCase(), dev])
      );

      const nodes = new Map();

      function ensureNode(instanceId, fallback = {}) {
        const id = String(instanceId || '').trim();
        if (!id) return null;
        const key = id.toLowerCase();
        if (!nodes.has(key)) {
          const detail = detailsById.get(key);
          nodes.set(key, {
            key,
            instanceId: id,
            parentKey: '',
            parentInstanceId: '',
            name: (detail && detail.name) || fallback.name || fallback.FriendlyName || id,
            className: (detail && detail.className) || fallback.className || fallback.Class || 'Unknown',
            status: (detail && detail.status) || fallback.status || fallback.Status || '',
            problem: (detail && detail.problem) || normalizeProblem(fallback.Problem || fallback.ConfigManagerErrorCode || ''),
            isProblem: detail ? !!detail.isProblem : isProblemStatus(fallback.Status, fallback.Problem, fallback.ConfigManagerErrorCode),
            isGhost: detail ? !!detail.isGhost : isGhostProblemRecord(fallback),
            device: detail || null,
            children: [],
            synthetic: !detail
          });
        } else {
          const node = nodes.get(key);
          const detail = detailsById.get(key);
          if (detail) {
            node.device = detail;
            node.name = detail.name || node.name;
            node.className = detail.className || node.className;
            node.status = detail.status || node.status;
            node.problem = detail.problem || node.problem;
            node.isProblem = !!detail.isProblem;
            node.isGhost = !!detail.isGhost;
            node.synthetic = false;
          }
        }
        return nodes.get(key);
      }

      parentDeviceRows.value.forEach(row => {
        const childId = row.InstanceId || row.instanceId || '';
        if (!childId) return;

        const node = ensureNode(childId, row);
        if (!node) return;

        const parentId = String(row.ParentInstanceId || row.parentInstanceId || '').trim();
        if (parentId && parentId.toLowerCase() !== node.key) {
          const parent = ensureNode(parentId, { FriendlyName: parentId, Class: 'Connection Root' });
          if (parent) {
            node.parentKey = parent.key;
            node.parentInstanceId = parent.instanceId;
          }
        }
      });

      // Include loaded devices even if the parent collector did not return a row for one.
      fullDeviceList.value.forEach(dev => {
        if (dev && dev.instanceId) ensureNode(dev.instanceId, dev);
      });

      nodes.forEach(node => { node.children = []; });
      const roots = [];

      nodes.forEach(node => {
        const parent = node.parentKey ? nodes.get(node.parentKey) : null;
        if (parent && parent.key !== node.key) {
          parent.children.push(node);
        } else {
          roots.push(node);
        }
      });

      const sortNodes = list => {
        list.sort((a, b) =>
          String(a.className || '').localeCompare(String(b.className || '')) ||
          String(a.name || '').localeCompare(String(b.name || '')) ||
          String(a.instanceId || '').localeCompare(String(b.instanceId || ''))
        );
        list.forEach(node => sortNodes(node.children));
      };
      sortNodes(roots);

      return {
        nodes,
        roots,
        edgeCount: [...nodes.values()].filter(node => !!node.parentKey).length,
        collectedCount: parentDeviceRows.value.length
      };
    });

    function connectionNodeMatches(node) {
      if (!node) return false;
      const dev = node.device || node;
      if (deviceOnlyProblem.value && !node.isProblem) return false;
      if (deviceOnlyHighlighted.value && !isHighlightedDevice(dev)) return false;
      if (deviceOnlyOem.value && !isOemInstalled(dev)) return false;

      const q = deviceKeyword.value.toLowerCase();
      if (!q) return true;

      const text = [
        node.name,
        node.instanceId,
        node.parentInstanceId,
        node.className,
        node.status,
        node.problem,
        dev.activeDriver,
        dev.signer,
        dev.version,
        ...(dev.matchingDrivers || []).map(d => d.ver || d.version || ''),
        ...(dev.hwids || [])
      ].filter(Boolean).join(' ').toLowerCase();

      return text.includes(q);
    }

    const connectionFilterActive = computed(() =>
      !!deviceKeyword.value || deviceOnlyProblem.value || deviceOnlyHighlighted.value || deviceOnlyOem.value
    );

    const connectionVisibleKeys = computed(() => {
      if (!connectionFilterActive.value) return null;

      const visible = new Set();
      const topology = connectionTopology.value;

      topology.nodes.forEach(node => {
        if (!connectionNodeMatches(node)) return;

        let current = node;
        const visited = new Set();
        while (current && !visited.has(current.key)) {
          visited.add(current.key);
          visible.add(current.key);
          current = current.parentKey ? topology.nodes.get(current.parentKey) : null;
        }
      });

      return visible;
    });

    function isConnectionExpanded(node, depth = 0) {
      if (!node) return false;
      if (connectionFilterActive.value) return true;
      if (Object.prototype.hasOwnProperty.call(expandedConnectionNodes.value, node.key)) {
        return !!expandedConnectionNodes.value[node.key];
      }
      // Give the user an immediately useful topology without flooding the page.
      return depth < 2;
    }

    function toggleConnectionNode(node, depth = 0) {
      if (!node || !node.children || !node.children.length) return;
      expandedConnectionNodes.value = {
        ...expandedConnectionNodes.value,
        [node.key]: !isConnectionExpanded(node, depth)
      };
    }

    const connectionTreeRows = computed(() => {
      if (!parentDeviceRows.value.length) return [];

      const rows = [];
      const visible = connectionVisibleKeys.value;
      const visited = new Set();

      function walk(node, depth) {
        if (!node || visited.has(node.key)) return;
        if (visible && !visible.has(node.key)) return;

        visited.add(node.key);
        rows.push({
          ...node,
          depth,
          hasChildren: !!(node.children && node.children.length),
          expanded: isConnectionExpanded(node, depth)
        });

        if (node.children && node.children.length && isConnectionExpanded(node, depth)) {
          node.children.forEach(child => walk(child, depth + 1));
        }
      }

      connectionTopology.value.roots.forEach(root => walk(root, 0));
      return rows;
    });

    function getParentConnection(instanceId) {
      const key = String(instanceId || '').toLowerCase();
      if (!key) return null;
      const node = connectionTopology.value.nodes.get(key);
      if (!node || !node.parentKey) return null;
      return connectionTopology.value.nodes.get(node.parentKey) || null;
    }

    function selectConnectionDevice(node) {
      if (!node) return;
      if (node.device) {
        selectedDevice.value = node.device;
        return;
      }

      selectedDevice.value = {
        name: node.name || 'Unknown Device',
        instanceId: node.instanceId || '',
        className: node.className || 'Unknown',
        status: node.status || '',
        problem: node.problem || '',
        isProblem: !!node.isProblem,
        isGhost: !!node.isGhost,
        activeDriver: '',
        activeDriverStatus: '',
        signer: '',
        version: '',
        hwids: [],
        matchingDrivers: [],
        deviceStatus: getDeviceStatus(node.instanceId)
      };
    }

    const disabledDevices = computed(() => fullDeviceList.value.filter(dev => {
      const statusText = [
        dev.status,
        dev.problem,
        dev.deviceStatus && dev.deviceStatus.ProblemName,
        dev.deviceStatus && dev.deviceStatus.ProblemCode,
        dev.deviceStatus && dev.deviceStatus.ConfigManagerErrorCode
      ].filter(v => v !== undefined && v !== null).join(' ');
      return /CM_PROB_DISABLED|\bdisabled\b/i.test(statusText) || /(^|\D)22(\D|$)/.test(statusText);
    }));

    const powerRequestStatus = computed(() => {
      const text = rawPowerCfgRequests.value.trim();
      if (!text) return 'Not Available';
      const normalized = text.toLowerCase();
      const hasActiveRequest = /\[[^\]]+\]/.test(text) ||
        /(?:display|system|awaymode|execution|perfboost|activelockscreen):\s*(?!none\b)[^\r\n]+/i.test(text);
      if (hasActiveRequest) return 'Warning';
      if (normalized.includes('none') || normalized.includes('無')) return 'Available';
      return 'Available';
    });

    function healthStatusClass(status) {
      if (status === 'Available') return 'bg-emerald-100 text-emerald-700';
      if (status === 'Warning') return 'bg-amber-100 text-amber-700';
      if (status === 'Error') return 'bg-red-100 text-red-700';
      return 'bg-slate-100 text-slate-600';
    }

    const platformHealthCards = computed(() => {
      const wakeAvailable = !!(rawPowerCfgLastWake.value || rawPowerCfgWakeArmed.value);
      const reportCount = [rawSleepStudyText.value, rawEnergyReportText.value].filter(Boolean).length;
      return [
        {
          title: 'Sleep Capability',
          status: rawPowerCfgA.value ? 'Available' : 'Not Available',
          value: rawPowerCfgA.value ? 'Sleep states collected' : 'No capability data',
          detail: rawPowerCfgA.value ? firstMeaningfulLine(rawPowerCfgA.value) : 'powercfg /a was not found in the loaded source.',
          cardClass: rawPowerCfgA.value ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50',
          labelClass: rawPowerCfgA.value ? 'text-emerald-600' : 'text-slate-400'
        },
        {
          title: 'Power Requests',
          status: powerRequestStatus.value,
          value: powerRequestStatus.value === 'Warning' ? 'Active request detected' : (rawPowerCfgRequests.value ? 'No blocking request detected' : 'No request data'),
          detail: rawPowerCfgRequests.value ? firstMeaningfulLine(rawPowerCfgRequests.value) : 'powercfg /requests was not found in the loaded source.',
          cardClass: powerRequestStatus.value === 'Warning' ? 'border-amber-200 bg-amber-50' : (rawPowerCfgRequests.value ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50'),
          labelClass: powerRequestStatus.value === 'Warning' ? 'text-amber-600' : (rawPowerCfgRequests.value ? 'text-emerald-600' : 'text-slate-400')
        },
        {
          title: 'Wake Information',
          status: wakeAvailable ? 'Available' : 'Not Available',
          value: wakeAvailable ? 'Wake data collected' : 'No wake data',
          detail: rawPowerCfgLastWake.value ? firstMeaningfulLine(rawPowerCfgLastWake.value) : (rawPowerCfgWakeArmed.value ? firstMeaningfulLine(rawPowerCfgWakeArmed.value) : 'Wake source and wake-armed data were not found.'),
          cardClass: wakeAvailable ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50',
          labelClass: wakeAvailable ? 'text-emerald-600' : 'text-slate-400'
        },
        {
          title: 'Power Reports',
          status: reportCount ? 'Available' : 'Not Available',
          value: `${reportCount} / 2 reports available`,
          detail: 'SleepStudy and Energy Report availability.',
          cardClass: reportCount ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50',
          labelClass: reportCount ? 'text-emerald-600' : 'text-slate-400'
        }
      ];
    });



















    function normalizeAppPublisher(name, rawPublisher, packageName = '') {
      const raw = cleanText(rawPublisher);
      const haystack = [name, raw, packageName].filter(Boolean).join(' ').toLowerCase();

      // Curated normalization for common ODM/OEM software publishers.
      if (/microsoft|windowsapps|edgeupdate|onedrive|securityhealth/.test(haystack)) return 'Microsoft';
      if (/giga[- ]?byte|gigabyte|gimate|aorus/.test(haystack)) return 'GIGABYTE';
      if (/nvidia/.test(haystack)) return 'NVIDIA';
      if (/advancedmicrodevices|advanced micro devices|amdradeon|amd radeon|\bamd\b/.test(haystack)) return 'AMD';
      if (/realtek/.test(haystack)) return 'Realtek';
      if (/dolby/.test(haystack)) return 'Dolby';
      if (/a-volute|avolute|nahimic/.test(haystack)) return 'A-Volute';
      if (/intel/.test(haystack)) return 'Intel';

      // Appx certificate publishers can be GUID-like CN values. Keep those out of the main UI.
      if (!raw) return 'Other / Unknown';
      const guidCn = /^CN\s*=\s*[\{(]?[0-9a-f-]{20,}[\})]?$/i.test(raw);
      if (guidCn) return 'Other / Unknown';

      // For human-readable certificate subjects prefer O=, then CN=.
      const orgMatch = raw.match(/(?:^|,)\s*O\s*=\s*"?([^",]+(?:\s+[^",]+)*)"?/i);
      if (orgMatch && orgMatch[1]) return orgMatch[1].trim();
      const cnMatch = raw.match(/^CN\s*=\s*"?([^",]+(?:\s+[^",]+)*)"?/i);
      if (cnMatch && cnMatch[1] && !/^[0-9a-f-]{20,}$/i.test(cnMatch[1].trim())) return cnMatch[1].trim();
      return raw;
    }

    const allCombinedInstalledApps = computed(() => {
      const map = new Map();

      function addApp(row, source) {
        const name = appDisplayName(row);
        const version = appVersion(row);
        const rawPublisher = appPublisher(row);
        const family = row.PackageFamilyName || row.PackageName || row.PackageFullName || row.PSChildName || '';
        const packageName = row.PackageFullName || row.PackageName || row.PackageFamilyName || '';
        const key = normalizeAppKey(name || family);
        if (!key) return;

        const current = map.get(key);
        const displayPublisher = normalizeAppPublisher(name, rawPublisher, packageName || family);
        const item = {
          name,
          version,
          publisher: displayPublisher,
          displayPublisher,
          rawPublisher,
          source,
          packageName,
          installLocation: row.InstallLocation || '',
          raw: row,
          isMicrosoft: displayPublisher === 'Microsoft'
        };

        if (!current) {
          map.set(key, item);
        } else {
          const sources = new Set(String(current.source).split(' + ').concat(source));
          current.source = [...sources].filter(Boolean).join(' + ');
          current.version = current.version || version;
          current.rawPublisher = current.rawPublisher || rawPublisher;
          current.packageName = current.packageName || item.packageName;
          current.installLocation = current.installLocation || item.installLocation;
          if (current.displayPublisher === 'Other / Unknown' && displayPublisher !== 'Other / Unknown') {
            current.displayPublisher = displayPublisher;
            current.publisher = displayPublisher;
          }
          current.isMicrosoft = current.displayPublisher === 'Microsoft';
        }
      }

      installedAppsWin32.value.forEach(r => addApp(r, 'Win32'));
      installedAppsAppx.value.forEach(r => addApp(r, 'Appx'));
      provisionedApps.value.forEach(r => addApp(r, 'Provisioned'));

      return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
    });

    const appPublisherOptions = computed(() => {
      const preferred = ['GIGABYTE', 'AMD', 'NVIDIA', 'Intel', 'Realtek', 'Dolby', 'A-Volute', 'Microsoft', 'Other / Unknown'];
      const found = [...new Set(allCombinedInstalledApps.value.map(app => app.displayPublisher).filter(Boolean))];
      return found.sort((a, b) => {
        const ai = preferred.indexOf(a), bi = preferred.indexOf(b);
        if (ai !== -1 || bi !== -1) {
          if (ai === -1) return 1;
          if (bi === -1) return -1;
          return ai - bi;
        }
        return a.localeCompare(b);
      });
    });

    const combinedInstalledApps = computed(() => {
      const q = appFilterKeyword.value.trim().toLowerCase();
      return allCombinedInstalledApps.value.filter(app => {
        const audienceMatch = appAudienceFilter.value === 'All'
          || (appAudienceFilter.value === 'Microsoft' ? app.isMicrosoft : !app.isMicrosoft);
        const publisherMatch = appPublisherFilter.value === 'All' || app.displayPublisher === appPublisherFilter.value;
        const searchText = [
          app.name, app.version, app.displayPublisher, app.rawPublisher, app.source,
          app.packageName, app.installLocation
        ].filter(Boolean).join(' ').toLowerCase();
        const keywordMatch = !q || searchText.includes(q);
        return audienceMatch && publisherMatch && keywordMatch;
      });
    });

    function setAppAudience(value) {
      appAudienceFilter.value = value;
      appPublisherFilter.value = 'All';
    }

    function clearAppFilter() {
      appFilterKeyword.value = '';
      nextTick(() => appFilterInput.value?.focus());
    }

    const allStartupApps = computed(() => startupApps.value
      .map(r => {
        const displayPublisher = normalizeAppPublisher(r.Name || '', r.Command || '', r.Location || '');
        return { ...r, displayPublisher, isMicrosoft: displayPublisher === 'Microsoft' };
      })
      .sort((a, b) => String(a.Name || '').localeCompare(String(b.Name || ''))));

    // Startup is a behavior view and intentionally stays independent from Installed Apps filters.
    const filteredStartupApps = computed(() => allStartupApps.value);

    const appsOverviewCards = computed(() => [
      { title: 'Installed Applications', count: allCombinedInstalledApps.value.length, subtitle: 'Merged and deduplicated' },
      { title: 'Startup Applications', count: allStartupApps.value.length, subtitle: 'Configured startup entries' },
      { title: 'Non-Microsoft Applications', count: allCombinedInstalledApps.value.filter(app => !app.isMicrosoft).length, subtitle: 'OEM and third-party software' },
      { title: 'Microsoft Applications', count: allCombinedInstalledApps.value.filter(app => app.isMicrosoft).length, subtitle: 'Microsoft software' }
    ]);

    const operationsLogCards = computed(() => [
      { title: 'Installed Updates', count: installedUpdates.value.length, kind: 'table' },
      { title: 'Services', count: servicesRows.value.length, kind: 'table' },
      { title: 'Startup Apps', count: startupApps.value.length, kind: 'table' },
      { title: 'Scheduled Tasks', count: scheduledTasksRows.value.length, kind: 'table' },
      { title: 'Power Plan', count: rawPowerPlanText.value ? rawPowerPlanText.value.split(/\r?\n/).filter(Boolean).length : 0, kind: 'text' },
      { title: 'IPConfig', count: rawIPConfigText.value ? rawIPConfigText.value.split(/\r?\n/).filter(Boolean).length : 0, kind: 'text' },
      { title: 'PnP Interfaces', count: rawPnpInterfacesText.value ? rawPnpInterfacesText.value.split(/\r?\n/).filter(Boolean).length : 0, kind: 'text' },
      { title: 'Default Apps', count: rawDefaultAppsText.value ? rawDefaultAppsText.value.split(/\r?\n/).filter(Boolean).length : 0, kind: 'text' }
    ]);

    function makeConfigRow(name, details = [], meta = []) {
      return {
        name: cleanText(name) || 'Unknown',
        detail: joinDetails(details),
        meta: joinDetails(meta)
      };
    }

    const platformConfigurationSections = computed(() => {
      const hw = hardwareInventory.value || {};
      const sections = [];

      const cpuRows = asArray(hw.CPU).map(cpu => makeConfigRow(
        cpu.Name,
        [cpu.NumberOfCores && cpu.NumberOfLogicalProcessors ? `${cpu.NumberOfCores}C / ${cpu.NumberOfLogicalProcessors}T` : (cpu.Cores && cpu.Threads ? `${cpu.Cores}C / ${cpu.Threads}T` : ''), cpu.MaxClockSpeed ? `${cpu.MaxClockSpeed} MHz` : (cpu.MaxClockMHz ? `${cpu.MaxClockMHz} MHz` : ''), cpu.Manufacturer],
        [cpu.SocketDesignation || cpu.Socket]
      ));
      sections.push({ title: 'CPU', badge: cpuRows.length ? `${cpuRows.length}` : '0', rows: cpuRows, wide: false });

      const mem = hw.Memory || {};
      const memoryRows = asArray(mem.Modules).map(m => makeConfigRow(
        [m.Manufacturer, m.PartNumber].filter(Boolean).join(' ') || m.Slot || m.Bank,
        [m.CapacityGB ? `${m.CapacityGB} GB` : bytesToGB(m.Capacity), m.ConfiguredClockSpeedMHz ? `${m.ConfiguredClockSpeedMHz} MHz` : (m.ConfiguredClockSpeed ? `${m.ConfiguredClockSpeed} MHz` : (m.SpeedMHz ? `${m.SpeedMHz} MHz` : (m.Speed ? `${m.Speed} MHz` : ''))), m.Slot || m.Bank],
        [m.SerialNumber]
      ));
      sections.push({ title: 'Memory', badge: mem.TotalGB ? `${mem.TotalGB} GB` : `${memoryRows.length}`, rows: memoryRows, wide: false });

      const storage = hw.Storage || {};
      const storageRows = asArray(storage.PhysicalDisks).map(d => makeConfigRow(
        d.FriendlyName || d.Model,
        [d.SizeGB ? `${d.SizeGB} GB` : bytesToGB(d.Size), d.BusType || d.InterfaceType, d.MediaType, d.HealthStatus],
        [d.SerialNumber]
      ));
      sections.push({ title: 'Storage', badge: storageRows.length ? `${storageRows.length}` : '0', rows: storageRows, wide: true });

      const display = hw.Display || {};
      const monitorRows = asArray(display.Monitors).map(m => makeConfigRow(
        m.DisplayName || m.UserFriendlyName || m.Model || [m.Manufacturer, m.PanelCode || m.ProductCode || m.ManufacturerCode].filter(Boolean).join(' ') || 'Monitor',
        [m.Active === true ? 'Active' : (m.Active === false ? 'Inactive' : ''), m.Manufacturer || m.ManufacturerCode, m.Model || m.PanelCode || m.ProductCode],
        [m.InstanceName]
      ));
      sections.push({ title: 'Display / Panel', badge: monitorRows.length ? `${monitorRows.length}` : '0', rows: monitorRows, wide: false });

      const gpuRows = asArray(hw.Graphics).map(g => makeConfigRow(
        g.Name,
        [g.DriverVersion, g.VideoProcessor, g.AdapterRAMGB ? `${g.AdapterRAMGB} GB VRAM` : '', g.CurrentHorizontalResolution && g.CurrentVerticalResolution ? `${g.CurrentHorizontalResolution}x${g.CurrentVerticalResolution}` : ''],
        [g.PNPDeviceID]
      ));
      sections.push({ title: 'Graphics', badge: gpuRows.length ? `${gpuRows.length}` : '0', rows: gpuRows, wide: true });

      const system = hw.System || {};
      const firmwareRows = [makeConfigRow(
        [system.Manufacturer, system.BaseBoardProduct].filter(Boolean).join(' ') || system.Model || 'Motherboard / Firmware',
        [system.BaseBoardVersion ? `Board ${system.BaseBoardVersion}` : '', system.BIOSVersion ? `BIOS ${system.BIOSVersion}` : '', system.BIOSReleaseDate ? `Released ${system.BIOSReleaseDate}` : ''],
        [system.SystemSKU, system.SecureBoot ? `Secure Boot: ${system.SecureBoot}` : '']
      )].filter(r => r.name !== 'Unknown' || r.detail || r.meta);
      sections.push({ title: 'Motherboard / Firmware', badge: firmwareRows.length ? `${firmwareRows.length}` : '0', rows: firmwareRows, wide: false });

      const network = hw.Network || {};
      const lanSource = asArray(network.LAN).length ? asArray(network.LAN) : asArray(network.Adapters).filter(n => String(n.Type || '').toUpperCase() === 'LAN');
      const networkRows = lanSource.map(n => makeConfigRow(
        n.DisplayName || n.InterfaceDescription || n.NetConnectionID || n.Name,
        [n.Type || 'LAN', n.Status, n.LinkSpeed, n.Manufacturer, n.NetEnabled === true ? 'Enabled' : (n.NetEnabled === false ? 'Disabled' : '')],
        [n.MacAddress || n.MACAddress, n.InterfaceGuid, n.PNPDeviceID]
      ));
      sections.push({ title: 'Wired Network', badge: networkRows.length ? `${networkRows.length}` : '0', rows: networkRows, wide: true });

      const wlanSource = asArray(network.WLAN).length ? asArray(network.WLAN) : asArray(network.Adapters).filter(n => String(n.Type || '').toUpperCase() === 'WLAN');
      const wirelessRows = wlanSource.map(n => makeConfigRow(
        n.DisplayName || n.InterfaceDescription || n.NetConnectionID || n.Name,
        ['WLAN', n.Status, n.LinkSpeed, n.Manufacturer, n.NetEnabled === true ? 'Enabled' : (n.NetEnabled === false ? 'Disabled' : '')],
        [n.MacAddress || n.MACAddress, n.InterfaceGuid, n.PNPDeviceID]
      ));
      asArray(network.Bluetooth).forEach(b => wirelessRows.push(makeConfigRow(
        b.FriendlyName || b.Name || 'Bluetooth Adapter',
        ['Bluetooth', b.Status, b.Problem],
        [b.InstanceId]
      )));
      sections.push({ title: 'Wireless', badge: wirelessRows.length ? `${wirelessRows.length}` : '0', rows: wirelessRows, wide: false });

      // System Configuration is a functional inventory, not a raw PnP dump.
      // Keep only devices that clearly represent the requested hardware function.
      const audioRows = asArray(hw.Audio)
        .filter(a => {
          const name = cleanText(a.FriendlyName || a.Name).toLowerCase();
          const cls = cleanText(a.Class).toLowerCase();
          const id = cleanText(a.InstanceId).toLowerCase();
          const clearlyAudio = /audio|sound|smart sound|realtek|dolby|hdaudio|intelaudio/.test(`${name} ${cls} ${id}`);
          const unrelated = /high precision event timer|system timer|enumerator|root complex|pci express root|acpi x64-based pc/.test(name);
          return clearlyAudio && !unrelated;
        })
        .map(a => makeConfigRow(
          a.FriendlyName || a.Name,
          [a.Status, a.Problem],
          [a.InstanceId]
        ));
      sections.push({ title: 'Audio', badge: audioRows.length ? `${audioRows.length}` : '0', rows: audioRows, wide: audioRows.length > 2 });

      const cameraRows = asArray(hw.Camera)
        .filter(c => {
          const name = cleanText(c.FriendlyName || c.Name).toLowerCase();
          const cls = cleanText(c.Class).toLowerCase();
          const id = cleanText(c.InstanceId).toLowerCase();
          const clearlyCamera = /camera|webcam|imaging|image/.test(`${name} ${cls}`) || cls === 'camera' || cls === 'image';
          const genericChildOrPlatform = /acpi x64-based pc|i2c hid device|usb input device|hid-compliant|composite device|root hub|enumerator/.test(name);
          const cameraIdentity = /camera|webcam|ir camera|rgb camera/.test(name) || /camera|image/.test(cls) || /vid_[0-9a-f]{4}.*pid_[0-9a-f]{4}/.test(id);
          return clearlyCamera && cameraIdentity && !genericChildOrPlatform;
        })
        .map(c => makeConfigRow(
          c.FriendlyName || c.Name,
          [c.Status, c.Problem],
          [c.InstanceId]
        ));
      sections.push({ title: 'Camera', badge: cameraRows.length ? `${cameraRows.length}` : '0', rows: cameraRows, wide: false });

      const batteryRows = asArray(hw.Battery).map(b => makeConfigRow(
        b.Name || b.DeviceID,
        [b.Manufacturer, b.EstimatedChargeRemaining !== null && b.EstimatedChargeRemaining !== undefined ? `${b.EstimatedChargeRemaining}%` : '', b.BatteryStatus ? `Status ${b.BatteryStatus}` : ''],
        [b.DeviceID]
      ));
      sections.push({ title: 'Battery', badge: batteryRows.length ? `${batteryRows.length}` : '0', rows: batteryRows, wide: false });

      const input = hw.Input || {};
      const inputRows = asArray(input.HID).slice(0, 50).map(i => makeConfigRow(
        i.FriendlyName,
        [i.Class, i.Status, i.Problem],
        [i.InstanceId]
      ));
      sections.push({ title: 'Input / HID', badge: inputRows.length ? `${inputRows.length}` : '0', rows: inputRows, wide: true });

      const usbRows = asArray(hw.USB).slice(0, 80).map(u => makeConfigRow(
        u.FriendlyName,
        [u.Class, u.Status, u.Problem],
        [u.InstanceId]
      ));
      sections.push({ title: 'USB', badge: usbRows.length ? `${usbRows.length}` : '0', rows: usbRows, wide: true });

      const tpm = asArray(hw.Security && hw.Security.TPM)[0] || asArray(hw.TPM)[0];
      const securityRows = tpm ? [makeConfigRow('TPM', [tpm.TpmPresent ? 'Present' : 'Not present', tpm.TpmReady ? 'Ready' : 'Not ready', tpm.ManufacturerIdTxt, tpm.SpecVersion], [tpm.ManufacturerVersion])] : [];
      sections.push({ title: 'Security', badge: securityRows.length ? `${securityRows.length}` : '0', rows: securityRows, wide: false });

      return sections;
    });

    const platformConfigurationHeadline = computed(() => {
      const hw = hardwareInventory.value || {};
      const system = hw.System || {};
      return {
        model: [system.Manufacturer, system.Model].filter(Boolean).join(' ') || system.SystemSKU || 'N/A',
        sku: system.SystemSKU || 'N/A',
        bios: system.BIOSVersion || 'N/A',
        generatedAt: hw.Timestamp || hw.GeneratedAt || 'N/A'
      };
    });

    function resetTool() { location.reload(); }
    function onDragEnter(e) { if(abApi.visible.value)return; if (e && e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { dragCounter.value += 1; dragOver.value = true; } }
    function onDragOver(e) { if(abApi.visible.value)return; if(!e?.dataTransfer||![...e.dataTransfer.types].includes('Files'))return; if (e && e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; dragOver.value = true; }
    function onDragLeave() { dragCounter.value -= 1; if (dragCounter.value <= 0) { dragCounter.value = 0; dragOver.value = false; } }
    function handleBatchUpload(e) { const files = Array.from((e.target && e.target.files) || []); if (files.length) routeFiles(files); if (e && e.target) e.target.value = ""; }
    function openFolderPicker() {
      const input = document.getElementById('folderInput');
      if (input) input.click();
    }
    function openLogPicker(){document.getElementById('logInput')?.click();}
    function openZipPicker() {
      const input = document.getElementById('zipInput');
      if (input) input.click();
    }
    function handleZipUpload(e) {
      const files = Array.from((e.target && e.target.files) || []);
      if (files.length) routeFiles(files);
      if (e && e.target) e.target.value = "";
    }
    function handleDrop(e) { dragCounter.value = 0; dragOver.value = false; const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []); if (files.length) routeFiles(files); }

    async function processInputFiles(files) {
      if(importing.value||localDump.busy.value){importNotice.value='正在讀取或分析，請完成後再匯入。';return;}
      importing.value=true;importNotice.value='';
      try{
       if(files.some(f=>/\.evtx$/i.test(f.name))&&!await localDump.ensureConnected()){
        importNotice.value='這些 EVTX 尚未匯入，目前資料已保留。'+localDump.connectionHelp.value;return;
       }
       const zipFiles=files.filter(f=>/\.zip$/i.test(f.name||'')),normalFiles=files.filter(f=>!/\.zip$/i.test(f.name||''));
       if(zipFiles.length>1||(zipFiles.length&&normalFiles.length))throw Error('一次請開啟一份 ZIP；其他 Log 可於開啟後補充。');
       const inputZip=zipFiles.length?await JSZip.loadAsync(zipFiles[0]):null;
       resetCaseData();
       if(normalFiles.length)await processFiles(normalFiles);
       if(inputZip)await processZipFile(zipFiles[0],inputZip);
       abApi.current(zipFiles[0]||null);
       studio.routeInitial();
       if(debug.errors.value.length)importNotice.value='部分檔案未讀取：'+debug.errors.value.map(e=>e.source+' — '+e.reason).join('；');
      }catch(e){importNotice.value='匯入失敗：'+e.message;}finally{importing.value=false;}
    }

    async function processZipFile(zipFile, inputZip) {
      if(localDump.busy.value){alert('分析進行中，請完成後再匯入其他 ZIP。');return;}
      if (typeof JSZip === 'undefined') {
        alert('JSZip is not loaded. Please check internet connection or include jszip.min.js locally.');
        return;
      }
      selectedPanel.value = 'debug';
      debug.loading.value = true;
      loadedSourceName.value = zipFile.name || 'Dowsing ZIP';
      document.title = `Precog - ${loadedSourceName.value.replace(/\.zip$/i, '').slice(0, 10)}`;
      try {
        const zip = inputZip || await JSZip.loadAsync(zipFile);
        localDump.setZip(zip);
        debug.consoleUi.clearLink();
        debug.standalone.value=false;if(zip.file('_PrecogSession.json')){try{debug.standalone.value=JSON.parse(await zip.file('_PrecogSession.json').async('text')).standalone===true;}catch{}}debug.sleepHtml.value='';debug.sleepReports.value=[];debug.importHistory.value=[];debug.docs.value={};debug.errors.value=[];
        if(zip.file('_PrecogSession.json')){try{const session=JSON.parse(await zip.file('_PrecogSession.json').async('text'));if(Array.isArray(session.imports))debug.importHistory.value=session.imports;}catch(e){debug.errors.value.push({source:'_PrecogSession.json',reason:e.message});}}
        const entries = Object.values(zip.files).filter(entry => !entry.dir);
        loadedFileNames.value = entries.map(entry => entry.name).sort((a, b) => a.localeCompare(b));
        fileSizes.value = Object.fromEntries(entries.map(e=>[e.name,e._data?.uncompressedSize]));
        for (const entry of entries) {
          const lower = entry.name.toLowerCase();
          if (!/\.(txt|csv|json|html|inf|log|xml|wer)$/i.test(lower)) continue;
          if (entry._data?.uncompressedSize > 30_000_000) { debug.errors.value.push({source:entry.name,reason:'文字檔超過 30 MB，未展開'}); continue; }
          try{const text = /\.wer$/i.test(lower) ? decodeEvidenceText(await entry.async('arraybuffer'), entry.name) : await entry.async('text');parseLoadedFile(entry.name, text);}catch(e){debug.errors.value.push({source:entry.name,reason:'解析失敗：'+e.message});}
        }
      } catch (err) {
        console.error('ZIP parse error', err);
        alert('Failed to read ZIP file: ' + (err && err.message ? err.message : err));
      } finally { debug.loading.value = false; }
    }

    function parseLoadedFile(fileName, text) {
      const fullName = String(fileName || '').replace(/\\/g, '/');
      const name = fullName.split('/').pop().toLowerCase();
      if (name === '_collectionmanifest.json') {
        try { const value = JSON.parse(text.replace(/^\uFEFF/, '')); if (value.schema !== 'Dowsing.CollectionManifest.v1' || !Array.isArray(value.collectors) || !Array.isArray(value.files)) throw Error('不支援的格式'); collectionManifest.value = value; collectionManifestError.value = ''; } catch (e) { collectionManifest.value = null; collectionManifestError.value = '無法讀取收集清單：' + e.message; }
        return;
      }
      if (debug.accept(fullName, text)) return;
      try {
        // Dowsing Debug mode stores raw published INF files under OEM_INF/.
        // Accept the folder explicitly so unrelated .inf files are not mistaken for evidence.
        if (/(^|\/)oem_inf\/oem\d+\.inf$/i.test(fullName)) {
          oemInfContents.value[name] = text || '';
          return;
        }
        if (name === '_windowsdriver.csv') windowsDrivers.value = data.packages(parseCsv(text));
        else if (name.includes('_dism_driverinfo')) parseDism(text);
        else if (name.includes('_pnpparentdevices.csv')) parentDeviceRows.value = parseCsv(text);
        else if (name.includes('_pnpdevicestatus.json')) parsePnpDeviceStatus(text);
        else if (name.includes('_pnpdeviceinfo.csv')) pnpCsvDevices.value = parseCsv(text);
        else if (name.includes('_pnpdeviceinfo')) parsePnp(text);
        else if (name.includes('_pnpproblemdevices.csv')) pnpProblemCsvDevices.value = parseCsv(text);
        else if (name.includes('_pnpproblemdevices')) parsePnpProblem(text);
        else if (name.includes('_sysinfo')) parseSys(text);
        else if (name.includes('_catalogmap')) parseCatalog(text);
        else if (name.includes('_collectionstatus')) parseCollectionStatus(text);
        else if (name.includes('_systemsummary.json')) parseSystemSummary(text);
        else if (name.includes('_runlog')) runLogText.value = text;
        else if (name.includes('_windowsversionreg')) rawWindowsVersionReg.value = text;
        else if (name.includes('_osversion')) rawOSVersion.value = text;
        else if (name.includes('_dxdiag')) rawDxDiagText.value = text;
        else if (name.includes('_powercfg_a')) rawPowerCfgA.value = text;
        else if (name.includes('_powercfg_requests')) rawPowerCfgRequests.value = text;
        else if (name.includes('_powercfg_lastwake')) rawPowerCfgLastWake.value = text;
        else if (name.includes('_powercfg_wakearmed')) rawPowerCfgWakeArmed.value = text;
        else if (name.includes('_sleepstudy')) rawSleepStudyText.value = text;
        else if (name.includes('_energyreport')) rawEnergyReportText.value = text;
        else if (name.includes('_display_audio_camera_system')) displayAudioCameraRows.value = parseCsv(text);
        else if (name.includes('_usb_typec_ucsi')) usbTypecRows.value = parseCsv(text);
        else if (name.includes('_vendor_related_devices')) vendorRows.value = parseCsv(text);
        else if (name.includes('_hardwareinventory.json')) parseHardwareInventory(text);
        else if (name.includes('_installedapps_win32')) installedAppsWin32.value = parseCsv(text);
        else if (name.includes('_installedapps_appx')) installedAppsAppx.value = parseCsv(text);
        else if (name.includes('_provisionedapps')) provisionedApps.value = parseCsv(text);
        else if (name.includes('_startupapps')) startupApps.value = parseCsv(text);
        else if (name.includes('_installedupdates')) installedUpdates.value = parseCsv(text);
        else if (name.includes('_services')) servicesRows.value = parseCsv(text);
        else if (name.includes('_scheduledtasks.csv')) scheduledTasksRows.value = parseCsv(text);
        else if (name.includes('_scheduledtasks.txt')) rawScheduledTasksText.value = text;
        else if (name.includes('_powerplan')) rawPowerPlanText.value = text;
        else if (name.includes('_ipconfig')) rawIPConfigText.value = text;
        else if (name.includes('_pnpinterfaces')) rawPnpInterfacesText.value = text;
        else if (name.includes('_defaultappassociations')) rawDefaultAppsText.value = text;
      } catch (err) { debug.errors.value.push({source:fileName,reason:'解析失敗：'+err.message}); }
    }

    function decodeEvidenceText(bytes, name) {
      if (!/\.wer$/i.test(name)) return new TextDecoder('utf-8').decode(bytes);
      const a = new Uint8Array(bytes);
      if (a[0]===0xff && a[1]===0xfe) return new TextDecoder('utf-16le').decode(a);
      if (a[0]===0xfe && a[1]===0xff) return new TextDecoder('utf-16be').decode(a);
      return new TextDecoder('utf-8').decode(a);
    }

    async function processFiles(files) {
      const paths=files.map(f=>f.webkitRelativePath||f.name);
      fileSizes.value=Object.fromEntries(files.map((f,i)=>[paths[i],f.size]));
      debug.standalone.value=!paths.some(p=>/_(?:package|collection)manifest\.json$/i.test(p));
      debug.docs.value={};debug.errors.value=[];debug.sleepHtml.value='';debug.sleepReports.value=[];debug.importHistory.value=[];debug.consoleUi.clearLink();
      loadedFileNames.value=paths;loadedSourceName.value=paths.length===1?paths[0]:paths.length+' 個檔案';selectedPanel.value='debug';
      const virtualZip=new JSZip();for(const f of files)if(f.size<=100000000)virtualZip.file(f.webkitRelativePath||f.name,f);localDump.setZip(virtualZip);
      debug.loading.value=true;
      try{for(const file of files){const name=file.webkitRelativePath||file.name;
       try{
        if(/\.evtx$/i.test(name)){const data=await localDump.convert(file);debug.accept('PrecogJson/Imported-'+encodeURIComponent(name)+'.json',JSON.stringify(data));continue;}
        if(/\.(dmp|mdmp)$/i.test(name)){if(file.size>100000000)debug.errors.value.push({source:name,reason:'超過 100 MB，請按「開啟大型 Dump」直接選取原檔。'});continue;}
        if(!/\.(txt|csv|json|html|inf|log|xml|wer)$/i.test(name))continue;
        if(file.size>30000000)throw Error('文字檔超過 30 MB，未展開');
        parseLoadedFile(name,/\.wer$/i.test(name) ? decodeEvidenceText(await file.arrayBuffer(), name) : await file.text());
       }catch(e){debug.errors.value.push({source:name,reason:e.message});}
      }
      debug.consoleUi.tab.value=files.some(f=>/\.(dmp|mdmp)$|dumpanalysis\.json$/i.test(f.name))?'dumps':files.some(f=>/\.evtx$/i.test(f.name))?'events':debug.sleepHtml.value?'sleep':'events';
      }finally{debug.loading.value=false;}
    }
    async function openLargeDump(){selectedPanel.value='debug';if(!hasData.value){debug.standalone.value=true;loadedFileNames.value=['本機 Dump 分析'];loadedSourceName.value='本機 Dump';}debug.consoleUi.tab.value='dumps';await localDump.large();}

    function parseDism(text) {
      const lines = text.split(/\r?\n/), res = [];
      let started = false;
      for (const line of lines) {
        if (line.includes('Published Name')) { started = true; continue; }
        if (!started || !line.trim() || line.includes('---')) continue;
        const cols = line.split('|').map(c => c.trim());
        if (cols.length >= 7 && /^oem\d+\.inf$/i.test(cols[0])) res.push({ publishedName: cols[0].toLowerCase(), originalName: cols[1], providerName: cols[4], className: cols[3], version: cols[6], date: cols[5] });
      }
      legacyDrivers.value = res.map((d,i)=>({...d,inbox:false,key:d.publishedName+'#'+i}));
    }

    function parsePnp(text) {
      const blocks = text.split(/^Instance ID:[ \t]+/im).slice(1), res = [];
      blocks.forEach(block => {
        if (!block.trim() || block.includes('Microsoft PnP Utility')) return;
        const lines = block.split(/\r?\n/);
        const dev = { instanceId: lines[0].trim(), description: '', deviceClass: '', hwids: [], matchingDrivers: [], publishedDriverName: '' };
        const topLevel = block.split('Matching Drivers:')[0];
        dev.publishedDriverName = topLevel.match(/^Driver Name:\s*(.+)$/im)?.[1]?.trim() || '';
        lines.forEach(line => {
          if (line.startsWith('Device Description:')) dev.description = line.split(/:(.+)/)[1]?.trim() || '';
          if (line.startsWith('Class Name:')) dev.deviceClass = line.split(/:(.+)/)[1]?.trim() || '';
        });
        const hwMatch = block.match(/Hardware IDs:([\s\S]*?)(?=Compatible IDs:|Matching Drivers:|$)/);
        if (hwMatch) dev.hwids = hwMatch[1].split(/\r?\n/).map(s => s.trim()).filter(Boolean);
        const matchPart = block.split('Matching Drivers:')[1];
        if (matchPart) {
          const driverBlocks = matchPart.split(/^\s+Driver Name:/m);
          driverBlocks.forEach(db => {
            if (!db.trim()) return;
            const dl = db.split(/\r?\n/);
            const info = { name: dl[0].trim().toLowerCase(), status: '', ver: '', date: '', signer: '' };
            dl.forEach(line => {
              if (line.includes('Driver Status:')) info.status = line.split(/:(.+)/)[1]?.trim() || '';
              if (line.includes('Driver Version:')) { const part = line.split(/:(.+)/)[1]?.trim() || ''; const pieces = part.split(/\s+/); info.date = pieces[0] || ''; info.ver = pieces.slice(1).join(' '); }
              if (line.includes('Signer Name:')) info.signer = line.split(/:(.+)/)[1]?.trim() || '';
            });
            dev.matchingDrivers.push(info);
          });
        }
        res.push(dev);
      });
      pnpDevices.value = res;
    }

    function parseSys(text) {
      const info = {}, pDevs = [];
      let section = '';
      text.split(/\r?\n/).forEach(line => {
        if (line.startsWith('[') && line.endsWith(']')) { section = line.trim(); return; }
        const parts = line.split('\t').map(s => s.trim());
        if (section === '[System Summary]' && parts.length >= 2) {
          if (parts[0] === 'OS Name') info.OSName = parts[1];
          if (parts[0] === 'System Model') info.SystemModel = parts[1];
          if (parts[0] === 'System SKU') info.SystemSKU = parts[1];
          if (parts[0] === 'BIOS Version/Date') info.BIOSVersion = parts[1];
          if (parts[0] === 'Total Physical Memory') info.TotalRAM = parts[1];
          if (parts[0] === 'Secure Boot State') info.SecureBoot = parts[1];
        }
        if (section === '[Problem Devices]' && parts.length >= 3 && parts[1] !== 'PNP Device ID' && parts[0] !== 'Device') pDevs.push({ name: parts[0], pnpId: parts[1], error: 'Error Code: ' + parts[2] });
      });
      sysInfo.value = info;
      problemDevices.value = pDevs;
    }

    function parseCatalog(text) {
      const rows = parseCsv(text), map = {};
      rows.forEach(r => {
        const key = (r.Driver || r.PublishedName || '').toLowerCase();
        const val = data.catalog(r);
        if (key) map[key] = val;
      });
      catalogMap.value = map;
    }

    function parsePnpProblem(text) {
      const blocks = text.split(/^Instance ID:[ \t]+/im).slice(1), res = [];
      blocks.forEach(block => {
        if (!block.trim() || block.includes('Microsoft PnP Utility') || block.includes('No devices were found')) return;
        const lines = block.split(/\r?\n/);
        const item = { instanceId: lines[0].trim(), description: '', problem: '' };
        lines.forEach(line => {
          if (line.startsWith('Device Description:')) item.description = line.split(/:(.+)/)[1]?.trim() || '';
          if (line.startsWith('Problem Code:')) item.problem = 'Problem Code: ' + (line.split(/:(.+)/)[1]?.trim() || '');
          if (line.startsWith('Problem:')) item.problem = 'Problem: ' + (line.split(/:(.+)/)[1]?.trim() || '');
        });
        if (item.instanceId || item.description || item.problem) res.push(item);
      });
      pnpProblemDevices.value = res;
    }

    function parseCollectionStatus(text) {
      const map = {};
      text.split(/\r?\n/).forEach(line => {
        if (!line.includes('=')) return;
        const idx = line.indexOf('='), k = line.slice(0, idx).trim(), v = line.slice(idx + 1).trim();
        if (k && !['ComputerName','Timestamp','OutputFolder','KeepOutputFolderAfterZip','PackageLimitBytes','EventLogWindowDays','PackageOmissions'].includes(k)) map[k]=v;
      });
      collectionStatus.value = map;
    }

    const collectionMode = computed(()=>data.mode(collectionManifest.value,runLogText.value));
    const collectionVersion = computed(() => collectionManifest.value?.dowsing_version || runLogText.value.match(/^\[OK\] Dowsing\s+(\S+)\s+started/im)?.[1] || collectionStatus.value.Version || '未知');
    const collectionRows = computed(() => {
      const manifest = collectionManifest.value;
      const rows = manifest ? manifest.collectors.filter(r => r && typeof r.name === 'string' && typeof r.status === 'string').map(r => ({name:r.name,status:r.status,selected:r.selected !== false,count:Number.isInteger(r.count)?r.count:undefined,detail:typeof r.detail === 'string' ? r.detail : ''})) : Object.entries(collectionStatus.value).filter(([k]) => !['Version','Collection Status','Zip'].includes(k)).map(([name,status]) => ({name,status:String(status),selected:status !== 'NOT_COLLECTED',detail:''}));
      const order = r => !r.selected || r.status === 'NOT_COLLECTED' ? 2 : r.status === 'OK' ? 1 : 0;
      return rows.sort((a,b) => order(a)-order(b));
    });
    const problemWarning = computed(() => {
      const row=collectionRows.value.find(r=>r.name==='PnP Problem Devices CSV');
      if(row && row.status!=='OK')return row.status==='PARTIAL'?'問題裝置清單僅收集部分資料。':'問題裝置清單未收集成功。';
      const match=s=>/(^|[\\/])_pnpproblemdevices\.csv$/i.test(s);
      const inv=collectionFiles.value;
      if(inv && [...inv.missing,...inv.changed,...inv.ambiguous].some(match))return '問題裝置清單缺檔或與收集紀錄不符。';
      if(debug.errors.value.some(e=>match(e.source)))return '問題裝置清單讀取失敗。';
      if(!loadedFileNames.value.some(match))return '未載入問題裝置清單。';
      return '';
    });
    const collectionCounts = computed(() => ({ok:collectionRows.value.filter(r=>r.selected && r.status==='OK').length, issues:collectionRows.value.filter(r=>r.selected && !['OK','NOT_COLLECTED'].includes(r.status)).length, skipped:collectionRows.value.filter(r=>!r.selected || r.status==='NOT_COLLECTED').length}));
    const collectionFiles = computed(()=>data.inventory(collectionManifest.value,loadedFileNames.value,fileSizes.value));

    function parseSystemSummary(text) { try { systemSummary.value = JSON.parse(text); } catch { systemSummary.value = {}; } }
    function parsePnpDeviceStatus(text) {
      try {
        const obj = JSON.parse(text);
        pnpDeviceStatus.value = Array.isArray(obj) ? obj : (obj.Devices || obj.devices || obj.Items || obj.items || []);
      } catch { pnpDeviceStatus.value = []; }
    }
    function parseHardwareInventory(text) { try { hardwareInventory.value = JSON.parse(text); } catch { hardwareInventory.value = {}; } }





    const bindings = computed(()=>data.matchIndex(fullDeviceList.value));
    function getMatchedPnpDevices(d) {
      return data.matchPackage(d,bindings.value,packageCounts.value);
    }

    function getProblemData(instanceId) {
      return problemDevicesCombined.value.find(pd => (pd.pnpId || pd.instanceId || pd.InstanceId || '').toLowerCase() === (instanceId || '').toLowerCase());
    }

    async function exportDrivers(){
      try {
        const headers=['Published INF','Original INF','Provider','Class','Driver Version','Driver Date','Source','Binding','Catalog','Bound devices','Matching devices','Installed INF','Best Ranked INF','HWID'];
        const rows=finalFilteredDrivers.value.map(d=>{
          const m=getMatchedPnpDevices(d);
          const id=x=>(x.isGhost?'[Ghost] ':'')+(x.instanceId||x.description||x.name||'Unknown');
          const infList=key=>m.map(x=>id(x)+' → '+(x[key]||'N/A')).join('\n');
          return [d.publishedName,d.originalName,d.providerName,d.className,d.version,d.date,
            d.inbox?'Inbox':'OEM',statusLabel(d),getCatalogFileName(d),
            m.filter(x=>x.bound&&!x.isGhost).map(id).join('\n'),m.map(id).join('\n'),
            infList('activeDriver'),infList('bestDriver'),[...new Set(m.flatMap(x=>x.hwids||[]))].join('\n')];
        });
        await window.PrecogUi.exportDrivers([headers,...rows]);
      } catch(e){importNotice.value='Excel 匯出失敗：'+e.message;}
    }

    function checkOemStatus(d) {
      const matches=getMatchedPnpDevices(d);
      const isInstalled=matches.some(m=>m.bound&&!m.isGhost);
      return {isInstalled,hasDevice:matches.length>0,isProblem:matches.some(m=>m.bound&&m.isProblem&&!m.isGhost),
              conflict:matches.some(m=>m.bindingConflict||m.ambiguous)};
    }

    function getSignerSummary(d) { const signers = [...new Set(getMatchedPnpDevices(d).map(m => m.specificInfSigner).filter(Boolean))]; return signers.length ? signers.join(' | ') : 'N/A (No matched device)'; }
    function getCatalogFileName(d) { const full = catalogMap.value[((d && d.publishedName) || '').toLowerCase()] || ''; if (!full) return 'N/A'; const normalized = full.replace(/\\/g, '/'); const name = normalized.split('/').pop() || full; return /\.cat$/i.test(name) ? name : name || 'N/A'; }
    function statusLabel(d) {
      const st=checkOemStatus(d);
      if(st.isInstalled)return 'INSTALLED';
      if(st.conflict)return 'CHECK';
      if(st.hasDevice)return getMatchedPnpDevices(d).every(m=>m.isGhost)?'GHOST':'CANDIDATE';
      return bindings.value.size?'NO MATCH':'UNKNOWN';
    }
    function badgeClass(label) { return label==='INSTALLED'?'bg-emerald-100 text-emerald-700':label==='CHECK'?'bg-amber-100 text-amber-700':'bg-slate-100 text-slate-700'; }
    function driverStatusClass(status) { return badgeClass(data.installed(status)?'INSTALLED':status==='Conflict'?'CHECK':'CANDIDATE'); }
    function collectionBadgeClass(value) { const v = (value || '').toUpperCase(); if (v === 'OK') return 'bg-emerald-100 text-emerald-700'; if (v === 'NOT_FOUND' || v === 'SKIP' || v === 'PARTIAL') return 'bg-amber-100 text-amber-700'; if (v === 'FAIL' || v === 'EMPTY' || v === 'TIMEOUT') return 'bg-red-100 text-red-700'; return 'bg-slate-100 text-slate-700'; }

    function analyzeDriver(d) {
      const status = checkOemStatus(d), matches = getMatchedPnpDevices(d), issues = [];
      if (status.conflict) issues.push({level:'warn',text:'綁定資訊不一致或 INF 同名，請查看裝置紀錄。'});
      matches.filter(m=>m.bound&&!m.isGhost&&m.isProblem).forEach(m=>issues.push({level:'error',text:'Device error: '+(m.problem||m.status)}));
      if(matches.length && matches.every(m=>m.isGhost)) issues.push({level:'info',text:'僅符合已離線裝置。'});
      else if (status.hasDevice && !status.isInstalled && !status.conflict) issues.push({level:'info',text:'符合候選條件，未確認裝置使用此套件。'});
      return issues;
    }

    function formatRegValue(key, value) {
      if (value == null || value === '') return 'N/A';
      if (!showDecodedReg.value) return value;
      if (key === 'UBR') { const n = parseInt(String(value), 16); return Number.isNaN(n) ? value : String(n); }
      if (key === 'InstallDate') { const n = parseInt(String(value), 16); if (Number.isNaN(n)) return value; return new Date(n * 1000).toLocaleString(); }
      if (key === 'InstallTime') { const n = parseInt(String(value), 16); return Number.isNaN(n) ? value : String(n); }
      return value;
    }

    function formatBiosReleaseDate(value) {
      if (value == null || value === '') return 'N/A';
      const raw = String(value).trim();
      const microsoftJsonDate = raw.match(/^\/?Date\((-?\d+)(?:[+-]\d{4})?\)\/?$/i);
      let date = null;

      if (microsoftJsonDate) {
        date = new Date(Number(microsoftJsonDate[1]));
      } else if (/^\d{13}$/.test(raw)) {
        date = new Date(Number(raw));
      } else if (/^\d{10}$/.test(raw)) {
        date = new Date(Number(raw) * 1000);
      } else {
        const parsed = new Date(raw);
        if (!Number.isNaN(parsed.getTime())) date = parsed;
      }

      if (!date || Number.isNaN(date.getTime())) return raw;
      const year = date.getUTCFullYear();
      const month = String(date.getUTCMonth() + 1).padStart(2, '0');
      const day = String(date.getUTCDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    }



    function isGhostProblemRecord(d) {
      const s = [d && d.Problem, d && d.problem, d && d.ConfigManagerErrorCode, d && d.error, d && d.status, d && d.Status].filter(Boolean).join(' ');
      return /CM_PROB_PHANTOM/i.test(s);
    }

    function isDeviceClassCollapsed(className) {
      return collapsedDeviceClasses.value[className] !== false;
    }

    function toggleDeviceClass(className) {
      collapsedDeviceClasses.value = { ...collapsedDeviceClasses.value, [className]: !isDeviceClassCollapsed(className) };
    }

    function showDeviceOverview() {
      selectedDevice.value = null;
    }

    function clearDeviceFilter() {
      deviceKeyword.value = '';
      nextTick(() => {
        if (deviceFilterInput.value) deviceFilterInput.value.focus();
      });
    }

    function clearDriverFilter() {
      keyword.value = '';
      nextTick(() => {
        if (driverFilterInput.value) driverFilterInput.value.focus();
      });
    }

    function getDeviceCategoryEmoji(className) {
      const key = String(className || '').toLowerCase();
      const map = [
        [/audio|sound|media/, '🔊'],
        [/battery/, '🔋'],
        [/bluetooth/, '🟦'],
        [/camera|image/, '📷'],
        [/display|monitor/, '🖥️'],
        [/keyboard/, '⌨️'],
        [/mouse|pointing|touchpad/, '🖱️'],
        [/network|net/, '🌐'],
        [/processor|cpu/, '💻'],
        [/storage|disk|drive|scsiadapter|volume/, '💾'],
        [/usb|universal serial/, '🔌'],
        [/system/, '⚙️'],
        [/firmware|bios/, '🧩'],
        [/security|tpm/, '🔐'],
        [/sensor/, '📡'],
        [/printer|printqueue/, '🖨️'],
        [/port|com|lpt/, '🔗'],
        [/software/, '📦'],
        [/biometric/, '🧬'],
        [/hidclass/, '🎮'],
        [/unknown/, '❓']
      ];
      const hit = map.find(([pattern]) => pattern.test(key));
      return hit ? hit[1] : '•';
    }

    function isOemInstalled(dev) { return /^oem\d+\.inf$/i.test(String(dev?.activeDriver || '').trim()); }
    function isHighlightedDevice(dev) { if (!selectedOem.value) return false; return (dev.activeDriver || '').toLowerCase() === (selectedOem.value.publishedName || '').toLowerCase(); }
    function getDriverObjectByName(name) {
      const key=String(name||'').toLowerCase();
      return packageCounts.value.get(key)===1?dismDrivers.value.find(d=>d.publishedName===key):null;
    }
    function openDriverFromDevice(dev) {
      const d=getDriverObjectByName(dev.activeDriver);
      if(d){driverScope.value=d.inbox?'Inbox':'OEM';filterProvider.value=filterStatus.value='All';keyword.value='';selectedOem.value=d;selectedPanel.value='driver';}
    }

    function openDeviceFromDriver(dev) {
      if (!dev) return;
      const instanceId = String(dev.instanceId || dev.InstanceId || '').toLowerCase();
      const target = fullDeviceList.value.find(item => String(item.instanceId || item.InstanceId || '').toLowerCase() === instanceId) || {
        name: dev.description || dev.name || 'Unknown Device',
        instanceId: dev.instanceId || dev.InstanceId || '',
        className: dev.deviceClass || dev.Class || 'Unknown',
        activeDriver: dev.activeDriver || '',
        status: dev.specificInfStatus || '',
        isProblem: !!getProblemData(dev.instanceId || dev.InstanceId),
        hwids: dev.hwids || []
      };
      selectedDevice.value = target;
      if (target.className) collapsedDeviceClasses.value[target.className] = false;
      deviceManagerView.value = 'devices';
      selectedPanel.value = 'deviceManager';
    }

    function openProblemDevice(record) {
      if (!record) return;
      const instanceId = String(record.pnpId || record.instanceId || record.InstanceId || '').toLowerCase();
      const target = fullDeviceList.value.find(item => String(item.instanceId || item.InstanceId || '').toLowerCase() === instanceId);
      if (target) {
        selectedDevice.value = target;
        if (target.className) collapsedDeviceClasses.value[target.className] = false;
      } else {
        selectedDevice.value = {
          name: record.name || record.description || record.FriendlyName || 'Unknown Device',
          instanceId: record.pnpId || record.instanceId || record.InstanceId || '',
          className: record.Class || record.className || 'Unknown',
          status: record.Status || '',
          isProblem: true,
          isGhost: isGhostProblemRecord(record),
          activeDriver: '',
          hwids: []
        };
      }
      deviceManagerView.value = 'devices';
      selectedPanel.value = 'deviceManager';
    }

    const debug = window.PrecogDebug.create(Vue, loadedFileNames, problemDevicesCombined, collectionStatus, collectionMode, collectionFiles);
    const bugCheckDataAvailable = computed(() => Object.values(debug.docs.value).some(doc => {
      if (doc?.schema !== 'Precog.EventLog.v1') return false;
      const source = String(doc.source || '').replace(/\\/g, '/').split('/').pop();
      return /^(?:_eventlog_)?system(?:\.evtx)?$/i.test(source) || (doc.events || []).some(e => String(e.channel || '').toLowerCase() === 'system');
    }));
    const localDump=window.PrecogLocal.create(Vue,debug);
    const dropListeners={dragenter:onDragEnter,dragover:onDragOver,dragleave:onDragLeave,drop:handleDrop};
    Vue.onMounted(()=>{for(const [name,fn] of Object.entries(dropListeners))window.addEventListener(name,fn);});
    Vue.onUnmounted(()=>{for(const [name,fn] of Object.entries(dropListeners))window.removeEventListener(name,fn);});
    const supplements=window.PrecogSupplements.create(Vue,debug,localDump,loadedFileNames,importNotice,importing);
    const caseRefs={collectionManifest,collectionManifestError,legacyDrivers,windowsDrivers,driverScope,fileSizes,pnpDevices,pnpCsvDevices,problemDevices,pnpProblemDevices,pnpProblemCsvDevices,catalogMap,sysInfo,systemSummary,collectionStatus,runLogText,rawWindowsVersionReg,rawOSVersion,rawDxDiagText,rawPowerCfgA,rawPowerCfgRequests,rawPowerCfgLastWake,rawPowerCfgWakeArmed,rawSleepStudyText,rawEnergyReportText,displayAudioCameraRows,usbTypecRows,vendorRows,hardwareInventory,installedAppsWin32,installedAppsAppx,provisionedApps,startupApps,installedUpdates,servicesRows,scheduledTasksRows,rawDefaultAppsText,rawPowerPlanText,rawIPConfigText,rawPnpInterfacesText,rawScheduledTasksText,pnpDeviceStatus,parentDeviceRows,expandedConnectionNodes,oemInfContents,loadedFileNames,loadedSourceName,selectedDevice,selectedOem,deviceKeyword,keyword,deviceOnlyProblem,deviceOnlyHighlighted,deviceOnlyOem,collapsedDeviceClasses,filterProvider,filterStatus};
    const initialCase=Object.fromEntries(Object.entries(caseRefs).map(([k,r])=>[k,JSON.parse(JSON.stringify(r.value))]));
    function resetCaseData(){for(const [k,r] of Object.entries(caseRefs))r.value=JSON.parse(JSON.stringify(initialCase[k]));debug.docs.value={};debug.errors.value=[];debug.sleepHtml.value='';debug.sleepReports.value=[];debug.importHistory.value=[];debug.crashControl.value='';debug.consoleUi.showAll();localDump.setZip(null);}
    const studio=window.PrecogStudio.create(Vue,{debug,localDump,selectedPanel,systemSummary,fullDeviceList,dismDrivers,loadedFileNames,collectionStatus,collectionMode,collectionRows,importing,supplements,processInputFiles,openDeviceFromDriver});
    const abApi=window.PrecogCompare.create(Vue,{
      locked:()=>importing.value||localDump.busy.value,
      modified:()=>!!(debug.importHistory.value.length||debug.standalone.value),
      activate:file=>processInputFiles([file]),
      inspect:id=>{if(id)openDeviceFromDriver({instanceId:id});else selectedPanel.value='machineHome';}
    });
    abApi.drop=(event,index)=>{dragOver.value=false;dragCounter.value=0;return abApi.load(event.dataTransfer.files,index)};
    const ab=Vue.proxyRefs?Vue.proxyRefs(abApi):abApi;
    function routeFiles(files){
      if(abApi.visible.value||files.length===2&&files.every(f=>/\.zip$/i.test(f.name)))return abApi.load(files);
      return studio.queue(files);
    }
    const rawDetailTab=ref('summary');
    const safeEnergyReport=computed(()=>{const doc=new DOMParser().parseFromString(rawEnergyReportText.value,'text/html');const meta=doc.createElement('meta');meta.httpEquiv='Content-Security-Policy';meta.content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'";doc.head.prepend(meta);return '<!DOCTYPE html>'+doc.documentElement.outerHTML;});
    return { ab,problemWarning,driverScope,windowsDrivers,collectionManifest,collectionManifestError,collectionMode,collectionVersion,collectionRows,collectionCounts,collectionFiles,rawDetailTab,safeEnergyReport, bugCheckDataAvailable, exportDrivers, exportApps: async () => { try { await window.PrecogUi.exportApps(combinedInstalledApps.value); } catch(e) { importNotice.value="Excel 匯出失敗："+e.message; } }, studio,supplements,closeSettingsBackdrop,darkTheme,toggleTheme,importNotice,importing,openLogPicker,openLargeDump,localDump,triage:debug.consoleUi, debug, dragOver, loadedFileNames, loadedSourceName, selectedPanel, deviceManagerView, keyword, driverFilterInput, clearDriverFilter, filterProvider, filterStatus, selectedOem, selectedDevice, deviceKeyword, deviceFilterInput, clearDeviceFilter, deviceOnlyProblem, deviceOnlyHighlighted, deviceOnlyOem, attentionTab, selectedProblemTab, collapsedDeviceClasses, dismDrivers, pnpDevices, pnpCsvDevices, problemDevices, pnpProblemDevices, pnpProblemCsvDevices, catalogMap, sysInfo, systemSummary, collectionStatus, runLogText, rawWindowsVersionReg, winRegParsed, statusOptions, hasData, providers, systemHeadline, windowsReleaseLabel, secureBootClass, problemDevicesCombined, ghostDevices, summaryCards, collectionOkCount, collectionMissingCount, systemHealthLoadedCount, systemInfoGeneratedTime, hardwareSummaryRows, finalFilteredDrivers, matchedPnpDevices, fullDeviceList, filteredDeviceGroups, disabledDevices, platformHealthCards, powerRequestStatus, healthStatusClass, rawDxDiagText, rawPowerCfgA, rawPowerCfgRequests, rawPowerCfgLastWake, rawPowerCfgWakeArmed, rawSleepStudyText, rawEnergyReportText, displayAudioCameraRows, usbTypecRows, vendorRows, hardwareInventory, platformConfigurationSections, platformConfigurationHeadline, resetTool, handleBatchUpload, handleZipUpload, handleDrop, checkOemStatus, statusLabel, badgeClass, getProblemData, getSignerSummary, collectionBadgeClass, driverStatusClass, getCatalogFileName, jsonFilter, regFilter, filteredSystemSummary, filteredWinReg, onDragEnter, onDragOver, onDragLeave, analyzeDriver, showDecodedReg, formatRegValue, formatBiosReleaseDate, getDeviceHuntInfo, navClass, isHighlightedDevice, getDriverObjectByName, openDriverFromDevice, openDeviceFromDriver, openProblemDevice, showDeviceOverview, getDeviceCategoryEmoji, isGhostProblemRecord, isDeviceClassCollapsed, toggleDeviceClass, openFolderPicker, openZipPicker, installedAppsWin32, installedAppsAppx, provisionedApps, startupApps, installedUpdates, servicesRows, scheduledTasksRows, showMicrosoftApps, appFilterKeyword, appFilterInput, appPublisherFilter, appAudienceFilter, startupAppsExpanded, appPublisherOptions, setAppAudience, clearAppFilter, allCombinedInstalledApps, combinedInstalledApps, allStartupApps, filteredStartupApps, appsOverviewCards, rawDefaultAppsText, rawPowerPlanText, rawIPConfigText, rawPnpInterfacesText, rawScheduledTasksText, pnpDeviceStatus, parentDeviceRows, expandedConnectionNodes,
      connectionTopology, connectionTreeRows, connectionFilterActive,
      isConnectionExpanded, toggleConnectionNode, selectConnectionDevice, getParentConnection,
      activeSystemSection, getDeviceStatus, scrollSystemSection, operationsLogCards,
      oemInfContents, infViewerOpen, infViewerName, infViewerContent, infViewerSearch,
      infViewerCopyLabel, infViewerRenderedContent, infViewerMatchCount,
      hasOriginalInfContent, openInfViewer, closeInfViewer, copyInfContent };
  }
}).mount('#app');
