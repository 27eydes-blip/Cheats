// ===================== COACHING CAROUSEL 2.0 =====================
// More schools call after the season (up to six after a big year, a couple of "fresh start" jobs even after a rough one),
// each offer is sorted into a kind (Dream job, Step up, Lateral move, Rebuild, Second chance), and the screen is rebuilt:
// a job-status card, compact offer cards you tap open, a clean "stay home" option and a carousel feed with logos.

const KIND49={dream:["Dream job","gold",0],up:["Step up","good",1],lat:["Lateral move","blue",2],reb:["Rebuild","amber",3],sec:["Second chance","amber",4]};
function kind49(id){
  const t=T(id),me=T(S.user),C=S.off&&S.off.car,d=t.pres-me.pres;
  if(C&&C.fired)return "sec";
  if(d>=1.2||(t.pres>=4.4&&d>.3))return "dream";
  if(d>.25)return "up";
  if(record(id).w<record(id).l)return "reb";
  return "lat";
}
function h49(s){let h=7;for(const c of String(s))h=(h*31+c.charCodeAt(0))>>>0;return h}
const PITCH49={
  dream:[t=>`This is ${t.name}. Banners, sellouts, the whole country watching. We think you're ready.`,t=>`We don't call many people. We're calling you.`,t=>`You've built something. Now come build it on the biggest stage there is.`],
  up:[t=>`We want to hang banners again, and we think you're the one to do it.`,t=>`Our fans fill ${t.arena} every night. Give them a winner.`,t=>`You'll have everything you need to recruit at a higher level.`],
  lat:[t=>`Same level, better setup. We'll put real money into the program.`,t=>`We think you can win more here than where you are now.`,t=>`A new building and a new fan base, and a fresh contract to go with it.`],
  reb:[t=>`We went ${recStr(t.id)}. It's going to take work, and we'll give you time.`,t=>`Fix this place and they'll name the court after you.`,t=>`Nobody expects much here right now. That's the opportunity.`],
  sec:[t=>`Everybody has a bad stretch. We believe in what you can do.`,t=>`Come rebuild your name with us.`,t=>`We'll give you a clean slate and a fair shot.`]};

function patch49(){patch49b();
  const rc=runCarousel;
  runCarousel=function(){
    const R=rc();try{
      if(!G25()||typeof isMP==="function"&&isMP())return R;
      const u=S.user,me=T(u),r=record(u),tw=ncaaWins(u),perf=(r.w-R.exp)+tw*2,champ=S.ncaa&&S.ncaa.champ===u;
      let n=R.fired?7+(rnd()<.5?1:0):Math.round(6+perf/2.5+(R.after>=60?2:0)+(R.after>=85?1:0));
      n=clamp(n+(champ?2:0),R.fired?7:4,10);
      if(!R.fired&&R.after<20)n=Math.min(n,5);
      const have=new Set(R.offers),open=new Set(R.moves.filter(m=>/fire their coach/.test(m.txt)).map(m=>m.tid));
      const hi=me.pres+(champ?2.6:tw>=3?2.2:perf>=4?1.8:1.4),lo=me.pres-(R.fired?2:perf<0?1.2:.8);
      const fit=t=>t.id!==u&&!have.has(t.id)&&t.pres<=hi&&t.pres>=lo&&(R.fired?t.pres<=me.pres+.2:true);
      // Openings first (schools that just fired someone), then a few poaches if you're hot.
      const pool=shuffle(S.teams.filter(t=>fit(t)&&open.has(t.id)).map(t=>t.id));
      if(!R.fired&&R.after>=55)pool.push(...shuffle(S.teams.filter(t=>fit(t)&&!open.has(t.id)&&t.pres>me.pres+.3).map(t=>t.id)).slice(0,10));
      if(!R.fired&&R.after>=55)pool.push(...shuffle(S.teams.filter(t=>fit(t)&&!open.has(t.id)&&Math.abs(t.pres-me.pres)<=.7).map(t=>t.id)).slice(0,10));
      if(R.fired)pool.push(...shuffle(S.teams.filter(t=>fit(t)&&!open.has(t.id)).map(t=>t.id)).slice(0,10));
      if(!R.fired&&R.after<55){const c=shuffle(S.teams.filter(t=>fit(t)&&!open.has(t.id)&&t.pres<=me.pres+.3).map(t=>t.id)).sort((a,b)=>(record(a).w-record(a).l)-(record(b).w-record(b).l));pool.push(...c.slice(0,8))}
      // Mix the kinds so the list isn't five copies of the same job.
      const byK={};for(const id of pool){const k=(R.fired?"sec":(()=>{const d=T(id).pres-me.pres;return d>=1.2?"dream":d>.25?"up":record(id).w<record(id).l?"reb":"lat"})());(byK[k]=byK[k]||[]).push(id)}
      const order=["dream","up","lat","reb","sec"];let guard=0;
      while(R.offers.length<n&&guard++<60){let added=false;for(const k of order){if(R.offers.length>=n)break;const id=(byK[k]||[]).shift();if(id!=null&&!have.has(id)){R.offers.push(id);have.add(id);added=true;
        if(!open.has(id))R.moves.push({tid:id,big:true,txt:`${T(id).name} part ways with their coach and call your agent.`})}}if(!added)break}
      R.called=R.offers.length;
    }catch(e){}
    return R;
  };
  const oi=offerInfo;
  offerInfo=function(id){
    const f=oi(id);try{const t=T(id),k=kind49(id),L=PITCH49[k];f.kind=k;f.pitch=L[h49(t.name+S.season)%L.length](t);
      if(k==="reb"&&!f.go.some(x=>/time/.test(x)))f.go.push("Patient AD: low expectations at first");
      if(k==="dream")f.go.unshift("A destination job");
      if(record(id).w>=22&&f.go.length<3)f.go.push(`Coming off a ${recStr(id)} season`);
      f.go=f.go.slice(0,3);
      f.ad=`${pick49(["Athletic director","AD","Search committee"],id)}, ${t.name}`;
    }catch(e){}
    return f;
  };
  const pick49=(a,id)=>a[h49(id+":"+S.season)%a.length];

  jobsStep=function(O){
    const me=T(S.user),C=O.car,open=C.taken===undefined;
    const mv=C.moves.filter(m=>m.big||m.tid===S.user).slice(0,12);
    const cls=C.after>=70?"good":C.after>=45?"amber":"bad",diff=Math.round(C.after-C.before);
    const status=`<div class="panel jb49-stat ${C.fired&&open?"warn":""}">
      <div class="jb49-sh"><div><span class="jb49-eye">${C.fired&&open?"You've been fired":"Your job"}</span><b>${esc(me.name)}</b><span class="sub">${C.w} wins · expected about ${C.exp}</span></div>
      <div class="jb49-phone"><span>📞</span><b>${C.offers.length}</b><small>school${C.offers.length===1?"":"s"} called</small></div></div>
      <div class="jb49-meter"><div class="jb49-fill ${cls}" style="width:${Math.round(C.after)}%"></div><i style="left:${Math.round(C.before)}%"></i></div>
      <div class="jb49-ml"><span>Job security <b>${Math.round(C.after)}</b> <span class="tag ${cls==="amber"?"":cls}">${secLabel(C.after)}</span></span><span class="${diff>=0?"jb49-u":"jb49-d"}">${diff>=0?"▲":"▼"} ${Math.abs(diff)} this year</span></div>
      ${C.stay?`<p class="jb49-note"><span class="tag good">Extension</span> You turned down the offers. +10 job security and +3 recruiting points.</p>`:""}
      ${C.fired&&open?`<p class="jb49-note">Pick your next job to keep coaching.</p>`:""}</div>`;
    let main="";
    if(!open){const t=T(C.taken);main=`<div class="selfate" style="--c1:${t.c1}"><span class="eyebrow" style="color:#ffd34d">It's official</span>${logo(t)}<b>Welcome to ${esc(t.name)}</b><span>Their roster and recruiting class are already set. Your game plan comes with you.</span></div>`}
    else if(!C.stay&&C.offers.length){
      const list=C.offers.slice().sort((a,b)=>KIND49[kind49(a)][2]-KIND49[kind49(b)][2]||T(b).pres-T(a).pres);
      const ex=O.jx49!=null&&list.includes(O.jx49)?O.jx49:list[0];
      main=`<div class="panel jb49-wrap"><div class="jb49-head"><h3>${C.fired?"Schools willing to give you another shot":"Your offers"}</h3><span class="sub">Tap a school to see the details</span></div>
      <div class="jb49-list">${(()=>{let pj=0;return list.map(id=>{const t=T(id),f=offerInfo(id),K=KIND49[f.kind||kind49(id)],on=id===ex,conf=O.jobConfirm===id,dv=ovr(t)-ovr(me);
        return `${f.kind==="proj"&&!pj++?`<div class="jb49-div"><b>🔨 Rebuild projects</b><span>Struggling programs that want a big-name coach. Less talent, more patience.</span></div>`:""}<div class="jb49 ${on?"on":""}" style="--c1:${t.c1};--c2:${t.c2}">
          <button class="jb49-top" data-act="jx49" data-id="${id}">${logo(t)}<span class="jb49-n"><b>${esc(t.name)}</b><small>${esc(CONFS[t.conf])} · ${recStr(id)}</small></span><span class="jb49-k ${K[1]}">${K[0]}</span><span class="jb49-chev">${on?"▴":"▾"}</span></button>
          ${on?`<div class="jb49-body">
            <div class="jb49-tiles"><div><b class="stars">${starStr(presStars(t))}</b><span>Program</span></div><div><b>${ovr(t)}${dv?`<small class="${dv>0?"jb49-u":"jb49-d"}">${dv>0?"+":""}${dv}</small>`:""}</b><span>Roster OVR</span></div><div><b>$${f.sal}M</b><span>Per year</span></div><div><b>${f.yrs} yrs</b><span>Contract</span></div></div>
            <blockquote class="jb49-q">“${esc(f.pitch)}”<cite>${esc(f.ad||"")}</cite></blockquote>
            <div class="jb49-pc"><ul class="pro">${(f.go.length?f.go:["A fresh start"]).map(x=>`<li>${esc(x)}</li>`).join("")}</ul><ul class="con">${f.stay.map(x=>`<li>${esc(x)}</li>`).join("")}</ul></div>
            <button class="btn ${conf?"":"ghost"} jb49-take" data-act="takeJob" data-id="${id}">${conf?`Tap again to sign with ${esc(t.abbr)}`:`Take the ${esc(t.abbr)} job`}</button></div>`:`<div class="jb49-mini"><span class="stars">${starStr(presStars(t))}</span><span>${ovr(t)} OVR</span><span>$${f.sal}M · ${f.yrs} yrs</span></div>`}
        </div>`}).join("")})()}</div></div>
      ${C.fired?"":`<div class="panel jb49-stay"><div><b>Or stay at ${esc(me.name)}</b><span class="sub">Turn them all down: +10 job security, +3 recruiting points and an extension.</span></div><button class="btn" data-act="stayPut">Stay home</button></div>`}`;
    } else if(!C.stay)main=`<div class="panel jb49-quiet"><span>📵</span><div><b>Quiet phone</b><p class="sub">No schools came calling this year. Win more than people expect and bigger programs will notice.</p></div></div>`;
    const feed=mv.length?`<div class="panel"><h3>Around the carousel</h3><div class="jb49-feed">${mv.map(m=>{const t=T(m.tid),k=/fire|part ways/.test(m.txt)?["Opening","bad"]:/hire/.test(m.txt)?["Hired","good"]:["News",""];return `<div>${logo(t)}<span>${esc(m.txt)}</span><span class="tag ${k[1]}">${k[0]}</span></div>`}).join("")}</div></div>`:"";
    return `${status}${main}${realignHTML(O)}${feed}`;
  };
  Object.assign(ACT,{jx49(d){const id=+d.id;S.off.jx49=S.off.jx49===id?-1:id;S.off.jobConfirm=null}});
}
// With up to 10 schools calling, cap the contract-leverage effect at 5 so raises stay sane.
function patch49b(){const cs=contractSeason;contractSeason=function(){const C=S.off&&S.off.car;if(!C||!C.offers||C.offers.length<=5)return cs();const all=C.offers;C.offers=all.slice(0,5);try{return cs()}finally{C.offers=all}}}
