eval(require('fs').readFileSync(__dirname+'/head.js','utf8'));
eval(js+`
const R=()=>{render();const h=els.app.innerHTML;if(/undefined|NaN|\\[object/.test(h.replace(/data-[a-z]+="[^"]*"/g,""))){const m=h.match(/.{0,80}(undefined|NaN|\\[object).{0,80}/);throw new Error("bad render "+S.tab+"/"+S.phase+": "+(m?m[0]:""))}};
R();ACT.pick({id:String(TEAMS0.findIndex(r=>r[1]===(process.env.TEAM||"MINN")))});ACT.magDone();ACT.lockSched();S.htSim=false;R();
for(let y=0;y<Number(process.env.YRS||2);y++){
  while(S.phase==="regular"){ACT.sim();if(S.day%8===0){for(const t of ["leaders","records","bracket","home"]){if(TABS.some(x=>x[0]===t)){S.tab=t;R()}}S.pv=T(S.user).roster[0].id;R();S.pv=rankIds().length&&T(rankIds()[0]).roster[0].id;R();S.pv=null}}
  console.log(S.season,"conf awards:",!!S.aw25,"user conf POY:",S.aw25&&PL[S.aw25.conf[T(S.user).conf].poy]&&PL[S.aw25.conf[T(S.user).conf].poy].n,"COY:",S.aw25&&coachWho(S.aw25.conf[T(S.user).conf].coy));
  while(S.phase==="ctourn")ACT.simRound();ACT.selAuto();ACT.startNcaa();
  const P=S.pt;console.log("  NIT",Object.keys(P.nit.seed).length,"CBI",Object.keys(P.cbi.seed).length,"user in:",P.nit.seed[S.user]?"NIT #"+P.nit.seed[S.user]:P.cbi.seed[S.user]?"CBI #"+P.cbi.seed[S.user]:S.ncaa.seed[S.user]?"NCAA #"+S.ncaa.seed[S.user]:"none");
  let ug=0;while(S.phase==="ncaa"&&S.ncaa.champ==null){if(userGame()&&userGame().pt)ug++;ACT.simRound();S.tab="bracket";R()}
  console.log("  NIT champ",P.nit.champ!=null&&T(P.nit.champ).abbr,"rounds",P.nit.res.length,"| CBI champ",P.cbi.champ!=null&&T(P.cbi.champ).abbr,"rounds",P.cbi.res.length,"| user pt games",ug,"| nat COY",S.aw25.nat&&T(S.aw25.nat.coy).abbr);
  ACT.offseason();R();console.log("  history:",S.history.at(-1).result,"| mock top3:",S.mock.list.slice(0,3).map(id=>PL[id]&&PL[id].n).join(", "));
  S.tab="records";R();S.tab="arena";R();
  for(const st of ["recap","jobs","coach","portal","recruit"])ACT.offStep({s:st});S.off.board.forEach((b,si)=>{if(!b.signed)ACT.offer({s:String(si),c:"0"})});ACT.finishSigning();ACT.finishSigning();if(S.magIntro)ACT.magDone();if(!S.schedLocked)ACT.lockSched();R();
}
const p=T(S.user).roster[0];for(let i=0;i<4;i++)ACT.sim();S.pv=p.id;R();console.log("player page: shot chart",/Shot chart/.test(els.app.innerHTML),"splits",/Splits/.test(els.app.innerHTML),"log",/Game log/.test(els.app.innerHTML),"zones",JSON.stringify(p.zn),"log len",(p.gl||[]).length);
const RB=recBook(S.user);console.log("records: pts single",JSON.stringify(RB.single.pts),"club",RB.club.length,"season pts",JSON.stringify(RB.season.pts));
console.log("save size raw",JSON.stringify(S).length);
`);
