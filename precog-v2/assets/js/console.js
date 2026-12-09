(function(){
  window.PrecogConsole={create(Vue,core){
    const {ref,computed}=Vue;
    const tab=ref('events'),scope=ref('all'),channel=ref('All'),search=ref(''),page=ref(1),selection=ref(null),clock=ref('machine'),sleepOnly=ref(true);
    
    const tabLabel=computed(()=>({events:'事件',wer:'WER',dumps:'Dump',sleep:'SleepStudy',reliability:'可靠性紀錄',coverage:'收集狀態'})[tab.value]);
    const dateFrom=ref(''),dateTo=ref(''),relatedWindow=ref(null);
    function linkTime(start,end=start,target='events') {const a=Date.parse(start),b=Date.parse(end);if(!Number.isFinite(a)||!Number.isFinite(b))return;relatedWindow.value={start:Math.min(a,b)-300000,end:Math.max(a,b)+300000,label:time(start)+(end!==start?' ～ '+time(end):'')};category.value='All';scope.value='all';channel.value='All';search.value='';dateFrom.value='';dateTo.value='';sleepOnly.value=false;tab.value=target;filterChanged();}
    function clearLink(){relatedWindow.value=null;filterChanged();}
    function intersects(start,end=start){if(!relatedWindow.value)return true;const a=Date.parse(start),b=Date.parse(end);return Number.isFinite(a)&&Number.isFinite(b)&&Math.max(a,b)>=relatedWindow.value.start&&Math.min(a,b)<=relatedWindow.value.end;}

    const eventRange=computed(()=>{const dates=core.events.value.map(e=>e.time_utc).filter(Boolean).sort();return dates.length?time(dates[0])+' ～ '+time(dates[dates.length-1]):'未載入';});
    const category=ref('Auto');
    const categories=[{id:'All',name:'全部類別'},{id:'BSOD',name:'BSOD / OS Hang'},{id:'Device',name:'Driver YB / Missing'},{id:'Power',name:'Shutdown / Resume'},{id:'App',name:'App Crash / Hang'},{id:'Display',name:'Display'},{id:'Storage',name:'Storage / I/O'},{id:'Install',name:'Install / Update'},{id:'Hardware',name:'WHEA / Hardware'}];
    const effectiveCategory=computed(()=>category.value!=='Auto'?category.value:({kernel:'BSOD',device:'Device',power:'Power',app:'App',storage:'Storage',install:'Install'}[core.selectedProfiles.value.find(p=>p!=='common')]||'All'));
    const categoryName=computed(()=>categories.find(c=>c.id===effectiveCategory.value)?.name||'全部類別');
    function matches(e,id){
      const p=String(e.provider?.Name||'').toLowerCase(),k=e.summary.kind;
      switch(id){
        case 'BSOD':return ['BSOD','Dump','Shutdown','Hardware'].includes(k);
        case 'Device':return k==='Device'||/kernel-pnp|userpnp|driverframeworks|device setup|devicesetupmanager|codeintegrity/.test(p);
        case 'Power':return k==='Shutdown'||/kernel-power|power-troubleshooter|user-mode-power-service/.test(p);
        case 'App':return k==='App'||/application error|application hang|\.net runtime|windows error reporting/.test(p);
        case 'Display':return k==='Display'||/dxgkrnl|display|nvlddmkm|amdkmdag|igfx/.test(p);
        case 'Storage':return /^(disk|ntfs|refs|volmgr|volsnap|partmgr|storahci|stornvme|iastor.*)$|storport|storage-classpnp/.test(p);
        case 'Install':return /msiinstaller|appxdeployment|windowsupdate|servicing|setupplatform/.test(p);
        case 'Hardware':return k==='Hardware';
        default:return true;
      }
    }
    const categoryEvents=computed(()=>enriched.value.filter(e=>matches(e,effectiveCategory.value)));
    function categoryChanged(){scope.value='all';channel.value='All';search.value='';tab.value='events';filterChanged();}
    function showAll(){relatedWindow.value=null;dateFrom.value='';dateTo.value='';category.value='All';categoryChanged();}
    const spr=computed(()=>{try{return window.PrecogSpr.parse(core.sleepHtml.value);}catch(e){return {error:e.message,sessions:[]};}});
    const offset=computed(()=>Number.isFinite(spr.value?.offset)?spr.value.offset:0);
    const timezone=computed(()=>clock.value==='utc'||!Number.isFinite(spr.value?.offset)?'UTC':'機台 UTC'+(offset.value>=0?'+':'−')+String(Math.floor(Math.abs(offset.value)/60)).padStart(2,'0')+':'+String(Math.abs(offset.value)%60).padStart(2,'0'));
    function time(t){if(!t)return '—';const n=Date.parse(t);if(!Number.isFinite(n))return t;return new Date(n+(clock.value==='machine'?offset.value:0)*60000).toISOString().replace('T',' ').slice(0,19);}
    const level=e=>({'0':'Log','1':'Critical','2':'Error','3':'Warning','4':'Info','5':'Verbose'})[e.level]||e.level;
    const enriched=computed(()=>core.events.value.map(e=>({...e,summary:window.PrecogInterpret.event(e)})));
    const channels=computed(()=>[...new Set(enriched.value.map(e=>e.channel||'Unknown'))].map(name=>({name,count:enriched.value.filter(e=>e.channel===name).length})));
    const bugchecks=computed(()=>enriched.value.filter(e=>e.summary.kind==='BSOD'));
    const failures=computed(()=>enriched.value.filter(e=>e.provider?.Name?.toLowerCase()==='volmgr'&&Number(e.event_id)===161));
    const presentDumps=computed(()=>core.dumps.value.filter(d=>!['NOT_FOUND','EMPTY','ERROR'].includes(d.status)));
    const linkedDumps=computed(()=>core.dumps.value.filter(d=>intersects(d.modified_utc)));
    const attached=computed(()=>presentDumps.value.filter(d=>d.included));
    const visibleEvents=computed(()=>{
      const q=search.value.toLowerCase();
      let ev=categoryEvents.value.filter(e=>intersects(e.time_utc)).filter(e=>(!dateFrom.value||time(e.time_utc).slice(0,10)>=dateFrom.value)&&(!dateTo.value||time(e.time_utc).slice(0,10)<=dateTo.value)).filter(e=>(channel.value==='All'||channel.value===e.channel)&&(!q||JSON.stringify(e).toLowerCase().includes(q)));
      if(scope.value==='important')ev=ev.filter(e=>e.classification||e.summary.kind==='Dump'||['1','2'].includes(e.level));
      else if(scope.value==='warning')ev=ev.filter(e=>['1','2','3'].includes(e.level));
      else if(scope.value==='BSOD')ev=ev.filter(e=>['BSOD','Dump','Shutdown'].includes(e.summary.kind));
      return ev;
    });
    const pages=computed(()=>Math.max(1,Math.ceil(visibleEvents.value.length/60)));
    const rows=computed(()=>visibleEvents.value.slice((Math.min(page.value,pages.value)-1)*60,Math.min(page.value,pages.value)*60));
    const active=computed(()=>selection.value || visibleEvents.value.find(e=>e.summary.kind==='BSOD') || visibleEvents.value[0]);
    const related=computed(()=>active.value?enriched.value.filter(e=>Math.abs(Date.parse(e.time_utc)-Date.parse(active.value.time_utc))<=300000&&(e.classification||['1','2','3'].includes(e.level)||e.summary.kind==='Dump')).sort((a,b)=>a.time_utc.localeCompare(b.time_utc)):[]);
    const recentFailure=computed(()=>active.value?failures.value.filter(e=>Math.abs(Date.parse(e.time_utc)-Date.parse(active.value.time_utc))<=300000):[]);
    const insight=computed(()=>{
      const a=active.value;if(!a)return null;
      const f=window.PrecogInterpret.fields(a),c=f.BugcheckCode;
      if(a.summary.kind==='BSOD')return {title:c?window.PrecogInterpret.hex(c)+(Number(c)===307?' · DPC_WATCHDOG_VIOLATION':''):'BugCheck',facts:[Number(c)===307&&f.BugcheckParameter1==='0x1'?'Parameter 1 = 1：系統累積停留在 DISPATCH_LEVEL 或以上過久。':null,f.BugcheckInfoFromEFI==='true'?'此筆 BugCheck 資訊來自 EFI。':null,recentFailure.value.length?'前後 5 分鐘有 '+recentFailure.value.length+' 筆 volmgr 161，表示 Dump 寫入失敗。':null,core.standalone?.value&&!attached.value.length?'尚未載入 Dump；無法由此判斷原機是否產生 Dump。':'ZIP 實際附上 '+attached.value.length+' 份 Dump。'].filter(Boolean),next:attached.value.length?'先分析附檔 Dump，再比對此事件的代碼與參數。':core.standalone?.value?'可匯入對應 Dump 進一步比對 Module 與堆疊。':'本包可確認 BugCheck 與記錄到的寫入狀態，但沒有堆疊可定位 Driver。下一次重現應優先保留故障前的 DPC／ISR trace，或由 RD 配置 kernel debugger。'};
      if(a.summary.kind==='Dump')return {title:'Dump 未完成寫入',facts:['事件來源：volmgr / 161','此紀錄不能單獨判定 SSD、Driver 或加密 Filter 是根因。'],next:'先比對同次重啟的 Kernel-Power 41、CrashControl 與 paging／dump 儲存條件。'};
      return null;
    });
    const werGroups=computed(()=>{
      const map=new Map();for(const w of core.werSummaries.value.filter(w=>intersects(w.time))){const key=[w.type,w.code,w.app,w.exception,w.module,JSON.stringify(w.signature)].join('|');if(!map.has(key))map.set(key,{...w,reports:[]});map.get(key).reports.push(w);}return [...map.values()];
    });
    const sleepRows=computed(()=>{const rows=(spr.value?.sessions||[]).filter(s=>intersects(s.start,s.end));return sleepOnly.value?rows.filter(s=>s.reason):rows;});
    function choose(e){selection.value=e;}
    function filterChanged(){page.value=1;selection.value=null;}
    return {linkedDumps,relatedWindow,linkTime,clearLink,tabLabel,dateFrom,dateTo,eventRange,category,categories,effectiveCategory,categoryName,categoryEvents,categoryChanged,showAll,tab,scope,channel,search,page,clock,sleepOnly,spr,time,timezone,level,channels,bugchecks,failures,presentDumps,attached,visibleEvents,pages,rows,active,related,insight,werGroups,sleepRows,choose,filterChanged};
  }};
})();
