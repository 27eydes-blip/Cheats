// ===================== REAL HISTORY: START IN 2018-19 =====================
// A dynasty can start in the 2018-19 season with every program's real roster and head coach.
// Each offseason the real incoming freshmen (and other newcomers) of the next season arrive:
// the best ones are on your recruiting trail, other programs sign the players they actually signed,
// and real coaching changes happen on schedule. Ratings come from each player's real production;
// potential is the best season he actually had. After 2026-27 the classes are made up again.
// Data: s = 2018-19 rosters, c = coaches by season ("2019|2020|...|2027"), f = newcomers by season.
// row = [name, jersey, ht, yr, pos, ovr, attrs, usg, espnId, pot, stars]
const H66=/*H66*/null;
const HIST0=2019,HIST1=2027;
const hist66Pick=()=>!!H66&&(TITLE.rmode||"h")==="h";
const hist66=()=>!!(S&&S.h66&&H66);
function start66(){return hist66Pick()?HIST0:2027}
const FF66={2019:"Minneapolis",2020:"Atlanta",2021:"Indianapolis",2022:"New Orleans",2023:"Houston",2024:"Phoenix",2025:"San Antonio",2026:"Indianapolis"};
function coach66(abbr,y){const c=H66&&H66.c[abbr];if(!c)return "";return c.split("|")[y-HIST0]||""}
// A history row onto a game player.
function apply66(p,r){
  const [n,no,ht,yr,pos,ovr,at,usg,eid,pot,st]=r;
  apply64(p,[n,no,ht,yr,pos,ovr,at,usg,"",eid]);
  if(st)p.st=st;if(r[11])p.h66last=r[11];else delete p.h66last;
  if(pot){p.pot=Math.max(pot,p.ovr);p.dev="n"}
  p.h66=1;
}
function histLoad66(){
  if(!hist66Pick())return false;
  S.h66=1;S.real64=1;S.h66u={};
  for(const t of S.teams){const R=H66.s[t.abbr],c=coach66(t.abbr,HIST0);if(c)t.cn=c;if(!R)continue;
    const used=new Set();
    for(const r of R){let p=t.roster.find(q=>!used.has(q)&&q.pos===POS[r[4]])||t.roster.find(q=>!used.has(q));
      if(!p){p=newPlayer(POS[r[4]],60,0,3,null,t);t.roster.push(p)}used.add(p);apply66(p,r);S.h66u[r[8]]=1}
    // jerseys can clash with made-up teammates who stayed
    const seen=new Set();for(const p of t.roster.slice().sort((a,b)=>(b.h66||0)-(a.h66||0))){if(seen.has(p.no))p.no=freeNumber(t,p);seen.add(p.no)}
    t.depth=null;if(typeof aiPlan==="function")t.plan=aiPlan(t)}
  EID64=null;return true;
}
// Real newcomers for a season, freshmen only or everyone.
function class66(y){const D=H66&&H66.f[String(y)];return D||null}
function freshPool66(y){
  const D=class66(y);if(!D)return [];const out=[];
  for(const [ab,rows] of Object.entries(D)){const t=S.teams.find(x=>x.abbr===ab);if(!t)continue;for(const r of rows)if(r[3]===0&&!S.h66u[r[8]])out.push({r,t:t.id})}
  return out;
}
// Recruiting trail prospect from a real freshman.
function prospect66(x,id){
  const r=x.r,pos=POS[r[4]],p={pos,at:null};const tmp={pos,ovr:r[5],at:{}};
  let ar=0;if(r[6]){SK.forEach((k,i)=>tmp.at[k]=r[6].charCodeAt(i)-107);let bv=-1e9;ARCH[pos].forEach(([,v],i)=>{let s=0;for(const k in v)s+=v[k]*tmp.at[k];if(s>bv){bv=s;ar=i}})}
  else ar=Math.floor(Math.random()*ARCH[pos].length);
  const [a,b]=HT[pos];
  const c={id,pos,st:r[10]||3,ar,ht:r[2]||Math.round((a+b)/2),ovr:r[5],n:r[0],yr:0,rg:pick(Object.keys(REGS)),sc:0,calls:0,unoff:0,off:0,offered:false,promise:null,committed:null,int:{},touched:0,
    eid:r[8],real:x.t,row:r};
  if(r[9]){c.pot=Math.max(r[9],r[5]);c.dev="n"}else rollPot(c);
  return c;
}
function rtNew66(){
  const y=S.season+1,all=freshPool66(y);if(all.length<40)return false;
  const me=T(S.user),rep=S.rtRep||0,byS=s=>all.filter(x=>(x.r[10]||3)===s&&x.t!==S.user),shuf=a=>a.map(x=>[Math.random(),x]).sort((p,q)=>p[0]-q[0]).map(x=>x[1]);
  const pick66=[...all.filter(x=>x.t===S.user),...shuf(byS(5)).slice(0,8),...shuf(byS(4)).slice(0,30),...shuf(byS(3)).slice(0,42)];
  let id=1;const pool=pick66.map(x=>prospect66(x,id++));
  for(const c of pool){
    const base=prospectChance(c.pos,c.st);
    // His real school is where he wants to go; you can still change his mind.
    const home=c.real===S.user;
    c.int[S.user]=Math.round(clamp(8+base*55+rep*.6+(pipe(c.rg)?8:0)+r25()*10+(home?30:0),2,home?92:70));
    if(!home)c.int[c.real]=Math.round(30+T(c.real).pres*7+r25()*10);
    for(const t of rtSuitors(c.st))if(t!==c.real&&t!==S.user)c.int[t]=Math.round(10+T(t).pres*5+r25()*10);
  }
  pool.sort((a,b)=>b.st-a.st||b.ovr-a.ovr);pool.forEach((c,i)=>c.rank=i+1);
  S.rt={season:S.season,team:S.user,week:1,hours:rtHours(),pool,log:[],offVisits:0,filter:"all",page:0,h66:1};
  return true;
}
// A made-up freshman slot (or a pool signee) becomes a real player.
function realize66(t,p,r){
  const keepNo=p.no;apply66(p,r);
  if(t.roster.some(q=>q!==p&&q.no===p.no))p.no=keepNo!=null&&!t.roster.some(q=>q!==p&&q.no===keepNo)?keepNo:freeNumber(t,p);
  S.h66u[r[8]]=1;
}
const POSI66=p=>POS.indexOf(p);
// After the offseason starts: trail signees and real classes land on rosters.
function offFill66(){
  if(!hist66())return;const y=S.season+1,D=class66(y),snap=S.offSnap||{},R=S.rt;
  S.h66u=S.h66u||{};
  // Trail recruits who picked a school this year.
  if(R&&R.h66)for(const c of R.pool){if(c.committed==null||!c.row)continue;S.h66u[c.eid]=1;
    if(c.committed===S.user)continue;const t=T(c.committed),p=t&&t.roster.find(q=>q.n===c.n&&!q.h66);if(p)realize66(t,p,c.row)}
  if(!D)return;
  for(const t of S.teams){if(t.id===S.user)continue;
    const rows=(D[t.abbr]||[]).filter(r=>!S.h66u[r[8]]).sort((a,b)=>b[5]-a[5]);if(!rows.length)continue;
    const slots=t.roster.filter(p=>(p.yr||0)===0&&snap[p.id]==null&&!p.h66);
    for(const r of rows){if(!slots.length)break;const want=r[4];
      let k=slots.findIndex(p=>POSI66(p.pos)===want);if(k<0)k=slots.findIndex(p=>Math.abs(POSI66(p.pos)-want)===1);if(k<0)k=0;
      const p=slots.splice(k,1)[0];realize66(t,p,r)}
    t.depth=null;
  }
  // The rest of the real class (players who didn't fit where they really went) fill your board.
  const O=S.off;if(O&&O.board){const left=freshPool66(y).filter(x=>x.t!==S.user);
    for(const b of O.board)for(const c of b.cands){if(c.kind||c.real66)continue;
      let k=left.findIndex(x=>POS[x.r[4]]===c.pos&&(x.r[10]||3)===c.st);if(k<0)k=left.findIndex(x=>POS[x.r[4]]===c.pos);if(k<0)continue;
      const r=left.splice(k,1)[0].r;c.n=r[0];c.ovr=r[5];c.ht=r[2]||c.ht;c.st=r[10]||c.st;c.real66=r;c.chance=prospectChance(c.pos,c.st);c.cost=REC_COST[c.st]}}
  buildPL();
}
// Your signings: trail recruits and board picks keep their real ratings and photos.
function signFill66(prevPool){
  if(!hist66())return;const me=T(S.user),rows=new Map();
  for(const c of prevPool||[])if(c.committed===S.user&&c.row)rows.set(c.n,c.row);
  const O=S.off0_66;if(O&&O.board)for(const b of O.board)if(b.signed&&b.signed.real66)rows.set(b.signed.n,b.signed.real66);
  for(const p of me.roster)if((p.yr||0)===0&&!p.h66&&rows.has(p.n)){const r=rows.get(p.n),keep={pot:p.pot,dev:p.dev,scout:p.scout,promise:p.promise};
    realize66(me,p,r);if(keep.scout!=null)p.scout=keep.scout;if(keep.promise)p.promise=keep.promise}
  buildPL();
}
// Real coaching changes, in place of the made-up carousel, while there's data.
function coaches66(){
  const y=S.season+1,W=typeof w59==="function"?w59():null;if(y>HIST1)return;
  const fired=[],hired=[];
  const byName={};if(W)for(const t of S.teams){const c=W.c[t.id];if(c)byName[c.n]=t}
  for(const t of S.teams){if(t.id===S.user)continue;const n=coach66(t.abbr,y);if(!n)continue;
    const cur=W&&W.c[t.id]?W.c[t.id].n:t.cn;if(n===cur)continue;
    const old=W&&W.c[t.id],from=byName[n];
    if(W){const q=from&&W.c[from.id]?W.c[from.id].q:clamp(Math.round(2+Math.random()*2.4+(t.pres>=4?.6:0)),1,5);setCoach59(t,{n,q,since:y,w:0,l:0,nc:0,heat:0,prev:from?from.id:undefined})}
    else t.cn=n;
    if(old)fired.push({t:t.id,n:old.n,rec:`${old.w}-${old.l}`,yrs:Math.max(1,y-old.since),why:"left"});
    hired.push({t:t.id,n,from:from?`moves over from ${from.name}`:"new head coach",up:!!from});
    if(t.pres>=3.5)news(`🎠 ${t.name} hand the program to ${n}${from?` (from ${from.name})`:""}.`);
  }
  if(W){const L=W.log.at(-1);if(L&&L.season===S.season){L.fired=fired;L.hired=hired}else W.log.push({season:S.season,fired,hired})}
}
function realPick66(){
  if(!D64&&!H66)return "";const m=TITLE.rmode||(H66?"h":"1");
  const b=(v,t)=>`<button class="${m===v?"on":""}" data-act="rmode66" data-v="${v}">${t}</button>`;
  const txt={h:"Start in 2018-19 with every real roster and coach. Each year the real freshman classes arrive: chase them on the trail, and everyone else signs the players they really signed. After 2026-27 the classes are made up.",
    "1":"Every team starts with its real 2026-27 roster and head coach. Ratings come from how each player is actually playing this season.","0":"Every roster is generated fresh."}[m];
  return `<div class="rr64"><span class="eyebrow">Rosters</span><div class="seg seg3">${H66?b("h","📼 Real history · 2018-19"):""}${D64?b("1","🏀 Real 2026-27"):""}${b("0","🎲 Made-up")}</div><p class="sub">${txt}</p></div>`;
}
function patch66(){
  if(!H66)return;
  Object.assign(ACT,{rmode66(d){TITLE.rmode=d.v;TITLE.real=d.v!=="0"}});
  if(TITLE.rmode==null){TITLE.rmode="h";TITLE.real=true}
  realPick64=realPick66;
  const ep=elPick65;elPick65=function(){return hist66Pick()?"":ep()};
  const es=el5Start65;el5Start65=function(){if(S.h66)return;return es()};
  // Recruits on your trail and board show their real photos too.
  const eo=eidOf64;eidOf64=function(name,team){const e=eo.apply(this,arguments);if(e||!hist66())return e;
    const R=S.rt;if(R&&R.h66){const c=R.pool.find(x=>x.n===name);if(c&&c.eid)return c.eid}
    const O=S.off;if(O&&O.board)for(const b of O.board){const c=b.cands.find(x=>x.n===name&&x.real66);if(c)return c.real66[8];if(b.signed&&b.signed.n===name&&b.signed.real66)return b.signed.real66[8]}
    return 0};
  const rl=realLoad64;realLoad64=function(){if(histLoad66())return;return rl()};
  const rn=rtNew;rtNew=function(){if(hist66()&&rtNew66())return;return rn()};
  const bo=beginOffseason;beginOffseason=function(){
    // Real players at other programs leave when their real college careers ended (NBA draft, pro overseas, done).
    if(hist66())for(const t of S.teams)if(t.id!==S.user)for(const p of t.roster)if(p.h66last&&p.h66last<=S.season&&!p.mp)p.yr=Math.max(p.yr||0,LASTYR());
    const r=bo.apply(this,arguments);
    try{if(hist66()){coaches66();offFill66()}}catch(e){console.error(e)}
    return r};
  // the made-up carousel stays quiet while real coaching changes are known
  if(typeof carousel59==="function"){const c59=carousel59;carousel59=function(){
    if(!(hist66()&&S.season+1<=HIST1))return c59.apply(this,arguments);
    const n0=news,g0=typeof gtoast==="function"?gtoast:null;news=function(){};if(g0)gtoast=function(){};
    try{return c59.apply(this,arguments)}finally{news=n0;if(g0)gtoast=g0}}}
  const fs=finishSigning;finishSigning=function(){
    const h=hist66()&&S.phase==="offseason",prev=h&&S.rt&&S.rt.team===S.user?S.rt.pool:null;if(h)S.off0_66=S.off;
    const r=fs.apply(this,arguments);
    if(h&&S.phase!=="offseason")try{signFill66(prev)}catch(e){console.error(e)}
    delete S.off0_66;return r};
}
