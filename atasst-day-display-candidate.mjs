// The minimal day-only UI view. Do not copy membership, vehicles,
// appointments, account metadata or original input columns into this view.
import './real-source-103.js';
const check=(v,c)=>{if(!v)throw Error(c)},id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(x),sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const kinds=['left','center','right','stage','podium','auxpodium','sound','mic','attendant','eldersOther'];
const keys=(x,a)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===a.length&&a.every(k=>Object.hasOwn(x,k));
const exactIds=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&new Set(a).size===a.length&&new Set(b).size===b.length&&a.every(k=>id(k)&&b.includes(k));
const text=(x,n)=>typeof x==='string'&&x.trim().length>0&&x.length<=n;
export function validateDayDisplay(v,binding){
 check(keys(v,['schema','day','receiptId','sourceSha','people','seats'])&&v.schema==='atasst-day-display-v1'&&v.day===binding.day&&v.receiptId===binding.receiptId&&v.sourceSha===binding.sourceSha&&sha(v.receiptId)&&sha(v.sourceSha),'DAY_DISPLAY_BINDING');
 check(v.people&&v.seats&&exactIds(Object.keys(v.people),binding.rosterIds)&&exactIds(Object.keys(v.seats),binding.seatIds)&&Object.keys(v.people).length<=150&&Object.keys(v.seats).length<=300,'DAY_DISPLAY_IDS');
 for(const [k,p] of Object.entries(v.people))check(keys(p,['display_name','gender'])&&text(p.display_name,60)&&['남자','여자'].includes(p.gender),'DAY_DISPLAY_PERSON');
 for(const [k,p] of Object.entries(v.seats))check(keys(p,['kind','label','source_row','source_col','source_col_span'])&&kinds.includes(p.kind)&&text(p.label,100)&&Number.isInteger(p.source_row)&&p.source_row>=1&&p.source_row<=100&&Number.isInteger(p.source_col)&&p.source_col>=1&&p.source_col<=100&&Number.isInteger(p.source_col_span)&&p.source_col_span>=1&&p.source_col_span<=10,'DAY_DISPLAY_SEAT');
 return {people:binding.rosterIds.map(k=>({person_id:k,...v.people[k]})),seats:binding.seatIds.map(k=>({seat_id:k,...v.seats[k]}))};
}
export async function buildDayDisplay(raw,p,manifest){
 check(raw?.sha256===p.projectionSha,'DAY_DISPLAY_SOURCE');
 const x=await globalThis.AtRealSource103.decode(raw);
 const v={schema:'atasst-day-display-v1',day:p.day,receiptId:p.receiptId,sourceSha:p.projectionSha,
  people:Object.fromEntries(x.people.map(y=>[y.person_id,{display_name:y.display_name,gender:y.gender}])),
  seats:Object.fromEntries(x.seats.map(y=>[y.seat_id,{kind:y.kind,label:y.label,source_row:y.source_row,source_col:y.source_col,source_col_span:y.source_col_span}]))};
 validateDayDisplay(v,{day:p.day,receiptId:p.receiptId,sourceSha:p.projectionSha,rosterIds:manifest.roster_ids,seatIds:manifest.seat_ids});
 return v;
}
