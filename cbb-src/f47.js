// ===================== FIRST-SEASON GUIDE =====================
// A short checklist on Home for a brand-new dynasty. Each step ticks itself off when you do it,
// and the whole card goes away once you're done (or whenever you dismiss it).
const GUIDE48=[["roster","👥","Meet your team","See who you've got and who starts."],["plan","📋","Set your game plan","Pick an offense, a defense and a tempo that fit your players."],
  ["recruit","🎯","Work the phones","Call or scout a recruit. Classes are won in the fall."],["game","🏀","Play your first game","Sim it, or watch it live and coach the timeouts."],["top25","📊","Check the rankings","See where you stand and who's next on the schedule."]];
function guide48(){if(!G25())return null;if(!S.g48){if((S.history||[]).length||S.day>3||S.phase!=="regular")return null;S.g48={done:{},off:0}}return S.g48}
function guideHTML48(){
  const G=guide48();if(!G||G.off)return "";if(S.results.some(r=>r.h===S.user||r.a===S.user))G.done.game=1;
  const n=GUIDE48.filter(s=>G.done[s[0]]).length;if(n===GUIDE48.length){G.off=1;news("✅ First week checklist done. You know your way around. Good luck this season, coach.");return ""}
  const nx=GUIDE48.find(s=>!G.done[s[0]]);
  return `<div class="panel g48"><div class="row" style="justify-content:space-between;align-items:center"><h3>Your first week</h3><button class="linkbtn" data-act="g48x" aria-label="Hide the first-week checklist">Hide</button></div>
    <div class="g48-bar" aria-label="${n} of ${GUIDE48.length} done"><i style="width:${n/GUIDE48.length*100}%"></i></div>
    <div class="g48-l">${GUIDE48.map(([k,i,t,d])=>{const on=!!G.done[k],cur=nx&&nx[0]===k;return `<button class="g48-s ${on?"done":""} ${cur?"cur":""}" data-act="g48go" data-k="${k}"><span class="g48-i">${on?"✓":i}</span><span><b>${esc(t)}</b>${cur?`<small>${esc(d)}</small>`:""}</span></button>`}).join("")}</div></div>`;
}
function patch47(){
  const tb=ACT.tab;ACT.tab=function(d){const G=S&&S.g48;if(G&&!G.off&&d&&d.t&&GUIDE48.some(s=>s[0]===d.t)){G.done[d.t]=1}return tb.apply(this,arguments)};
  for(const k of ["rtAct","rtOffer","talk"]){const f=ACT[k];if(f)ACT[k]=function(){const G=S&&S.g48;if(G&&k!=="talk")G.done.recruit=1;return f.apply(this,arguments)}}
  Object.assign(ACT,{g48x(){const G=guide48();if(G)G.off=1},g48go(d){if(d.k==="game"){S.tab="home";return}ACT.tab({t:d.k})}});
  const rh=renderHub;renderHub=function(){rh();try{if(!G25()||S.tab!=="home"||typeof app==="undefined"||!app.querySelector)return;const h=guideHTML48();if(!h)return;const hm=app.querySelector(".hubmain");if(!hm)return;
    const fx=hm.querySelector(".fx41");fx?fx.insertAdjacentHTML("afterend",h):hm.insertAdjacentHTML("afterbegin",h)}catch(e){}};
}
