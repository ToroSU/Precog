(function(){window.PrecogLocal={create(Vue,debug){
 const {ref,computed}=Vue,checking=ref(false),serviceError=ref(''),connected=ref(false),ready=ref(false),jobId=ref(''),elapsed=ref(0),busy=ref(false),message=ref(''),done=ref(0),total=ref(0),current=ref('');
 let zip=null,generation=0;
 const token=new URLSearchParams(location.hash.slice(1)).get('local');
 const headers=()=>({'X-Precog-Token':token||''});
 const fileMode=location.protocol==='file:';
 const connectionLabel=computed(()=>checking.value?'正在連接本機服務':fileMode?'檢視模式（直接開啟 HTML）':!connected.value?'本機服務未連線':!ready.value?'可讀 EVTX；Dump 偵錯器未就緒':'本機模式：可讀 EVTX、分析 Dump');
 const connectionHelp=computed(()=>fileMode?'請執行同資料夾的 Launch-Precog.cmd，在它開啟的新頁面匯入檔案。直接雙擊 HTML 可看 ZIP 內已有的資料，但不能轉換原始 EVTX 或分析 Dump。':!connected.value?'請重新執行 Launch-Precog.cmd，或按「重新檢查連線」。':!ready.value?'EVTX 仍可讀取。Dump 分析需要同資料夾的 debugger/amd64/cdb.exe；請確認完整工具資料夾已保留。':'匯入 ZIP 或 Dump，按「分析此份」，結果就會出現在本頁。匯出只用來保存或分享，不必匯出再重新開啟。');
 let connecting=null;
 function connect(){if(connecting)return connecting;connecting=(async()=>{connected.value=false;ready.value=false;serviceError.value='';if(!token||location.hostname!=='127.0.0.1')return;
 checking.value=true;const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),5000);
 try{const r=await fetch('/api/status',{headers:headers(),signal:controller.signal});const s=await r.json();connected.value=r.ok&&s.ready;ready.value=connected.value&&s.debugger;serviceError.value=s.error||'';if(!r.ok)serviceError.value='服務驗證失敗，請由啟動器重新開啟頁面。';}
 catch(e){serviceError.value='無法連接本機服務，請重新執行 Launch-Precog.cmd。';}
 finally{clearTimeout(timer);checking.value=false;}})().finally(()=>connecting=null);return connecting;}
 async function ensureConnected(){if(!connected.value)await connect();return connected.value;}

 function setZip(value){zip=value;generation++;message.value=ready.value?'本機分析服務已就緒':'';}
 function addFile(name,file){if(!zip)zip=new JSZip();zip.file(name,file);}
 function entryFor(d){const norm=x=>String(x||'').replace(/\\/g,'/').toLowerCase().replace(/:/g,'').replace(/^.*debugevidence\/files\//,'');return Object.values(zip?.files||{}).find(e=>!e.dir&&norm(e.name)===norm(d.source));}
 async function analyze(d){if(busy.value||!ready.value||!zip)return;
 const entries=d?[entryFor(d)].filter(Boolean):Object.values(zip.files).filter(e=>!e.dir&&/\.(dmp|mdmp)$/i.test(e.name));
 if(!entries.length){message.value='沒有可分析的 ZIP Dump 附檔';return;}
 busy.value=true;done.value=0;total.value=entries.length;const batch=generation;
 let records=[...(debug.analysisRecords.value||[])];
 try{for(const entry of entries){current.value=entry.name.split('/').pop();message.value='分析中；首次下載符號可能需數分鐘。';let result;
 try{if(entry._data?.uncompressedSize>100000000)result={status:'SKIPPED_SIZE',error:'單份 Dump 上限 100 MB'};
 else{const bytes=await entry.async('uint8array');const response=await fetch('/api/analyze',{method:'POST',headers:{...headers(),'Content-Type':'application/octet-stream'},body:bytes});result=await response.json();if(!response.ok)throw Error(result.error||'分析失敗');}}
 catch(e){result={status:'ERROR',error:e.message};}
 if(generation!==batch)break;
 result.source=entry.name;result.analysis_log='PrecogJson/InlineDump-'+encodeURIComponent(entry.name)+'.txt';records=records.filter(r=>r.source!==entry.name);records.push(result);
 debug.accept('PrecogJson/DumpAnalysis.json',JSON.stringify({schema:'Precog.DumpAnalysis.v1',engine:'Microsoft CDB / !analyze -v',generated_utc:new Date().toISOString(),records}));done.value++;
 }message.value='分析完成 '+done.value+' / '+total.value+' 份；請查看各檔案狀態。';}
 finally{busy.value=false;current.value='';}}
 async function exportZip(){if(busy.value)return;if(!zip){exportSummary();return;}busy.value=true;message.value='正在匯出分析 ZIP…';try{const data={schema:'Precog.DumpAnalysis.v1',engine:'Microsoft CDB / !analyze -v',records:debug.analysisRecords.value,generated_utc:new Date().toISOString()};for(const [name,doc] of Object.entries(debug.docs.value))zip.file(name,JSON.stringify(doc));zip.file('_PrecogSession.json',JSON.stringify({standalone:debug.standalone.value,imports:debug.importHistory.value}));zip.file('PrecogJson/DumpAnalysis.json',JSON.stringify(data));for(const r of data.records)if(r.raw_analysis&&r.analysis_log)zip.file(r.analysis_log,r.raw_analysis);const blob=await zip.generateAsync({type:'blob',compression:'DEFLATE'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Precog-Analyzed.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);message.value='分析 ZIP 已匯出';}catch(e){message.value=e.message;}finally{busy.value=false;}}
 async function convert(file){if(!await ensureConnected())throw Error(connectionHelp.value);if(file.size>100000000)throw Error('EVTX 超過 100 MB，請先篩選後匯出');busy.value=true;message.value='正在轉換 '+file.name;
 try{const r=await fetch('/api/evtx',{method:'POST',headers:{...headers(),'Content-Type':'application/octet-stream'},body:file});const data=await r.json();if(!r.ok)throw Error(data.error);data.source=file.name;message.value='EVTX 轉換完成';return data;}finally{busy.value=false;}}
 async function large(){if(!ready.value||busy.value)return;busy.value=true;message.value='請在本機選檔視窗選擇 Dump';elapsed.value=0;let timer;
 try{const r=await fetch('/api/large',{method:'POST',headers:headers()});const chosen=await r.json();if(!r.ok)throw Error(chosen.error);if(chosen.cancelled){message.value='已取消選檔';return;}
 jobId.value=chosen.job;current.value=chosen.source;message.value='本機直接讀取分析中（最多 30 分鐘），不複製原始 Dump';const started=Date.now();timer=setInterval(()=>elapsed.value=Math.floor((Date.now()-started)/1000),1000);
 while(true){await new Promise(r=>setTimeout(r,1000));const response=await fetch('/api/job/'+jobId.value,{headers:headers()});const job=await response.json();if(!response.ok)throw Error(job.error);if(job.status!=='DONE')continue;if(job.error)throw Error(job.error);
 const records=[...debug.analysisRecords.value,job.result];debug.accept('PrecogJson/DumpAnalysis.json',JSON.stringify({schema:'Precog.DumpAnalysis.v1',engine:'Microsoft CDB / !analyze -v',records}));debug.consoleUi.tab.value='dumps';message.value='分析結束：'+job.result.status;break;}}
 catch(e){message.value=e.message;}finally{clearInterval(timer);jobId.value='';busy.value=false;current.value='';}}
 async function cancel(){if(jobId.value){await fetch('/api/cancel/'+jobId.value,{method:'POST',headers:headers()});message.value='正在取消…';}}
 async function downloadFile(name){if(!zip?.file(name)){message.value='原始檔未附入：'+name;return;}if(busy.value)return;busy.value=true;try{const entry=zip.file(name);if(entry._data?.uncompressedSize>100000000)throw Error('檔案超過 100 MB，請從原 ZIP 取出');const blob=await entry.async('blob');const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name.split('/').pop();a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);message.value='已儲存 '+name;}catch(e){message.value=e.message;}finally{busy.value=false;}}
 function exportSummary(){const data={schema:'Precog.DumpAnalysis.v1',engine:'Microsoft CDB / !analyze -v',generated_utc:new Date().toISOString(),records:debug.analysisRecords.value};const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='DumpAnalysis.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}
 async function stop(){if(busy.value)return;try{const r=await fetch('/api/stop',{method:'POST',headers:headers()});if(!r.ok)throw Error('服務仍在分析中');ready.value=false;connected.value=false;message.value='本機服務已關閉';}catch(e){message.value=e.message;}}
 connect();return {downloadFile,checking,serviceError,fileMode,connectionLabel,connectionHelp,connect,ensureConnected,connected,ready,busy,message,done,total,current,addFile,setZip,analyze,exportZip,stop,convert,large,cancel,exportSummary,jobId,elapsed};
}};})();
