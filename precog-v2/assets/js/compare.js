/* Compare reads only inventory sources. It never merges or mutates the active case. */
(function(g){
'use strict';
const U=g.PrecogUtils,D=g.PrecogData;
const str=x=>String(x??'').trim(), key=x=>str(x).toLowerCase(),base=x=>str(x).split(/[\\/]/).pop();
const uniq=xs=>[...new Set(xs.filter(Boolean))],group=(xs,k)=>{const m=new Map();for(const x of xs){const id=k(x);if(!id)continue;if(!m.has(id))m.set(id,[]);m.get(id).push(x)}return m};
const index=(xs,k)=>new Map([...group(xs,k)].filter(([,a])=>a.length===1).map(([id,a])=>[id,a[0]]));
const one=x=>Array.isArray(x)?x:x?[x]:[];
const specs={
 p:['_PnpDeviceInfo.csv','PnP Devices CSV'], t:['_PnpParentDevices.csv','Parent Device Collection'],
 d:['_WindowsDriver.csv','Windows Driver CSV'],s:['_SystemSummary.json','System Summary JSON'],
 w:['_InstalledApps_Win32.csv','Installed Apps'],x:['_InstalledApps_Appx.csv','Installed Apps'],
 b:['_PnpDeviceStatus.json','PnP Device Status'],i:['_PnpDeviceInfo.txt','PnP Devices Info'],
 r:['_WindowsVersionReg.txt','Windows Version Reg']
};
async function read(file){
 const zip=await JSZip.loadAsync(file),files=Object.values(zip.files).filter(f=>!f.dir);
 const dict=group(files,f=>key(base(f.name))),notes=[],bad={},v={},status={},counts={},raw={};
 let manifest=null,invalid=false;
 const get=async name=>{
   const list=dict.get(key(name))||[];
   if(list.length>1)throw Error(name+' 路徑重複，請使用單次收集的 ZIP');
   const f=list[0];if(!f)return null;
   if(f._data?.uncompressedSize>30000000)throw Error(name+' 超過 30 MB');
   return (await f.async('string')).replace(/^\uFEFF/,'');
 };
 const folders=uniq(['_SystemSummary.json','_PnpDeviceInfo.csv','_WindowsDriver.csv','_CollectionManifest.json'].flatMap(n=>(dict.get(key(n))||[]).map(f=>'./'+key(f.name).slice(0,-n.length))));
 if(folders.length>1)throw Error('包含多組快照，請分開選取 ZIP');
 const log=await get('_CollectionStatus.txt');
 for(const line of (log||'').split(/\r?\n/)){const i=line.indexOf('=');if(i>0)status[line.slice(0,i).trim()]=line.slice(i+1).trim()}
 const doc=await get('_CollectionManifest.json');
 if(doc!==null)try{
   manifest=JSON.parse(doc);
   if(manifest.schema!=='Dowsing.CollectionManifest.v1'||!Array.isArray(manifest.collectors)||!Array.isArray(manifest.files))throw Error();
   for(const r of manifest.collectors){status[r.name]=r.status;counts[r.name]=r.count}
 }catch{invalid=true;manifest=null;notes.push('Manifest 格式異常，無法驗證清單')}
 const inv=manifest&&D.inventory(manifest,files.map(f=>f.name),Object.fromEntries(files.map(f=>[f.name,f._data?.uncompressedSize])));
 const suspect=new Set(inv?[...inv.missing,...inv.changed,...inv.unknown,...inv.ambiguous].map(n=>key(base(n))):[]);
 for(const [k,[name,collector]] of Object.entries(specs)){
    try{
      const text=await get(name);
      if(text==null){bad[k]='缺檔';continue}
      raw[k]=true;
      if(invalid||suspect.has(key(name)))bad[k]='檔案未通過核對';
      else if(status[collector]&&status[collector]!=='OK')bad[k]=status[collector];
      else if(!status[collector])bad[k]='無收集狀態';
      if(name.endsWith('.csv')){
        const rows=U.parseCsv(text);
        if((!rows.length&&k!=='x'&&k!=='w')||!text.trim())bad[k]='清單為空';
        if(Number.isInteger(counts[collector])&&counts[collector]!==rows.length)bad[k]='筆數不符';
        if(['p','t'].includes(k)&&(rows.some(x=>!str(x.InstanceId)||!str(x.Status))||group(rows,x=>key(x.InstanceId)).size!==rows.length))bad[k]='裝置識別缺漏或重複';
        if(k==='w'&&rows.some(x=>!x.DisplayName))bad[k]='應用程式欄位缺漏';
        if(k==='x'&&rows.some(x=>!x.Name))bad[k]='Appx 欄位缺漏';
        v[k]=k==='d'?D.packages(rows):rows;
      }else if(k==='i')v.i=g.PrecogCompare.parsePnp(text);
      else if(k==='r')v.r=U.parseWindowsVersionReg(text);
      else v[k]=JSON.parse(text);
    }catch(e){bad[k]=e.message||'格式錯誤'}
 }
 if(!v.p?.length&&!v.d?.length&&!v.s?.Model&&!v.w?.length&&!v.x?.length)throw Error('沒有可比較的 Dowsing 清單');
 for(const k of ['p','t','s','d','w','x','i','b','r'])if(bad[k]&&(!['i','b','r'].includes(k)||raw[k]))notes.push(specs[k][0]+' · '+bad[k]);
 if(v.p&&v.t&&!bad.t){
   const ids=new Set(v.t.map(t=>key(t.InstanceId)));
   if(v.p.length!==v.t.length||v.p.some(p=>!ids.has(key(p.InstanceId)))){bad.t='兩次列舉不一致';notes.push('裝置與 Parent 清單不同步，未推定裝置消失')}
 }
 const byId=x=>key(x.InstanceId),parents=index(bad.t?[]:v.t||[],byId),bindings=index(bad.b?[]:one(v.b?.Devices),byId),
   info=index(bad.i?[]:v.i||[],x=>key(x.instanceId)),packages=index(bad.d?[]:v.d||[],x=>key(x.publishedName));
 const devices=(v.p||[]).map(row=>{
    const id=byId(row),t=parents.get(id)||{},b=bindings.get(id)||{},i=info.get(id)||{};
    const code=str(b.ProblemCode??row.ConfigManagerErrorCode),problem=str(row.Problem);
    const ghost=/PHANTOM|^45$/i.test(code)||/PHANTOM/.test(problem);
    const live=key(t.Present),unknown=key(row.Status)==='unknown';
    const state=(live==='true'&&ghost||live==='false'&&!ghost&&!unknown)?'uncertain':
      ghost||live==='false'?'ghost':unknown&&live!=='true'?'uncertain':'live';
    const fail=state==='live'&&(/error|degraded/i.test(row.Status)||[code,problem,row.ConfigManagerErrorCode].some(s=>s&&!/^(0|CM_PROB_NONE|none|ok)$/i.test(s)));
    const active=D.resolve(i,{DriverInfPath:t.DriverInfPath||b.DriverInfPath,DriverVersion:t.DriverVersion||b.DriverVersion});
    const conflict=!!active.conflict||!!(t.DriverInfPath&&b.DriverInfPath&&key(t.DriverInfPath)!==key(b.DriverInfPath));
    const inf=conflict?'':key(active.name),pkg=packages.get(inf);
    const className=str(row.Class),name=str(row.FriendlyName)||className||row.InstanceId;
    const hw=key(t.HardwareId||i.hwids?.[0]||id.split('\\').slice(0,2).join('\\'));
    return {id,instanceId:row.InstanceId,name,className,state,fail,hw,location:key(t.LocationPath),parent:key(t.ParentInstanceId),
     code:code||problem,label:state==='ghost'?'離線':state==='uncertain'?'狀態不明':fail?(/^\d+$/.test(code)&&code!=='0'?'Code '+code:problem||row.Status):row.Status,
     inf,original:key(pkg?.originalName||(!/^oem\d+\.inf$/i.test(inf)?inf:'')),provider:pkg?.providerName||'',ver:conflict?'':str(active.ver||pkg?.version),
     conflict,match:str(t.MatchingDeviceId||b.MatchingDeviceId),evidence:{PnP:row,Parent:t,DriverInfPath:b.DriverInfPath,ProblemCode:b.ProblemCode,Published:i.publishedDriverName,Package:pkg}};
 });
 const sys=v.s||{},reg=!bad.r&&v.r||{},build=str(reg.CurrentBuild||sys.OSBuild||sys.OSVersion),ubr=reg.UBR&&Number.isFinite(Number(reg.UBR))?String(Number(reg.UBR)):'';
 const stamp=str(manifest?.started_local||sys.Timestamp||status.Timestamp);
 const apps=(list,type)=>list.map(r=>({name:str(r.DisplayName||r.Name),pub:str(r.Publisher),ver:str(r.DisplayVersion||r.Version),type,id:key(type==='Appx'?[r.PackageFamilyName||r.Name,r.Architecture,r.ResourceId].join('|'):[r.DisplayName,r.Publisher,r.Source].join('|'))}));
 return {name:file.name,devices,drivers:v.d||[],bad,notes,sys,stamp,build:[build,ubr].filter(Boolean).join('.'),mode:manifest?.mode||'Legacy',
  win:apps(v.w||[],'Win32'),appx:apps(v.x||[],'Appx'),version:manifest?.dowsing_version||status.Version||''};
}
const same=(a,b)=>!!(str(a)&&str(b)&&key(a)===key(b)),different=(a,b)=>!!(str(a)&&str(b)&&key(a)!==key(b));
function suggest(a,b){
 if(different(a.sys.Model,b.sys.Model)||different(a.sys.ComputerName,b.sys.ComputerName))return 'machine';
 if(same(a.sys.ComputerName,b.sys.ComputerName)&&same(a.build,b.build)&&same(a.sys.BIOSVersion,b.sys.BIOSVersion))return 'stress';
 return 'image';
}
function order(a,b){
 if(!/^\d+(\.\d+)*$/.test(a)||!/^\d+(\.\d+)*$/.test(b))return '版本變更';
 const av=a.split('.').map(Number),bv=b.split('.').map(Number);
 for(let i=0;i<Math.max(av.length,bv.length);i++)if((av[i]||0)!==(bv[i]||0))return (av[i]||0)>(bv[i]||0)?'降版':'升版';
 return '版本格式';
}

const groups={critical:'新增異常',attention:'優先確認',unknown:'無法確認',existing:'既有異常',resolved:'已恢復',system:'系統與 BIOS',device:'裝置變更',driver:'已綁定驅動',packages:'OEM 套件',inbox:'Inbox 套件',apps:'應用程式',expected:'預期更新',routine:'編號與識別差異'};
function diff(a,b,mode='image',rules=[]){
 const entries=[],stress=mode==='stress',machine=mode==='machine';
 const crossBuild=different(a.build,b.build);
 const notes=[...a.notes.map(s=>'A · '+s),...b.notes.map(s=>'B · '+s)];
 const ruleSet=new Set(rules);
 function push(category,title,tag,rows,extra={}){
   const e={category,title,tag,rows:rows.map(r=>r.map(str)),...extra};
   if(e.rule&&ruleSet.has(e.rule))e.category='expected';
   e.summary=e.rows.find(r=>r[1]!==r[2])||e.rows[0];
   e.id=entries.length;entries.push(e);return e;
 }
 const verRule=(domain,id,v1,v2)=>JSON.stringify([domain,key(id),key(v1),key(v2)]);
 const changed=(label,x,y,kind='system')=>{if(different(x,y))push(stress?'attention':kind,label,'變更',[[label,x,y]])};
 if(!a.bad.s&&!b.bad.s){
  for(const k of ['Model','SystemSKU','BaseBoardProduct','BIOSVersion','SecureBoot','TotalPhysicalMemoryGB','OSName'])changed(k,a.sys[k],b.sys[k]);
  changed('OS Build',a.build,b.build);
 }
 if(!machine&&different(a.sys.ComputerName,b.sys.ComputerName))notes.push('電腦名稱不同，請確認是否為同一台 DUT。');
 if(different(a.sys.Model,b.sys.Model))notes.push('機型不同，未配對的裝置僅列為配置差異。');
 if(Date.parse(a.stamp)>Date.parse(b.stamp))notes.push('B 的收集時間早於 A，請確認比較方向。');
 if(stress&&crossBuild)notes.push('OS Build 不同，建議使用 Image。Inbox 套件變動已收合，裝置狀態仍逐項檢查。');
 const blocked=a.bad.p||b.bad.p;
 const noLoss=blocked||a.bad.t==='兩次列舉不一致'||b.bad.t==='兩次列舉不一致'||different(a.sys.Model,b.sys.Model);
 if(blocked)notes.push('裝置清單不完整，僅列出雙方可配對的資料，無法判斷裝置增減與異常轉換。');
 const pairs=[],aa=new Set(a.devices),bb=new Set(b.devices);
 function pairBy(fn,reason){
   const left=index(aa,fn),right=index(bb,fn);
   for(const [k,x] of left){const y=right.get(k);if(!y)continue;
     if(reason==='Instance ID'&&different(x.hw,y.hw)&&x.location&&y.location&&different(x.location,y.location))continue;
     aa.delete(x);bb.delete(y);pairs.push([x,y,reason]);
   }
 }
 pairBy(x=>x.id,'Instance ID');
 const hardware=x=>x.state==='live'&&x.hw&&x.hw.includes('\\')?key(x.className)+'|'+x.hw:'';
 pairBy(x=>hardware(x)&&x.location?hardware(x)+'|'+x.location:'','硬體 ID + 位置');
 if(!stress)pairBy(x=>hardware(x)&&!/^((swd|root|htree)\\)/i.test(x.hw)?hardware(x):'','唯一硬體 ID');
 const idsB=new Map(pairs.map(([x,y])=>[x.id,y.id]));
 const gone=new Map();

 function bind(x,y,how){
    return {aid:x?.instanceId,bid:y?.instanceId,how,raw:[x?.evidence,y?.evidence]};
 }
 
 const details=(x,y)=>[['裝置狀態',x?.label||'未列出',y?.label||'未列出'],['Driver Version',x?.ver,y?.ver],['Original INF',x?.original,y?.original],['Published INF',x?.inf,y?.inf],['Matching ID',x?.match,y?.match],['Parent',x?.parent,y?.parent],['Instance ID',x?.instanceId,y?.instanceId]].filter(r=>r[1]||r[2]);
 const seenBindings=new Set();
 for(const [x,y,how] of pairs){
   if(x.state==='ghost'&&y.state==='ghost')continue;
   const meta=bind(x,y,how),rows=details(x,y);
   const emit=(cat,tag,opt={})=>push(cat,y.name,tag,rows,{...meta,...opt});
   if(x.state==='uncertain'||y.state==='uncertain'){
     if(x.state!==y.state||different(x.label,y.label))emit('unknown','在場狀態不明');
     continue;
   }
   if(x.state==='live'&&y.state==='ghost'){
     if(noLoss)emit('unknown','離線待確認');else gone.set(x.id,[x,y]);continue;
   }
   const binding=different(x.original,y.original)||different(x.provider,y.provider)||different(x.match,y.match);
   const ver=different(x.ver,y.ver),inf=different(x.inf,y.inf);
   const moved=x.parent&&y.parent&&idsB.has(x.parent)&&idsB.get(x.parent)!==y.parent;
   if(x.fail!==y.fail||x.fail&&y.fail&&different(x.code,y.code)){
     if(blocked)emit('unknown','狀態待確認');
     else if(y.fail)emit('critical',x.fail?'錯誤碼變更':'新增 YB');
     else if(y.state==='live'&&key(y.label)==='ok')emit('resolved','恢復正常');
     else emit('unknown','狀態待確認');
   }else if(x.state==='ghost')emit(stress?'attention':'device','重新連線');
   else if(x.fail&&y.fail)emit(ver||binding||moved?'attention':'existing',ver||binding||moved?'既有 YB · 配置變更':'持續 YB');
   else if(x.conflict||y.conflict)emit('unknown','綁定來源衝突');
   else if(moved)emit('attention','上層裝置改變');
   else if(binding)emit('attention','綁定變更');
   else if(ver){
      const tag=order(x.ver,y.ver),rule=x.original&&same(x.original,y.original)&&tag==='升版'?verRule('device',x.original+'|'+x.provider+'|'+x.hw,x.ver,y.ver):null;
      const inbox=x.evidence.Package?.inbox&&y.evidence.Package?.inbox;
      emit(inbox&&crossBuild?'inbox':stress||tag==='降版'?'attention':'driver',tag,{rule});
   }else if(inf){
      if(same(x.original,y.original)&&same(x.ver,y.ver)&&same(x.provider,y.provider))emit('routine','INF 重新編號');
      else emit('unknown','INF 對應待確認');
   }else if(!same(x.id,y.id))emit('routine','Instance ID 變更');
   if((ver||inf)&&same(x.original,y.original))seenBindings.add([x.original,key(x.provider),x.ver,y.ver].join('|'));
 }
 const leftHW=group(aa,hardware),rightHW=group(bb,hardware);
 const leftLoc=group(aa,x=>x.location),rightLoc=group(bb,x=>x.location);
 if(!blocked){
   for(const x of aa){
     if(x.state!=='live')continue;
     const ambiguous=rightHW.has(hardware(x))||rightLoc.has(x.location);
     if(ambiguous||noLoss)push('unknown',x.name,ambiguous?'配對不唯一':'僅 A 列出',details(x),bind(x,null,'未配對'));
     else gone.set(x.id,[x,null]);
   }
   for(const y of bb){
     if(y.state!=='live')continue;
     const amb=leftHW.has(hardware(y))||leftLoc.has(y.location);
     push(y.fail?(amb||machine?'attention':'critical'):amb?'unknown':stress?'attention':'device',y.name,y.fail?'B 偵測到 YB':amb?'配對待確認':'僅 B 列出',details(null,y),bind(null,y,'未配對'));
   }
 }
 // Resolve the highest missing ancestor. Never infer a cause from topology alone.
 const trees=new Map();
 for(const [id,[x]] of gone){
    let root=id;const visited=new Set();
    while(gone.has(gone.get(root)[0].parent)){
      if(visited.has(root)){root=id;break}visited.add(root);root=gone.get(root)[0].parent;
    }
    if(!trees.has(root))trees.set(root,[]);
    if(id!==root)trees.get(root).push(x);
 }
 for(const [id,kids] of trees){
   const [x,y]=gone.get(id),rows=details(x,y);
   for(const kid of kids)rows.push(['下游 · '+kid.name,kid.label,gone.get(kid.id)[1]?.label||'未列出']);
   push(machine?'device':stress?'critical':'attention',x.name,(machine?'僅 A 在場':y?'轉為離線':'未偵測到')+(kids.length?' · 下游 '+kids.length+' 個':''),rows,
     {...bind(x,y,'依 A 的 Parent 關係合併，請確認外接配置'),children:kids.map(d=>d.instanceId)});
 }
 function compareSets(left,right,idFn,version,visit){
    const lm=group(left,idFn),rm=group(right,idFn);
    for(const id of new Set([...lm.keys(),...rm.keys()])){
       const l=lm.get(id)||[],r=rm.get(id)||[],untouched=r.slice(),unmatched=[];
       for(const x of l){
          const at=untouched.findIndex(y=>same(version(x),version(y))||(!version(x)&&!version(y)));
          if(at<0){unmatched.push(x);continue}
          const [y]=untouched.splice(at,1);
          if(l.length===1&&r.length===1&&different(x.publishedName,y.publishedName))visit([x],[y],id,'重新編號');
       }
       if(unmatched.length||untouched.length)visit(unmatched,untouched,id,'');
    }
 }
 if(!a.bad.d&&!b.bad.d){
   const packageID=d=>key([d.inbox?'inbox':'oem',d.originalName||(!/^oem\d+\.inf$/i.test(d.publishedName)?d.publishedName:'?'),d.providerName,d.className].join('|'));
   compareSets(a.drivers,b.drivers,packageID,d=>d.version,(l,r,id,tag)=>{
     const x=l[0],y=r[0],d=x||y,amb=l.length>1||r.length>1||id.includes('|?|');
     if(!amb&&x&&y&&seenBindings.has([key(d.originalName),key(d.providerName),x.version,y.version].join('|')))return;
     const label=amb?'多版本或識別不完整':tag||(!x?'新增':!y?'移除':order(x.version,y.version));
     const category=amb?'unknown':tag?'routine':d.inbox&&crossBuild?'inbox':stress||label==='降版'?'attention':d.inbox?'inbox':'packages';
     const show=arr=>arr.map(v=>[v.publishedName,v.version].join(' · ')).join(' / ')||'未列出';
     push(category,d.originalName||d.publishedName,label,[[d.className||'Driver',show(l),show(r)],['Provider',x?.providerName,y?.providerName]],
       {raw:[l,r],how:d.inbox?'Windows Inbox':'OEM',rule:label==='升版'?verRule('package',id,x.version,y.version):null});
   });
 }
 for(const [k,type] of [['w','win'],['x','appx']]){
  if(a.bad[k]||b.bad[k])continue;
  compareSets(a[type],b[type],d=>d.id,d=>d.ver,(l,r,id)=>{
    const x=l[0],y=r[0],d=x||y,amb=l.length>1||r.length>1,fmt=vs=>vs.map(e=>e.ver||'版本未知').join(' / ')||'未列出';
    push(amb?'unknown':'apps',d.name,amb?'多版本':!x?'新增':!y?'移除':order(x.ver,y.ver),[[d.type,fmt(l),fmt(r)],['Publisher',x?.pub,y?.pub]]);
  });
 }
 return {entries,notes:uniq(notes)};
}

function create(Vue,host){
 const {ref,computed}=Vue,box=Vue.shallowRef||ref;
 const visible=ref(false),slots=box([null,null]),busy=ref(false),error=ref(''),manual=ref(''),search=ref(''),limit=ref({}),serial=ref(0);
 const project=ref('Default'),rules=ref([]),persist=ref(true);
 let current=null;
 const ready=computed(()=>slots.value.every(Boolean));
 const suggested=computed(()=>ready.value?suggest(...slots.value.map(s=>s.data)):'image');
 const mode=computed(()=>manual.value||suggested.value);
 const result=computed(()=>ready.value?diff(slots.value[0].data,slots.value[1].data,mode.value,rules.value):{entries:[],notes:[]});
 const view=computed(()=>{
    const q=key(search.value),by=group(result.value.entries.filter(e=>!q||key([e.title,e.tag,e.how,e.rows.flat().join(' '),groups[e.category]].join(' ')).includes(q)),e=>e.category);
    return Object.keys(groups).filter(k=>by.has(k)).map(k=>({k,title:groups[k],count:by.get(k).length,rows:by.get(k).slice(0,limit.value[k]||40)}));
 });
 const important=computed(()=>result.value.entries.filter(r=>['critical','attention'].includes(r.category)).length);
 const storage=()=> 'precog.compare.v1.'+key(project.value||'Default');
 function loadRules(){
    project.value=str(project.value)||'Default';persist.value=true;
    try{const items=JSON.parse(localStorage.getItem(storage())||'[]');rules.value=Array.isArray(items)?items.filter(v=>typeof v==='string'):[]}
    catch{rules.value=[];persist.value=false}
 }
 function saveRules(list){
    rules.value=list;
    try{localStorage.setItem(storage(),JSON.stringify(list));persist.value=true}catch{persist.value=false}
 }
 function toggle(r){saveRules(rules.value.includes(r)?rules.value.filter(v=>v!==r):[...rules.value,r])}
 function clearView(){search.value='';limit.value={};serial.value++}
 function switchMode(v){manual.value=v;clearView()}
 function swap(){if(!busy.value){slots.value=slots.value.slice().reverse();clearView()}}
 function reset(){if(!busy.value){slots.value=[null,null];error.value='';switchMode('')}}
 async function load(files,at){
    if(busy.value||host.locked())return;
    const list=Array.from(files||[]);if(!list.length)return;
    visible.value=true;error.value='';
    if(list.length>2||list.some(f=>!/\.zip$/i.test(f.name))){error.value='請選擇一或兩份 Dowsing ZIP。';return}
    busy.value=true;
    try{
      const next=slots.value.slice();
      for(let i=0;i<list.length;i++){
        const n=list.length===2?i:at??(next[0]?1:0);
        next[n]={file:list[i],data:await read(list[i])};
      }
      slots.value=next;clearView();
    }catch(e){error.value='匯入失敗，已保留原有資料。'+e.message}
    finally{busy.value=false}
 }
 function open(){visible.value=true;if(current&&!slots.value[0])return load([current],0)}
 async function inspect(n,id){
   const item=slots.value[n];if(!item||busy.value||host.locked())return;
   if(current!==item.file&&host.modified()&&!g.confirm('切換快照會清除目前工作區的補充資料。請先儲存案件 ZIP。繼續切換？'))return;
   busy.value=true;
   try{if(current!==item.file)await host.activate(item.file);
      if(current!==item.file)throw Error('無法開啟來源 ZIP');
      host.inspect(id);visible.value=false;
   }catch(e){error.value=e.message}finally{busy.value=false}
 }
 async function exportReport(){
    const [a,b]=slots.value.map(s=>s.data);
    const rows=[['A',a.name,'B',b.name,'Mode',mode.value,'Project',project.value],
      ['分類','項目','狀態','欄位','A · 基準','B · 本次','配對依據','組別']];
    for(const line of result.value.notes)rows.push(['資料限制',line]);
    for(const row of result.value.entries)for(const vals of row.rows)rows.push([groups[row.category],row.title,row.tag,...vals,row.how||'',row.id+1]);
    try{
      const blob=await g.PrecogUi.workbook([],rows,'Compare'),url=URL.createObjectURL(blob),link=document.createElement('a');
      link.download='Precog_Compare.xlsx';link.href=url;link.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
    }catch(e){error.value='匯出失敗。'+e.message}
 }
 loadRules();
 return {visible,slots,busy,error,manual,search,limit,serial,project,rules,persist,ready,suggested,mode,result,view,important,loadRules,
    removeRule:toggle,describe:r=>{try{return JSON.parse(r).slice(1).join(' → ')}catch{return r}},
    more:k=>limit.value={...limit.value,[k]:(limit.value[k]||40)+80},toggle,switchMode,swap,reset,open,load,inspect,exportReport,
    current:f=>{current=f},raw:x=>JSON.stringify(x,null,2),labels:{image:'Image',stress:'Stress',machine:'Machine'}};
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
      return res;
    }

g.PrecogCompare={read,diff,suggest,create,groups,order,parsePnp};
})(window);
