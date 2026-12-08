(function(){
 const CopyValue={props:['value'],data:()=>({copied:false,error:false}),methods:{async copy(){
  const text=String(this.value??'');this.error=false;
  try {try{await navigator.clipboard.writeText(text);}catch{
   const focus=document.activeElement,t=document.createElement('textarea');t.value=text;t.style.cssText='position:fixed;left:-9999px';document.body.append(t);
   try{t.select();if(!document.execCommand('copy'))throw Error('Clipboard unavailable');}finally{t.remove();focus?.focus();}
  }this.copied=true;clearTimeout(this.timer);this.timer=setTimeout(()=>this.copied=false,1400);
  }catch{this.error=true;}
 }},beforeUnmount(){clearTimeout(this.timer)},template:`<span class="copy-value"><span>{{value}}</span><button v-if="value && value!=='N/A'" class="copy-action" :class="{copied}" type="button" :aria-label="'複製 '+value" :title="error?'複製失敗，請選取文字複製':copied?'已複製':'複製'" @click.stop="copy">{{error?'!':copied?'✓':'⧉'}}</button><span class="sr-only" role="status">{{copied?'已複製':error?'複製失敗':''}}</span></span>`};
 const xml=s=>String(s??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
 async function workbook(apps, table=null, sheet="Applications"){
  const zip=new JSZip();
  const rows=table||[['Application','Version','Publisher','Source'],...apps.map(a=>[a.name,a.version||'',a.displayPublisher||'Other / Unknown',a.source||''])];
  zip.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
  zip.file('_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  zip.file('xl/workbook.xml','<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="'+xml(sheet)+'" sheetId="1" r:id="rId1"/></sheets></workbook>');
  zip.file('xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
  zip.file('xl/worksheets/sheet1.xml','<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="55" customWidth="1"/><col min="2" max="8" width="24" customWidth="1"/></cols><sheetData>'+rows.map((r,i)=>'<row r="'+(i+1)+'">'+r.map((v,j)=>'<c r="'+String.fromCharCode(65+j)+(i+1)+'" t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>').join('')+'</row>').join('')+'</sheetData><autoFilter ref="A1:'+String.fromCharCode(64+rows[0].length)+rows.length+'"/></worksheet>');
  return zip.generateAsync({type:'blob',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',compression:'DEFLATE'});
 }
 async function exportApps(apps){const blob=await workbook(apps),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Precog_Applications.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
 async function exportDrivers(rows){const blob=await workbook([],rows,'Drivers'),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Precog_Drivers.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
 window.PrecogUi={CopyValue,exportApps,exportDrivers,workbook};
})();
