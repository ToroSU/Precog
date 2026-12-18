/* Local, deterministic triage. Evidence is data, never executable HTML. */
(function () {
  const normalize = s => String(s || '').replace(/\\/g, '/').toLowerCase();
  const array = x => Array.isArray(x) ? x : [];
  function classify(e) {
    const p = String(e.provider?.Name || '').toLowerCase(), id = Number(e.event_id);
    if (p === 'microsoft-windows-wer-systemerrorreporting' && id === 1001) return ['BSOD', 'BugCheck 紀錄', '比對同時間 MiniDump；使用 WinDbg 分析。事件本身不能確定故障 Driver。'];
    if ((p === 'microsoft-windows-kernel-power' && id === 41) || (p === 'eventlog' && id === 6008)) return ['Shutdown', '未正常關機紀錄', '檢查前一段事件與 Dump；不能只憑此事件判定斷電或電源故障。'];
    if (p === 'application error' && id === 1000) return ['App', 'Application Crash', '比對 WER 的 App／Module／Exception；必要時補收程序 Dump。Faulting module 不一定是根因。'];
    if (p === 'application hang' && id === 1002) return ['App', 'Application Hang', '重現時收程序 Dump，檢查執行緒等待關係。'];
    if (p === 'microsoft-windows-whea-logger') return ['Hardware', 'WHEA 硬體錯誤紀錄', '檢查錯誤內容、是否 corrected 與重複頻率；配合 BIOS／平台資料判讀。'];
    if (p === 'display' && id === 4101) return ['Display', 'Display Driver 恢復事件', '比對 LiveKernelReports 與畫面異常時間；恢復事件不代表已找出原因。'];
    if (p === 'microsoft-windows-kernel-pnp' && id === 219) return ['Device', 'PnP 載入警告', '比對 Device Instance ID 與目前裝置狀態；單次開機警告不一定代表持續故障。'];
    return null;
  }
  window.PrecogDebug = { classify, create(Vue, names, problems, collection, mode, inventory) {
    const { ref, computed } = Vue;
    const standalone=ref(false);
    const crashControl = ref('');
    const crashMode = computed(()=>{const code=crashControl.value.match(/CrashDumpEnabled\s+REG_DWORD\s+(0x[0-9a-f]+)/i)?.[1];return 'CrashDumpEnabled = '+(code || '未知')+' · '+({'0x0':'停用','0x1':'Complete Dump','0x2':'Kernel Dump','0x3':'Small Memory Dump','0x7':'Automatic Memory Dump'})[code?.toLowerCase()];});
    const sleepHtml = ref(''), sleepReports=ref([]), importHistory=ref([]);
    function selectSleep(path){const r=sleepReports.value.find(x=>x.path===path);if(r)sleepHtml.value=r.text;}
    const selectedSleep=computed(()=>sleepReports.value.find(r=>r.text===sleepHtml.value)?.path||'目前報告');
    const sleepSummary = computed(()=>window.PrecogInterpret.sleep(sleepHtml.value));
    const docs = ref({}), errors = ref([]), query = ref(''), category = ref('All'), page = ref(1), selected = ref(null), loading = ref(false);
    function accept(path, text) {
      let name = normalize(path);if(name.endsWith('.wer')){const fields=text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(l=>l.includes('=')).map(l=>({key:l.slice(0,l.indexOf('=')),value:l.slice(l.indexOf('=')+1)}));if(fields.some(f=>f.key==='EventType'))docs.value={...docs.value,['PrecogJson/RawWer-'+path+'.json']:{schema:'Precog.WER.v1',reports:[{source:path,fields}]}};else errors.value.push({source:path,reason:'WER 缺少 EventType'});return true;}if(name.endsWith('.json')&&!name.includes('precogjson/')&&!name.endsWith('_packagemanifest.json')&&!name.endsWith('debugevidence/manifest.json')){try{const d=JSON.parse(text.replace(/^\uFEFF/,''));if(/^Precog\.(EventLog|WER|Reliability)\.v1$/.test(d.schema)){path='PrecogJson/Imported/'+path;name=normalize(path);}}catch(e){errors.value.push({source:path,reason:'JSON 解析失敗：'+e.message});return true;}}
      if(name.endsWith('dumpanalysis.json')&&!name.includes('precogjson/')){try{const data=JSON.parse(text);if(data.schema==='Precog.DumpAnalysis.v1'){docs.value={...docs.value,[path]:data};return true;}}catch(e){errors.value.push({source:path,reason:e.message});return true;}}
      if (name.endsWith('debugevidence/crashcontrol.txt')) { crashControl.value=text; return true; }
      if ((/sleepstudy.*\.html$/.test(name)||(name.endsWith('.html')&&text.includes('LocalSprData')))) { const parsed=window.PrecogSpr.parse(text);if(!parsed)errors.value.push({source:path,reason:'SleepStudy 格式不支援：找不到 LocalSprData'});if(!sleepReports.value.some(r=>r.path===path))sleepReports.value.push({path,text});sleepHtml.value=text; return false; }
      if (name.includes('precogjson/') && !name.endsWith('.json')) return true;
      if (!name.includes('precogjson/') && !name.endsWith('_packagemanifest.json') && !name.endsWith('debugevidence/manifest.json')) return false;
      try {
        const data = JSON.parse(text.replace(/^\uFEFF/, ''));
        if (name.includes('precogjson/') && !['Precog.Diagnostics.v1','Precog.EventLog.v1','Precog.WER.v1','Precog.Dumps.v1','Precog.Reliability.v1','Precog.DumpAnalysis.v1'].includes(data.schema)) throw Error('不支援的 JSON schema');
        if(data.schema==='Precog.EventLog.v1'&&(!Array.isArray(data.events)||data.events.some(e=>!e||typeof e!=='object'||Array.isArray(e))))throw Error('事件 JSON 結構錯誤');
        if(data.schema==='Precog.WER.v1'&&(!Array.isArray(data.reports)||data.reports.some(r=>!r||!Array.isArray(r.fields))))throw Error('WER JSON 結構錯誤');
        docs.value = {...docs.value, [path]: data};
      } catch (e) { errors.value.push({source:path, reason:e.message}); }
      return true;
    }
    const documents = computed(() => Object.entries(docs.value));
    const eventDocs = computed(() => documents.value.filter(([,d]) => d.schema === 'Precog.EventLog.v1'));
    const index = computed(() => documents.value.find(([,d]) => d.schema === 'Precog.Diagnostics.v1')?.[1]);
    const packageDoc = computed(() => documents.value.find(([n]) => normalize(n).endsWith('_packagemanifest.json')));
    const packageRecords = computed(() => array(packageDoc.value?.[1].records));
    const evidence = computed(() => documents.value.find(([n]) => normalize(n).endsWith('debugevidence/manifest.json'))?.[1]);
    const hasPath = p => {
      const n = normalize(p);
      return !!n && names.value.some(name => normalize(name) === n || normalize(name).endsWith('/' + n));
    };
    const selectedProfiles = computed(() => array(evidence.value?.profiles));
    const focus = ref('Auto');
    const events = computed(() => {const unique=new Map();for(const e of eventDocs.value.flatMap(([path, d]) => array(d.events).map(e => ({...e, source:path, raw_source:d.source, level:String(e.level??''), classification:classify(e)})))
      .sort((a,b) => String(b.time_utc || '').localeCompare(String(a.time_utc || '')))){const key=JSON.stringify([e.computer,e.channel,e.provider,e.record_id,e.time_utc,e.event_id,e.event_data,e.user_data_xml,e.level]);if(!unique.has(key))unique.set(key,e);else{const first=unique.get(key);first.also_sources=[...(first.also_sources||[]),e.source];}}return [...unique.values()];});
    const wers = computed(() => {const seen=new Map();for(const w of documents.value.filter(([,d]) => d.schema === 'Precog.WER.v1').flatMap(([,d]) => array(d.reports))){const key=JSON.stringify([normalize(w.source),w.fields]);if(!seen.has(key))seen.set(key,w);}return [...seen.values()];});
    const dumps = computed(() => {
      const mapped = documents.value.filter(([,d]) => d.schema === 'Precog.Dumps.v1').flatMap(([,d]) => array(d.records));
      const rows = mapped.length ? mapped : array(evidence.value?.records).filter(r => /\.(dmp|mdmp)$/i.test(r.source));
      const found = rows.map(r => ({...r, included: hasPath(r.destination), key:r.source}));
      for (const path of names.value.filter(p => /\.(dmp|mdmp)$/i.test(p))) if (!found.some(r => r.included && normalize(path).endsWith(normalize(r.destination)))) found.push({source:path, key:path, included:true, status:'ZIP_ENTRY'});
      for(const r of analysisRecords.value.filter(r=>r.external_file))if(!found.some(d=>d.source===r.source))found.push({source:r.source,bytes:r.bytes,included:false,status:'LOCAL_ANALYSIS',external_file:true});
      return found;
    });
    const incidents = computed(() => events.value.filter(e=>e.classification).map(e=>({...e, summary:window.PrecogInterpret.event(e)})).filter(e=>focus.value==='All' || (focus.value==='Auto' ? (!selectedProfiles.value.includes('kernel') || ['BSOD','Shutdown','Display','Hardware'].includes(e.summary.kind)) : e.summary.kind===focus.value)));
    const werSummaries = computed(()=>wers.value.map(window.PrecogInterpret.wer));
    const chosen = computed(()=>selected.value ? window.PrecogInterpret.event(selected.value) : null);
    const nearby = computed(()=>selected.value ? events.value.filter(e=>e!==selected.value && Math.abs(Date.parse(e.time_utc)-Date.parse(selected.value.time_utc))<=5*60000).slice(0,100) : []);
    const dumpStatus = r => ({LOCAL_ANALYSIS:'本機原檔分析（未附原始 Dump）',COPIED:'已複製；是否隨包請看附檔狀態',INVENTORY_ONLY:'僅列清單（大型 Dump 或未選擇該類型）',NOT_FOUND:'來源路徑不存在',EMPTY:'資料夾內沒有 .dmp',ERROR:'讀取失敗',SKIPPED_AGE:'舊版收集器因日期略過',SKIPPED_BUDGET:'超過收集預算',SKIPPED_SPACE:'磁碟空間不足',ZIP_ENTRY:'ZIP 內檔案'})[r.status] || r.status;
    const dumpSearches = computed(()=>array(evidence.value?.records).filter(r=>/minidump/i.test(r.source) && !/\.(dmp|mdmp)$/i.test(r.source)));
    const bsodGuide = computed(()=>{
      const attached=dumps.value.filter(r=>r.included && /minidump/i.test(r.source)).sort((a,b)=>String(b.modified_utc || '').localeCompare(String(a.modified_utc || '')));
      const bugchecks=events.value.filter(e=>window.PrecogInterpret.event(e).kind==='BSOD');
      const bluescreens=werSummaries.value.filter(w=>/BlueScreen/i.test(w.type));
      return {attached,bugchecks,bluescreens,first:attached[0],status:attached.length?'先開啟最近的 MiniDump：'+attached[0].source:bugchecks.length?'有 BugCheck 事件，但本包沒有已附上的 MiniDump。請核對下方搜尋結果；若來源不存在，需回機台檢查 CrashControl 與 Dump 寫入條件。':'本包尚未找到 BugCheck 事件或已附上的 MiniDump；先查看 BlueScreen WER 與 MiniDump 搜尋結果。'};
    });
    const gaps = computed(() => {
      const items = errors.value.map(e => ({source:e.source, reason:e.reason}));
      if(standalone.value){for(const [path,d] of eventDocs.value)if(d.truncated||array(d.parse_errors).length)items.push({source:path,reason:'事件解析有截斷或遺漏（最多 5,000 筆／20 MB），請調整來源範圍後重匯。'});return items;}
      for (const [source,status] of Object.entries(collection?.value || {})) if (['FAIL','PARTIAL','TIMEOUT','EMPTY','NOT_FOUND','NOT_RUN','ERROR'].includes(String(status).toUpperCase())) items.push({source,reason:'Dowsing 收集狀態：' + status});
      if(inventory?.value) {
        for(const [label,paths] of [['清單缺檔',inventory.value.missing],['大小不符',inventory.value.changed],['路徑重複',inventory.value.ambiguous]])for(const source of paths)items.push({source,reason:label});
      }
      if (!packageDoc.value && !inventory?.value && mode?.value==='未知') items.push({source:'_PackageManifest.json',reason:'缺少打包清單；可列出 ZIP 內容，但無法確認容量略過紀錄。'});
      if (!eventDocs.value.length && !['Basic','Default'].includes(mode?.value)) items.push({source:'PrecogJson/events-*.json',reason:names.value.some(n => /\.evtx$/i.test(n)) ? '有 EVTX、缺少事件 JSON；可用「補充 Log」選取原始 EVTX 轉換。' : '未附事件資料'});
      for (const r of packageRecords.value) if (r.status !== 'INCLUDED') items.push({source:r.path,reason:'最終打包未包含：' + r.status});
      for (const r of packageRecords.value) if (r.status === 'INCLUDED' && !hasPath(r.path)) items.push({source:r.path,reason:'Manifest 標示 INCLUDED，但目前檔案中找不到。'});
      for (const r of array(evidence.value?.records)) if (['ERROR','UNAVAILABLE_OR_FAILED','REQUIRES_ACCOUNT_CONTEXT','SKIPPED_BUDGET','SKIPPED_SPACE'].includes(r.status)) items.push({source:r.source,reason:r.status + (r.error ? '：' + r.error : '')});
      for (const [path,d] of eventDocs.value) if (d.truncated || array(d.parse_errors).length) items.push({source:path,reason:'事件摘要有限制／解析遺漏；需要時查看原始 EVTX。'});
      for (const s of array(index.value?.sources)) if (s.status === 'ERROR' || !hasPath(s.json)) items.push({source:s.source,reason:s.status === 'ERROR' ? '事件 JSON 轉換失敗：' + s.error : '索引列出的 JSON 不在目前檔案中。'});
      return items;
    });
    function gapKind(g){const t=String(g.reason||'');return /SKIPPED_BUDGET|預算|容量|超過.*MB/.test(t)?'容量限制':/SKIPPED_SPACE|空間不足/.test(t)?'磁碟空間':/Access.*denied|Permission|拒絕存取|權限|REQUIRES_ACCOUNT/.test(t)?'權限／帳號':/NOT_FOUND|不存在|找不到|缺少|未附|不在目前/.test(t)?'缺少檔案':/EMPTY|空檔|沒有可用/.test(t)?'空資料':/截斷|遺漏/.test(t)?'部分資料':/解析|轉換|schema|格式/.test(t)?'解析／轉換':/TIMEOUT/.test(t)?'逾時':'其他收集狀態';}
    const gapGroups=computed(()=>{const groups=new Map();for(const g of gaps.value){const k=gapKind(g);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(g);}return [...groups].map(([name,items])=>({name,items}));});
    const findings = computed(() => {
      const groups = new Map();
      for (const e of events.value) {
        if (!e.classification) continue;
        const [kind,title,next] = e.classification, key=kind + title;
        if (!groups.has(key)) groups.set(key,{kind,title,next,count:0,source:e.source,time:e.time_utc,event:e});
        groups.get(key).count++;
      }
      if (dumps.value.length) groups.set('dumps',{kind:'Dump', title:'找到 Dump 檔案線索', count:dumps.value.length, source:'Dump 清單', next:'先確認是否隨 ZIP 附上。MiniDump 與 LiveKernelDump 不可一律視為 BSOD；本頁未執行除錯器分析。'});
      if (wers.value.length) groups.set('wer',{kind:'WER', title:'找到 Windows Error Reporting 報告', count:wers.value.length, source:'WER 摘要',next:'查看 EventType、App、Module 與例外欄位；WER 也可能是 Hang／LiveKernelEvent，不全是 App Crash。'});
      if (problems.value.length) groups.set('device',{kind:'Device',title:'目前有 PnP Problem 記錄',count:problems.value.length,source:'Device Manager',next:'到 Device Manager 比對 Problem Code、裝置狀態與綁定 INF；停用或歷史裝置需另外判讀。'});
      return [...groups.values()];
    });
    const filtered = computed(() => {
      const q=query.value.toLowerCase();
      return events.value.filter(e => (category.value==='All' || (category.value==='Error' ? ['1','2'].includes(String(e.level)) : e.classification?.[0] === category.value)) && (!q || JSON.stringify(e).toLowerCase().includes(q)));
    });
    const pages = computed(() => Math.max(1,Math.ceil(filtered.value.length/50)));
    const visible = computed(() => filtered.value.slice((Math.min(page.value,pages.value)-1)*50,Math.min(page.value,pages.value)*50));
    const fmtBytes = n => n == null ? '未知' : (n/1e6).toFixed(2)+' MB';
    function downloadReport() {
      const blob=new Blob([JSON.stringify({generated_utc:new Date().toISOString(),limitations:'Rule-based triage, not root-cause diagnosis',channels:consoleUi.channels.value,bugchecks:consoleUi.bugchecks.value.map(e=>({time_utc:e.time_utc,provider:e.provider,event_id:e.event_id,record_id:e.record_id,source:e.source,summary:e.summary})),dump_write_failures:consoleUi.failures.value.map(e=>({time_utc:e.time_utc,source:e.source,record_id:e.record_id})),attached_dump_count:consoleUi.attached.value.length,wer_groups:consoleUi.werGroups.value.map(w=>({type:w.type,code:w.code,meaning:w.meaning,count:w.reports.length})),dump_analysis:dumpAnalysis.value,reliability:reliability.value,sleep_markers:consoleUi.spr.value?.sessions?.filter(s=>s.reason),imports:importHistory.value,gaps:gaps.value,dumps:dumps.value},null,2)],{type:'application/json'});
      const url=URL.createObjectURL(blob), a=document.createElement('a');a.href=url;a.download='Precog-Triage.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }
    function isLoaded(id){return id==='coverage'||(id==='events'?eventDocs.value.length:id==='wer'?documents.value.some(([,d])=>d.schema==='Precog.WER.v1'):id==='sleep'?!!sleepHtml.value:id==='reliability'?!!reliability.value:id==='dumps'?dumps.value.length||!!dumpAnalysis.value:false);}
    const dumpAnalysis = computed(()=>{const analyses=documents.value.filter(([,d])=>d.schema==='Precog.DumpAnalysis.v1').sort((a,b)=>Number(/(^|\/)precogjson\/dumpanalysis\.json$/i.test(a[0]))-Number(/(^|\/)precogjson\/dumpanalysis\.json$/i.test(b[0]))).map(([,d])=>d);if(!analyses.length)return null;const records=new Map();for(const d of analyses)for(const r of array(d.records))if(r&&typeof r==='object')records.set(normalize(r.source)||JSON.stringify(r),r);return {...analyses[analyses.length-1],records:[...records.values()]};});
    const analysisRecords = computed(()=>array(dumpAnalysis.value?.records));
    const analysisGroups=computed(()=>{const groups=new Map();for(const r of analysisRecords.value){const kind=r.dump_type==='Live Kernel'||/livekernelreports/i.test(r.source)||/^\s*Live Generated Dump\s*$/m.test(r.raw_analysis||'')?'Live Kernel':'Dump / 類型待核對';const key=[kind,r.fields?.BUGCHECK_CODE,r.fields?.IMAGE_NAME,r.fields?.SYMBOL_NAME].join('|');if(!groups.has(key))groups.set(key,{kind,code:r.fields?.BUGCHECK_CODE||'未知',module:r.fields?.IMAGE_NAME||'未判定',symbol:r.fields?.SYMBOL_NAME||'',count:0});groups.get(key).count++;}return [...groups.values()];});
    function analysisFor(d){const clean=x=>normalize(x).replace(/:/g,'').replace(/^.*debugevidence\/files\//,'');return analysisRecords.value.find(r=>clean(r.source)===clean(d.source));}
    const reliability = computed(()=>documents.value.find(([,d])=>d.schema==='Precog.Reliability.v1')?.[1]);
    const reliabilityRows = computed(()=>{
      const key=r=>[r.channel,String(r.record_id),r.provider?.Name||r.provider].join('|');
      const lookup=new Map(events.value.map(e=>[key(e),e]));
      return array(reliability.value?.records).map(r=>{const e=lookup.get(key(r));return {...r,match:e&&Math.abs(Date.parse(e.time_utc)-Date.parse(r.time_utc))<1000?{...e,summary:window.PrecogInterpret.event(e)}:null};});
    });
    const consoleUi = window.PrecogConsole.create(Vue,{events,dumps,werSummaries,sleepHtml,selectedProfiles,standalone});
    const reliabilityDay = ref('');
    const reliabilityDays = computed(() => {
      const doc = reliability.value;
      if (!doc) return [];
      const day = t => { const v=consoleUi.time(t); return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0,10) : ''; };
      const groups = new Map();
      const ensure = key => {if(key && !groups.has(key))groups.set(key,{date:key,records:[],metric:null});return groups.get(key);};
      const start=day(doc.window_start_utc), end=day(doc.window_end_utc);
      if(start&&end){let n=Date.parse(start+'T00:00:00Z'), last=Date.parse(end+'T00:00:00Z');for(let i=0;n<=last&&i<93;i++,n+=86400000)ensure(new Date(n).toISOString().slice(0,10));}
      for(const row of reliabilityRows.value){const g=ensure(day(row.time_utc));if(g)g.records.push(row);}
      for(const row of array(doc.stability_metrics?.records)){const g=ensure(day(row.time_utc));const n=Number(row.index);if(g&&row.index!=null&&Number.isFinite(n)&&n>=1&&n<=10)g.metric=n;}
      return [...groups.values()].sort((a,b)=>a.date.localeCompare(b.date));
    });
    const reliabilitySelectedDay = computed(()=>reliabilityDays.value.find(d=>d.date===reliabilityDay.value)||[...reliabilityDays.value].reverse().find(d=>d.records.length)||reliabilityDays.value[reliabilityDays.value.length-1]||null);
    Vue.watch(()=>[consoleUi.tab.value,reliabilitySelectedDay.value?.date],()=>Vue.nextTick(()=>{if(consoleUi.tab.value==='reliability')document.querySelector('.rel-day.selected')?.scrollIntoView({block:'nearest',inline:'nearest'});}));
    return {reliabilityDay,reliabilityDays,reliabilitySelectedDay,gapGroups,sleepReports,selectSleep,selectedSleep,importHistory,isLoaded,standalone,sleepHtml,dumpAnalysis,analysisRecords,analysisGroups,analysisFor,reliability,reliabilityRows,consoleUi,crashControl,crashMode,bsodGuide,sleepSummary,selectedProfiles,focus,incidents,werSummaries,chosen,nearby,dumpStatus,dumpSearches,docs,errors,query,category,page,selected,loading,accept,events,wers,dumps,gaps,findings,filtered,pages,visible,fmtBytes,downloadReport,hasPath,index,packageRecords};
  }};
})();
