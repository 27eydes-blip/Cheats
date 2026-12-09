var fs=require('fs');var js=fs.readFileSync(__dirname+'/new_build.js.txt','utf8');
eval(fs.readFileSync(__dirname+'/head.js','utf8').replace("var js=fs.readFileSync(__dirname+'/../src/test.js.txt','utf8');",""));
eval(js+`render();ACT.pick({id:"5"});ACT.magDone();ACT.lockSched();S.htSim=false;for(let i=0;i<10;i++)ACT.sim();
let fgm=0,fga=0,pts=0,g=0,tpm=0,tpa=0;for(const t of S.teams)for(const p of t.roster){fgm+=p.s.fgm;fga+=p.s.fga;pts+=p.s.pts;tpm+=p.s.tpm;tpa+=p.s.tpa}let games=S.results.length;
console.log("FG%",(fgm/fga*100).toFixed(1),"2P%",((fgm-tpm)/(fga-tpa)*100).toFixed(1),"3P%",(tpm/tpa*100).toFixed(1),"PPG per team",(pts/(games*2)).toFixed(1))`);
