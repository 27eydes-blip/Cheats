var fs=require('fs');var js=fs.readFileSync(__dirname+'/'+process.env.BUILD,'utf8');
eval(fs.readFileSync(__dirname+'/head.js','utf8').replace("var js=fs.readFileSync(__dirname+'/../src/test.js.txt','utf8');",""));
eval(js+`render();ACT.pick({id:"5"});ACT.magDone();ACT.lockSched();S.htSim=false;for(let i=0;i<10;i++)ACT.sim();
let a=0,b=0,m=0,u=0,v=0;for(const t of S.teams)for(const p of t.roster){a+=p.s.tpa;b+=p.s.fga;m+=p.s.tpm}const me=T(S.user);for(const p of me.roster){u+=p.s.tpa;v+=p.s.fga}
console.log(process.env.BUILD,"league 3PA/FGA",(a/b*100).toFixed(1)+"%","3P%",(m/a*100).toFixed(1),"| user team 3PA/FGA",(u/v*100).toFixed(1)+"%")`);
