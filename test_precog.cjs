// Run node test_precog.cjs. Pass the make_test_zips.py output path to exercise JSZip as well.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'), pth=require('node:path'), vm=require('node:vm');
const uiRoot=pth.join(__dirname,'precog-v2');
async function tests(){
  const env={window:{}};
  for(const file of ['driver-data','utils']){
    vm.runInNewContext(await fs.readFile(pth.join(uiRoot,'assets/js/'+file+'.js'),'utf8'),env);
  }
  const data=env.window.PrecogData, utils=env.window.PrecogUtils;
  const dev={publishedDriverName:'INPUT.INF',matchingDrivers:[
    {name:'oem85.inf',status:'Best Ranked'}, {name:'input.inf',status:'Installed'}]};
  const active=data.resolve(dev);
  assert.equal(active.best,'oem85.inf');
  assert.equal(active.name,'input.inf');
  assert.equal(data.resolve(dev,{DriverInfPath:'oem8.inf'}).status,'Conflict');
  assert.equal(data.resolve({matchingDrivers:[dev.matchingDrivers[0]]}).status,'Unknown');
  assert.equal(data.resolve({matchingDrivers:[{name:'test.inf',status:'Outranked'}]}).name,'');
  const idx=data.matchIndex([{...dev,activeDriver:active.name}]);
  assert.equal(idx.get('oem85.inf')[0].bound,false);
  assert.equal(idx.get('input.inf')[0].bound,true);
  const packages=data.packages([{Driver:'input.inf',Inbox:'True'},{Driver:'input.inf',Inbox:'1'}]);
  assert.notEqual(packages[0].key,packages[1].key);
  assert.equal(data.matchPackage(packages[0],idx,new Map([['input.inf',2]]))[0].bound,false);
  assert.equal(data.catalog({CatalogFile:'a.inf'}),'');
  assert.equal(data.catalog({CatalogFile:'folder\\a.cat'}),'a.cat');
  assert.equal(data.mode(null,'[OK] Mode: Basic'),'Basic');
  assert.equal(data.mode({mode:'debug'},''),'Debug');
  assert.equal(utils.parseCsv('\ufeffid,name\r\n1,"a,""b""\n測試"')[0].name,'a,"b"\n測試');
  assert.throws(()=>utils.parseCsv('id,name\n1'));
  assert.throws(()=>utils.parseCsv('id,id\n1,2'));
  const rec={files:[{path:'A.txt',size_bytes:4}]};
  assert.equal(data.inventory(rec,['A.txt','a.txt'],{}).ambiguous.length,1);
  assert.equal(data.inventory(rec,['A.txt'],{}).unknown.length,1);
  assert.equal(data.inventory(rec,['sub/_CollectionManifest.json','sub/A.txt'],{'sub/A.txt':4}).missing.length,0);
  console.log('PASS Precog device, package, catalog, CSV and inventory tests');
  if(!process.argv[2])return;
  const Zip=require('jszip'), BlobMock=require('node:buffer').Blob;
const loadUI=async()=>{
 const html=await fs.readFile(pth.join(uiRoot,"Precog.html"),'utf8');let api,mut=0;
 const VueMock={ref:v=>{let val=v;return {get value(){return val},set value(n){mut++;val=n}}},computed:f=>{let last=-1,v;return {get value(){if(last!==mut){v=f();last=mut}return v}}},createApp:spec=>({mount(){api=spec.setup()}}),watch(){},onMounted(){},onUnmounted(){},nextTick(){}};
 const ctx={JSZip:Zip,Vue:VueMock,document:{documentElement:{dataset:{}}},addEventListener(){},location:{hash:'',protocol:'file:'},URLSearchParams,TextDecoder,TextEncoder,Blob:BlobMock,console,alert(msg){throw Error(msg)}};
 ctx.window=ctx;vm.createContext(ctx);
 for (const [,path] of html.matchAll(/<script src="\.\/([^"]+)"/g)){
  if(path.startsWith('assets/vendor/'))continue;
  const code=await fs.readFile(pth.join(uiRoot,path),'utf8');
  vm.runInContext(code,ctx,{filename:path});
 }
 return {api,ctx};
};

  const run=async raw=>{
    const {api}=await loadUI();
    raw.name='Demo.zip';
    await api.studio.queue([raw]);
    return api;
  };
  const read=name=>fs.readFile(pth.join(process.argv[2],name+'.zip'));
  for(const [file,status,count] of [['partial','PARTIAL',1],['empty','OK',0],['failure','FAIL',undefined]]){
    const api=await run(await read(file));
    const row=api.collectionRows.value.find(r=>r.name==='PnP Problem Devices CSV');
    assert.equal(row.status,status);
    assert.equal(Boolean(api.problemWarning.value),status!=='OK');
    assert.equal(row.count,count);
    assert.equal(api.collectionCounts.value.issues,status==='OK'?0:1);
    assert.equal(api.summaryCards.value.problem,count||0);
    assert.equal(api.summaryCards.value.totalDrivers,2);
    assert.equal(api.summaryCards.value.inbox,1);
    assert.equal(api.finalFilteredDrivers.value.length,1);
    assert.equal(api.getCatalogFileName(api.finalFilteredDrivers.value[0]),'example.cat');
    assert.equal(api.debug.errors.value.length,0);
    for(const key of ['missing','changed','unknown','ambiguous'])assert.equal(api.collectionFiles.value[key].length,0);
    api.driverScope.value='Inbox';
    assert.equal(api.finalFilteredDrivers.value[0].publishedName,'input.inf');
    console.log('PASS '+file);
  }
  const zip=await Zip.loadAsync(await read('partial'));
  zip.remove('_CatalogMap.csv');
  zip.file('_RunLog.txt','short');
  const result=await run(await zip.generateAsync({type:'nodebuffer'}));
  assert.equal(result.collectionFiles.value.missing.join(','),'_CatalogMap.csv');
  assert.equal(result.collectionFiles.value.changed.join(','),'_RunLog.txt');
  console.log('PASS missing and changed archive entries');
}
module.exports=tests;
if(require.main===module)tests().catch(e=>{console.error(e);process.exitCode=1});
