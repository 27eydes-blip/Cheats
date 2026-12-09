eval(require('fs').readFileSync(__dirname+'/head.js','utf8'));
eval(js+`render();ACT.pick({id:String(TEAMS0.findIndex(r=>r[1]==="UK"))});ACT.magDone();ACT.lockSched();S.htSim=false;for(let i=0;i<20;i++)ACT.sim();
for(const p of T(S.user).roster.slice(0,6)){const z=p.zn||[];const two=(p.s.fga-p.s.tpa);console.log(p.n.padEnd(20),"box 3P",p.s.tpm+"/"+p.s.tpa,"zone 3P",z[4]+"/"+z[5],"| box 2P",(p.s.fgm-p.s.tpm)+"/"+two,"zone 2P",(z[0]+z[2])+"/"+(z[1]+z[3]))}
let a=0,b=0;for(const t of S.teams)for(const p of t.roster){a+=p.s.tpm;b+=p.s.tpa}console.log("league 3P%",(a/b*100).toFixed(1));`);
