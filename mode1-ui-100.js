/* AtAsst 100 — presentation only; never changes attendance counts */
(function(root){"use strict";
 const timers=new WeakMap(),bound=new WeakSet();
 function clearFeedback(b){const t=timers.get(b);if(t!==undefined)root.clearTimeout(t);timers.delete(b);delete b.dataset.feedback;}
 function release(b){delete b.dataset.press;}
 function bind(b){if(!b||bound.has(b))return;bound.add(b);
  const down=()=>{if(b.disabled)return;clearFeedback(b);b.dataset.press="down";};
  b.addEventListener("pointerdown",e=>{if(e.isPrimary!==false&&e.button===0)down();});
  for(const name of ["pointerup","pointercancel","pointerleave","lostpointercapture","blur"])b.addEventListener(name,()=>release(b));
  b.addEventListener("keydown",e=>{if((e.key===" "||e.key==="Enter")&&!e.repeat)down();});
  b.addEventListener("keyup",e=>{if(e.key===" "||e.key==="Enter")release(b);});
 }
 function finish(b,kind){if(!b||!["success","limit"].includes(kind))return;release(b);clearFeedback(b);b.dataset.feedback=kind;
  const t=root.setTimeout(()=>{if(timers.get(b)===t){timers.delete(b);delete b.dataset.feedback;}},220);timers.set(b,t);
 }
 root.AtMode1Feedback=Object.freeze({bind,finish});
})(globalThis);
