eval(require('fs').readFileSync(__dirname+'/head.js','utf8'));
eval(js+`
const R=()=>{render();const h=els.app.innerHTML;if(/undefined|NaN|\\[object/.test(h.replace(/data-[a-z]+="[^"]*"/g,""))){const m=h.match(/.{80}(undefined|NaN|\\[object).{80}/);throw new Error("bad render "+(S&&S.tab)+"/"+(S&&S.phase)+": "+(m?m[0]:""))}};
R();ACT.pick({id:String(TEAMS0.findIndex(r=>r[1]===(process.env.TEAM||"DUKE")))});ACT.magDone();ACT.lockSched();S.htSim=false;R();
const ALLT=TABS.map(x=>x[0]);function sweep(){for(const t of ALLT){S.tab=t;R()}S.tab="home";R()}
let hud=0,huddles=0,clutchSeen=0,reviews=0,flips=0;
for(let y=0;y<Number(process.env.YRS||4);y++){
  while(S.phase==="regular"){
    if(S.day%7===3){S.tab="home";R();if(/ghud/.test(els.app.innerHTML))hud++}
    if(S.day%11===5){ACT.watch();const W=WATCH;if(W.pp){ACT.ppSkip()}let n=0;
      while(!W.g.over&&n++<3000){if(W.ht&&!W.ht.done)ACT.wHT();
        if(W.g.half===2&&W.g.clock<600&&W.tol>2&&!W.huddle){ACT.wTimeout();R();if(!/Timeout huddle/.test(els.app.innerHTML))throw new Error("no huddle");ACT.huddleCall({k:["iso","lock","spread","mismatch"][huddles%4]});huddles++}
        if(clutchOn(W))clutchSeen++;wStep(1);if(W.review&&!W.rvSeen){W.rvSeen=1;reviews++;if(W.review.flip)flips++}if(n%30===0)R()}
      R();ACT.wDone()}else ACT.sim();
    const P=abilPending();if(P){ACT.abilPick({t:String(P[0]),k:P[Math.random()<.5?1:2]})}
    if(S.day%10===0)sweep()}
  while(S.phase==="ctourn"){ACT.simRound();R()}ACT.selAuto();ACT.startNcaa();while(S.phase==="ncaa"&&S.ncaa.champ==null){ACT.simRound();R()}R();
  const X=S.grind;console.log(S.season,recStr(S.user),S.history.length?"":"","champ",T(S.ncaa.champ).abbr,"| lvl",X.lvl,"xp",X.xp,"bank",X.bank,"abil",Object.values(X.abil).join(","),"| goals",X.goals.list.map(g=>g.k+":"+g.st).join(" "),"| wk",X.wk&&X.wk.k+(X.wk.done?"✓":X.wk.failed?"✗":"…"));
  ACT.offseason();R();console.log("  after final goals",X.goals.list.map(g=>g.k+":"+g.st).join(" "),"job",Math.round(S.job.sec),"off pts",S.off.points,"ladder",ladder().findIndex(x=>x.me)+1);
  for(const st of ["recap","jobs","coach","portal","recruit"]){ACT.offStep({s:st});R()}
  S.off.board.forEach((b,si)=>{for(const ci of [0,1,2,3])if(!b.signed)ACT.offer({s:String(si),c:String(ci)})});ACT.finishSigning();ACT.finishSigning();R();if(S.magIntro)ACT.magDone();if(!S.schedLocked)ACT.lockSched();R();
}
S.tab="coach";R();S.tab="trophies";R();
console.log("hud",hud,"huddles",huddles,"clutch steps",clutchSeen,"reviews",reviews,"flips",flips,"toasts pending",(S.toasts||[]).length,"news",S.news.filter(n=>/LEVEL|Coach level|goal|challenge|passed/i.test(n)).slice(0,4).join(" || "));
`);
