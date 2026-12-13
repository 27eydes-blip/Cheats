// ===================== GAME FEEL =====================
// Makes playing feel snappier and more alive:
// - saves happen in idle time instead of freezing the screen right when you tap again
// - after "Continue" you land back at the top of Home, on your next game
// - the final-score sheet counts the score up, stamps WIN/LOSS, throws confetti on wins, and keeps Continue in reach
// - Home's record / AP / NET chips flash after each game and show how far you moved (▲3, ▼5, NEW, OUT) plus your streak
// - pages fade in when you switch tabs; Android phones get a little buzz on results

const RM52=()=>{try{return matchMedia("(prefers-reduced-motion: reduce)").matches}catch(e){return false}};
const buzz52=p=>{try{if(navigator.vibrate)navigator.vibrate(p)}catch(e){}};
let HUB52=null,TAB52=null,FS52=null,PEND52=false;

function countUp52(el,to,ms){
  if(RM52()||!el){if(el)el.textContent=to;return}
  const t0=performance.now();el.textContent="0";
  const f=t=>{const k=Math.min(1,(t-t0)/ms),e=1-Math.pow(1-k,3);el.textContent=Math.round(to*e);if(k<1)requestAnimationFrame(f);else el.textContent=to};requestAnimationFrame(f);
}
function confetti52(host,cols,n){
  if(RM52()||!host)return;const box=document.createElement("div");box.className="cf52";let h="";
  for(let i=0;i<n;i++){const l=Math.random()*100,d=Math.random()*.5,dur=1.4+Math.random()*1.2,c=cols[i%cols.length],r=Math.random()*360,w=5+Math.random()*6;
    h+=`<i style="left:${l.toFixed(1)}%;background:${c};width:${w.toFixed(1)}px;height:${(w*1.6).toFixed(1)}px;animation-delay:${d.toFixed(2)}s;animation-duration:${dur.toFixed(2)}s;--r:${r.toFixed(0)}deg;--x:${(Math.random()*80-40).toFixed(0)}px"></i>`}
  box.innerHTML=h;host.appendChild(box);setTimeout(()=>box.remove(),3200);
}
function fsFx52(){
  const fs=document.querySelector(".fs39");if(!fs||!S||!S.fs39){FS52=null;return}
  if(FS52===S.fs39.k)return;FS52=S.fs39.k;
  const L=S.lastGame;if(!L)return;const u=S.user,o=L.home===u?L.away:L.home,won=L.score[u]>L.score[o];
  fs.querySelectorAll(".fs39-t strong.num").forEach(el=>{const v=+el.textContent;if(v>=0)countUp52(el,v,750)});
  const wl=fs.querySelector(".fs39-wl");if(wl)wl.classList.add("stamp52");
  fs.querySelectorAll(".fs39-t.win").forEach(el=>el.classList.add("pop52"));
  const inn=fs.querySelector(".fs39-in");if(inn)inn.classList.add(won?"w52":"l52");
  if(won){const me=T(u),big=rankOf(o)<=25||L.ot||(S.ncaa&&L.type==="ncaa");confetti52(inn,[me.c1,me.c2||"#fff","#ffd34d","#fff"],big?70:34);buzz52(big?[30,40,30,40,60]:[25,30,25])}
  else buzz52(60);
}
function hubFx52(){
  if(!S||typeof app==="undefined"||!app.querySelector||isMP()||S.fs39||S.pv)return;const chips=app.querySelectorAll(".chips .chip");if(!chips.length)return;
  const u=S.user,cur={g:myResults().length,rank:rankOf(u),net:netOf(u),team:u,season:S.season};
  if(!HUB52||HUB52.team!==u||HUB52.season!==S.season||cur.g<HUB52.g){HUB52={...cur,d:null,flash:false};}
  else if(cur.g>HUB52.g){const pr=HUB52.rank,cr=cur.rank;
    HUB52.d={ap:pr>25&&cr<=25?"NEW":pr<=25&&cr>25?"OUT":pr<=25&&cr<=25&&pr!==cr?pr-cr:0,net:HUB52.net-cur.net};
    HUB52.flash=true;Object.assign(HUB52,{g:cur.g,rank:cur.rank,net:cur.net})}
  const find=l=>[...chips].find(c=>{const s=c.querySelector("span");return s&&s.textContent.trim().toLowerCase()===l});
  const rec=find("record"),ap=find("ap rank"),net=find("net"),st=streakNow();
  if(rec&&Math.abs(st)>=3&&!rec.querySelector(".stk52")){const b=rec.querySelector("b");if(b)b.insertAdjacentHTML("beforeend",`<i class="stk52 ${st>0?"w":"l"}">${st>0?"🔥 W":"🥶 L"}${Math.abs(st)}</i>`)}
  const D=HUB52.d,tag=(el,v,inv)=>{if(!el||!v||el.querySelector(".dl52"))return;const b=el.querySelector("b");if(!b)return;
    const up=typeof v==="string"?v==="NEW":v>0;b.insertAdjacentHTML("beforeend",`<i class="dl52 ${up?"up":"dn"}">${typeof v==="string"?v:(up?"▲":"▼")+Math.abs(v)}</i>`)};
  if(D){tag(ap,D.ap);if(cur.g>=5&&Math.abs(D.net)>=1)tag(net,D.net)}
  if(HUB52.flash){HUB52.flash=false;if(RM52())return;const L=myResults().at(-1),w=L?wonR(L):true;
    if(rec){rec.classList.remove("fl52w","fl52l");void rec.offsetWidth;rec.classList.add(w?"fl52w":"fl52l")}
    for(const el of [ap,net])if(el&&el.querySelector(".dl52")){el.classList.add("fl52n")}}
}
function patch52(){
  // Idle-time saving: wait for a pause, then save when the browser is idle.
  save=function(){if(saveT||PEND52)return;saveT=setTimeout(()=>{saveT=null;if(!S)return;PEND52=true;const go=()=>{PEND52=false;if(S)saveNow()};
    if(typeof requestIdleCallback==="function")requestIdleCallback(go,{timeout:2500});else setTimeout(go,0)},900)};
  const sf=saveFlush;saveFlush=function(){if(PEND52){PEND52=false;if(S)saveNow()}sf()};
  const fc=ACT.fsClose;ACT.fsClose=function(d){const x=fc(d);try{if(typeof scrollTo==="function")scrollTo(0,0)}catch(e){}return x};
  const rd=render;render=function(){const x=rd.apply(this,arguments);try{
      if(typeof app!=="undefined"&&app.querySelector){
        if(S&&S.tab!==TAB52){const tb=app.querySelector(".tabbody");if(tb&&TAB52!==null&&!RM52())tb.classList.add("in52");TAB52=S?S.tab:null}
        if(S&&S.phase!=="offseason")hubFx52();fsFx52();
      }}catch(e){}return x};
}
