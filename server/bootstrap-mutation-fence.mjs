// Transaction-bound exclusion for privileged candidate writers. This is not
// an IAM restriction; every privileged writer must use the same fence.
export async function assertBootstrapMutationAllowed(tx){
 const [authority,legacy]=await Promise.all([tx.get('phonePreparationAuthority/current'),tx.get('membershipBootstrapLab/current')]);
 if(!authority){if(legacy&&legacy.state!=='APPLIED')throw Error('BOOTSTRAP_MUTATION_BLOCKED');return;}
 const [cursor,epoch,gate]=await Promise.all([tx.get('phonePreparationState/bootstrap'),tx.get('sparkMembershipEpoch/current'),tx.get('sparkSourceActivity/current')]);
 if(typeof authority.job!=='string'||!Number.isSafeInteger(authority.count)||authority.count<1||cursor?.job!==authority.job||cursor.ready!==true||cursor.next!==authority.count||epoch?.schema!=='spark-membership-epoch-v1'||gate?.schema!=='spark-source-activity-v1')throw Error('BOOTSTRAP_MUTATION_BLOCKED');
}
