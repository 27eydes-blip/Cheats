// ===================== GAME DAY: CLEANER CARD + ONE-TAP SIM WITH A FINAL SCORE =====================
// Sim game plays the whole game (halftime stops are now opt-in in Settings) and then shows the final.

function divEnd39(h,start){const re=/<(\/?)(div|details)\b[^>]*>/g;re.lastIndex=start;let d=0,m;while((m=re.exec(h))){if(m[1])d--;else d++;if(d===0)return re.lastIndex}return h.length}
function tidyCard39(h){
  const gs=h.indexOf('<div class="gameday"');if(gs<0)return h;const ge=divEnd39(h,gs);let G=h.slice(gs,ge);
  const iv=G.indexOf('<div class="gd-venue">'),ia=G.indexOf('<div class="gd-actions">');if(iv<0||ia<0||ia<iv)return h;
  const ve=divEnd39(G,iv),ae=divEnd39(G,ia),il=G.indexOf('<div class="gd-links">',ae),le=il<0?ae:divEnd39(G,il);
  const head=G.slice(0,iv),venue=G.slice(iv,ve),mid=G.slice(ve,ia),act=G.slice(ia,ae),links=il<0?"":G.slice(il,le),tail=G.slice(le);
  const F=G25()&&S.fan36&&S.fan36.team===S.user?S.fan36:null;
  const extra=`<details class="gd-x39" ${S.gdx39?"open":""}><summary data-act="gdx39">Scouting report & game-day options</summary><div class="gd-x39-in">${F?`<p class="sub">📻 Fan pulse: <b>${fanLabel(F.v)}</b> (${Math.round(F.v)})</p>`:""}${mid}${links}</div></details>`;
  G=head+venue+act+extra+tail;return h.slice(0,gs)+G+h.slice(ge);
}

// ---------- Final score sheet ----------
function fsHTML39(){
  const L=S.lastGame,F=S.fs39;if(!L||!F||F.k!==fsKey39(L))return "";const u=S.user;if(L.home!==u&&L.away!==u)return "";
  const o=L.home===u?L.away:L.home,me=T(u),op=T(o),won=L.score[u]>L.score[o],tv=F.tm==="o"?o:u;
  const side=id=>T(id).roster.filter(p=>L.box[p.id]&&L.box[p.id].min>0).map(p=>[p,L.box[p.id]]).sort((a,b)=>b[1].min-a[1].min);
  const star=id=>side(id).slice().sort((a,b)=>gameScore(b[1])-gameScore(a[1]))[0];
  const line=b=>`${Math.round(b.pts)} pts · ${Math.round(b.orb+b.drb)} reb · ${Math.round(b.ast)} ast`;
  const ts={};for(const id of [L.home,L.away]){const t=ts[id]={};for(const [p,b] of side(id))for(const k in b)t[k]=(t[k]||0)+Math.round(b[k])}const stat=(id,k)=>{const t=ts[id]||{};return k==="fg"?`${t.fgm||0}-${t.fga||0}`:k==="3"?`${t.tpm||0}-${t.tpa||0}`:k==="ft"?`${t.ftm||0}-${t.fta||0}`:k==="reb"?(t.orb||0)+(t.drb||0):t[k]||0};
  const rows=[["FG","fg"],["3PT","3"],["FT","ft"],["Rebounds","reb"],["Assists","ast"],["Turnovers","to"]];
  const su=star(u),so=star(o),rk=rankOf(u);
  return `<div class="fs39" role="dialog" aria-label="Final score"><div class="fs39-in panel">
    <div class="fs39-top"><span class="eyebrow">Final${L.ot?` · ${L.ot>1?L.ot:""}OT`:""} · ${esc(L.label)}</span><span class="fs39-wl ${won?"w":"l"}">${won?"WIN":"LOSS"}</span></div>
    <div class="fs39-sc">${[L.away,L.home].map(id=>`<div class="fs39-t ${L.score[id]>L.score[id===L.home?L.away:L.home]?"win":""}" style="--tc:${T(id).c1}">${logo(T(id))}<b>${esc(T(id).name)}</b><span class="sub">${recStr(id)}</span><strong class="num">${L.score[id]}</strong></div>`).join(`<span class="fs39-at">${L.neutral?"vs":"at"}</span>`)}</div>
    <div class="fs39-stars">${[[u,su],[o,so]].filter(x=>x[1]).map(([id,[p,b]])=>`<div><span class="sub">${esc(T(id).abbr)} top performer</span><button class="plink" data-act="player" data-id="${p.id}"><b>${esc(p.n)}</b></button><span class="sub">${line(b)}</span></div>`).join("")}</div>
    <table class="tbl fs39-tt"><thead><tr><th class="n">${esc(op.abbr===me.abbr?"":T(L.away).abbr)}</th><th></th><th class="n">${esc(T(L.home).abbr)}</th></tr></thead><tbody>${rows.map(([l,k])=>`<tr><td class="n">${stat(L.away,k)}</td><td class="sub" style="text-align:center">${l}</td><td class="n">${stat(L.home,k)}</td></tr>`).join("")}</tbody></table>
    <details class="fs39-box"><summary>Box score</summary><div class="aggr"><button class="tab ${tv===u?"on":""}" data-act="fsTm" data-k="u">${esc(me.abbr)}</button><button class="tab ${tv===o?"on":""}" data-act="fsTm" data-k="o">${esc(op.abbr)}</button></div>
      <div class="tw"><table class="tbl"><thead><tr><th>Player</th><th class="n">MIN</th><th class="n">PTS</th><th class="n">REB</th><th class="n">AST</th><th class="n hm">FG</th><th class="n hm">3PT</th></tr></thead><tbody>${side(tv).map(([p,b])=>`<tr><td>${esc(p.n)}</td><td class="n">${Math.round(b.min/60)}</td><td class="n"><b>${Math.round(b.pts)}</b></td><td class="n">${Math.round(b.orb+b.drb)}</td><td class="n">${Math.round(b.ast)}</td><td class="n hm">${Math.round(b.fgm)}-${Math.round(b.fga)}</td><td class="n hm">${Math.round(b.tpm)}-${Math.round(b.tpa)}</td></tr>`).join("")}</tbody></table></div></details>
    <p class="sub fs39-rec">${esc(me.name)} are ${recStr(u)}${S.phase==="regular"?` (${confRec(u).w}-${confRec(u).l} conf)`:""}${rk<=25?` · No. ${rk} AP`:""} · NET ${netOf(u)}</p>
    <div class="row fs39-act"><button class="btn big" data-act="fsClose">Continue</button></div></div></div>`;
}
const fsKey39=L=>`${L.home}-${L.away}-${L.score[L.home]}-${L.score[L.away]}`;
function fsAfter39(before){const L=S.lastGame;if(L&&L!==before&&(L.home===S.user||L.away===S.user))S.fs39={k:fsKey39(L),tm:"u"}}

function patch39(){
  const nc=nextCard;nextCard=function(){let h=nc();try{h=tidyCard39(h);S._pc39=true;const pc=pressCard();S._pc39=false;h+=pc}catch(e){S._pc39=false}return h};
  const pcd=pressCard;pressCard=function(){if(!S||!S._pc39)return "";return pcd()};
  const sim=ACT.sim,sr=ACT.simRound;
  Object.assign(ACT,{
    sim(d){const b=S.lastGame;S.fs39=null;const x=sim(d);try{fsAfter39(b)}catch(e){}return x},
    simRound(d){const b=S.lastGame;S.fs39=null;const x=sr(d);try{fsAfter39(b)}catch(e){}return x},
    fsClose(){S.fs39=null},fsTm(d){if(S.fs39)S.fs39.tm=d.k},gdx39(){S.gdx39=!S.gdx39},
  });
  const rh=renderHub;renderHub=function(){rh();try{if(S.fs39&&S.tab==="home"&&app.insertAdjacentHTML){const x=fsHTML39();if(x)app.insertAdjacentHTML("beforeend",x)}}catch(e){}};
}
