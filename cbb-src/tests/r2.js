eval(require('fs').readFileSync(__dirname+'/head.js','utf8'));
eval(js+`
const R=()=>{render();const h=els.app.innerHTML;if(/undefined|NaN|\\[object/.test(h.replace(/data-[a-z]+="[^"]*"/g,""))){const m=h.match(/.{80}(undefined|NaN|\\[object).{80}/);throw new Error("bad render "+S.tab+"/"+S.phase+": "+(m?m[0]:""))}};
R();ACT.pick({id:String(TEAMS0.findIndex(r=>r[1]==="DUKE"))});ACT.magDone();ACT.lockSched();R();
// 1) halftime pause on a simmed game
ACT.sim();const W=WATCH;console.log("sim paused at half:",!!W&&!!W.ht&&!W.ht.done,"half",W&&W.g.half);R();console.log("adjust panel:",/Halftime adjustments/.test(els.app.innerHTML),"sim-2nd-half btn:",/wHTsim/.test(els.app.innerHTML));
const u=S.user;const st=leaderOf(W.g,opp(W.g,u));ACT.adjSet({k:"d",v:"zone"in DSCH?"zone":Object.keys(DSCH)[1]});ACT.adjSet({k:"focus",v:"paint"});ACT.adjSet({k:"stop",v:String(T(u).roster[0].id)});
const d0=S.day;ACT.wHTsim();console.log("game over:",WATCH.g.over,"adj on game:",JSON.stringify(WATCH.g.adj[u]),"plan d unchanged on team:",plan(u).d);ACT.wDone();R();console.log("round advanced:",S.day===d0+1);
// 2) minutes plan + closers, bulk sim without halftime pauses
S.htSim=false;const me=T(u),by=me.roster.slice().sort((a,b)=>b.ovr-a.ovr);
for(const p of me.roster)ACT.minAdj({id:String(p.id),v:String(-tgtMin(p))});const PLN={};by.forEach((p,i)=>{const t=[34,32,30,28,26,22,16,12,0,0,0,0,0][i];S.mins.t[p.id]=t;PLN[p.id]=t});
const closers=[by[0],by[1],by[2],by[3],by[6]];for(const p of closers)ACT.minClose({id:String(p.id)});
const before={};for(const p of me.roster)before[p.id]=[p.s.min,p.s.g];
for(let i=0;i<10;i++)ACT.sim();
console.log("target vs actual mpg:",by.slice(0,9).map(p=>PLN[p.id]+"/"+((p.s.min-before[p.id][0])/60/Math.max(1,p.s.g-before[p.id][1])).toFixed(0)).join(" "));
// closers on the floor at the end of a watched game
ACT.watch();WATCH.pp=null;let n=0;while(!WATCH.g.over&&n++<4000){if(WATCH.ht&&!WATCH.ht.done)ACT.wHT();wStep(1)}const finL=WATCH.g.lu[u].map(p=>p.id),cl=closers.filter(p=>!p.inj).map(p=>p.id);console.log("closers on floor at final:",cl.filter(x=>finL.includes(x)).length,"/",cl.length);ACT.wDone();
S.tab="plan";R();console.log("plan panel:",/Minutes plan/.test(els.app.innerHTML));
// 3) injuries through a season
const types={};while(S.phase==="regular"){ACT.sim();for(const t of S.teams)for(const p of t.roster)if(p.injT)types[p.injT.n]=(types[p.injT.n]||0)+1;
  const hurt=me.roster.find(p=>p.inj>=3&&!(p.injT&&p.injT.season)&&!p.rush);if(hurt&&!S._rushed){S._rushed=1;ACT.rushBack({id:String(hurt.id)});console.log("rushed back",hurt.n,"rush",JSON.stringify(hurt.rush))}
  const se=me.roster.find(p=>canMedRS(p));if(se&&!S._med){S._med=1;ACT.medRS({id:String(se.id)});console.log("medical redshirt",se.n,se.injT.n)}
  if(S.day%10===0){S.tab="roster";R()}}
console.log("injury types seen:",Object.keys(types).join(", "));
console.log("news:",S.news.filter(x=>/Injury:|frustrated|rushing|re-aggravated/.test(x)).slice(0,4).join(" | "));
`);
