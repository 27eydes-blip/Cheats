// ===================== FRONT PAGE: the tip-off poster =====================
// A wall of real school logos drifting behind a giant title, a Continue button and ticket-style mode cards.
const FP_BALL=`<svg class="fp-ball" viewBox="0 0 64 64" aria-hidden="true"><defs><radialGradient id="fpb" cx="38%" cy="32%" r="70%"><stop offset="0" stop-color="#ffb062"/><stop offset=".6" stop-color="#f26b1d"/><stop offset="1" stop-color="#b8430a"/></radialGradient></defs><circle cx="32" cy="32" r="29" fill="url(#fpb)"/><g fill="none" stroke="#3a1606" stroke-width="2.4" stroke-linecap="round"><path d="M3 32h58M32 3v58"/><path d="M12 11c8 7 8 35 0 42M52 11c-8 7-8 35 0 42"/></g></svg>`;
let FP_ROWS=null;
function fpWall(){
  if(!FP_ROWS){const pool=TEAMS0.map(r=>r).sort((a,b)=>b[4]-a[4]).slice(0,96);const sh=pool.sort(()=>Math.random()-.5);FP_ROWS=[0,1,2,3].map(i=>sh.slice(i*24,i*24+24))}
  const on=typeof logosOn==="function"&&logosOn();
  const cell=r=>{const id=typeof ESPN_ID!=="undefined"&&ESPN_ID[r[1]];return on&&id?`<span class="fp-l"><img src="${logoSrc(id,96)}" alt="" loading="lazy" decoding="async" onerror="this.parentNode.textContent='${esc(r[1])}'"></span>`:`<span class="fp-l fp-t" style="--c:${r[2]}">${esc(r[1])}</span>`};
  return `<div class="fp-wall" aria-hidden="true">${FP_ROWS.map((row,i)=>`<div class="fp-row ${i%2?"rev":""}" style="--s:${70+i*12}s"><div>${row.map(cell).join("")}${row.map(cell).join("")}</div></div>`).join("")}</div>`;
}
function fpHero(compact){
  const L=Array.isArray(SAVED)?SAVED.filter(x=>x.s&&!x.s.mp):[],last=L[0]&&L[0].s,lt=last?last.teams[last.user]:null;
  if(compact)return `<section class="fp compact">${fpWall()}<div class="fp-in"><h1 class="fp-title sm"><span class="fp-cbb">CBB</span><span class="fp-dyn">DYNASTY</span></h1></div></section>`;
  return `<section class="fp" aria-label="CBB Dynasty">${fpWall()}
    <div class="fp-in">
      <div class="fp-kick"><span class="fp-dot"></span>${seasonLabel(2027)} season · Tip-off</div>
      <h1 class="fp-title"><span class="fp-cbb">CBB ${FP_BALL}</span><span class="fp-dyn">DYNASTY</span></h1>
      <p class="fp-sub">364 programs. One national title. <b>How many can you win?</b></p>
      <div class="fp-cta">${lt?`<button class="fp-go" data-act="resume" data-n="${L[0].n}"><span>▶ Continue</span><small>${esc(lt.name)} · ${seasonLabel(last.season)}</small></button>`:""}
        <button class="fp-go ${lt?"alt":""}" data-act="titleMode" data-m="team"><span>${lt?"＋ New dynasty":"▶ Start a dynasty"}</span><small>${lt?"Pick any of 364 schools":"Pick your school and go"}</small></button></div>
    </div></section>
    <div class="fp-stats">${[["364","Programs"],["31","Conferences"],["68","Team March"],["1","Champion"]].map(([n,l])=>`<div><b>${n}</b><span>${l}</span></div>`).join("")}</div>`;
}
function fpModes(){
  const d=h2hStore(),L=Array.isArray(SAVED)?SAVED.filter(x=>x.s):[],last=L.find(x=>!x.s.mp),lt=last?last.s.teams[last.s.user]:null,mpl=(L.find(x=>x.s.mp&&!x.s.mp.done)||{}).s;
  const card=(m,n,cls,t,dsc,st,ic)=>`<button class="fpm ${cls}" data-act="titleMode" data-m="${m}"><span class="fpm-n">${n}</span><span class="fpm-i">${ic}</span><span class="fpm-b"><b>${t}</b><span>${dsc}</span><em>${st}</em></span><span class="fpm-go">→</span></button>`;
  return `<div class="fp-modes"><h2 class="fp-h">Choose your mode</h2>
    ${card("team","01","m1","My Team","Build a program. Recruit, win your league, chase banners.",lt?`${esc(lt.name)} · ${seasonLabel(last.s.season)}`:"Start a dynasty",ICON_BALL)}
    ${card("h2h","02","m2","Head to Head","Challenge a friend with a code. Your team vs theirs.",`Record ${d.w}-${d.l}${d.coach?` · Coach ${esc(d.coach)}`:""}`,ICON_VS)}
    ${card("mp","03","m3","My Player","Be one player. Earn minutes, win awards, get drafted.",mpl?`${esc(mpl.mp.name)} · ${esc(mpl.teams[mpl.user].name)}`:"Start a career",ICON_MP)}</div>
    <div class="fp-feats">${["68-team March Madness","Live play-by-play","Recruiting & portal","Coach levels & abilities","Real school logos"].map(x=>`<span>${x}</span>`).join("")}</div>`;
}
function patch23(){heroHTML=fpHero;renderMenu=fpModes}
