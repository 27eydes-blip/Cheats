eval(require('fs').readFileSync(__dirname+'/head.js','utf8'));
eval(js+`
const R=()=>{render();const h=els.app.innerHTML;if(/undefined|NaN|\\[object/.test(h.replace(/data-[a-z]+="[^"]*"/g,"")))throw new Error("bad render "+S.tab)};
SAVED=[];R();TITLE.mode="mp";R();ACT.mpPos({k:"PG"});ACT.mpAr({k:"0"});ACT.mpSt({k:"4"});MPC.name="Grinder";R();ACT.mpSeeOffers();R();ACT.mpCommit({id:String(MPC.offers[0].tid)});R();
if(S.magIntro)ACT.magDone();if(!S.schedLocked&&canEditSched())ACT.lockSched();
for(const t of TABS.map(x=>x[0])){S.tab=t;R()}
while(S.phase==="regular"){ACT.sim();if(S.day%9===0)for(const t of TABS.map(x=>x[0])){S.tab=t;R()}}
console.log("mp ok, grind created:",!!S.grind,"abil edge",abilMk({score:{},home:0,away:1,half:1},S.user,0,"three",false));
`);
