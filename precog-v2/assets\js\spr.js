/* Read report data as JSON-like literals only; never execute imported scripts. */
(function(){
  function extract(html){
    const match=/\bvar\s+LocalSprData\s*=\s*\{/.exec(html);
    if(!match)return null;
    let i=match.index+match[0].length-1,depth=0,out='';
    for(;i<html.length;i++){
      const c=html[i];
      if(c==='"'||c==="'"){
        const quote=c;let raw='',closed=false;
        for(i++;i<html.length;i++){
          if(html[i]===quote){closed=true;break;}
          if(html[i]==='\\'){raw+=html[i]+(html[++i]||'');}else raw+=html[i];
        }
        if(!closed)throw Error('未完整的 SleepStudy 字串');
        if(quote==='"')out+='"'+raw+'"';
        else {if(/\\(?!['\\])/.test(raw))throw Error('不支援的 SleepStudy escape');out+=JSON.stringify(raw.replace(/\\(['\\])/g,'$1'));}
      }else{
        out+=c;if(c==='{')depth++;if(c==='}'&&--depth===0)return JSON.parse(out);
      }
    }
    throw Error('未完整的 SleepStudy 資料');
  }
  function parse(html){
    const data=extract(html);if(!data)return null;
    const types=['Active','Screen Off','Sleep','Standby','Hybrid Sleep','Hibernate','Hybrid Shutdown','Shutdown','Unknown sleep transition','Abnormal Shutdown','BugCheck','Report Generated'];
    const sessions=(data.ScenarioInstances||[]).map(s=>{
      const metadata=Object.fromEntries((s.Metadata?.Values||[]).filter(v=>!v.Key.endsWith('._Header')).map(v=>[v.Key,v.Value]));
      const reason=s.Type===10?'BugCheck '+(metadata['EventLog.BugcheckCode']||''):s.Type===9||s.ExitReason==='Abnormal Shutdown'?'Abnormal Shutdown':s.Type===2&&[2,3].includes(s.ActivityLevel)?'Sleep 活動程度：'+(s.ActivityLevel===3?'高':'中') : '';
      return {id:s.SessionId,type:s.Type,state:types[s.Type]||String(s.Type),start:s.EntryTimestamp,end:s.ExitTimestamp,localStart:s.EntryTimestampLocal?.replace(/Z$/,''),seconds:s.Duration/1e6,power:s.OnAc?'AC':'DC',entry:s.EnterReason,exit:s.ExitReason,reason,metadata};
    });
    return {sessions,offset:data.ReportInformation?.UtcOffset,report:data.ReportInformation};
  }
  window.PrecogSpr={parse};
})();
