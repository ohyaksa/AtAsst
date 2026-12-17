// Attendance-only immutable projection. NEVER a replacement for the full source.
import './real-source-103.js';
import {bindingFromSource} from './attendance-mode-store.mjs';
const check=(x,c)=>{if(!x)throw Error(c)};
const enc=new TextEncoder();
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
export async function projectAttendanceSourceCandidate({fullRaw,meetingDate,meetingType}){
 check(date(meetingDate)&&typeof meetingType==='string'&&meetingType.trim()===meetingType&&meetingType.length>0&&meetingType.length<=100,'PROJECTION_DATE_TYPE');
 const source=await globalThis.AtRealSource103.decode(fullRaw,2097152),days=new Map();
 for(const d of source.meeting_dates){check(date(d.date)&&typeof d.meeting_type==='string'&&d.meeting_type.trim()&&!days.has(d.date),'PROJECTION_SCHEDULE_AMBIGUOUS');days.set(d.date,d);}
 check(days.get(meetingDate)?.meeting_type===meetingType,'PROJECTION_DAY_MISSING');
 check(source.appointments.every(a=>date(a.date)&&days.get(a.date)?.meeting_type===a.meeting_type),'PROJECTION_APPOINTMENT_DATE');
 // Preserve all roster, seat, day and same-day appointment rows, including
 // extensions and original array order. Other dates/vehicles/source metadata
 // remain exclusively in the authoritative full reference snapshot.
 const projection={schema:source.schema,people:source.people,seats:source.seats,meeting_dates:[days.get(meetingDate)],appointments:source.appointments.filter(a=>a.date===meetingDate),vehicles:[],source_files:[]};
 const payload_json=JSON.stringify(projection),bytes=enc.encode(payload_json).length;
 check(bytes<=262143,'PROJECTION_CAPACITY_EXCEEDED');
 const raw={schema:source.schema,payload_json,sha256:await hash(payload_json)};
 await globalThis.AtRealSource103.decode(raw,262143);
 const binding=bindingFromSource(projection,raw.sha256);
 return {schema:'atasst-attendance-source-projection-v1-candidate',fullSourceSha:fullRaw.sha256,meetingDate,meetingType,raw,bytes,counts:{people:binding.personIds.length,seats:binding.seatIds.length,appointments:projection.appointments.length},scope:'ATTENDANCE_DAY_ONLY',activationAllowed:false};
}
