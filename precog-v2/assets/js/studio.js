(function(){window.PrecogStudio={create(Vue,c){
 const {ref,computed,watch}=Vue;
 const lastMachine=ref('machineHome'),lastDebug=ref('investigate'),query=ref(''),kind=ref('All'),includeOther=ref(false),leadPage=ref(1),active=ref(null),fileQuery=ref(''),filePage=ref(1),sourceTab=ref('files'),pending=ref([]),sameCase=ref(false),working=ref(false);
 const isDebug=computed(()=>['investigate','debug'].includes(c.selectedPanel.value));
 watch(c.selectedPanel,v=>{if(['investigate','debug'].includes(v))lastDebug.value=v;else lastMachine.value=v;});
 function switchMode(debug){c.selectedPanel.value=debug?lastDebug.value:lastMachine.value;}
 const machineTabs=[{id:'machineHome',label:'Overview'},{id:'deviceManager',label:'Device Manager'},{id:'overview',label:'Driver Store'},{id:'apps',label:'Installed Apps'},{id:'platform',label:'System Power'},{id:'system',label:'System Details'}];
 const machineReady=computed(()=>!!Object.keys(c.systemSummary.value).length||c.fullDeviceList.value.length>0||c.dismDrivers.value.length>0);
 const debugReady=computed(()=>c.debug.events.value.length||c.debug.dumps.value.length||c.debug.wers.value.length||c.debug.sleepReports.value.length);
 const scopeLabel=computed(()=>c.collectionMode.value!=='未知'?c.collectionMode.value:c.debug.selectedProfiles.value.length?'Debug 收集':c.loadedFileNames.value.some(n=>/debugevidence\/manifest\.json$/i.test(n))?'Debug 收集':machineReady.value?'機台資料':'單檔資料');
 const realIssues=computed(()=>c.collectionRows.value.filter(r=>r.selected&&!['OK','NOT_COLLECTED'].includes(r.status)).map(r=>({source:r.name,status:r.status})));
 const devices=computed(()=>c.fullDeviceList.value.filter(d=>d.isProblem&&!d.isGhost));
 const files=computed(()=>c.loadedFileNames.value.filter(n=>n.toLowerCase().includes(fileQuery.value.toLowerCase())).sort((a,b)=>a.localeCompare(b)));
 const fileRows=computed(()=>files.value.slice((filePage.value-1)*70,filePage.value*70));watch(fileQuery,()=>filePage.value=1);
 const leads=computed(()=>{
 const list=c.debug.events.value.map(e=>({e,s:window.PrecogInterpret.event(e)})).filter(({e,s})=>e.classification||['BSOD','Dump','Shutdown','App','Hardware','Display','Device'].includes(s.kind)||['1','2'].includes(String(e.level))).map(({e,s})=>({id:'e:'+e.source+':'+e.record_id+':'+e.time_utc,type:'events',kind:s.kind||'Event',title:s.title,time:e.time_utc,source:e.raw_source||e.source,raw:e,pairs:s.details||[]}));
 for(const w of c.debug.werSummaries.value)list.push({id:'w:'+w.source+':'+w.time,type:'wer',kind:'App / WER',title:w.title||w.meaning,time:w.time,source:w.source,raw:w,pairs:w.signature||[]});
 for(const d of c.debug.dumps.value.filter(d=>d.included)) {const a=c.debug.analysisFor(d);list.push({id:'d:'+d.source,type:'dumps',kind:'Dump',title:a?[a.fields?.BUGCHECK_CODE?'0x'+a.fields.BUGCHECK_CODE:'Dump',a.fields?.IMAGE_NAME||'未判定模組'].join(' · '):'Dump 可供分析',time:d.modified_utc,source:d.source,raw:d,pairs:[['時間依據','檔案修改時間；不等同故障時間'],['分析狀態',a?.status||'尚未分析']]});}
 for(const report of c.debug.sleepReports.value){let p;try{p=window.PrecogSpr.parse(report.text)}catch{continue}for(const s of (p?.sessions||[]).filter(s=>s.reason))list.push({id:'s:'+report.path+':'+s.id,type:'sleep',kind:'Power',title:s.reason,time:s.start,source:report.path,raw:s,pairs:[['狀態',s.state],['開始時間',c.debug.consoleUi.time(s.start)],['結束時間',c.debug.consoleUi.time(s.end)],['時長（秒）',Number.isFinite(s.seconds)?s.seconds.toFixed(1):'未提供'],['開始原因',s.entry],['結束原因',s.exit]]});}
 return list.sort((a,b)=>(Date.parse(b.time)||0)-(Date.parse(a.time)||0));});
 const kinds=computed(()=>[...new Set(leads.value.map(l=>l.kind))]);
 const filtered=computed(()=>leads.value.filter(l=>(includeOther.value||l.kind!=='Event')&&(kind.value==='All'||l.kind===kind.value)&&(!query.value||[l.title,l.source,l.kind].join(' ').toLowerCase().includes(query.value.toLowerCase()))));
 watch([query,kind,includeOther],()=>{leadPage.value=1;active.value=null;});
 const leadRows=computed(()=>filtered.value.slice((leadPage.value-1)*45,leadPage.value*45));
 const chosen=computed(()=>active.value||filtered.value[0]||null);
 const matchedDevices=computed(()=>{const l=chosen.value;if(l?.type!=='events')return [];const values=(l.raw.event_data||[]).map(x=>String(x.value||'').toLowerCase());return c.fullDeviceList.value.filter(d=>d.instanceId&&values.includes(d.instanceId.toLowerCase()));});
 function inspect(l){active.value=l;}
 function evidence(l=chosen.value){if(!l)return;if(l.type==='device'){c.openDeviceFromDriver(l.raw);return;}active.value=l;const t=c.debug.consoleUi;t.showAll();t.tab.value=l.type;if(l.type==='events'){t.linkTime(l.time,l.time,'events');t.choose({...l.raw,summary:window.PrecogInterpret.event(l.raw)});}else if(l.type==='wer'&&Number.isFinite(Date.parse(l.time)))t.linkTime(l.time,l.time,'wer');else if(l.type==='sleep') {c.debug.selectSleep(l.source);t.sleepOnly.value=false;}c.selectedPanel.value='debug';if(l.type==='dumps')Vue.nextTick(()=>{const node=[...document.querySelectorAll('[data-dump-source]')].find(n=>n.dataset.dumpSource===l.source);node?.scrollIntoView({block:'start'});});}
 function viewDevice(d){c.openDeviceFromDriver(d);}
 function deviceEvents(d){const t=c.debug.consoleUi;t.showAll();t.search.value=d.instanceId||'';t.filterChanged();active.value={id:'device:'+d.instanceId,type:'device',kind:'Device',title:d.name,source:d.instanceId,time:null,raw:d,pairs:[['Instance ID',d.instanceId],['Driver',d.activeDriver||'未提供']]};c.selectedPanel.value='debug';}
 function openSources(){document.getElementById('nx-sources').showModal();}
 async function queue(files,force=false){if(!files.length)return;if(c.importing.value||c.localDump.busy.value)return;if(!c.loadedFileNames.value.length&&!force){await c.processInputFiles(files);return;}pending.value=files;sameCase.value=false;document.getElementById('nx-import').showModal();}
 async function usePending(add){if(working.value)return;working.value=true;try{if(add){c.supplements.pending.value=pending.value;c.supplements.confirmed.value=sameCase.value;await c.supplements.run();}else{await c.processInputFiles(pending.value);}document.getElementById('nx-import').close();pending.value=[];}finally{working.value=false;}}
 function routeInitial(){c.debug.consoleUi.category.value='Auto';includeOther.value=false;active.value=null;query.value='';kind.value='All';leadPage.value=1;fileQuery.value='';const debugPackage=c.debug.selectedProfiles.value.length||c.loadedFileNames.value.some(n=>/debugevidence\/manifest\.json$/i.test(n));c.selectedPanel.value=debugPackage||(!machineReady.value&&debugReady.value)?'investigate':'machineHome';lastDebug.value='investigate';lastMachine.value='machineHome';}
 return {active,includeOther,machineTabs,isDebug,switchMode,machineReady,debugReady,scopeLabel,realIssues,devices,files,fileRows,fileQuery,filePage,sourceTab,leads,kinds,filtered,leadRows,leadPage,query,kind,chosen,matchedDevices,inspect,evidence,viewDevice,deviceEvents,openSources,pending,sameCase,working,queue,usePending,routeInitial};
}};})();
