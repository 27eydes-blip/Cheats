eval(require('fs').readFileSync(__dirname+'/head.js','utf8'));
eval(js+`
render();ACT.pick({id:String(TEAMS0.findIndex(r=>r[1]==="UK"))});ACT.magDone();ACT.lockSched();S.htSim=false;
while(S.phase==="regular")ACT.sim();while(S.phase==="ctourn")ACT.simRound();ACT.selAuto();ACT.startNcaa();while(S.ncaa.champ==null)ACT.simRound();ACT.offseason();
const intl=S.off.board.flatMap(b=>b.cands).filter(c=>c.kind==="intl");console.log(intl.map(c=>c.from+": "+c.n+" -> "+originOf(c)).join(" | "));
ACT.offStep({s:"recruit"});S.off.points+=200;S.off.board.forEach((b,si)=>{const ci=b.cands.findIndex(c=>c.kind==="intl");if(ci>=0)ACT.offer({s:String(si),c:String(ci)})});render();ACT.finishSigning();ACT.finishSigning();
const mine=T(S.user).roster.filter(p=>p.kind==="intl");console.log("signed intl:",mine.map(p=>p.from+" "+p.n+" "+originOf(p)).join(" | "));S.tab="roster";render();console.log("render ok",els.app.innerHTML.length);
`);
