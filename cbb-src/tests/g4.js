eval(require('fs').readFileSync(__dirname+'/head.js','utf8'));
eval(js+`
const R=()=>{render();const h=els.app.innerHTML;if(/undefined|NaN|\\[object/.test(h.replace(/data-[a-z]+="[^"]*"/g,""))){const m=h.match(/.{80}(undefined|NaN|\\[object).{80}/);throw new Error("bad render "+S.tab+"/"+S.phase+": "+(m?m[0]:""))}};
R();ACT.pick({id:String(TEAMS0.findIndex(r=>r[1]===(process.env.TEAM||"GONZ")))});ACT.magDone();ACT.lockSched();S.htSim=false;R();
let dramas=[],ceres=0,ceWon=0,fakes=0,boss=0;
for(let y=0;y<Number(process.env.YRS||3);y++){
  console.log(S.season,"status",PTIERS[progTier()][0],progScore().toFixed(2),"jug",S.jug&&T(S.jug.id).name,"boss",S.jug&&S.jug.boss!=null&&T(S.jug.boss).abbr);
  while(S.phase==="regular"){ACT.sim();R();if(S.drama&&S.drama.cur){const C=S.drama.cur;S.tab="home";R();if(!/Your call/.test(els.app.innerHTML))throw new Error("no drama card");const o=DRAMA[C.k].o;ACT.dramaPick({v:o[Math.floor(Math.random()*o.length)][1]});dramas.push(C.k)}
    if(/FINAL BOSS|JUGGERNAUT/.test(els.app.innerHTML))boss++}
  while(S.phase==="ctourn"){ACT.simRound();R()}ACT.selAuto();ACT.startNcaa();while(S.phase==="ncaa"&&S.ncaa.champ==null){ACT.simRound();R()}R();
  ACT.offseason();R();ACT.offStep({s:"recap"});R();
  for(const st of ["jobs","coach","portal","recruit"]){ACT.offStep({s:st});R()}
  S.off.points+=60;S.off.board.forEach((b,si)=>{for(const ci of [0,1,2,3])if(!b.signed){ACT.offer({s:String(si),c:String(ci)});if(S.off.cere){ceres++;if(S.off.cere.won)ceWon++;if(S.off.cere.fake!=null)fakes++;R();ACT.cereDone()}}});
  ACT.finishSigning();ACT.finishSigning();R();if(S.magIntro)ACT.magDone();if(!S.schedLocked)ACT.lockSched();R();
  console.log("  ",S.history.at(-1).w+"-"+S.history.at(-1).l,S.history.at(-1).result,"| lvl",S.grind.lvl,"| drafted",S.history.length&&"", "jug slain",S.jug&&S.jug.beatJ,"boss",S.jug&&S.jug.beatB);
}
for(const t of TABS.map(x=>x[0])){S.tab=t;R()}
console.log("dramas",dramas.join(","),"| ceremonies",ceres,"won",ceWon,"fakeouts",fakes,"| boss banners",boss,"| status news",S.news.filter(n=>/PROGRAM STATUS|first-rounders/.test(n)).join(" || "));
`);
