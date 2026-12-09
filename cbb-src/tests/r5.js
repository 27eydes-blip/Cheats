eval(require('fs').readFileSync(__dirname+'/head.js','utf8'));
eval(js+`
const R=()=>{render();const h=els.app.innerHTML;if(/undefined|NaN|\\[object/.test(h.replace(/data-[a-z]+="[^"]*"/g,""))){const m=h.match(/.{0,80}(undefined|NaN|\\[object).{0,80}/);throw new Error("bad render "+S.tab+"/"+S.phase+": "+(m?m[0]:""))}};
R();ACT.pick({id:String(TEAMS0.findIndex(r=>r[1]==="UNC"))});ACT.magDone();ACT.lockSched();S.htSim=false;R();S.tab="settings";R();
const lg=()=>{let a=0,b=0,f=0,g=0;for(const t of S.teams)for(const p of t.roster){a+=p.s.tpa;b+=p.s.fga;f+=p.s.fta;g+=p.s.g}return {tpaShare:(a/b*100).toFixed(1),ftaPerG:(f/g).toFixed(2)}};
for(let i=0;i<8;i++)ACT.sim();const base=lg();
ACT.slSet({k:"three",v:"0.5"});ACT.slSet({k:"foul",v:"0.5"});console.log("sliders",JSON.stringify(S.sliders));
const snap=JSON.parse(JSON.stringify(S.teams.map(t=>t.roster.map(p=>[p.s.tpa,p.s.fga,p.s.fta,p.s.g]))));
for(let i=0;i<8;i++)ACT.sim();
let a=0,b=0,f=0,g=0;S.teams.forEach((t,ti)=>t.roster.forEach((p,pi)=>{const s=snap[ti][pi]||[0,0,0,0];a+=p.s.tpa-s[0];b+=p.s.fga-s[1];f+=p.s.fta-s[2];g+=p.s.g-s[3]}));
console.log("3PA share before",base.tpaShare+"%","after high sliders",(a/b*100).toFixed(1)+"% | FTA per player-game before",base.ftaPerG,"after",(f/g).toFixed(2));
ACT.slReset();
// editor
S.edTeam=S.user;const p=T(S.user).roster[0];ACT.edPick({id:String(p.id)});R();
els.edName={value:"Sammy Test"};els.edNo={value:"23"};els.edTown={value:"Akron, OH"};els.edOvr={value:"95"};for(const k of SK)els["edAt-"+k]={value:"90"};els["edAt-thr"]={value:"99"};
ACT.edSave();console.log("edited:",p.n,p.no,p.town,p.ovr,"thr",attrVal(p,"thr"),"pdef",attrVal(p,"pdef"));
// custom school (replace a low-major)
const tgt=S.teams.find(t=>CONF_TIER[t.conf]===3&&t.id!==S.user);els.csTeam={value:String(tgt.id)};els.csName={value:"Eyde Tech"};els.csAbbr={value:"EYDE"};els.csC1={value:"#123456"};els.csC2={value:"#ffcc00"};els.csArena={value:"The Hive"};els.csConf={value:String(T(S.user).conf)};
S.csLogoTmp="data:image/png;base64,AAAA";ACT.csSave();console.log("custom school:",tgt.name,tgt.abbr,tgt.c1,tgt.arena,"logo stored",!!S.customLogos[tgt.id],"pending move",JSON.stringify(S.confPlan.moves));
// custom conference
els.ccIdx={value:"0"};els.ccName={value:"Atlantic Coast Conf"};ACT.ccRename();console.log("renamed conf 0:",CONFS[0]);
const picks=S.teams.filter(t=>t.conf===T(S.user).conf).slice(0,6).map(t=>t.id);for(const id of picks)ACT.ncToggle({id:String(id)});els.ncName={value:"Tobacco Road League"};els.ncTier={value:"0"};ACT.ncCreate();
S.tab="settings";R();
while(S.phase==="regular")ACT.sim();while(S.phase==="ctourn")ACT.simRound();ACT.selAuto();ACT.startNcaa();while(S.ncaa.champ==null)ACT.simRound();ACT.offseason();
for(const st of ["recap","jobs","coach","portal","recruit"])ACT.offStep({s:st});S.off.board.forEach((b,si)=>{if(!b.signed)ACT.offer({s:String(si),c:"0"})});ACT.finishSigning();ACT.finishSigning();if(S.magIntro)ACT.magDone();if(!S.schedLocked)ACT.lockSched();R();
const nc=CONFS.indexOf("Tobacco Road League");console.log("new conf idx",nc,"teams",S.teams.filter(t=>t.conf===nc).map(t=>t.abbr).join(","),"| Eyde Tech conf",CONFS[tgt.conf],"| user conf",CONFS[T(S.user).conf]);
for(const t of TABS.map(x=>x[0])){S.tab=t;R()}
for(let i=0;i<6;i++)ACT.sim();
// save + reload: custom conference survives, stock list restored for a new dynasty
const saved=JSON.parse(JSON.stringify(S));S=null;applyConfNames();console.log("after unload CONFS",CONFS.length,CONFS[0]);
SAVED=[{n:1,s:saved}];ACT.resume({n:"1"});S.htSim=false;R();console.log("after reload CONFS",CONFS.length,CONFS[0],"has new",CONFS.includes("Tobacco Road League"));
while(S.phase==="regular")ACT.sim();while(S.phase==="ctourn")ACT.simRound();ACT.selAuto();ACT.startNcaa();while(S.ncaa.champ==null)ACT.simRound();R();
console.log("season with custom conf done:",recStr(S.user),"ct brackets",S.ct?S.ct.br.length:"-");
`);
