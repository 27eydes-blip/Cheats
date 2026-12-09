eval(require('fs').readFileSync(__dirname+'/head.js','utf8'));
const OLD=[require('fs').readFileSync(__dirname+'/oldsave_midseason.json','utf8'),require('fs').readFileSync(__dirname+'/oldsave_offseason.json','utf8')];
eval(js+`
const R=()=>{render();const h=els.app.innerHTML;if(/undefined|NaN|\\[object/.test(h.replace(/data-[a-z]+="[^"]*"/g,""))){const m=h.match(/.{80}(undefined|NaN|\\[object).{80}/);throw new Error("bad render "+S.tab+"/"+S.phase+": "+(m?m[0]:""))}};
for(const [i,raw] of OLD.entries()){
  SAVED=[{n:1,s:JSON.parse(raw)}];ACT.resume({n:"1"});S.htSim=false;R();
  for(const t of TABS.map(x=>x[0])){S.tab=t;R()}
  if(S.phase==="offseason"){for(const st of ["recap","jobs","coach","portal","recruit"]){ACT.offStep({s:st});R()}S.off.board.forEach((b,si)=>{if(!b.signed)ACT.offer({s:String(si),c:"0"})});ACT.finishSigning();ACT.finishSigning();if(S.magIntro)ACT.magDone();if(!S.schedLocked)ACT.lockSched();R()}
  while(S.phase==="regular"){ACT.sim();if(S.day%9===0)for(const t of TABS.map(x=>x[0])){S.tab=t;R()}}
  while(S.phase==="ctourn")ACT.simRound();ACT.selAuto();ACT.startNcaa();while(S.ncaa.champ==null){ACT.simRound();R()}
  ACT.offseason();for(const st of ["recap","jobs","coach","portal","recruit"]){ACT.offStep({s:st});R()}S.off.board.forEach((b,si)=>{if(!b.signed)ACT.offer({s:String(si),c:"0"})});ACT.finishSigning();ACT.finishSigning();R();
  console.log("old save",i?"(offseason)":"(mid-season)","ok -> now",S.season,S.phase,recStr(S.user),"players w/ potential:",T(S.user).roster.filter(p=>p.pot!=null).length);
}
`);
