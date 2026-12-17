// Fixed-order commitment to exact Firestore types and destination. Null, text,
// timestamps, integers and booleans use different prefixes. Hashing each atom
// gives fixed-width boundaries for arbitrary Unicode and punctuation.
export const phoneRowFields={
 people:{person_id:'s',display_name:'s',is_active:'b'},
 groups:{group_id:'s',group_name:'s',active_state:'s'},
 attendanceParticipants:{display_name:'s',is_active:'b'},
 personMembershipControls:{person_id:'s',membership_revision:'i',last_correction_id:'n',updated_at:'t',updated_by_uid:'s'},
 projection:{person_id:'s',group_id:'s',valid_from:'t',valid_to:'?'},
 personGroupMemberships:{person_id:'s',group_id:'s',valid_from:'t',valid_to:'?',membership_id:'s',revision:'i',last_correction_id:'n',created_at:'t',created_by_uid:'s',updated_at:'t',updated_by_uid:'s',change_reason:'s'}
};
export const phoneEnd='0'.repeat(64);
const hash=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),b=>b.toString(16).padStart(2,'0')).join('');
function atom(type,v){
 if((type==='?'||type==='n')&&v===null)return 'n';
 if(type==='s'&&typeof v==='string')return 's'+v;
 if(type==='b'&&typeof v==='boolean')return v?'b1':'b0';
 if(type==='i'&&Number.isSafeInteger(v))return 'i'+v;
 if((type==='?'||type==='t')&&Number.isSafeInteger(v))return 't'+v;
 throw Error('PHONE_PLAN_TYPE');
}
export async function phoneStepHash(step){
 const {kind,key,parent,index,nextHash,row}=step,fields=phoneRowFields[kind];
 if(!fields||!Object.hasOwn(phoneRowFields,kind)||Object.keys(row).length!==Object.keys(fields).length)throw Error('PHONE_PLAN_SHAPE');
 const atoms=['phone-row-v1','i'+index,'s'+kind,'s'+key,'s'+parent,nextHash,...Object.entries(fields).map(([k,t])=>atom(t,row[k]))];
 return hash((await Promise.all(atoms.map(hash))).join(''));
}
export async function sealPhoneSteps(rows){
 let nextHash=phoneEnd;const steps=new Array(rows.length);
 for(let i=rows.length-1;i>=0;i--){
  const step={...rows[i],index:i,nextHash};steps[i]=step;nextHash=await phoneStepHash(step);
 }
 return {steps,rootHash:nextHash};
}
export function typedPhoneStep(step,Timestamp){
 const row={...step.row};
 for(const [key,type] of Object.entries(phoneRowFields[step.kind]))if((type==='t'||type==='?')&&row[key]!==null)row[key]=Timestamp.fromMillis(row[key]);
 return {...step,row};
}
