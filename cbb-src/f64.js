// ===================== REAL ROSTERS =====================
// New dynasties start with every program's real 2026-27 roster and head coach (ESPN, December 2026).
// Ratings come from this season's real production: a team's best real players are its best players here,
// on the same scale the game always used for that program. Recruits and future classes stay made up.
const D64=/*D64*/null;
const real64On=()=>!!D64&&TITLE.real!==false;
function apply64(p,r){
  const [n,no,ht,yr,pos,ovr,at,usg,hm,eid]=r;
  p.n=n;p.pos=POS[pos];p.ht=ht||Math.round((HT[p.pos][0]+HT[p.pos][1])/2);p.yr=yr;p.ovr=ovr;
  p.st=ovr>=88?5:ovr>=80?4:ovr>=68?3:2;if(no>=0)p.no=no;
  delete p.pot;delete p.dev;delete p.usg;delete p.hm;delete p.eid;delete p.town;
  if(at){p.at={};SK.forEach((k,i)=>p.at[k]=at.charCodeAt(i)-107);
    // Archetype: whichever of this position's styles his real numbers fit best.
    let b=0,bv=-1e9;ARCH[p.pos].forEach(([,v],i)=>{let s=0;for(const k in v)s+=v[k]*p.at[k];if(s>bv){bv=s;b=i}});p.ar=b}
  else giveArch(p,null);
  if(usg)p.usg=usg/100;p.real=1;if(hm){p.hm=hm;p.town=hm}if(eid)p.eid=eid;
  if(typeof rollPot==="function")rollPot(p);
}
function realLoad64(){
  if(!real64On())return;S.real64=1;
  for(const t of S.teams){const R=D64[t.abbr];if(!R)continue;if(R[0])t.cn=R[0];
    const used=new Set();
    for(const r of R[1]){let p=t.roster.find(q=>!used.has(q)&&q.pos===POS[r[4]])||t.roster.find(q=>!used.has(q));
      if(!p){p=newPlayer(POS[r[4]],60,0,3,null,t);t.roster.push(p)}used.add(p);apply64(p,r)}
    t.depth=null;if(typeof aiPlan==="function")t.plan=aiPlan(t)}
  EID64=null;
}
function realPick64(){
  if(!D64)return "";const on=TITLE.real!==false;
  return `<div class="rr64"><span class="eyebrow">Rosters</span><div class="seg">
    <button class="${on?"on":""}" data-act="real64" data-v="1">🏀 Real 2026-27 players</button><button class="${on?"":"on"}" data-act="real64" data-v="0">🎲 Made-up players</button></div>
    <p class="sub">${on?"Every team starts with its real roster and head coach. Ratings come from how each player is actually playing this season.":"Every roster is generated fresh."}</p></div>`;
}
// Real headshots (ESPN photos), packed into one sheet per conference that ships next to the page.
const PH64=/*PH64*/null;
let EID64=null,EID64S=null;
function eidOf64(name,team){
  if(!S||!S.real64)return 0;
  if(!EID64||EID64S!==S){EID64S=S;EID64=new Map();for(const t of S.teams)for(const p of t.roster)if(p.eid){EID64.set(t.abbr+"|"+p.n,p.eid);EID64.set(p.n,EID64.has(p.n)&&EID64.get(p.n)!==p.eid?-1:p.eid)}
    for(const p of S.alumni||[])if(p&&p.eid&&!EID64.has(p.n))EID64.set(p.n,p.eid)}
  const e=(team&&EID64.get(team.abbr+"|"+name))||EID64.get(name);return e>0?e:0;
}
const photos64=()=>!!PH64&&(typeof logosOn!=="function"||logosOn());
function patch64(){
  // Rosters change (signings, transfers, new seasons): rebuild the photo lookup on every screen.
  const rr=render;render=function(){EID64=null;return rr.apply(this,arguments)};
  Object.assign(ACT,{real64(d){TITLE.real=d.v==="1"}});
  const fs=faceSVG;faceSVG=function(seed,team,size,opts){const out=fs.apply(this,arguments);
    try{if(!photos64())return out;const e=eidOf64(seed,team);if(!e)return out;
      const full=!!(opts&&opts.full),[x,y,w]=full?[0,0,100]:[14,8,72];
      const P=PH64.i[e];if(!P)return out;const [cf,ci]=P,C=PH64.c,[W,Hh]=PH64.d[cf],cx=(ci%PH64.w)*C,cy=Math.floor(ci/PH64.w)*C;
      const img=`<g class="hs64"><rect x="${x}" y="${y}" width="${w}" height="${w}" fill="#dfe7f0"/><svg x="${x}" y="${y}" width="${w}" height="${w}" viewBox="${cx} ${cy} ${C} ${C}"><image href="ph/c${cf}.webp" width="${W}" height="${Hh}" onerror="this.closest('g').remove()"/></svg></g>`;
      return out.replace(/<\/svg>$/,img+"</svg>")}catch(e){return out}};
}
