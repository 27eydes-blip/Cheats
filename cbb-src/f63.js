// ===================== STAY PUT WHILE YOU WORK =====================
// The whole page re-renders after every tap, and panels above you (the recruiting board, battle cards)
// can grow or shrink, which used to jolt the screen. Now whatever you tapped stays exactly where it was.
let ANC63=null;
const NAV63=new Set(["tab","area41","sub41","rtPage","rtFilter","rtF","rtWeek","sim","simRound","watch","offStep","player","pv","back"]);
function anchorFor63(b){
  const sel=`[data-act="${b.dataset.act}"]`+(b.dataset.id!=null?`[data-id="${b.dataset.id}"]`:"")+(b.dataset.k!=null?`[data-k="${b.dataset.k}"]`:"");
  const reg=b.closest(".rb57")?".rb57":b.closest(".rt-r")?".rt-r":b.closest(".panel")?"panel":"";
  const row=b.closest(".rt-r,.rb57-r"),pn=b.closest(".panel"),pi=pn?[...app.querySelectorAll(".panel")].indexOf(pn):-1;
  return {sel,reg,id:b.dataset.id,top:b.getBoundingClientRect().top,rowTop:row?row.getBoundingClientRect().top:null,pi,pTop:pn?pn.getBoundingClientRect().top:null,tab:S&&S.tab,t:Date.now()};
}
function find63(A){
  if(!app.querySelectorAll)return null;
  const inReg=el=>!A.reg||A.reg==="panel"||!!el.closest(A.reg);
  for(const el of app.querySelectorAll(A.sel))if(inReg(el))return [el,A.top];
  // The button may be gone (offer made, visit used up): keep the same recruit's card where it was.
  if(A.id!=null&&A.rowTop!=null){for(const el of app.querySelectorAll(`[data-id="${A.id}"]`)){const row=el.closest(".rt-r,.rb57-r");if(row&&inReg(row))return [row,A.rowTop]}}
  // Otherwise hold the panel you were working in (a fundraiser or upgrade button that went away).
  if(A.pi>=0&&A.pTop!=null){const pn=app.querySelectorAll(".panel")[A.pi];if(pn)return [pn,A.pTop]}
  return null;
}
function patch63(){
  if(typeof document!=="undefined"&&document.addEventListener)document.addEventListener("click",e=>{try{const b=e.target&&e.target.closest&&e.target.closest("[data-act]");
    if(!b||!S||NAV63.has(b.dataset.act)||!app.contains||!app.contains(b))return;ANC63=anchorFor63(b)}catch(x){ANC63=null}},true);
  // Off-screen panels lay out lazily (content-visibility), so correct now and again once real sizes are in.
  const fix=A=>{try{if(!S||S.tab!==A.tab)return;const f=find63(A);if(!f)return;const d=f[0].getBoundingClientRect().top-f[1];if(Math.abs(d)>1&&typeof scrollBy==="function")scrollBy(0,d)}catch(e){}};
  const r0=render;render=function(){r0();const A=ANC63;if(!A)return;if(Date.now()-A.t>900){ANC63=null;return}
    if(app.querySelectorAll)for(const p of app.querySelectorAll(".panel,.rt-r"))p.style.contentVisibility="visible";
    fix(A);if(typeof requestAnimationFrame==="function")requestAnimationFrame(()=>{fix(A);requestAnimationFrame(()=>fix(A))})};
}
