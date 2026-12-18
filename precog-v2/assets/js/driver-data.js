/* Functions shared between the device tree, Driver Store and Excel export. */
(function(global){
  'use strict';
  const basename = p => String(p||'').trim().split(/[\\/]/).pop();
  const inf = p => /\.inf$/i.test(basename(p)) ? basename(p).toLowerCase() : '';
  const installed = s => /(?:^|[,/;|]\s*)installed(?:$|\s*[,/;|])/i.test(String(s||'').trim());
  const ranked = m => /\bbest ranked\b/i.test(m.status||'');
  function resolve(dev, status={}){
    // Extension INFs can be installed alongside the functional driver.
    const list = (dev.matchingDrivers || []).filter(m=>! /\bextension\b/i.test(m.status||''));
    const prop = inf(status?.DriverInfPath), top = inf(dev.publishedDriverName);
    const explicit=list.filter(m=>installed(m.status)&&inf(m.name));
    const keys=new Set([prop,top,...explicit.map(m=>inf(m.name))].filter(Boolean));
    const best = list.find(ranked)?.name || '';
    if(keys.size>1)return {name:'',best,status:'Conflict',reason:[...keys].join(' / '),conflict:true};
    const name=[...keys][0]||'';
    if(!name)return {name:'',best,status:'Unknown'};
    const same=list.filter(m=>inf(m.name)===name);
    const match=explicit.find(m=>inf(m.name)===name)||(same.length===1?same[0]:null);
    return {name,best,status:'Installed',ver:prop&&status?.DriverVersion||match?.ver||'',signer:match?.signer||'',date:match?.date||''};
  }
  function packages(rows){
    return rows.map((r,i)=>{
      const publishedName=inf(r.Driver);
      if(!publishedName||!/^(true|false|0|1)$/i.test(r.Inbox||''))throw Error('WindowsDriver 欄位不完整，第 '+(i+2)+' 筆');
      return {key:publishedName+'#'+i,publishedName,originalName:basename(r.OriginalFileName),providerName:r.ProviderName||'',
              className:r.ClassName||'',version:r.Version||'',date:r.Date||'',inbox:/^(true|1)$/i.test(r.Inbox)};
    });
  }
  function catalog(r){return /\.cat$/i.test(basename(r?.CatalogFile))?basename(r.CatalogFile):'';}
  function matchIndex(devices){
    const map=new Map();
    for(const dev of devices){
      const entries=new Map();
      for(const m of dev.matchingDrivers||[]){
        const name=inf(m.name);if(name&&(!entries.has(name)||installed(m.status)))entries.set(name,m);
      }
      if(dev.activeDriver&&!entries.has(dev.activeDriver))entries.set(dev.activeDriver,{});
      for(const [name,m] of entries){
        if(!map.has(name))map.set(name,[]);
        const extension=/\bextension\b/i.test(m.status||'') && installed(m.status);
        const bound=dev.activeDriver===name || extension;
        map.get(name).push({...dev,description:dev.name,deviceClass:dev.className,bound,
          specificInfStatus:dev.bindingConflict?'Conflict':extension?'Installed / Extension':bound?'Installed':ranked(m)?'Best Ranked':m.status||'Candidate',
          specificInfVersion:bound&&!extension?dev.version:m.ver,specificInfDate:m.date,specificInfSigner:bound&&!extension?dev.signer:m.signer});
      }
    }
    return map;
  }
  function matchPackage(driver,index,counts){
    if(!driver)return [];
    const key=driver.publishedName.toLowerCase();
    const rows=index.get(key)||[];
    if(counts.get(key)===1)return rows;
    // A shared filename alone is insufficient to attach a device to one package.
    return rows.map(r=>({...r,bound:false,ambiguous:true,specificInfStatus:'Ambiguous INF'}));
  }
  function mode(manifest,runLog){
    const raw=String(manifest?.mode||runLog.match(/^\[OK\]\s*Mode:\s*(default|basic|debug)\b/im)?.[1]||'').trim().toLowerCase();
    return ({basic:'Basic',default:'Default',debug:'Debug'})[raw]||'未知';
  }
  function inventory(manifest,names,sizes){
    if(!manifest)return null;
    const norm=s=>String(s).replace(/\\/g,'/').replace(/^\/+/,'').toLowerCase();
    const roots=names.map(norm).filter(n=>/(^|\/)_collectionmanifest\.json$/.test(n));
    const root=roots.length===1?roots[0].slice(0,-'_collectionmanifest.json'.length):'';
    const seen=new Map();
    for(const n of names){const k=norm(n);seen.set(k,seen.has(k)?null:n);}
    const missing=[],changed=[],unknown=[],ambiguous=[];
    const entries=manifest.files.filter(f=>f&&typeof f.path==='string');
    for(const f of entries){
      const path=seen.get(root+norm(f.path));
      if(path===undefined){missing.push(f.path);continue;}
      if(path===null||roots.length>1){ambiguous.push(f.path);continue;}
      if(!Number.isSafeInteger(sizes[path])||!Number.isSafeInteger(f.size_bytes))unknown.push(f.path);
      else if(sizes[path]!==f.size_bytes)changed.push(f.path);
    }
    return {total:entries.length, missing,changed,unknown,ambiguous};
  }
  global.PrecogData={resolve,packages,catalog,installed,matchIndex,matchPackage,mode,inventory};
})(window);
