import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../assets/js/dryer_table_payments.js',import.meta.url),'utf8');
test('withdrawn and uncertain decisions cannot be selected',()=>{
 const ctx=vm.createContext({});
 vm.runInContext(source.slice(source.indexOf('function isSelectableDay('),source.indexOf('function dayKey(')),ctx);
 const day={decision_id:'id',payment_status:'approved_unpaid',approval_active:true};
 assert.equal(ctx.isSelectableDay(day),true);
 assert.equal(ctx.isSelectableDay({...day,approval_active:false}),false);
 assert.equal(ctx.isSelectableDay({...day,withdrawal_uncertain:true}),false);
 assert.equal(ctx.isSelectableDay({...day,payment_status:'paid'}),false);
 assert.equal(ctx.isSelectableDay({...day,source_changed_since_approval:true}),false);
});
test('withdrawal requires verified response, confirmation and removes selection before refresh',async()=>{
 let calls=0, confirmed=true, response={id:'id',approval_active:false};
 const ctx=vm.createContext({window:{confirm:()=>confirmed},formatDateKey:x=>x,dayKey:d=>d.assistant_key+':'+d.activity_date,setStatus(){},
 UNAPPROVE_DECISION_RPC:'withdraw',callPaymentRpc:async(name,payload)=>{calls++;assert.equal(name,'withdraw');assert.equal(payload.p_expected_approved_at,'old');return response}});
 vm.runInContext('class Fixture {\n'+source.slice(source.indexOf('  async unapproveActivityDay('),source.indexOf('  async saveActivityDay('))+'\n}; this.Fixture=Fixture',ctx);
 const c=new ctx.Fixture(),day={decision_id:'id',assistant_key:'ra',activity_date:'2026-10-01',approved_at:'old',payment_status:'approved_unpaid',approval_active:true};
 c.state={activityDays:[day],selectedDecisionIds:new Set(['id']),selectedApprovalKeys:new Set(),approving:false,withdrawing:false,loading:false};
 c.els={dryerActivityDayRows:{querySelectorAll:()=>[]}};
 c.dayByDecisionId=()=>day;c.reviewForDay=()=>null;c.renderSummary=()=>{};c.renderActivityDays=()=>{};c.loadWorkspace=async()=>{};
 const button={closest:()=>({dataset:{decisionId:'id'}})};
 confirmed=false;await c.unapproveActivityDay(button);assert.equal(calls,0);
 confirmed=true;await c.unapproveActivityDay(button);assert.equal(calls,1);assert.equal(day.approval_active,false);assert.equal(day.payment_status,'needs_review');assert.equal(c.state.selectedDecisionIds.size,0);
 day.approval_active=true;day.payment_status='approved_unpaid';response={id:'wrong',approval_active:false};c.state.selectedDecisionIds.add('id');
 await c.unapproveActivityDay(button);assert.equal(day.withdrawal_uncertain,true);assert.equal(c.state.selectedDecisionIds.size,0);
});
