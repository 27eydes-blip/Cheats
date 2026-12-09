eval(require('fs').readFileSync(__dirname+'/head.js','utf8'));
eval(js+`
const R=()=>{render();const h=els.app.innerHTML;if(/undefined|NaN|\\[object/.test(h.replace(/data-[a-z]+="[^"]*"/g,""))){const m=h.match(/.{80}(undefined|NaN|\\[object).{80}/);throw new Error("bad render "+S.tab+"/"+S.phase+": "+(m?m[0]:""))}};
R();ACT.pick({id:String(TEAMS0.findIndex(r=>r[1]===(process.env.TEAM||"DUKE")))});ACT.magDone();ACT.lockSched();S.htSim=false;R();
S.tab="finance";R();const F=fin();console.log("start balance",M$(F.bal),"price",F.price,"fill",Math.round(fillAt(F.price)*100)+"%","gate/game",M$(gateAt(F.price)));
ACT.finPrice({v:"30"});console.log("at $"+F.price,"fill",Math.round(fillAt(F.price)*100)+"%","gate",M$(gateAt(F.price)));ACT.finPrice({v:"-30"});
ACT.finStaff({v:"1"});ACT.finTravel({v:"1"});
let fat=0,fatTxt=new Set(),games=0;
for(let y=0;y<2;y++){
  while(S.phase==="regular"){const ug=userGame();if(ug){games++;const f=fatigueOf(S.user,S.day);if(f){fat++;f.why.forEach(w=>fatTxt.add(w))}S.tab="home";R()}ACT.sim()}
  while(S.phase==="ctourn")ACT.simRound();ACT.selAuto();ACT.startNcaa();while(S.ncaa.champ==null)ACT.simRound();
  const pre=F.bal;ACT.offseason();const h=F.hist[0];console.log(S.season,recStr(S.user),S.history.at(-1).result,"| in",M$(h.inc),JSON.stringify(h.led),"| bal",M$(h.bal));
  S.tab="finance";R();
  for(const st of ["recap","jobs","coach","portal","recruit"])ACT.offStep({s:st});S.off.board.forEach((b,si)=>{if(!b.signed)ACT.offer({s:String(si),c:"0"})});ACT.finishSigning();ACT.finishSigning();if(S.magIntro)ACT.magDone();if(!S.schedLocked)ACT.lockSched();
}
console.log("user games with fatigue:",fat,"of",games,"| reasons:",[...fatTxt].join("; "));
const b0=F.bal;ACT.finFac({k:"rec"});console.log("bought facility:",fac("rec"),"bal",M$(b0),"->",M$(F.bal));
`);
