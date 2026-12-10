import test from 'node:test';
import assert from 'node:assert/strict';
import '../../real-source-103.js';
import '../../source-intake-105.js';
const {appointmentOrderPlan,sortAppointmentRows,appointmentPlan}=globalThis.AtRealSource103;
const standard=['사회자','시작 기도','성경에 담긴 보물','영적 보물 찾기','성경 낭독','학생 과제 1 — 전도인','학생 과제 1 — 보조','학생 과제 2 — 전도인','학생 과제 2 — 보조','학생 과제 3 — 전도인','학생 과제 3 — 보조','학생 과제 4 — 전도인','학생 과제 4 — 보조','프로그램 1','프로그램 2','회중 성서 연구 사회','회중 성서 연구 낭독','마침 기도'];
const mk=(roles,date='2027-01-07',meeting_type='평일 집회')=>roles.map((assignment_text,i)=>({date,meeting_type,assignment_text,person_id:'p'+(i%3),source_row:roles.length-i,source_column:2}));
const roles=rows=>rows.map(x=>x.assignment_text);
test('normal 18 roles independent of alphabet, IDs and source coordinates',()=>{
 const base=mk(standard),before=JSON.stringify(base);
 for(const input of [base,[...base].reverse(),[...base].sort((a,b)=>a.assignment_text.localeCompare(b.assignment_text,'ko'))]){
  const plan=appointmentOrderPlan(input);
  assert.deepEqual(roles(plan.rows),standard);assert.equal(plan.unresolved.length,0);assert.equal(new Set(plan.rows).size,18);assert.ok(plan.rows.every(r=>input.includes(r)));
 }
 assert.equal(JSON.stringify(base),before);
});
test('variable tasks and programs, absent assistant, same person multiple duties',()=>{
 const v=['사회자','시작 기도','성경 낭독','학생 과제 2 — 전도인','학생 과제 2 — 보조','학생 과제 10 — 전도인','프로그램 2','프로그램 10','마침 기도'];
 const input=mk(v).reverse();assert.deepEqual(roles(sortAppointmentRows(input)),v);assert.equal(sortAppointmentRows(input).length,v.length);
});
test('explicit actual program numbers for special and circuit visit; unknown roles not invented',()=>{
 const v=['사회자','기도(시작)','1. 특별 프로그램','3. 학생 과제','10. 순회 감독자 연설','기도(맺음말)'];
 const x=appointmentOrderPlan(mk(v,'2027-01-07','평일 집회 순회 감독자 방문').reverse());assert.deepEqual(roles(x.rows),v);assert.equal(x.unresolved.length,0);
 const y=appointmentOrderPlan(mk(['마침 기도','특별 항목 B','특별 항목 A','사회자'],'2027-01-14','특별 집회'));
 assert.deepEqual(roles(y.rows),['사회자','특별 항목 B','특별 항목 A','마침 기도']);assert.deepEqual(roles(y.unresolved),['특별 항목 B','특별 항목 A']);
});
test('chronological dates, recognized weekend roles and official duty order',()=>{
 const v=['공개 강연 사회자','시작 기도','공개 강연 연사','파수대 연구 사회자','파수대 연구 낭독자','마침 기도','실내 안내','출입 안내','PC','앰프','노트','주마이크','청중마이크 1','청중마이크 2'];
 const input=[...mk(standard,'2027-01-14'),...mk(v,'2027-01-10','주말 집회').reverse()];
 const plan=appointmentOrderPlan(input);assert.deepEqual(roles(plan.rows),[...v,...standard]);assert.equal(plan.unresolved.length,0);
 const x=appointmentPlan({meeting_dates:[{date:'2027-01-14',meeting_type:'평일 집회'},{date:'2027-01-10',meeting_type:'주말 집회'}],appointments:input},'2027-01-01','2027-01');assert.deepEqual(x.map(y=>y.date),['2027-01-10','2027-01-14']);assert.deepEqual(roles(x[1].rows),standard);
});
test('view sorting preserves exact source payload and all repeated role rows',async()=>{
 const a=globalThis.AtSourceIntake105,source={...a.blankInitialSource(),people:[0,1,2].map(i=>({person_id:'p'+i,display_name:'합성 '+i,gender:i===0?'남자':'여자',group_id:'g1',group_name:'시험',source_group_history:{},source_attendee_type:''})),meeting_dates:[{date:'2027-01-07',meeting_type:'평일 집회',weekday:'목요일',source_row:1}],seats:['left','center','right'].map((kind,i)=>({seat_id:'s'+i,kind,label:'S'+i,source_row:1,source_col:i+1,source_col_span:1})),appointments:mk(standard).reverse()};
 const raw=await a.envelope(source);const decoded=await globalThis.AtRealSource103.decode(raw);const expected=roles(sortAppointmentRows(decoded.appointments));assert.deepEqual(expected,standard);assert.deepEqual(await a.envelope(decoded),raw);
 const twice=[...decoded.appointments,{...decoded.appointments[0],source_row:99}];assert.equal(sortAppointmentRows(twice).length,19);
});
