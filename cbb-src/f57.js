// ===================== ROSTER CARDS 2.0 + RECRUITING BOARD =====================
// Roster cards show each player's three best skills as bars, a five-game scoring sparkline with a hot/cold
// tag, and how much his overall has moved this season. The recruiting trail opens with "Your board": every
// recruit you're working on, ranked by your chance to sign him, with the single best next move one tap away.

const SK57={thr:"3PT",mid:"MID",ins:"FIN",pas:"PASS",hnd:"HNDL",reb:"REB",pdef:"PER D",idef:"INT D",ath:"ATH"};
// Overall at the start of this season (so cards can show growth).
function base57(){const u=S.user;if(!S.ov57||S.ov57.s!==S.season||S.ov57.t!==u){S.ov57={s:S.season,t:u,m:{}};for(const p of T(u).roster)S.ov57.m[p.id]=p.ovr}
  for(const p of T(u).roster)if(S.ov57.m[p.id]==null)S.ov57.m[p.id]=p.ovr;return S.ov57.m}
function form57(p){
  const gl=(p.gl||[]).filter(g=>g.length>7),last=gl.slice(-5);if(last.length<3)return null;
  const pts=last.map(g=>g[4]),ppg=p.s&&p.s.g?p.s.pts/p.s.g:0,l3=pts.slice(-3).reduce((a,b)=>a+b,0)/3;
  const tag=ppg>=6&&l3>=ppg*1.3&&l3-ppg>=3?"hot":ppg>=6&&l3<=ppg*.65&&ppg-l3>=3?"cold":"";
  const mx=Math.max(10,...pts),w=60,h=16,pt=pts.map((v,i)=>`${(i*(w/(pts.length-1))).toFixed(1)},${(h-1-v/mx*(h-2)).toFixed(1)}`).join(" ");
  return {tag,svg:`<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><polyline points="${pt}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${pt.split(" ").pop().split(",")[0]}" cy="${pt.split(" ").pop().split(",")[1]}" r="2" fill="currentColor"/></svg>`,pts};
}
let card40_0=null;
function card57(p,me){
  let h=card40_0(p,me);
  try{
    const b=base57(),d=p.ovr-(b[p.id]??p.ovr);
    if(d)h=h.replace('<small>OVR</small></span>',`<small>OVR</small><em class="pc57-d ${d>0?"up":"dn"}">${d>0?"▲":"▼"}${Math.abs(d)}</em></span>`);
    const top=SK.map(k=>[k,attrVal(p,k)]).sort((a,b)=>b[1]-a[1]).slice(0,3);
    const sk=`<span class="pc57-sk">${top.map(([k,v])=>`<span><small>${SK57[k]}</small><i><b style="width:${clamp((v-40)/59*100,4,100).toFixed(0)}%"></b></i><em>${v}</em></span>`).join("")}</span>`;
    const F=form57(p),fm=F?`<span class="pc57-fm ${F.tag}"><small>Last ${F.pts.length}</small>${F.svg}<b>${F.tag==="hot"?"🔥 Hot":F.tag==="cold"?"🥶 Cold":F.pts.at(-1)+" pts"}</b></span>`:"";
    h=h.replace('<span class="pc40-ft">',sk+fm+'<span class="pc40-ft">');
  }catch(e){}
  return h;
}

// ---- Recruiting odds ----
function odds57(c){
  const u=S.user,R=S.rt;if(c.committed===u)return 97;if(c.committed!=null)return c.offered&&c.int[u]>c.int[c.committed]+10?6:1;
  const me=c.int[u]||0,riv=rtTop(c).find(([k])=>+k!==u),rv=riv?riv[1]:0,wk=R?R.week:1,ready=({3:4,4:6,5:9})[c.st]||6;
  // how far you are from the commit line (75 and 8 clear of the next school), and how much time is left to close
  let z=(me-rv)/7+(me-70)/14+(c.offered?.4:-1.6)+(c.off?.3:0)+Math.max(0,ready-wk)*.08;
  const pct=Math.round(100/(1+Math.exp(-z)));return clamp(pct,2,c.offered?95:45);
}
const oddsL57=o=>o>=97?["Committed","good"]:o>=65?["Likely","good"]:o>=40?["Toss-up","amber"]:o>=18?["Long shot","amber"]:["Unlikely","bad"];
function next57(c){
  const R=S.rt,u=S.user,me=c.int[u]||0,riv=rtTop(c).find(([k])=>+k!==u),rv=riv?riv[1]:0;
  if(c.committed!=null)return null;
  if(!c.offered&&me>=45)return ["rtOpen","📝 Offer a scholarship",0,"He won't commit until you offer."];
  if(!c.off&&R.offVisits<15&&R.hours>=6&&(rv-me>4||me<75))return ["rtAct","✈️ Official visit",6,`Biggest boost (+14 to 22).${rv>me?` Closes the ${Math.round(rv-me)}-point gap.`:""}`,"off"];
  if(c.calls!==R.week&&R.hours>=2)return ["rtAct","📞 Call",2,"Keeps his interest from slipping this week.","call"];
  if(c.unoff<2&&R.hours>=4)return ["rtAct","🚗 Unofficial visit",4,"Solid boost (+8 to 13).","unoff"];
  if(c.sc<2&&R.hours>=3)return ["rtAct","🔍 Scout",3,"Narrow his potential before you commit a spot.","scout"];
  return null;
}
function ring57(o,col){return `<span class="rb57-ring" style="--p:${o};--rc:${col}"><b>${o}%</b></span>`}
function board57(){
  const R=rt();if(!R||!R.pool)return "";const u=S.user;
  const mine=R.pool.filter(c=>c.committed===u),work=R.pool.filter(c=>c.committed==null&&(c.offered||c.touched||c.unoff||c.off));
  const lost=R.pool.filter(c=>c.committed!=null&&c.committed!==u&&(c.offered||c.off||c.unoff)).length;
  const L=work.map(c=>[c,odds57(c)]).sort((a,b)=>b[1]-a[1]||b[0].st-a[0].st).slice(0,6);
  const slots=rtSlots(),exp=mine.length+L.reduce((s,[,o])=>s+o/100,0);
  const row=([c,o])=>{const [lb,cl]=oddsL57(o),nx=next57(c),riv=rtTop(c).find(([k])=>+k!==u),col=cl==="good"?"var(--good,#0a8a5c)":cl==="amber"?"#d98a00":"var(--bad,#c0264a)";
    return `<div class="rb57-r">${ring57(o,col)}<div class="rb57-m"><b>${"★".repeat(c.st)} ${esc(c.n)}</b><span class="sub">${c.pos} · No. ${c.rank} · You ${Math.round(c.int[u]||0)}${riv?` · ${esc(T(+riv[0]).abbr)} ${Math.round(riv[1])}`:""}${c.offered?"":" · No offer yet"}</span>
      <span class="sub rb57-why"><span class="rb57-t tag ${cl}">${lb}</span>${nx?" "+esc(nx[3]):""}</span></div>
      ${nx?`<button class="small-btn rb57-go" data-act="${nx[0]}" data-id="${c.id}"${nx[4]?` data-k="${nx[4]}"`:""}>${nx[1]}${nx[2]?` · ${nx[2]}h`:""}</button>`:""}</div>`};
  return `<div class="panel rb57" data-c="amber"><div class="row" style="justify-content:space-between"><h3>📋 Your board</h3><span class="tag amber">${R.hours}h left · Week ${R.week}</span></div>
    <div class="rb57-k"><span><small>Signed</small><b>${mine.length}/${slots}</b></span><span><small>Projected class</small><b>${Math.min(slots,exp).toFixed(1)}</b></span><span><small>Targets</small><b>${work.length}</b></span><span><small>Lost</small><b>${lost}</b></span></div>
    ${L.length?`<div class="rb57-l">${L.map(row).join("")}</div>`:`<p class="muted">No targets yet. Call or visit recruits below and they'll show up here, ranked by your chance to sign them.</p>`}
    ${mine.length?`<p class="sub rb57-c">✅ Committed: ${mine.map(c=>`${"★".repeat(c.st)} ${esc(c.n)} (${c.pos})`).join(", ")}</p>`:""}
    <p class="sub" style="margin:8px 0 0">Odds use the real commit rule: a recruit picks a school that has offered him once its interest is about 75 and clearly ahead of everyone else.</p></div>`;
}
function oddsRows57(h){
  const R=S.rt;if(!R)return h;
  return h.replace(/<div class="rt-r([^"]*)"><div class="rt-h">([\s\S]*?)<div class="rt-n">/g,(m,cls,mid,off)=>{
    const j=h.indexOf('data-id="',off),id=j<0?null:(h.slice(j,j+20).match(/data-id="(\d+)"/)||[])[1],c=id&&R.pool.find(x=>x.id===+id);if(!c||c.committed!=null)return m;
    const o=odds57(c),[lb,cl]=oddsL57(o);return `<div class="rt-r${cls}"><div class="rt-h">${mid}<div class="rt-n"><span class="rt57 tag ${cl}" title="Chance to sign">${o}% · ${lb}</span>`});
}

function patch57(){
  card40_0=card40;card40=card57;
  const rh=rtHTML;rtHTML=function(){let h=rh();try{if(G25()&&S.rt&&S.rt.pool){h=oddsRows57(h);h=board57()+h}}catch(e){}return h};
}
