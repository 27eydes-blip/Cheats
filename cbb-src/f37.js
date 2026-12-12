// ===================== RECLASSIFICATION, PREP SCHOOL, NATIONAL TEAM SUMMERS, FLU =====================
// Only in your own dynasty. Math.random only.
const r37=()=>Math.random(),rp37=a=>a[Math.floor(Math.random()*a.length)];

// ---------- Reclassification: juniors who jump into this year's class ----------
function reclassAdd(){
  const R=S.rt;if(!R||R.late||R.team!==S.user)return;const u=S.user,st=r37()<.35?5:4,pos=rp37(POS),[a,b]=HT[pos],rep=S.rtRep||0;
  const c={id:Math.max(0,...R.pool.map(x=>x.id))+1,pos,st,ar:Math.floor(r37()*ARCH[pos].length),ht:a+Math.floor(r37()*(b-a+1)),ovr:STAR_BASE[st]-2+Math.floor(r37()*5),n:rp37(FIRST)+" "+rp37(LAST),yr:0,
    rg:rp37(Object.keys(REGS)),sc:0,calls:0,unoff:0,off:0,offered:false,promise:null,committed:null,int:{},touched:0,reclass:true};
  rollPot(c);c.pot=Math.min(99,c.pot+3);
  c.int[u]=Math.round(clamp(6+prospectChance(pos,st)*50+rep*.6+(pipe(c.rg)?8:0)+r37()*10,2,60));
  for(const t of rtSuitors(st))c.int[t]=Math.round(20+T(t).pres*6+r37()*12);
  R.pool.push(c);R.pool.sort((x,y)=>y.st-x.st||y.ovr-x.ovr);R.pool.forEach((x,i)=>x.rank=i+1);
  rtLog(`${"★".repeat(st)} ${pos} ${c.n} reclassified into the class of ${S.season}. He's a year younger than everyone else, with a higher ceiling. No. ${c.rank} on the board.`);
}

// ---------- Prep school: commits who don't qualify academically ----------
function acadMark(){const R=S.rt;if(!R||R.aca37)return;R.aca37=true;for(const c of R.pool)if(!c.reclass&&r37()<.12)c.aca=true}
function prepOffseason(){
  const O=S.off,R=S.rt,u=S.user;if(!O||!O.board)return;S.prep=(S.prep||[]).filter(x=>x.team===u);
  // Last year's prep-school kids arrive now.
  for(const x of S.prep.filter(x=>x.join===S.season+1&&!x.done)){x.done=true;const c=x.c;
    if(r37()>.85){const t=rp37(S.teams.filter(t=>t.id!==u&&t.pres>=3));news(`📚 ${c.n} finished prep school and flipped to ${T(t.id).name}.`);continue}
    const slot=O.board.find(b=>!b.signed&&b.pos===c.pos)||O.board.find(b=>!b.signed);
    if(!slot){news(`📚 ${c.n} finished prep school, but you had no scholarship left. He signed elsewhere.`);continue}
    const ovr=Math.min(99,c.ovr+2+Math.floor(r37()*3));slot.pos=c.pos;slot.signed={pos:c.pos,st:c.st,ar:c.ar,ht:c.ht,ovr,n:c.n,chance:1,cost:0,status:"signed",rg:c.rg,prep:true};
    news(`📚 ${c.n} qualified after a year of prep school and joins your class (${ovr} OVR, up from ${c.ovr}).`);
  }
  // This year's commits with academic questions find out if they qualify.
  if(R&&R.team===u)for(const slot of O.board){const s=slot.signed;if(!s||!s.trail)continue;const c=R.pool.find(x=>x.id===s.trail);if(!c||!c.aca||r37()>.45)continue;
    slot.signed=null;S.prep.push({team:u,join:S.season+2,c:{n:c.n,pos:c.pos,st:c.st,ar:c.ar,ht:c.ht,ovr:c.ovr,rg:c.rg}});
    news(`📚 ${c.n} didn't qualify academically. He'll spend a year at prep school and plans to join you for ${seasonLabel(S.season+2)}. His scholarship is open this year.`)}
}
function prepHTML(){
  const L=(S.prep||[]).filter(x=>x.team===S.user&&!x.done);if(!L.length)return "";
  return `<div class="panel" data-c="blue"><h3>📚 Prep school</h3><p class="sub">Commits who didn't qualify academically spend a year at prep school, then join you if they still want to. Most do.</p>${L.map(x=>`<p>${"★".repeat(x.c.st)} <b>${esc(x.c.n)}</b> · ${x.c.pos} · ${x.c.ovr} OVR · arrives ${seasonLabel(x.join)}</p>`).join("")}</div>`;
}

// ---------- National team summers ----------
function ntSummer(){
  const u=S.user,me=T(u),all=[];for(const t of S.teams)for(const p of t.roster)if((p.yr||0)<=1&&!p.kind&&!p.rsNow)all.push([p,t]);
  all.sort((a,b)=>b[0].ovr-a[0].ovr);const usa=all.slice(0,12),medal=r37()<.72?"gold":r37()<.7?"silver":"bronze",ic={gold:"🥇",silver:"🥈",bronze:"🥉"}[medal];
  const mine=usa.filter(([p,t])=>t.id===u).map(([p])=>[p,"USA at the U19 World Cup",medal]);
  for(const p of me.roster)if(p.kind&&p.kind!=="juco"&&p.ovr>=66&&r37()<.7)mine.push([p,`${p.from}'s national team`,null]);
  wire("USA Basketball",`USA ${medal==="gold"?"won gold":"took "+medal} at the U19 World Cup. ${usa.slice(0,2).map(([p,t])=>`${p.n} (${t.abbr})`).join(" and ")} led the way.`);
  for(const [p,tm,m] of mine){const x=r37();let fx="";
    if(x<.18&&!p.inj){p.inj=2+Math.floor(r37()*2);fx=`came back banged up and will miss the first ${p.inj} games`}
    else{const g=x<.45?2:1;const cap=(p.pot||99)+1;const nw=Math.min(cap,p.ovr+g);fx=nw>p.ovr?`came back sharper (+${nw-p.ovr} OVR)`:"came back with valuable experience";p.ovr=nw}
    p.nt36={season:S.season,team:tm,medal:m};news(`🌎 ${p.n} played for ${tm}${m?` (${ic} ${medal})`:""} this summer and ${fx}.`);
  }
}

// ---------- Flu ----------
function fluDay(){
  if(S.phase!=="regular"||S.day<NC_DAYS-2)return;const u=S.user;for(const t of S.teams)for(const p of t.roster)if(p.flu37&&!p.inj)p.flu37=0;S.flu37=S.flu37&&S.flu37.season===S.season?S.flu37:{season:S.season,last:-99,n:0};const F=S.flu37;
  if(S.day-F.last>=8&&F.n<2&&r37()<.04){const pool=T(u).roster.filter(p=>!p.inj&&!p.rsNow&&!p.acad);if(pool.length>=8){
    const k=2+Math.floor(r37()*2),out=pool.sort(()=>r37()-.5).slice(0,k);out.forEach((p,i)=>{p.inj=i===0&&r37()<.3?2:1;p.flu37=S.season});F.last=S.day;F.n++;
    const ug=userGame(),o=ug?T(ug.h===u?ug.a:ug.h).name:"the next opponent";
    news(`🤒 A flu bug is going through the locker room. ${out.map(p=>p.n).join(", ")} will miss the game vs ${o}.`)}}
  for(const t of S.teams){if(t.id===u||r37()>.012)continue;const pool=t.roster.filter(p=>!p.inj&&!p.rsNow).sort((a,b)=>b.ovr-a.ovr).slice(0,8);if(pool.length<5)continue;
    const p=rp37(pool);p.inj=1;p.flu37=S.season;if(rankOf(t.id)<=15&&p===pool[0])wire("Illness",`${T(t.id).name} will be without ${p.n} (illness).`)}
}

function patch37(){
  const rw=rtWeek;rtWeek=function(){rw();try{const R=S.rt;if(G25()&&R&&!R.late&&R.team===S.user){acadMark();if((R.week===5||R.week===9)&&r37()<.75)reclassAdd()}}catch(e){}};
  const rn=rtNew;rtNew=function(){rn();try{if(G25())acadMark()}catch(e){}};
  const bo=beginOffseason;beginOffseason=function(){bo();try{if(G25())prepOffseason()}catch(e){}};
  const fs=finishSigning;finishSigning=function(){const was=S.phase;fs();try{if(G25()&&was==="offseason"&&S.phase!=="offseason")ntSummer()}catch(e){}};
  const pr=playRound;playRound=function(r){const x=pr(r);try{if(G25())fluDay()}catch(e){}return x};
  const rh=rtHTML;rtHTML=function(){let h=rh();try{const R=G25()&&S.rt;if(R&&R.pool)for(const c of R.pool){if(!c.reclass&&!c.aca)continue;const k=`${"★".repeat(c.st)} ${esc(c.n)}</b>`,i=h.indexOf(k);if(i<0)continue;
    h=h.slice(0,i+k.length)+(c.reclass?' <span class="tag amber">Reclassified</span>':"")+(c.aca?' <span class="tag bad">Academic risk</span>':"")+h.slice(i+k.length)}h+=prepHTML()}catch(e){}return h};
  const al=availList;availList=function(tid){const L=al(tid);for(const x of L){const p=x[0];if(p.inj&&p.flu37===S.season)x[2]=`Illness · ${p.inj}g`;if(p.inj&&p.sus36===S.season)x[2]="Suspended · 1g"}return L};
  const nw=news;news=function(txt){if(typeof txt==="string"&&/ is back from injury\.$/.test(txt)&&S&&S.user!=null){const p=T(S.user).roster.find(q=>q.flu37===S.season&&txt.includes(q.n));if(p){p.flu37=0;txt=txt.replace("is back from injury.","is over the flu.")}}return nw(txt)};
  const rp=renderPlayer;renderPlayer=function(){rp();try{const f=findPlayer(S.pv),N=f&&f.p.nt36,el=app.querySelector&&app.querySelector(".phead");
    if(N&&el&&el.insertAdjacentHTML)el.insertAdjacentHTML("afterend",`<div class="panel"><p>🌎 Summer ${N.season-1}: ${esc(N.team)}${N.medal?` · ${{gold:"🥇",silver:"🥈",bronze:"🥉"}[N.medal]} ${N.medal}`:""}</p></div>`)}catch(e){}};
}
