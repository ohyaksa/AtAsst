// Server adapter for the approved logical paths. Called inside the close transaction.
export async function readMeetingMemberships(tx,{meetingDate,sourceSha,personIds}){
 if(!Array.isArray(personIds)||personIds.length>150||new Set(personIds).size!==personIds.length)throw Error('MEMBERSHIP_ROSTER_REQUIRED');
 const memberships=[],groupIds=new Set();
 for(let offset=0;offset<personIds.length;offset+=12){
  const block=personIds.slice(offset,offset+12);
  const results=await Promise.all(block.map(personId=>tx.membershipsFor(personId)));
  for(const [i,rows] of results.entries()){
   const personId=block[i];
   for(const {id,data} of rows){
    if(data.membership_id!==id||data.person_id!==personId||!/^[A-Za-z0-9_-]{1,120}$/.test(data.group_id))throw Error('MEMBERSHIP_KEY_MISMATCH');
    memberships.push(data);groupIds.add(data.group_id);
   }
  }
  if(memberships.length>2000||groupIds.size>150)throw Error('MEMBERSHIP_INVENTORY_LIMIT');
 }
 const ids=[...groupIds],groups=await tx.getMany(ids.map(id=>'groups/'+id));
 if(groups.some((g,i)=>g?.group_id!==ids[i]))throw Error('MEMBERSHIP_GROUP_MISSING');
 return {verified:true,meetingDate,sourceSha,memberships,groups};
}
