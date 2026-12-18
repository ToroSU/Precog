(function (global) {
  "use strict";

  function asArray(value) { if (value == null) return []; return Array.isArray(value) ? value : [value]; }
  function cleanText(value) { return value == null ? '' : String(value).trim(); }
  function joinDetails(values) { return values.map(cleanText).filter(Boolean).join(' | '); }
  function bytesToGB(value) { const n = Number(value); return Number.isFinite(n) && n > 0 ? `${(n / 1073741824).toFixed(1)} GB` : ''; }
  function normalizeAppKey(value) { return cleanText(value).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
  function appDisplayName(app) { return cleanText(app.DisplayName || app.Name || app.PackageFamilyName || app.PackageName || 'Unknown App'); }
  function appPublisher(app) { return cleanText(app.Publisher || app.publisher || ''); }
  function isMicrosoftApp(app) { const publisher = appPublisher(app); const name = appDisplayName(app); return /Microsoft/i.test(publisher) || /^Microsoft/i.test(name) || /CN=Microsoft/i.test(publisher); }
  function appVersion(app) { return cleanText(app.DisplayVersion || app.Version || app.version || ''); }
  function parseWindowsVersionReg(text) { const obj = {}; String(text || '').split(/\r?\n/).forEach(line => { const m = line.match(/^\s*(\w+)\s+REG_\w+\s+(.+)$/); if (m) obj[m[1]] = m[2].trim(); }); return obj; }
  function csvRecords(text) {
    const raw=String(text??'').replace(/^\uFEFF/,'');
    const rows=[]; let row=[], field='', quoted=false, afterQuote=false;
    function endField(){row.push(field);field='';afterQuote=false;}
    function endRow(){endField();if(row.length>1||row[0].trim())rows.push(row);row=[];}
    for(let i=0;i<raw.length;i++){
      const ch=raw[i];
      if(quoted){
        if(ch==='"'&&raw[i+1]==='"'){field+='"';i++;}
        else if(ch==='"'){quoted=false;afterQuote=true;}
        else field+=ch;
      }else if(ch===',')endField();
      else if(ch==='\r'||ch==='\n'){endRow();if(ch==='\r'&&raw[i+1]==='\n')i++;}
      else if(afterQuote&&/\s/.test(ch))continue;
      else if(afterQuote)throw Error('CSV 引號後有多餘字元，第 '+(rows.length+1)+' 筆');
      else if(ch==='"'&&field==='')quoted=true;
      else field+=ch;
    }
    if(quoted)throw Error('CSV 引號未關閉');
    if(row.length||field||afterQuote)endRow();
    return rows;
  }
  function splitCsvLine(line){return csvRecords(line)[0]||[];}
  function parseCsv(text){
    const [header,...records]=csvRecords(text);
    if(!header)return [];
    const fields=header.map(h=>h.trim());
    if(new Set(fields).size!==fields.length)throw Error('CSV 欄位名稱重複');
    return records.map((values,i)=>{
      if(values.length!==fields.length)throw Error('CSV 欄位數不符，第 '+(i+2)+' 筆');
      return Object.fromEntries(fields.map((h,j)=>[h,values[j]]));
    });
  }
  function normalizeProblem(...vals) { const s=vals.filter(Boolean).join(' '); if(!s||/CM_PROB_NONE/i.test(s))return ''; return s; }
  function isProblemStatus(status, problem, cm) { const s=[status,problem,cm].filter(Boolean).join(' '); return !!s && !/\bOK\b/i.test(status||'') && !/CM_PROB_NONE/i.test(s); }
  function firstMeaningfulLine(text) { return String(text||'').split(/\r?\n/).map(s=>s.trim()).find(Boolean)||'Loaded'; }
  function getDxDiagHeadline(text) { const model=(String(text||'').match(/System Model:\s*(.+)/i)||[])[1]; const os=(String(text||'').match(/Operating System:\s*(.+)/i)||[])[1]; return [model,os].filter(Boolean).join(' | ')||'Display / audio diagnostics available'; }
  function getDeviceHuntInfo(rawId) { if(!rawId)return null; const id=String(rawId).toUpperCase(); const pci=id.match(/^PCI\\VEN_([0-9A-F]{4})&DEV_([0-9A-F]{4})/); if(pci)return {type:'pci',vendor:pci[1],device:pci[2],url:`https://devicehunt.com/view/type/pci/vendor/${pci[1]}/device/${pci[2]}`}; const usb=id.match(/^USB\\VID_([0-9A-F]{4})&PID_([0-9A-F]{4})/); if(usb)return {type:'usb',vendor:usb[1],device:usb[2],url:`https://devicehunt.com/view/type/usb/vendor/${usb[1]}/device/${usb[2]}`}; return null; }

  global.PrecogUtils={asArray,cleanText,joinDetails,bytesToGB,normalizeAppKey,appDisplayName,appPublisher,isMicrosoftApp,appVersion,parseWindowsVersionReg,parseCsv,splitCsvLine,normalizeProblem,isProblemStatus,firstMeaningfulLine,getDxDiagHeadline,getDeviceHuntInfo};
})(window);
