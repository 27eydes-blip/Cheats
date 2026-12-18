// ===================== TOOLS =====================
// Player search, team compare, calendar, coach's notebook, copy-to-clipboard, more sim shortcuts,
// a player watch list and the season timeline. All live in the Tools tab.
const TOOL_V=[["search","🔎 Players"],["teams","⚖️ Teams"],["cal","📅 Calendar"],["watch","⭐ Watch list"],["time","🕒 Timeline"],["notes","📝 Notebook"],["sim","⏩ Sim to"]];

// ---------- Player search ----------
function searchRows(q){
  const F=S.srch||{},n=(q??F.q??"").trim().toLowerCase();let L=S.teams.flatMap(t=>t.roster.map(p=>({p,t})));
  if(n)L=L.filter(x=>x.p.n.toLowerCase().includes(n)||x.t.abbr.toLowerCase()===n||x.t.name.toLowerCase().includes(n));
  if(F.pos)L=L.filter(x=>x.p.pos===F.pos);if(F.yr!=null&&F.yr!=="")L=L.filter(x=>String(x.p.yr)===String(F.yr));if(F.min)L=L.filter(x=>x.p.ovr>=+F.min);
  L.sort((a,b)=>b.p.ovr-a.p.ovr);const pg=(p,k)=>p.s.g?((k==="reb"?p.s.orb+p.s.drb:p.s[k])/p.s.g).toFixed(1):"–";
  return `<p class="sub">${L.length} player${L.length===1?"":"s"}${L.length>60?" · showing the top 60":""}</p><div class="tw"><table class="tbl"><thead><tr><th>Player</th><th>Team</th><th class="n">OVR</th><th class="n hm">PPG</th><th class="n hm">RPG</th><th class="n hm">APG</th><th></th></tr></thead><tbody>
    ${L.slice(0,60).map(({p,t})=>`<tr class="${t.id===S.user?"me":""}"><td>${plink(p.id,p.n)} <span class="sub">${p.pos} · ${typeof clsLabel==="function"?clsLabel(p):""}</span></td><td>${esc(t.abbr)}</td><td class="n"><b>${p.ovr}</b></td><td class="n hm">${pg(p,"pts")}</td><td class="n hm">${pg(p,"reb")}</td><td class="n hm">${pg(p,"ast")}</td><td>${watching(p.id)?"⭐":`<button class="linkbtn" data-act="wlAdd" data-id="${p.id}" aria-label="Watch ${esc(p.n)}">☆</button>`}</td></tr>`).join("")}</tbody></table></div>`;
}
function searchHTML(){const F=S.srch||{};const sel=(id,opts,v)=>`<select id="${id}">${opts.map(([k,l])=>`<option value="${k}" ${String(v??"")===String(k)?"selected":""}>${l}</option>`).join("")}</select>`;
  return `<div class="panel"><h3>🔎 Find players</h3><div class="srch35"><input id="srchQ" type="search" placeholder="Name, school or abbreviation" value="${esc(F.q||"")}" autocomplete="off">
    ${sel("srchPos",[["","All positions"],...POS.map(p=>[p,p])],F.pos)}${sel("srchYr",[["","All classes"],["0","Freshmen"],["1","Sophomores"],["2","Juniors"],["3","Seniors"],...(S&&S.el5?[["4","Fifth-years"]]:[])],F.yr)}${sel("srchMin",[["","Any OVR"],["70","70+"],["80","80+"],["85","85+"],["90","90+"]],F.min)}</div>
    <div id="srchRes">${searchRows()}</div></div>`}

// ---------- Team compare ----------
function teamCmpHTML(){
  const ids=S.teams.map(t=>t.id).sort((a,b)=>T(a).name.localeCompare(T(b).name)),ug=userGame(),def=ug?(ug.h===S.user?ug.a:ug.h):rankIds()[0]===S.user?rankIds()[1]:rankIds()[0];
  const a=S.tcA!=null&&T(S.tcA)?S.tcA:S.user,b=S.tcB!=null&&T(S.tcB)?S.tcB:def,opt=v=>ids.map(id=>`<option value="${id}" ${id===v?"selected":""}>${esc(T(id).name)}</option>`).join("");
  const E=typeof effRatings==="function"?effRatings():null,tt=typeof ttS==="function"?ttS().t:{},RD=rankData();
  const ffv=(id,k,side)=>{const r=tt[id];if(!r||!r.g)return null;return fourFactors(r)[side][k]};
  const rows=[["Record",id=>recStr(id),null],["Conference",id=>CONFS[T(id).conf],null],["Team OVR",id=>ovr(T(id)),1],["AP rank",id=>rankOf(id),0,v=>v<=25?"#"+v:"NR"],["NET",id=>RD.netRank[id],0,v=>"#"+v],["SOS",id=>RD.sosRank[id],0,v=>"#"+v],
    ["Adj. efficiency",id=>E&&E.rE[id]?E.rows.find(r=>r.id===id).em:null,1,v=>(v>=0?"+":"")+v.toFixed(1)],["Tempo",id=>E&&E.rE[id]?E.rows.find(r=>r.id===id).t:null,null,v=>v.toFixed(1)],
    ["eFG%",id=>ffv(id,"efg","off"),1,v=>v.toFixed(1)],["Opp. eFG%",id=>ffv(id,"efg","def"),0,v=>v.toFixed(1)],["Turnover %",id=>ffv(id,"tov","off"),0,v=>v.toFixed(1)],["Off. rebound %",id=>ffv(id,"orb","off"),1,v=>v.toFixed(1)],
    ["Chemistry",id=>typeof chem==="function"?chem(id):null,1],["Prestige",id=>T(id).pres,1,v=>"★".repeat(Math.round(v))]];
  const tr=rows.map(([l,f,hi,fmt])=>{const va=f(a),vb=f(b);if(va==null&&vb==null)return "";const s=v=>v==null?"–":fmt?fmt(v):esc(String(v));const w=hi==null||va==null||vb==null||va===vb?-1:(hi?va>vb:va<vb)?0:1;
    return `<tr><td class="${w===0?"cw":""}">${s(va)}</td><th>${l}</th><td class="${w===1?"cw":""}">${s(vb)}</td></tr>`}).join("");
  const top=id=>T(id).roster.slice().sort((x,y)=>y.ovr-x.ovr).slice(0,3).map(p=>`${plink(p.id,p.n)} <span class="sub">${p.ovr}</span>`).join("<br>");
  const pA=winProb(a,b,true);
  return `<div class="panel"><h3>⚖️ Compare teams</h3><div class="cmp-sel"><select id="tcA" aria-label="First team">${opt(a)}</select><select id="tcB" aria-label="Second team">${opt(b)}</select></div>
    <table class="tbl cmp"><thead><tr><th>${esc(T(a).abbr)}</th><th></th><th>${esc(T(b).abbr)}</th></tr></thead><tbody>${tr}<tr><td>${top(a)}</td><th>Top players</th><td>${top(b)}</td></tr></tbody></table>
    <p class="sub">On a neutral floor today: ${esc(T(a).abbr)} ${Math.round(pA*100)}%, ${esc(T(b).abbr)} ${Math.round((1-pA)*100)}%.${a===S.user||b===S.user?(()=>{const o=a===S.user?b:a,r=S.vs&&S.vs[o];return r?` Your all-time record vs ${esc(T(o).abbr)}: ${r.w}-${r.l}.`:""})():""}</p></div>`;
}

// ---------- Calendar ----------
function calHTML(){
  const u=S.user,games={};S.schedule.forEach((d,i)=>{const p=d.find(p=>p[0]===u||p[1]===u);if(p)games[dayDate(i).toISOString().slice(0,10)]={i,p}});
  const months=[[S.season-1,10],[S.season-1,11],[S.season,0],[S.season,1],[S.season,2]];
  const cell=(y,m,d)=>{const k=new Date(Date.UTC(y,m,d)).toISOString().slice(0,10),G=games[k];if(!G)return `<td><span class="cd">${d}</span></td>`;
    const {i,p}=G,o=p[0]===u?p[1]:p[0],r=S.results.find(g=>g.day===i&&g.h===p[0]&&g.a===p[1]),won=r?(r.h===u?r.hs>r.as:r.as>r.hs):null;
    return `<td class="g ${r?won?"w":"l":S.phase==="regular"&&i===S.day?"nx":""}"><span class="cd">${d}</span><b>${p[2]?"":p[0]===u?"":"@"}${esc(T(o).abbr)}</b>${r?`<span>${won?"W":"L"} ${r.h===u?r.hs:r.as}-${r.h===u?r.as:r.hs}</span>`:""}</td>`};
  const month=([y,m])=>{const first=new Date(Date.UTC(y,m,1)).getUTCDay(),n=new Date(Date.UTC(y,m+1,0)).getUTCDate(),cells=[];for(let i=0;i<first;i++)cells.push("<td></td>");for(let d=1;d<=n;d++)cells.push(cell(y,m,d));while(cells.length%7)cells.push("<td></td>");
    const rows=[];for(let i=0;i<cells.length;i+=7)rows.push(`<tr>${cells.slice(i,i+7).join("")}</tr>`);
    return `<div class="cal35"><h4>${new Date(Date.UTC(y,m,1)).toLocaleDateString("en-US",{month:"long",year:"numeric",timeZone:"UTC"})}</h4><table><thead><tr>${["S","M","T","W","T","F","S"].map(d=>`<th>${d}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`};
  return `<div class="panel"><h3>📅 ${seasonLabel(S.season)} calendar</h3><div class="cal35-g">${months.map(month).join("")}</div><p class="sub">Regular-season games. "@" is a road game. Postseason dates depend on how far you go.</p></div>`;
}

// ---------- Notebook ----------
function notesHTML(){const N=S.notes||{},cur=N[S.season]||"",past=Object.keys(N).map(Number).filter(y=>y!==S.season&&N[y]).sort((a,b)=>b-a);
  return `<div class="panel"><h3>📝 Coach's notebook · ${seasonLabel(S.season)}</h3><textarea id="noteTxt" rows="7" maxlength="4000" placeholder="Rotation ideas, recruits to circle back on, what to fix in the offseason...">${esc(cur)}</textarea>
    <div class="row"><button class="btn ghost" data-act="noteSave">Save notes</button>${S.noteSaved===S.season?'<span class="sub">Saved ✓</span>':""}</div>
    ${past.map(y=>`<details class="rc33"><summary>${seasonLabel(y)}</summary><p style="white-space:pre-wrap">${esc(N[y])}</p></details>`).join("")}</div>`}

// ---------- Copy to clipboard ----------
function copyText(txt){try{if(typeof navigator!=="undefined"&&navigator.clipboard)navigator.clipboard.writeText(txt).then(()=>{gtoast("📋","Copied","Paste it anywhere","#7fe0a6");render()}).catch(()=>{S.copyFail=txt;render()});else S.copyFail=txt}catch(e){S.copyFail=txt}}
function boxText(){const L=S.lastGame;if(!L)return "";const u=S.user,o=L.home===u?L.away:L.home,line=id=>{const t=T(id);return t.roster.filter(p=>L.box[p.id]&&L.box[p.id].min>0).sort((a,b)=>L.box[b.id].pts-L.box[a.id].pts).map(p=>{const b=L.box[p.id];return `  ${p.n} ${b.pts} pts, ${(b.orb||0)+(b.drb||0)} reb, ${b.ast} ast (${b.fgm}-${b.fga} FG, ${b.tpm}-${b.tpa} 3PT)`}).join("\n")};
  return `${T(L.away).name} ${L.score[L.away]}, ${T(L.home).name} ${L.score[L.home]}${L.ot?` (${L.ot>1?L.ot:""}OT)`:""}\n${L.label}\n\n${T(u).abbr}\n${line(u)}\n\n${T(o).abbr}\n${line(o)}\n\nCBB Dynasty`}
function seasonText(){const u=S.user,rc=record(u),cr=confRec(u),top=T(u).roster.filter(p=>p.s.g).sort((a,b)=>b.s.pts/b.s.g-a.s.pts/a.s.g).slice(0,3);
  return `${T(u).name} · ${seasonLabel(S.season)}\n${rc.w}-${rc.l} (${cr.w}-${cr.l} ${CONFS[T(u).conf]}) · AP ${rankOf(u)<=25?"#"+rankOf(u):"NR"} · NET #${netOf(u)}\n${top.map(p=>`${p.n}: ${(p.s.pts/p.s.g).toFixed(1)} ppg, ${((p.s.orb+p.s.drb)/p.s.g).toFixed(1)} rpg, ${(p.s.ast/p.s.g).toFixed(1)} apg`).join("\n")}\n\nCBB Dynasty`}

// ---------- Sim to ----------
const SIMT={conf:["Start of conference play",()=>S.day>=NC_DAYS],ranked:["Next game vs a ranked team",()=>{const ug=userGame();return ug&&rankOf(ug.h===S.user?ug.a:ug.h)<=25}],riv:["Next rivalry game",()=>{const ug=userGame();return ug&&!!rivalryOf(ug.h,ug.a)}],road:["Next road game",()=>{const ug=userGame();return ug&&ug.a===S.user&&!ug.neutral}],date:["One week ahead",null]};
function simUntil(k){if(S.phase!=="regular")return;const f=SIMT[k][1],start=S.day;let n=0;
  if(k==="date"){while(S.phase==="regular"&&S.day<start+2&&n++<40)simUserDay();return}
  if(f()&&k!=="conf")simUserDay();while(S.phase==="regular"&&!f()&&n++<40)simUserDay()}
function simHTML(){if(S.phase!=="regular")return `<div class="panel"><h3>⏩ Sim to</h3><p class="muted">Shortcuts work during the regular season.</p></div>`;
  return `<div class="panel"><h3>⏩ Sim to</h3><div class="cfilt">${Object.entries(SIMT).filter(([k])=>k!=="conf"||S.day<NC_DAYS).map(([k,[l]])=>`<button class="uchip" data-act="simUntil" data-k="${k}">${l}</button>`).join("")}<button class="uchip" data-act="simTo" data-d="${DAYS}">End of regular season</button></div>
    <p class="sub">Your games are simulated along the way. It stops before the game you picked so you can set your plan or watch it live.</p></div>`}

// ---------- Watch list ----------
const watching=id=>(S.wl||[]).includes(id);
function wlAfter(g){if(!G25()||!S.wl||!S.wl.length)return;for(const id of S.wl){const b=g.box[id],p=PL[id];if(!b||!p)continue;const reb=(b.orb||0)+(b.drb||0);
  if(b.pts>=25||(b.pts>=10&&reb>=10)||b.ast>=10){const t=T(g.home).roster.includes(p)?g.home:g.away;news(`⭐ Watch list: ${p.n} (${T(t).abbr}) had ${b.pts} pts, ${reb} reb, ${b.ast} ast vs ${T(t===g.home?g.away:g.home).abbr}.`)}}}
function watchHTML(){const L=(S.wl||[]).filter(id=>PL[id]);if(!L.length)return `<div class="panel"><h3>⭐ Watch list</h3><p class="muted">Follow players from anywhere in the country: tap ☆ in player search, or “Watch” on a player's page. Big nights show up in your news.</p></div>`;
  const pg=(p,k)=>p.s.g?((k==="reb"?p.s.orb+p.s.drb:p.s[k])/p.s.g).toFixed(1):"–";
  return `<div class="panel"><h3>⭐ Watch list · ${L.length}</h3><div class="tw"><table class="tbl"><thead><tr><th>Player</th><th class="n">OVR</th><th class="n">PPG</th><th class="n hm">RPG</th><th class="n hm">APG</th><th></th></tr></thead><tbody>
    ${L.map(id=>{const p=PL[id],t=ptTeam(id);return `<tr><td>${plink(id,p.n)} <span class="sub">${p.pos} · ${esc(t?t.abbr:"")}</span></td><td class="n">${p.ovr}</td><td class="n">${pg(p,"pts")}</td><td class="n hm">${pg(p,"reb")}</td><td class="n hm">${pg(p,"ast")}</td><td><button class="linkbtn" data-act="wlDel" data-id="${id}">Remove</button></td></tr>`}).join("")}</tbody></table></div></div>`}

// ---------- Season timeline ----------
const TL_RX=/^(🏆|📜|🔺|💯|👑|🏅|🎓|📚|🌳|🎤|🏟️|🎟️|Injury:|You won|.*back from injury|.*commit|.*signed|.*Coach of the Year|.*Senior Night|📝)/i;
function tlAdd(txt){if(!S||!G25()||typeof txt!=="string"||!TL_RX.test(txt))return;const tl=S.tl&&S.tl.season===S.season?S.tl:(S.tl={season:S.season,ev:[]});tl.ev.push({d:phaseDate(),t:txt});if(tl.ev.length>150)tl.ev.shift()}
function tlGame(g0){if(!G25()||(g0.h!==S.user&&g0.a!==S.user))return;const u=S.user,o=g0.h===u?g0.a:g0.h,won=(g0.h===u)===(g0.hs>g0.as),r=rankOf(o),me=g0.h===u?g0.hs:g0.as,th=g0.h===u?g0.as:g0.hs;
  if(r<=25||g0.type!=="reg"||(!won&&netOf(o)>120)){const tl=S.tl&&S.tl.season===S.season?S.tl:(S.tl={season:S.season,ev:[]});tl.ev.push({d:phaseDate(),t:`${won?"✅ Beat":"❌ Lost to"} ${r<=25?`#${r} `:""}${T(o).name} ${me}-${th}${g0.type!=="reg"?` (${g0.label})`:""}`})}}
function timeHTML(){const E=(S.tl&&S.tl.season===S.season?S.tl.ev:[]);if(!E.length)return `<div class="panel"><h3>🕒 Season timeline</h3><p class="muted">Big wins, bad losses, records, injuries and awards land here as the season goes.</p></div>`;
  return `<div class="panel"><h3>🕒 ${seasonLabel(S.season)} timeline</h3><div class="tl35">${E.slice().reverse().map(e=>`<div><span class="sub">${esc(e.d)}</span><span>${esc(e.t)}</span></div>`).join("")}</div></div>`}

function toolsHTML(){
  if(!S||S.user==null)return "";const v=S.toolV||"search";
  const body={search:searchHTML,teams:teamCmpHTML,cal:calHTML,watch:watchHTML,time:timeHTML,notes:notesHTML,sim:simHTML}[v]||searchHTML;
  return `<div class="aggr tools35">${TOOL_V.map(([k,l])=>`<button class="tab ${v===k?"on":""}" data-act="toolV" data-k="${k}">${l}</button>`).join("")}</div>${body()}
    <div class="panel"><h3>📋 Copy & share</h3><div class="row"><button class="btn ghost" data-act="copyBox" ${S.lastGame?"":"disabled"}>Copy last box score</button><button class="btn ghost" data-act="copySeason">Copy season summary</button></div>${S.copyFail?`<textarea rows="6" readonly>${esc(S.copyFail)}</textarea><p class="sub">Your browser blocked the clipboard. Select the text above and copy it.</p>`:""}</div>`;
}

function patch35(){
  const nw=news;news=function(txt){nw(txt);try{tlAdd(txt)}catch(e){}};
  const fg=finalizeGame;finalizeGame=function(g){const r=fg(g);try{wlAfter(g)}catch(e){}return r};
  const pr=playRound;playRound=function(r){const n0=S.results.length;const x=pr(r);try{for(const g0 of S.results.slice(n0))tlGame(g0)}catch(e){}return x};
  const rp=renderPlayer;renderPlayer=function(){rp();try{const f=findPlayer(S.pv);const el=app.querySelector&&app.querySelector(".phead");if(f&&f.live&&G25()&&el&&el.insertAdjacentHTML)el.insertAdjacentHTML("afterend",`<div class="panel"><button class="btn ghost" data-act="${watching(f.p.id)?"wlDel":"wlAdd"}" data-id="${f.p.id}">${watching(f.p.id)?"⭐ Watching · remove":"☆ Add to watch list"}</button></div>`)}catch(e){}};
  if(typeof document!=="undefined"&&document.addEventListener){
    document.addEventListener("input",e=>{const id=e.target&&e.target.id;if(!S)return;if(id==="srchQ"){S.srch=S.srch||{};S.srch.q=e.target.value;const r=document.getElementById("srchRes");if(r)r.innerHTML=searchRows(e.target.value)}});
    document.addEventListener("change",e=>{const id=e.target&&e.target.id;if(!S)return;const map={srchPos:"pos",srchYr:"yr",srchMin:"min"};
      if(map[id]){S.srch=S.srch||{};S.srch[map[id]]=e.target.value;render()}else if(id==="tcA"){S.tcA=+e.target.value;render()}else if(id==="tcB"){S.tcB=+e.target.value;render()}});
  }
  Object.assign(ACT,{
    toolV(d){S.toolV=d.k;S.copyFail=null},
    wlAdd(d){const id=+d.id;S.wl=[...(S.wl||[]).filter(x=>x!==id),id].slice(-20)},wlDel(d){S.wl=(S.wl||[]).filter(x=>x!==+d.id)},
    noteSave(){const v=val("noteTxt");S.notes=S.notes||{};S.notes[S.season]=String(v).slice(0,4000);S.noteSaved=S.season},
    copyBox(){copyText(boxText())},copySeason(){copyText(seasonText())},
    simUntil(d){simUntil(d.k);S.tab="home";scrollTo(0,0)},
  });
}
