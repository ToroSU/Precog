(function(){
  const arr=x=>Array.isArray(x)?x:[];
  const fields=e=>Object.fromEntries(arr(e.event_data).map((v,i)=>[v.name || 'Data['+i+']',v.value]));
  const hex=v=>{try{return '0x'+BigInt(String(v)).toString(16).toUpperCase().padStart(8,'0');}catch{return String(v || '未記錄');}};
  function event(e){
    const f=fields(e), p=String(e.provider?.Name || '').toLowerCase(), id=Number(e.event_id);
    let title=e.provider?.Name+' / '+e.event_id, details=[], kind=e.classification?.[0] || 'Event';
    if(p==='microsoft-windows-kernel-power'&&id===41){
      const code=f.BugcheckCode;
      title=code && code!=='0'?'重啟紀錄含 BugCheck '+hex(code):'未正常關機後重啟';
      if(code && code!=='0') kind='BSOD';
      details=[['BugCheck',code==null?'未記錄':hex(code)],['Parameter 1',f.BugcheckParameter1],['Parameter 2',f.BugcheckParameter2],['Parameter 3',f.BugcheckParameter3],['Parameter 4',f.BugcheckParameter4],['EFI 提供 BugCheck',f.BugcheckInfoFromEFI],['SleepInProgress',f.SleepInProgress],['長按電源鍵',f.LongPowerButtonPressDetected],['PowerButtonTimestamp',f.PowerButtonTimestamp]];
    } else if(p==='volmgr'&&id===161){
      title='Dump 寫入失敗';kind='Dump';details=[['Volume',f['Data[0]']],['附加欄位',f['Data[1]']]];
    } else if(p==='eventlog'&&id===6008){
      title='上次非預期關機：'+[f['Data[1]'],f['Data[0]']].filter(Boolean).join(' ');
      details=[['故障時間來源','事件內的當地時間；下方 UTC 是此筆事件寫入時間']];
    } else if(p==='microsoft-windows-wer-systemerrorreporting'&&id===1001){
      title='BugCheck '+(f.param1 || f.BugcheckCode || f['Data[0]'] || '代碼未記錄');
      details=[['Dump 路徑',f.param2 || f.DumpFile || f['Data[1]']],['Report ID',f.param3 || f['Data[2]']]];
    } else if(p==='application error'&&id===1000){
      title=(f.AppName || f['Data[0]'] || 'Application')+' Crash';
      details=[['Module',f.ModuleName || f['Data[3]']],['Exception',f.ExceptionCode || f['Data[6]']],['App Path',f.AppPath],['Module Path',f.ModulePath]];
    } else if(p==='.net runtime'){
      const message=arr(e.event_data).map(v=>v.value||'').join('\n');
      const category=message.match(/^Category:\s*(.+)$/m)?.[1];
      const exception=message.match(/(?:System\.)[\w.]+Exception:\s*[^\r\n]+/)?.[0];
      title=exception || '.NET Runtime 異常';kind='App';details=[['Category',category],['Exception',exception]];
    } else if(p==='microsoft-windows-kernel-pnp'&&id===411){
      title='PnP 裝置啟動問題';kind='Device';details=[['Device',f.DeviceInstanceId],['Driver',f.DriverName],['Service',f.ServiceName],['Problem',f.Problem],['Status',f.Status]];
    } else if(p==='microsoft-windows-kernel-pnp'&&id===219){
      title='裝置 Driver 載入失敗';details=[['Device',f.DriverName || f.DeviceInstanceId],['Driver',f.FailureName],['Status',f.Status]];
    } else details=Object.entries(f).slice(0,8);
    return {title,kind,details:details.filter(x=>x[1]!==undefined&&x[1]!==''), fields:Object.entries(f)};
  }
  function wer(w){
    const f=Object.fromEntries(arr(w.fields).map(r=>[r.key,r.value])), sig=[];
    for(const [k,v] of Object.entries(f))if(/^Sig\[\d+\]\.Name$/.test(k))sig.push([v,f[k.replace('.Name','.Value')] || '未記錄']);
    const find=re=>sig.find(([k])=>re.test(k))?.[1];
    const type=f.EventType || '未記錄 EventType';
    let meaning=/AppxDeploymentFailure/i.test(type)?'AppX 套件部署失敗（非 BlueScreen）':/^APPCRASH$/i.test(type)?'程序當機':/hang/i.test(type)?'程序無回應':/BlueScreen/i.test(type)?'Windows BugCheck':/LiveKernelEvent/i.test(type)?'Live Kernel 事件（不等於 BSOD）':'其他 WER 回報';
    const app=f.AppName || find(/Application Name|應用程式名稱/i), module=find(/Fault Module Name|錯誤模組名稱/i), exception=find(/Exception Code|例外.*代碼/i), code=find(/^Code$|^代碼$|^FailureHresult$/i);
    let time='未記錄';try{if(f.EventTime)time=new Date(Number((BigInt(f.EventTime)-116444736000000000n)/10000n)).toISOString();}catch{}
    return {...w,type,meaning,app,module,exception,code,time,signature:sig,title:[app || type,module,exception || code].filter(Boolean).join(' · ')};
  }
  function sleep(html){
    if(!html)return {status:'未收集 SleepStudy',sessions:[],count:0};
    const doc=new DOMParser().parseFromString(html,'text/html'), sessions=[];
    let count=0;
    for(const table of doc.querySelectorAll('table')){
      const rows=[...table.rows], header=rows.find(r=>/duration|持續時間/i.test(r.textContent)&&/start time|開始時間/i.test(r.textContent));
      if(!header)continue;
      const headers=[...header.cells].map(c=>c.textContent.trim().replace(/\s+/g,' '));
      const col=re=>headers.findIndex(h=>re.test(h));
      const duration=col(/duration|持續時間/i),start=col(/start time|開始時間/i),state=col(/^state$|狀態/i),low=col(/low power|drips|低.*電源|低.*功耗/i);
      let date='';
      for(const row of rows.slice(rows.indexOf(header)+1)){
        const cells=[...row.cells].map(c=>c.textContent.trim().replace(/\s+/g,' '));
        if(cells.length!==headers.length)continue;
        const tm=cells[duration]?.match(/^(\d+):(\d{2}):(\d{2})$/);
        if(!tm)continue;
        count++;
        const stamp=cells[start], day=stamp?.match(/\d{4}-\d{2}-\d{2}/)?.[0];
        if(day)date=day;
        const seconds=Number(tm[1])*3600+Number(tm[2])*60+Number(tm[3]);
        const sleepState=state<0 || /^(sleep|modern standby|睡眠|新式待命)$/i.test(cells[state]);
        const pct=low<0?null:cells[low]?.match(/^(?:SW:\s*)?(\d+(?:\.\d+)?)\s*%/i);
        const reasons=[];
        if(sleepState&&seconds>=120&&pct&&Number(pct[1])<94)reasons.push('低功耗駐留 '+pct[1]+'%（'+(Number(pct[1])<80?'低於 80%':'80–94%')+'）');
        if(reasons.length)sessions.push({start:day?stamp:[date,stamp].filter(Boolean).join(' '),duration:cells[duration],state:state<0?'Modern Standby':cells[state],reason:reasons.join('；'),fields:headers.map((h,i)=>[h,cells[i]]),seconds});
      }
    }
    sessions.sort((a,b)=>b.seconds-a.seconds);
    return {status:count?'已辨識 '+count+' 個時段；列出低功耗駐留不足的前 10 組（長時段優先）':'此報告格式尚未辨識，需查看原始 SleepStudy；不代表沒有異常',sessions:sessions.slice(0,10),count};
  }
  window.PrecogInterpret={event,wer,fields,hex,sleep};
})();
