(function(){window.PrecogSupplements={create(Vue,debug,local,names,notice,importing){
 const pending=Vue.ref([]),confirmed=Vue.ref(false),working=Vue.ref(false);
 function stage(event){pending.value=Array.from(event.target.files||[]);confirmed.value=false;event.target.value='';}
 async function run(){if(!confirmed.value||working.value||importing.value||local.busy.value)return;working.value=true;importing.value=true;notice.value='';
 try{for(const file of pending.value){const record={name:file.name,bytes:file.size,time:new Date().toISOString(),status:'ERROR',reason:'',machines:[]};let path='';
 try{
 if(file.size>100000000)throw Error('超過 100 MB；大型 Dump 請使用「開啟大型 Dump」');
 const bytes=await file.arrayBuffer(),digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('');
 if(names.value.some(n=>n.startsWith('Supplement/'+digest.slice(0,16)+'/'))){record.status='DUPLICATE';record.reason='相同內容已補充過';debug.importHistory.value.push(record);continue;}
 path='Supplement/'+digest.slice(0,16)+'/'+file.name;
 let doc=null,text='';const ext=file.name.split('.').pop().toLowerCase();
 if(ext==='evtx')doc=await local.convert(file);
 else if(['json','html','wer'].includes(ext)){
 if(file.size>30000000)throw Error('文字檔超過 30 MB');const u=new Uint8Array(bytes);text=new TextDecoder(u[0]===255&&u[1]===254?'utf-16le':u[0]===254&&u[1]===255?'utf-16be':'utf-8',{fatal:true}).decode(bytes).replace(/^\uFEFF/,'');
 if(ext==='json'){doc=JSON.parse(text);if(!['Precog.EventLog.v1','Precog.WER.v1'].includes(doc.schema))throw Error('補充 JSON 僅接受事件或 WER schema；分析 JSON 請由首頁開啟');}
 if(ext==='wer'){doc={schema:'Precog.WER.v1',reports:[{source:path,fields:text.split(/\r?\n/).filter(l=>l.includes('=')).map(l=>({key:l.slice(0,l.indexOf('=')),value:l.slice(l.indexOf('=')+1)}))}]};if(!doc.reports[0].fields.some(f=>f.key==='EventType'))throw Error('WER 缺少 EventType');}
 if(ext==='html'&&!window.PrecogSpr.parse(text))throw Error('不支援此 HTML：找不到 SleepStudy LocalSprData');
 }else if(!['dmp','mdmp'].includes(ext))throw Error('補充支援 EVTX、事件/WER JSON、Report.wer、SleepStudy HTML 與 Dump；ZIP 請另開案件');
 if(doc?.schema==='Precog.EventLog.v1'){
 if(!Array.isArray(doc.events)||doc.events.some(e=>!e||typeof e!=='object'||Array.isArray(e)))throw Error('事件 JSON 結構錯誤');
 const norm=x=>String(x||'').trim().toLowerCase();record.machines=[...new Set(doc.events.map(e=>norm(e.computer)).filter(Boolean))];const hosts=[...new Set(debug.events.value.map(e=>norm(e.computer)).filter(Boolean))];
 if(record.machines.length>1 || (hosts.length&&record.machines.some(h=>!hosts.includes(h))))throw Error('機台名稱不同，未併入：'+record.machines.join(', '));
 }
 if(doc?.schema==='Precog.WER.v1'&&(!Array.isArray(doc.reports)||doc.reports.some(r=>!Array.isArray(r?.fields))))throw Error('WER JSON 結構錯誤');
 if(doc){debug.accept('PrecogJson/Supplement-'+digest+'.json',JSON.stringify(doc));}
 else if(ext==='html')debug.accept(path,text);
 local.addFile(path,file);names.value=[...names.value,path];record.status='IMPORTED';record.reason=record.machines.length?'事件機台：'+record.machines.join(', '):'未提供可比對機台名稱；由使用者確認屬於此案件';record.path=path;
 }catch(e){record.reason=e instanceof SyntaxError?'JSON 格式錯誤：'+e.message:e.message;}
 debug.importHistory.value.push(record);
 }notice.value='補充完成：'+debug.importHistory.value.slice(-pending.value.length).map(r=>r.name+'（'+({IMPORTED:'已加入',DUPLICATE:'重複略過',ERROR:'未加入'}[r.status])+'）').join('、');pending.value=[];debug.consoleUi.filterChanged();
 }finally{working.value=false;importing.value=false;}}
 return {pending,confirmed,working,stage,run};
}};})();
