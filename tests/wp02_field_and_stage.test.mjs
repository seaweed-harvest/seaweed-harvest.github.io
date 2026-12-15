import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const labels=await import('data:text/javascript;base64,'+Buffer.from(read('assets/js/reef_mkwiro_raft_labels.js')).toString('base64'));
const expected={"MK-R1":"Raft C","MK-R2":"Raft A","MK-R3":"Raft B","MK-SF1/R1":"Off-bottom C","MK-SF2/R2":"Off-bottom A","MK-SF3/R3":"Off-bottom B","TB-R1":"Raft A","TB-R2":"Raft B","TB-SF1/R1":"Off-bottom A","TB-SF2/R2":"Off-bottom B"};
test('all ten field labels preserve canonical site IDs and existing descriptive mapping',()=>{
 for(const [code,label] of Object.entries(expected)){
  assert.equal(labels.reefSiteDisplayLabel(code),label);
  assert.equal(labels.reefSiteDisplayLabel(code.toLowerCase()),label);
 }
 assert.equal(labels.reefSiteDisplayLabel('NEW','New site'),'New site');
 assert.equal(labels.reefSiteDisplayLabel('NEW'),'NEW');
 assert.equal(labels.pairedMkwiroSites('MK-SF2/R2').raftCode,'MK-R2');
 assert.match(labels.mkwiroRaftDisplayLabel('MK-R2'),/Raft A/);
 const capture=read('assets/js/reef_nursery_site_capture.js');
 assert.ok(capture.includes('reefSiteDisplayLabel(site.site_code, site.site_name)'));
 assert.ok(capture.includes('ag_reef_sample_rope_register_save_visit'));
});
const stage=read('assets/js/mawimbi_process_flow.js');
const ctx=vm.createContext({});
vm.runInContext(stage.slice(stage.indexOf('function submitMinorStageRevisionOnEnter('),stage.indexOf('function collectVariableRows(')),ctx);
test('implicit Enter saves only minor revisions; explicit buttons, textareas and IME retain native behavior',()=>{
 let submits=0, prevented=0;
 const button={disabled:false};
 const form={querySelector:selector=>{assert.match(selector,/minor/);return button},requestSubmit:b=>{assert.equal(b,button);submits++}};
 const event=(override={})=>({key:'Enter',target:{tagName:'INPUT',type:'text'},currentTarget:form,preventDefault(){prevented++},...override});
 ctx.submitMinorStageRevisionOnEnter(event());
 assert.equal(submits,1);assert.equal(prevented,1);
 ctx.submitMinorStageRevisionOnEnter(event({repeat:true}));
 assert.equal(submits,1);assert.equal(prevented,2);
 for(const target of [{tagName:'TEXTAREA'},{tagName:'BUTTON'},{tagName:'INPUT',type:'checkbox'}])ctx.submitMinorStageRevisionOnEnter(event({target}));
 ctx.submitMinorStageRevisionOnEnter(event({isComposing:true}));
 assert.equal(prevented,2);
 button.disabled=true;ctx.submitMinorStageRevisionOnEnter(event());
 assert.equal(submits,1);assert.equal(prevented,3);
});
test('stage form preserves hidden metadata, explicit minor/major controls and existing owner navigation',()=>{
 const html=read('mawimbi_process_flow.html');
 for(const name of ['material_state','evidence_status'])assert.ok(html.includes('<input name="'+name+'" type="hidden">'));
 assert.ok(html.includes('name="version_change" value="major" type="submit"'));
 assert.ok(html.includes('name="version_change" value="minor" type="submit"'));
 assert.ok(stage.includes('setForm(els.mawimbiStageForm, revision)'));
 assert.ok(stage.includes('Object.fromEntries(new FormData(form).entries())'));
 assert.match(read('assets/js/app_navigation.js'),/isProtectedOwner\(profile\)[\s\S]{0,160}Mawimbi Process Flow[\s\S]{0,120}requiredAggregator: "MAWIMBI"/);
});

const {loadGrowthRecords,growthCsv}=await import("data:text/javascript;base64,"+Buffer.from(read("assets/js/reef_nursery_growth_export.js")).toString("base64"));
const sites=[{site_code:"MK-R1",location:"mkwiro",site_name:"Rectangular, raft",structure_type:"raft"},{site_code:"TB-SF1/R1",location:"tumbe",site_name:"=unsafe",structure_type:"off_bottom"}];
const context={allowed:true,access_mode:"authenticated",sites};
const base={rope_number:1,cycle_number:1,status:"closed",species:"spinosum",date_seeded:"2026-10-01",rope_weight_kg:0.1,initial_weight_kg:1.6,week_2_date:"2026-10-13",week_2_kg:3.455,week_4_date:"2026-10-28",week_4_kg:8.1};
const calls=[];
async function readGrowthFixture(name,{p_site_code:code}) {
  calls.push([name,code]);
  if(name.endsWith("seed_counts"))return {site_code:code,rows:code==="MK-R1"?[{cycle_id:"first",initial_count:0,week_2_count:12}]:[]};
  return {site_code:code,rows:code==="MK-R1"?[
    {...base,cycle_id:"first"},{...base,cycle_id:"second",status:"active",cycle_number:2,date_seeded:"2026-11-09",week_2_date:"2026-11-19",week_2_kg:1.4,week_4_date:null,week_4_kg:null},
    {cycle_id:"empty",rope_number:2,cycle_number:1,status:"active"}
  ]:[{...base,cycle_id:"third",status:"active",week_2_kg:1.2,rope_weight_kg:null}]};
}
test("every site and saved cycle, blank placeholders omitted, counts joined",async()=>{
  const rows=await loadGrowthRecords(context,readGrowthFixture);
  assert.equal(rows.length,3);
  assert.deepEqual(rows.map(x=>x.row.cycle_id),["first","second","third"]);
  assert.equal(calls.length,4);
  assert.equal(rows[0].counts.initial_count,0);
  const csv=growthCsv(rows);
  assert.ok(csv.includes('"Rectangular, raft"'));
  assert.ok(csv.includes('"\'=unsafe"'));
  assert.ok(csv.includes('"-20"'));
  assert.ok(!csv.includes('"empty"'));
  assert.ok(!csv.includes("undefined"));
  const [header,...data]=csv.trim().split("\r\n");
  const columns=header.replace(/^\uFEFF/,"").split(",");
  const parse=s=>[...s.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(m=>(m[1]??m[2]).replace(/""/g,'"'));
  const first=parse(data[0]),second=parse(data[1]),third=parse(data[2]);
  const get=(r,k)=>r[columns.indexOf(k)];
  assert.equal(get(first,"w0_w2_days"),"12");
  assert.equal(get(first,"w0_w2_gain_g_day"),"154.583333");
  assert.equal(get(first,"initial_count"),"0");
  assert.equal(get(second,"week_4_gross_kg"),"");
  assert.equal(get(third,"initial_net_kg"),"");
  assert.equal(get(third,"w0_w2_sgr_pct_day"),"");
});
test("anonymous, unavailable sites, failed request and malformed payload reject",async()=>{
  let called=false;
  await assert.rejects(loadGrowthRecords({...context,access_mode:"public"},()=>{called=true}),/sign-in/);
  assert.equal(called,false);
  await assert.rejects(loadGrowthRecords({...context,sites:[]},readGrowthFixture),/No authorised/);
  await assert.rejects(loadGrowthRecords(context,async(name,args)=>{
    if(args.p_site_code===sites[1].site_code)throw Error("offline");
    return readGrowthFixture(name,args);
  }),/offline/);
  await assert.rejects(loadGrowthRecords(context,async()=>({rows:[]})),/Incomplete/);
});
test("duplicate cycle rejects rather than returning incomplete CSV",async()=>{
  await assert.rejects(loadGrowthRecords(context,async(name,{p_site_code:code})=>({site_code:code,rows:name.endsWith("seed_counts")?[]:[{...base,cycle_id:"duplicate"}]})),/duplicate/);
});

test('growth download handler is signed-in only, aborts partial exports and re-enables the button',async()=>{
 const capture=read('assets/js/reef_nursery_site_capture.js');
 const handler=capture.slice(capture.indexOf('function bindGrowthDownload() {'),capture.indexOf('async function configureStandaloneShell() {'));
 const html=read('reef_nursery_seaweed_data.html'),worker=read('service-worker.js');
 assert.match(html,/id="reefDownloadGrowthCsv"[^>]*hidden/);
 assert.ok(html.includes('reef_nursery_site_capture.js?v=20261214growthcsv'));
 assert.ok(worker.includes('"./assets/js/reef_nursery_growth_export.js"'));
 assert.ok(capture.includes('bindEvents();\n    bindGrowthDownload();'));
 let listener, downloads=0, fail=false;
 const button={hidden:true,disabled:false,addEventListener(type,cb){assert.equal(type,'click');listener=cb;}};
 const status={textContent:''};
 const state={context:{access_mode:'public'}};
 const scope=vm.createContext({state,document:{getElementById:id=>id==='reefDownloadGrowthCsv'?button:status},readWithDeadline:fn=>fn(),rpc:async()=>context,loadGrowthRecords:async()=>{assert.equal(button.disabled,true);if(fail)throw Error('offline');return [{row:{}}];},saveGrowthCsv:()=>{downloads++;},connectionErrorMessage:(_error,message)=>message});
 vm.runInContext(handler,scope);
 scope.bindGrowthDownload();assert.equal(button.hidden,true);assert.equal(listener,undefined);
 state.context.access_mode='authenticated';scope.bindGrowthDownload();assert.equal(button.hidden,false);
 await listener();assert.equal(downloads,1);assert.equal(button.disabled,false);assert.match(status.textContent,/1 rope cycles/);
 fail=true;await listener();assert.equal(downloads,1);assert.equal(button.disabled,false);assert.match(status.textContent,/No partial CSV/);
});


test('project summary links to existing guarded nursery export from overview and register',()=>{
 const metrics=read('cosme_metrics.html'),nursery=read('reef_nursery_seaweed_data.html');
 const overview=metrics.slice(metrics.indexOf('<section id="overview">'),metrics.indexOf('<section id="current"'));
 const register=metrics.slice(metrics.indexOf('<section id="register"'),metrics.indexOf('<section id="register"')+2000);
 for(const view of [overview,register]){
  assert.match(view,/href="\.\/reef_nursery_seaweed_data\.html">Open growth trial CSV export<\/a>/);
  assert.match(view,/Nursery access is required/);
 }
 assert.match(nursery,/id="reefDownloadGrowthCsv"[^>]*hidden/);
});
