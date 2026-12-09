eval(require('fs').readFileSync(__dirname+'/head.js','utf8'));
eval(js+`
const R=()=>{render();const h=els.app.innerHTML;if(/undefined|NaN|\\[object/.test(h.replace(/data-[a-z]+="[^"]*"/g,""))){const m=h.match(/.{0,80}(undefined|NaN|\\[object).{0,80}/);throw new Error("bad render "+S.tab+"/"+S.phase+": "+(m?m[0]:""))}};
SAVED=[];R();TITLE.mode="mp";R();ACT.mpPos({k:"PG"});ACT.mpAr({k:"0"});ACT.mpSt({k:"4"});MPC.name="Goal Check";R();ACT.mpSeeOffers();R();ACT.mpCommit({id:String(MPC.offers[0].tid)});R();
if(S.magIntro)ACT.magDone();if(!S.schedLocked&&canEditSched())ACT.lockSched();
for(let i=0;i<10;i++)ACT.sim();S.tab="mp";R();
console.log("mp goals:",mpGoals().map(g=>JSON.stringify(goalState(g))).join(" "));
for(const t of TABS.map(x=>x[0])){S.tab=t;R()}console.log("mp tabs ok");`);
