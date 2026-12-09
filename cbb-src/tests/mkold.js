var fs=require('fs');var js=fs.readFileSync(__dirname+'/old_build.js.txt','utf8');
eval(fs.readFileSync(__dirname+'/head.js','utf8').replace("var js=fs.readFileSync(__dirname+'/../src/test.js.txt','utf8');",""));
eval(js+`
render();ACT.pick({id:String(TEAMS0.findIndex(r=>r[1]==="UNC"))});ACT.magDone();ACT.lockSched();
for(let y=0;y<2;y++){while(S.phase==="regular")ACT.sim();while(S.phase==="ctourn")ACT.simRound();ACT.selAuto();ACT.startNcaa();while(S.ncaa.champ==null)ACT.simRound();ACT.offseason();for(const st of ["recap","jobs","coach","portal","recruit"])ACT.offStep({s:st});S.off.board.forEach((b,si)=>{for(const ci of [0,1])if(!b.signed)ACT.offer({s:String(si),c:String(ci)})});ACT.finishSigning();ACT.finishSigning();if(S.magIntro)ACT.magDone();if(!S.schedLocked)ACT.lockSched()}
for(let i=0;i<8;i++)ACT.sim();
fs.writeFileSync(__dirname+'/oldsave_midseason.json',JSON.stringify(S));
while(S.phase==="regular")ACT.sim();while(S.phase==="ctourn")ACT.simRound();ACT.selAuto();ACT.startNcaa();while(S.ncaa.champ==null)ACT.simRound();ACT.offseason();
fs.writeFileSync(__dirname+'/oldsave_offseason.json',JSON.stringify(S));
console.log("saved",S.season,S.phase,JSON.stringify(S).length);
`);
