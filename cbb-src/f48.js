// ===================== MARCH TAKEOVER =====================
// When the field is set, the whole game turns into March: a ribbon on every page, a Home takeover with your
// road to the title (cities, TV, odds), a live "around the tournament" feed, survive-and-advance moments,
// cutting down the regional nets, a real final-buzzer screen when the run ends, and Cinderella runs that matter.

const PODS48=["Raleigh","Spokane","Providence","Denver","Lexington","Seattle","Wichita","Brooklyn","Milwaukee","Omaha","Charlotte","Salt Lake City","Pittsburgh","Memphis","Columbus","Boise","Greensboro","Albany","Sacramento","Birmingham"];
const REGS48={East:["Boston","Newark","Washington"],South:["Dallas","Atlanta","Louisville"],Midwest:["Chicago","Kansas City","Indianapolis"],West:["San Francisco","Los Angeles","Phoenix"]};
const DAYS48=["Tuesday","Thursday","Saturday","Thursday","Saturday","Saturday","Monday"];
const RN48=["First Four","First Round","Second Round","Sweet 16","Elite Eight","Final Four","National Championship"];
function mmOn48(){return G25()&&S.phase==="ncaa"&&S.ncaa&&S.ncaa.seed[S.user]!=null}
function pod48(id){const N=S.ncaa;let pos=N.f64.indexOf(id);if(pos<0&&N.alive0)pos=N.alive0.indexOf(id);const r=N.reg[id]??0;return pos<0?r*2:Math.floor(pos/16)*2+((pos%16)<8?0:1)}
function site48(round,id){const N=S.ncaa;if(round===0)return "Dayton";if(round>=5)return N.site||"";const reg=REGIONS[N.reg[id]??0];
  if(round>=3)return REGS48[reg][(S.season+N.reg[id])%3];return PODS48[(S.season*3+pod48(id)*2)%PODS48.length]}
function tv48(round,k){if(round===0)return "truTV";if(round>=5)return S.season%2?"TBS":"CBS";if(round>=3)return ["CBS","TBS"][k%2];return ["CBS","TBS","TNT","truTV"][k%4]}
function myGame48(r){const N=S.ncaa,u=S.user;const gs=(N.games[r]&&N.games[r].length?N.games[r]:(N.round===r?N.cur:null))||[];return gs.find(g=>g.h===u||g.a===u)||null}
function lostIn48(){const N=S.ncaa,u=S.user;for(let r=0;r<=6;r++){const g=(N.games[r]||[]).find(g=>g.h===u||g.a===u);if(g&&g.winner!=null&&g.winner!==u)return {r,g}}return null}

// ---------- ribbon on every page ----------
function ribbon48(){
  if(!mmOn48())return "";const N=S.ncaa,u=S.user,lost=lostIn48();
  if(N.champ!=null)return `<div class="mmr48 done">🏆 ${N.champ===u?"National champions":`${esc(T(N.champ).name)} won it all`} · ${esc(N.site)}</div>`;
  if(lost)return `<div class="mmr48 out">🏀 March Madness · ${esc(RN48[N.round]||"")} · Your run ended in the ${esc(RN48[lost.r])}</div>`;
  const g=myGame48(N.round);if(!g)return "";const o=g.h===u?g.a:g.h;
  return `<button class="mmr48" data-act="tab" data-t="home"><span class="mmr48-l">MARCH MADNESS</span><span>${esc(RN48[N.round])} · ${esc(site48(N.round,u))}</span><b>vs (${N.seed[o]}) ${esc(T(o).abbr)}</b></button>`;
}

// ---------- Home takeover ----------
function hero48(){
  if(!mmOn48())return "";const N=S.ncaa,u=S.user,me=T(u),lost=lostIn48();if(N.champ!=null)return "";
  const nodes=[];for(let r=N.seed[u]&&myGame48(0)?0:1;r<=6;r++){const g=myGame48(r);const st=g&&g.winner!=null?(g.winner===u?"w":"l"):g?"next":"tbd";const o=g?(g.h===u?g.a:g.h):null;
    nodes.push(`<div class="mm48-n ${st}"><i>${st==="w"?"✓":st==="l"?"✕":st==="next"?"●":""}</i><b>${r===6?"Title":r===5?"Final 4":r===4?"Elite 8":r===3?"Sweet 16":r===2?"2nd Rd":r===1?"1st Rd":"Dayton"}</b><small>${o!=null?`(${N.seed[o]}) ${esc(T(o).abbr)}`:esc(site48(r,u))}${g&&g.winner!=null?` · ${g.h===u?g.hs:g.as}-${g.h===u?g.as:g.hs}`:""}</small></div>`)}
  const path=`<div class="mm48-p">${nodes.join("")}</div>`;
  if(lost){const o=lost.g.h===u?lost.g.a:lost.g.h;return `<div class="panel mm48 out" style="--c1:${me.c1}"><span class="eyebrow">March Madness</span><h3>The run is over</h3><p>(${N.seed[u]}) ${esc(me.name)} fell to (${N.seed[o]}) ${esc(T(o).name)} in the ${esc(RN48[lost.r])}, ${Math.max(lost.g.hs,lost.g.as)}-${Math.min(lost.g.hs,lost.g.as)}. The rest of March goes on without you.</p>${path}</div>`}
  const g=myGame48(N.round);if(!g)return "";const o=g.h===u?g.a:g.h,op=T(o),wp=Math.round(winProb(u,o,true)*100),k=hsh43(S.season+"-"+N.round+"-"+o);
  const tip=["12:15","2:45","4:10","7:10","9:40"][k%5]+" ET",sr=seniorsOf(me),tag=N.round>=5?"Two more wins. That's all.":N.round===4?"Forty minutes from the Final Four.":N.round===3?"The second weekend. Every game is on prime time now.":"Survive and advance.";
  return `<div class="panel mm48" style="--c1:${me.c1};--c2:${me.c2}"><div class="mm48-top"><span class="eyebrow">🏀 March Madness · ${esc(RN48[N.round])}</span><span class="mm48-live">${esc(tv48(N.round,k))}</span></div>
    <h3>${esc(tag)}</h3>
    <div class="mm48-g"><div>${logo(me)}<b>(${N.seed[u]}) ${esc(me.abbr)}</b><span>${recStr(u)}</span></div><span class="mm48-vs">vs</span><div>${logo(op)}<b>(${N.seed[o]}) ${esc(op.abbr)}</b><span>${recStr(o)}</span></div></div>
    <div class="mm48-m"><span>📍 ${esc(site48(N.round,u))}</span><span>🗓️ ${DAYS48[N.round]} · ${tip}</span><span>📺 ${esc(tv48(N.round,k))}</span><span>📈 ${wp}% to advance</span></div>
    ${sr.length&&N.round<=4?`<p class="mm48-s">🎓 Lose and it's the last game for ${esc(sr.map(p=>p.n.split(" ").pop()).join(", "))}.</p>`:""}
    ${path}</div>`;
}
function around48(){
  const N=S.ncaa;if(!G25()||S.phase!=="ncaa"||!N||N.round<1)return "";const done=[];for(let r=1;r<=6;r++)for(const g of N.games[r]||[])if(g.winner!=null)done.push({r,g});if(!done.length)return "";
  let lp=0;for(const {g} of done){const l=g.winner===g.h?g.a:g.h;try{lp+=Math.log(Math.max(.02,winProb(g.winner,l,true)))}catch(e){}}
  const perfect=Math.round(20400000*Math.exp(lp)),last=Math.max(...done.map(x=>x.r)),today=done.filter(x=>x.r===last).map(x=>x.g);
  const row=g=>{const w=g.winner,l=w===g.h?g.a:g.h,up=N.seed[w]-N.seed[l]>=4,ot=g.ot?` (${g.ot>1?g.ot:""}OT)`:"";return `<div class="ar48-r ${up?"up":""} ${w===S.user||l===S.user?"me":""}"><span>(${N.seed[w]}) <b>${esc(T(w).abbr)}</b> ${Math.max(g.hs,g.as)}</span><span>(${N.seed[l]}) ${esc(T(l).abbr)} ${Math.min(g.hs,g.as)}${ot}</span>${up?`<em>UPSET</em>`:Math.abs(g.hs-g.as)<=2?`<em class="cl">THRILLER</em>`:""}</div>`};
  const bz=(S.bzz||[]).filter(b=>b.season===S.season&&/NCAA|Region|Final Four|Championship|Round/.test(b.label||"")).slice(-2);
  const cin=(N.alive||[]).filter(id=>N.seed[id]>=10).sort((a,b)=>N.seed[b]-N.seed[a]);
  return `<div class="panel ar48"><div class="row" style="justify-content:space-between"><h3>Around the tournament</h3><span class="tag">${esc(RN48[last])}</span></div>
    <div class="ar48-b"><div><b>${perfect>=1?perfect.toLocaleString("en-US"):"0"}</b><span>perfect brackets left of 20.4 million</span></div><div><b>${done.filter(x=>N.seed[x.g.winner]-N.seed[x.g.winner===x.g.h?x.g.a:x.g.h]>=4).length}</b><span>upsets so far</span></div><div><b>${(N.alive||[]).length||1}</b><span>teams still dancing</span></div></div>
    <div class="ar48-l">${today.slice().sort((a,b)=>(N.seed[b.winner]-N.seed[b.winner===b.h?b.a:b.h])-(N.seed[a.winner]-N.seed[a.winner===a.h?a.a:a.h])).slice(0,8).map(row).join("")}</div>
    ${bz.length?bz.map(b=>`<p class="ar48-bz">🔔 Buzzer-beater: ${esc(b.txt||b.desc||b.label||"")}</p>`).join(""):""}
    ${cin.length&&N.champ==null?`<p>👠 Cinderella watch: ${cin.slice(0,3).map(id=>`<b>(${N.seed[id]}) ${esc(T(id).name)}</b>`).join(", ")} ${cin.length>1?"are":"is"} still dancing.</p>`:""}</div>`;
}

// ---------- survive and advance / regional champs / final buzzer ----------
function moment48(){
  const M=S.mm48;if(!M||M.s!==S.season||M.seen||!G25())return "";const me=T(S.user),o=T(M.o),N=S.ncaa;
  if(M.k==="end"){const sr=M.sr||[];const q=M.r>=4?"I told them in there: nobody can take this run away from you.":M.r>=3?"We were a weekend away from something special. That hurts, and it should.":"It's a cruel tournament. One bad night and it's over. I love this group.";
    return `<div class="mo48 end" role="dialog" aria-label="Season over"><div class="mo48-in" style="--c1:${me.c1}"><span class="eyebrow">Final buzzer · ${esc(RN48[M.r])}</span><h2>The season is over</h2>
      <div class="mo48-sc"><div>${logo(me)}<b>${M.ms}</b></div><span>–</span><div>${logo(o)}<b>${M.os}</b></div></div>
      <p>(${N.seed[S.user]}) ${esc(me.name)} fall to (${N.seed[M.o]}) ${esc(o.name)} in ${esc(M.city)}. They finish ${esc(M.rec)}.</p>
      ${sr.length?`<div class="mo48-sr"><span class="eyebrow">The last game for</span>${sr.map(x=>`<div><span class="pface">${faceSVG(x.n,me,40,{no:x.no})}</span><b>${esc(x.n)}</b><small>${x.c}</small></div>`).join("")}</div>`:""}
      <p class="mo48-q">🎙️ "${esc(q)}"</p><p class="sub">The seniors stay on the floor a long time. Nobody wants to take off the jersey.</p>
      <button class="btn big" data-act="mo48">Walk off the floor</button></div></div>`}
  const reg=M.k==="reg",conf=reg?Array.from({length:34},(_,i)=>`<i style="left:${(i*3).toFixed(1)}%;--d:${(i%7*.2).toFixed(2)}s;--r:${i*37%360}deg;background:${[me.c1,me.c2,"#ffd34d","#fff"][i%4]}"></i>`).join(""):"";
  return `<div class="mo48 ${reg?"reg":"adv"}" role="dialog" aria-label="${reg?"Regional champions":"Survive and advance"}">${reg?`<div class="cele confetti" aria-hidden="true">${conf}</div>`:""}<div class="mo48-in" style="--c1:${me.c1};--c2:${me.c2}">
    <span class="eyebrow">${esc(RN48[M.r])} · ${esc(M.city)}</span><h2>${reg?`${esc(REGIONS[N.reg[S.user]])} Region champions`:"Survive and advance"}</h2>
    <div class="mo48-sc"><div>${logo(me)}<b>${M.ms}</b></div><span>–</span><div>${logo(o)}<b>${M.os}</b></div></div>
    ${M.star?`<p>⭐ ${esc(M.star)}</p>`:""}
    ${reg?`<p class="mo48-n">✂️ The ladders go up. One by one, the players climb and take a strand of the net. ${esc(me.name)} are going to the Final Four in ${esc(N.site)}.</p>`:M.next?`<p class="mo48-n">Next: ${esc(RN48[M.r+1])} vs (${N.seed[M.next]}) ${esc(T(M.next).name)} · ${DAYS48[M.r+1]} in ${esc(site48(M.r+1,S.user))}.</p>`:`<p class="mo48-n">On to the ${esc(RN48[M.r+1]||"next round")}.</p>`}
    ${M.cind?`<p class="mo48-c">👠 ${esc(M.cind)}</p>`:""}
    <button class="btn big" data-act="mo48">${reg?"Hang the regional banner":"On to the "+esc(RN48[M.r+1]||"next round")}</button></div></div>`;
}

function after48(){
  const N=S.ncaa,u=S.user;if(!G25()||!N)return;const L=S.lastGame;if(!L||(L.home!==u&&L.away!==u)||L._mm48)return;L._mm48=1;
  const o=L.home===u?L.away:L.home,ms=L.score[u],os=L.score[o],won=ms>os;
  let r=-1;for(let k=0;k<=6;k++)if((N.games[k]||[]).some(g=>(g.h===u||g.a===u)&&(g.h===o||g.a===o)))r=k;if(r<0)return;
  const city=site48(r,u),st=T(u).roster.filter(p=>L.box[p.id]).sort((a,b)=>gameScore(L.box[b.id])-gameScore(L.box[a.id]))[0],sb=st&&L.box[st.id];
  const star=sb?`${st.n}: ${Math.round(sb.pts)} points, ${Math.round(sb.orb+sb.drb)} rebounds, ${Math.round(sb.ast)} assists`:"";
  if(won&&r===6)return;// One Shining Moment handles the title
  if(won){const nx=(N.cur||[]).find(g=>g.h===u||g.a===u),next=nx?(nx.h===u?nx.a:nx.h):null;const sd=N.seed[u];let cind="";
    if(r>=1&&sd>=10){const wins=S.results.filter(x=>x.type==="ncaa"&&((x.h===u&&x.hs>x.as)||(x.a===u&&x.as>x.hs))&&!/First Four/.test(x.label||"")).length;
      cind=wins>=2?`A ${sd} seed in the ${RN48[r+1]}. The whole country is on the bandwagon, and recruits are calling back.`:`A ${sd} seed just knocked off a ${N.seed[o]}. Your bracket-busting is the talk of the tournament.`;
      news(`👠 CINDERELLA: (${sd}) ${T(u).name} beat (${N.seed[o]}) ${T(o).name} and are still dancing.`);
      try{post({h:"@MarchMadnessHQ",n:"March Madness HQ",txt:`(${sd}) ${T(u).abbr} is the story of the tournament. Glass slipper fits. 👠`,tag:"NCAA"})}catch(e){}}
    // Tournament wins sell your program to recruits; a Cinderella run sells it twice as hard.
    try{const R=rt();if(R)for(const c of R.pool)if(c.committed==null&&c.int&&c.int[u]!=null)c.int[u]=Math.min(99,c.int[u]+(sd>=10?3:1.5))}catch(e){}
    S.mm48={s:S.season,k:r===4?"reg":"adv",r,o,ms,os,city,star,next,cind};
    if(r===4)news(`✂️ ${T(u).name} cut down the nets in ${city}. ${REGIONS[N.reg[u]]} Region champions, headed to the Final Four in ${N.site}.`);
  }else{
    const sr=seniorsOf(T(u)).map(p=>{const c=(typeof career47==="function")?career47(p):null;return {n:p.n,no:p.no,c:c&&c.gp?`${c.pts+Math.round(p.s.pts||0)} career points`:`${p.pos} · senior`}});
    const rc=record(u);S.mm48={s:S.season,k:"end",r,o,ms,os,city,sr,rec:`${rc.w}-${rc.l}`};
    for(const p of seniorsOf(T(u)))try{chap44(p.id,"🎓",`Played his final college game in the ${RN48[r]} in ${city}.`,"last"+S.season)}catch(e){}
  }
}

function patch48(){
  const pr=playRound;playRound=function(r){const ph=S.phase;const x=pr.apply(this,arguments);try{if(ph==="ncaa")after48()}catch(e){}return x};
  Object.assign(ACT,{mo48(){if(S.mm48)S.mm48.seen=1}});
  // The pregame show knows where it is and what's on the line.
  const pv=previewHTML43;previewHTML43=function(){let h=pv();try{if(h&&mmOn48()){const N=S.ncaa,u=S.user,sr=seniorsOf(T(u)),r=N.round;
    h=h.replace(esc("🏀 NCAA Tournament. Lose and the season is over."),esc(`🏀 ${RN48[r]} in ${site48(r,u)}. ${r>=6?"Win and you're national champions":`Win and you're in the ${RN48[r+1]}`}. Lose and the season is over${sr.length?`, and so ${sr.length>1?`are ${sr.length} senior careers`:"is a senior career"}`:""}.`))}}catch(e){}return h};
  const tc=tourneyCentral;tourneyCentral=function(){let h=tc();try{if(!mmOn48()||S.tab!=="home")return h;
    // On Home the takeover replaces Tournament Central (it shows your path, the upsets and the Cinderellas).
    const hr=hero48();if(hr)return hr+around48();const a=h.indexOf('<div class="path">');if(a>=0){const b=h.indexOf('</p>',a);if(b>0)h=h.slice(0,a)+h.slice(b+4)}return around48()+h}catch(e){return h}};
  const rh=renderHub;renderHub=function(){rh();try{if(!G25()||typeof app==="undefined"||!app.querySelector)return;
    const rb=ribbon48();if(rb){const at=app.querySelector(".teamband+.chips")||app.querySelector(".teamband");if(at&&!app.querySelector(".mmr48"))at.insertAdjacentHTML("afterend",rb)}
    if(S.phase==="ncaa"&&!S.fs39&&!(S.pg43&&S.pg43.open)&&!app.querySelector(".osm46")){const m=moment48();if(m)app.insertAdjacentHTML("beforeend",m)}}catch(e){}};
}
