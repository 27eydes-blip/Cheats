// ===================== PLAYER STORYLINES 2.0 =====================
// New arcs that come out of how players actually play: a shooting slump that starts mid-season and ends
// when he breaks out of it, and "the leap" for a returner who made a big jump over the summer. Every arc
// now has beats along the way (halfway, closing in) instead of only a start and an ending.

Object.assign(ARC_T,{slump:"Shooting slump",leap:"The leap"});
let BEAT60=0;const ppg60=p=>p.s&&p.s.g?p.s.pts/p.s.g:0;
function snap60(){const u=S.user;S.arc60={season:S.season,m:{}};for(const p of T(u).roster)S.arc60.m[p.id]=[p.ovr,Math.round(ppg60(p)*10)/10,p.yr]}
function leapAdd60(L){
  const A=S.arc60;if(!A||A.season!==S.season-1||S.arcs.l60)return;S.arcs.l60=1;
  const c=T(S.user).roster.filter(p=>A.m[p.id]&&p.ovr-A.m[p.id][0]>=5&&!L.some(a=>a.pid===p.id)).sort((a,b)=>(b.ovr-A.m[b.id][0])-(a.ovr-A.m[a.id][0]))[0];
  if(!c)return;const [o0,pp]=A.m[c.id],goal=Math.max(8,Math.round(pp+5)),yl=["Freshman","Sophomore","Junior","Senior","Fifth-year"][c.yr]||"";
  L.push({k:"leap",pid:c.id,st:"active",prog:0,goal,txt:`${c.n} came back ${c.ovr-o0} points better (${o0} → ${c.ovr}). ${yl} leap? He needs ${goal} a game.`});
  news(`📈 Summer story: ${c.n} added ${c.ovr-o0} overall points. Everybody in practice noticed.`);
}
function beat60(a,p){
  if(a.st!=="active"||!p)return;const g=a.k==="breakout"||a.k==="leap"?(a.k==="breakout"?12:a.goal):a.k==="thirty"?30:0;if(!g)return;
  const f=a.prog/g;a.bt=a.bt||0;
  if(f>=.5&&a.bt<1&&p.s.g>=4){a.bt=1;BEAT60++;news(`📖 ${ARC_T[a.k]}: ${p.n} is halfway there (${a.k==="thirty"?`season high ${a.prog}`:`${a.prog} ppg`}).`)}
  if(f>=.83&&a.bt<2&&p.s.g>=6){a.bt=2;BEAT60++;news(`📖 ${ARC_T[a.k]}: ${p.n} is closing in. ${a.k==="thirty"?`He just put up ${a.prog}.`:`${a.prog} a game, goal ${g}.`}`)}
}
function after60(gm){
  if(isMP()||S.phase==="h2h")return;const u=S.user;if(gm.h!==u&&gm.a!==u)return;const L=S.lastGame;if(!L)return;const list=arcs();
  for(const a of list){const p=PL[a.pid];if(!p)continue;const b=L.box&&L.box[p.id];
    if(a.k==="leap"&&a.st==="active"){a.prog=Math.round(ppg60(p)*10)/10;if(p.s.g>=12&&a.prog>=a.goal)arcDone(a,true,`${p.n} made the leap: ${a.prog} points a game.`)}
    if(a.k==="slump"&&a.st==="active"&&b){a.prog=b.pts;if(b.pts>=a.goal)arcDone(a,true,`${p.n} snapped out of it with ${b.pts} points against ${T(gm.h===u?gm.a:gm.h).name}.`)}
    beat60(a,p)}
  // Start a slump when a scorer goes cold for four straight games.
  if(S.phase!=="regular")return;
  for(const p of T(u).roster){const pp=ppg60(p);if(p.s.g<8||pp<9||p.inj)continue;if(list.some(a=>a.pid===p.id&&a.k==="slump"))continue;
    const gl=(p.gl||[]).filter(x=>x.length>7).slice(-4);if(gl.length<4)continue;const avg=gl.reduce((s,x)=>s+x[4],0)/4;
    if(avg<=pp*.55){const goal=Math.max(12,Math.round(pp*1.15));list.push({k:"slump",pid:p.id,st:"active",prog:0,goal,txt:`${p.n} is ice cold: ${avg.toFixed(1)} a game over his last 4 (he averages ${pp.toFixed(1)}). He needs a ${goal}-point night to break out.`});
      news(`🥶 ${p.n} is in a slump: ${avg.toFixed(1)} points a game over his last four.`);break}}
}
function arcsCard60(){
  const L=arcs();if(!L.length)return "";const S0=L.slice().sort((a,b)=>(a.st==="active"?0:1)-(b.st==="active"?0:1)).slice(0,6);
  return `<div class="panel" data-c="amber"><h3>Storylines</h3><div class="arcs">${S0.map(a=>{const p=PL[a.pid];
    const pct=a.st==="done"?100:a.k==="walkon"?a.prog/a.goal*100:a.k==="breakout"?Math.min(100,a.prog/12*100):a.k==="thirty"?Math.min(100,a.prog/30*100):a.k==="leap"?Math.min(100,a.prog/a.goal*100):a.k==="slump"?Math.min(100,a.prog/a.goal*100):a.st==="active"?35:0;
    const sub=a.k==="breakout"||a.k==="leap"?`${a.prog} ppg${a.k==="leap"?` · goal ${a.goal}`:""}`:a.k==="thirty"?`Season high: ${a.prog}`:a.k==="walkon"?`${a.prog}/${a.goal} games`:a.k==="slump"&&a.st==="active"?`Last game: ${a.prog} · needs ${a.goal}`:"";
    return `<div class="arc ${a.st} arc-${a.k}"><b>${a.st==="done"?"✅":a.st==="failed"?"❌":a.k==="slump"?"🥶":a.k==="leap"?"📈":"📖"} ${esc(ARC_T[a.k])}</b><span class="sub">${esc(a.txt)}</span><div class="abar"><i style="width:${pct}%"></i></div>${sub?`<span class="sub">${sub}</span>`:""}</div>`}).join("")}</div></div>`;
}
function patch60(){
  const a0=arcs;arcs=function(){const L=a0.apply(this,arguments);try{if(!isMP()&&S.arcs&&S.arcs.list===L)leapAdd60(L)}catch(e){}return L};
  const aa=arcAfter;arcAfter=function(gm){const r=aa.apply(this,arguments);try{after60(gm)}catch(e){}return r};
  arcsCard=arcsCard60;
  const tr=tabRoster;tabRoster=function(){const h=tr.apply(this,arguments);let a="";try{if(G25()&&!isMP()&&S.phase!=="offseason")a=arcsCard60()}catch(e){}return h+a};
  const bo=beginOffseason;beginOffseason=function(){try{if(G25())snap60()}catch(e){}return bo.apply(this,arguments)};
}
