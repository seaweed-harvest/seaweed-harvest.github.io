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
