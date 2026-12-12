// Conservative planning model, not measured usage or a billing guarantee.
// Native Firestore Spark one free database/project. No remote I/O.
// Each get <= 1 returned doc + 10 Rules access calls; atomic commit <= 20
// access calls. Conservative even when dependent reads are cached.
const check=(v,c)=>{if(!v)throw Error(c)};
export const SPARK_DAILY=Object.freeze({reads:50000,writes:20000,deletes:20000});
const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
export function estimateRecoveryOperations({documents,stepsPerInvocation=10,readbackWindow=100,provisioned=false,readback=true,cleanup=false}={}){
 check(integer(documents,0,10000)&&integer(stepsPerInvocation,1,10)&&integer(readbackWindow,1,100)&&[provisioned,readback,cleanup].every(x=>typeof x==='boolean'),'RECOVERY_BUDGET_INPUT');
 const invocations=Math.ceil(documents/stepsPerInvocation);
 // Recovery runner: authority twice + initial cursor per invocation;
 // each step creates one document + advances cursor + reads cursor.
 const restoreGets=3*invocations+documents;
 const readbackGets=readback?documents+5*Math.ceil(documents/readbackWindow):0; // five control gets per window
 return {documents,invocations,restoreGets,readbackGets,commitRequests:documents,
  reads:11*(restoreGets+readbackGets)+20*documents,
  writes:2*documents+(provisioned?0:documents+2),
  deletes:cleanup?documents+2:0,
  excludes:['trusted target inventory','Auth/IAM setup','index entry reads','failed or repeated requests','other clients','storage and egress'],
  estimatedOnly:true};
}
export function planRecoveryDailyBudget({remaining,existingUsage,reserve={reads:10000,writes:4000,deletes:4000},stepsPerInvocation=10,provisioned=false}={}){
 check(integer(remaining,0,10000)&&integer(stepsPerInvocation,1,10)&&typeof provisioned==='boolean','RECOVERY_BUDGET_INPUT');
 // Never assume missing usage is zero. Operator-provided values are still
 // not authoritative, and quota enforcement remains with Spark.
 if(!existingUsage)return {status:'USAGE_UNKNOWN',maxDocuments:0,operationalRestoreAllowed:false};
 for(const k of Object.keys(SPARK_DAILY))check(integer(existingUsage[k],0,Number.MAX_SAFE_INTEGER)&&integer(reserve[k],0,SPARK_DAILY[k]),'RECOVERY_BUDGET_USAGE');
 const available=Object.fromEntries(Object.keys(SPARK_DAILY).map(k=>[k,Math.max(0,SPARK_DAILY[k]-existingUsage[k]-reserve[k])]));
 // Only model data replay here. Full readback is separately budgeted after
 // complete replay, not assumed to fit an arbitrary partial run.
 let lo=0,hi=remaining;
 const estimate=n=>estimateRecoveryOperations({documents:n,stepsPerInvocation,provisioned,readback:false});
 while(lo<hi){const mid=Math.ceil((lo+hi)/2),e=estimate(mid);if(Object.keys(available).every(k=>e[k]<=available[k]))lo=mid;else hi=mid-1;}
 const replay=lo?estimate(lo):{reads:0,writes:0,deletes:0};
 return {status:lo===remaining?'ESTIMATE_FITS':lo?'SPLIT_REQUIRED':'STOP',maxDocuments:lo,available,replay,
  finalReadbackReadsUpperBound:11*(remaining+5*Math.ceil(remaining/100)),needsSeparateInventoryBudget:true,estimatedOnly:true,operationalRestoreAllowed:false};
}

export function planRecoveryReadbackDailyBudget({remaining,existingUsage,reserveReads=10000,window=100}={}){
 check(integer(remaining,0,10000)&&integer(reserveReads,0,SPARK_DAILY.reads)&&integer(window,1,100),'RECOVERY_BUDGET_INPUT');
 if(!existingUsage)return {status:'USAGE_UNKNOWN',maxDocuments:0,operationalRestoreAllowed:false};
 check(integer(existingUsage.reads,0,Number.MAX_SAFE_INTEGER),'RECOVERY_BUDGET_USAGE');
 const available=Math.max(0,SPARK_DAILY.reads-existingUsage.reads-reserveReads);
 const estimate=n=>11*(n+5*Math.ceil(n/window));
 let lo=0,hi=remaining;
 while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(estimate(mid)<=available)lo=mid;else hi=mid-1;}
 return {status:lo===remaining?'ESTIMATE_FITS':lo?'SPLIT_REQUIRED':'STOP',maxDocuments:lo,windows:Math.ceil(lo/window),reads:estimate(lo),available,estimatedOnly:true,globalVerificationAllowed:false,operationalRestoreAllowed:false};
}
