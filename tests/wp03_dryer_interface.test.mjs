import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const source=read('assets/js/dryer_table_form.js');
function rememberFixture(initial, draftId=''){
 let saved=JSON.stringify(initial);
 const els={rememberEnumerator:{checked:false},enumeratorName:{value:''},enumeratorId:{value:draftId},recordsRaId:{value:''}};
 const ctx=vm.createContext({els,CONFIG:{enumeratorStorageKey:'fixture'},localStorage:{getItem:()=>saved,setItem:(_,value)=>{saved=value},removeItem:()=>{saved=null}}});
 vm.runInContext(source.slice(source.indexOf('function loadRememberedEnumerator('),source.indexOf('function sanitizeBays(')),ctx);
 return {ctx,els,saved:()=>JSON.parse(saved)};
}
test('remember only name, clear old remembered ID, preserve restored draft RA',()=>{
 const fresh=rememberFixture({name:'Example RA',id:'old'});
 fresh.ctx.loadRememberedEnumerator();
 assert.equal(fresh.els.enumeratorName.value,'Example RA');
 assert.equal(fresh.els.enumeratorId.value,'');
 assert.equal(fresh.els.recordsRaId.value,'');
 assert.deepEqual(fresh.saved(),{name:'Example RA'});
 const draft=rememberFixture({name:'Example RA',id:'old'},'current-draft');
 draft.ctx.loadRememberedEnumerator();
 assert.equal(draft.els.enumeratorId.value,'current-draft');
 assert.equal(draft.els.recordsRaId.value,'current-draft');
 assert.deepEqual(draft.saved(),{name:'Example RA'});
 draft.els.enumeratorName.value='Updated';draft.ctx.saveRememberedEnumerator();
 assert.deepEqual(draft.saved(),{name:'Updated'});
});
test('no bay warning is inline and no capture or network call occurs',async()=>{
 const alerts={loadingBayWarning:{hidden:true},reweighBayWarning:{hidden:true},unloadingBayWarning:{hidden:true}};
 const state={submitting:false,selectedBays:{loading:[],reweigh:[],unloading:[]}};
 const ctx=vm.createContext({state,$:id=>alerts[id],t:k=>k,pendingActionIs:()=>true});
 vm.runInContext(source.slice(source.indexOf('function setCaptureBayWarning('),source.indexOf('function validateBatchCapture(')),ctx);
 for(const phase of ['loading','reweigh','unloading']){
   await ctx.saveBatchCapture(phase);
   assert.equal(alerts[phase+'BayWarning'].hidden,false);
   assert.equal(alerts[phase+'BayWarning'].textContent,'capture.selectAtLeastOneBay');
   ctx.setCaptureBayWarning(phase,false);
   assert.equal(alerts[phase+'BayWarning'].hidden,true);
 }
});
test('accessible print button, hidden intact trials, stable config key and inline warnings',()=>{
 const html=read('dryer_table.html'),css=read('assets/css/dryer_table.css'),lang=read('assets/js/dryer_table_language.js');
 assert.match(html,/<details id="dryingTrials"[^>]+\bhidden(?:\s|>)/);
 assert.match(html,/id="batiTrialsBody"/);
 assert.match(html,/id="topPrintPdf"[^>]+data-i18n-aria-label="action.printPdf"[^>]*><svg/);
 assert.match(html,/value="cover_open_back_open"[^>]*>Cover Up</);
 assert.ok(lang.includes('"configuration.openOpen": "Cover Up"'));
 for(const phase of ['loading','reweigh','unloading']){
  const cap=phase[0].toUpperCase()+phase.slice(1);
  assert.match(html,new RegExp('id="save'+cap+'Capture"[^>]*>[^<]+</button>\\s*<p id="'+phase+'BayWarning"'));
 }
 assert.ok(css.includes('.dryer-integrated-toolbar.panel { padding: 12px 16px; }'));
});
