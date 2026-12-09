eval(require('fs').readFileSync(__dirname+'/head.js','utf8'));
eval(js+`
const R=()=>{render();const h=els.app.innerHTML;if(/undefined|NaN|\\[object/.test(h.replace(/data-[a-z]+="[^"]*"/g,""))){const m=h.match(/.{80}(undefined|NaN|\\[object).{80}/);throw new Error("bad render "+S.tab+"/"+S.phase+": "+(m?m[0]:""))}};
R();ACT.pick({id:String(TEAMS0.findIndex(r=>r[1]===(process.env.TEAM||"UNC")))});ACT.magDone();ACT.lockSched();S.htSim=false;R();
const ALLT=()=>TABS.map(x=>x[0]);
for(let y=0;y<2;y++){
  const me=T(S.user);const fr=me.roster.filter(p=>p.yr===0).sort((a,b)=>a.ovr-b.ovr)[0];if(fr){ACT.rsSet({id:String(fr.id),v:"1"})}const rsId=fr&&fr.rsNow?fr.id:null;const rsYr=fr&&fr.yr;
  for(const p of me.roster)ACT.devPlan({id:String(p.id),k:["shoot","strength","handle","post","defense"][p.id%5]});
  let promised=0;
  while(S.phase==="regular"||S.phase==="ctourn"||S.phase==="ncaa"&&S.ncaa&&S.ncaa.champ==null||S.phase==="selection"){
    const Rt=rt();if(Rt){S.tab="recruit";R();
      const tg=Rt.pool.filter(c=>c.committed==null&&c.st<=4).sort((a,b)=>b.int[S.user]-a.int[S.user]).slice(0,5);
      for(const c of tg){if(!c.offered){ACT.rtOpen({id:String(c.id)});ACT.rtOffer({id:String(c.id),k:promised<2?"min25":""});promised++}for(const k of ["off","unoff","call","scout"])ACT.rtAct({id:String(c.id),k})}}
    if(S.phase==="regular")ACT.sim();else if(S.phase==="ctourn")ACT.simRound();else if(S.phase==="selection"){ACT.selAuto();ACT.startNcaa()}else ACT.simRound();
    if(S.day%10===0&&S.phase==="regular")for(const t of ALLT()){S.tab=t;R()}
  }
  const Rt=S.rt;console.log(S.season,recStr(S.user),"week",Rt.week,"commits mine",Rt.pool.filter(c=>c.committed===S.user).length,"/",rtSlots(),"rival commits",Rt.pool.filter(c=>c.committed!=null&&c.committed!==S.user).length,"rep",repLabel());
  ACT.offseason();R();
  for(const st of ["recap","jobs","coach","portal","recruit"]){ACT.offStep({s:st});R()}
  console.log("  grad transfers in portal:",S.off.portal.filter(c=>c.grad).length,"trail signees on board:",S.off.board.filter(b=>b.signed&&b.signed.trail).length,"/ open slots",S.off.board.length);
  if(rsId){const p=PL[rsId];console.log("  redshirt",p&&p.n,"yr before",rsYr,"after",p&&p.yr,"rsUsed",p&&p.rsUsed,"label",p&&clsLabel(p))}
  S.off.board.forEach((b,si)=>{for(const ci of [0,1])if(!b.signed)ACT.offer({s:String(si),c:String(ci)})});ACT.finishSigning();ACT.finishSigning();R();if(S.magIntro)ACT.magDone();if(!S.schedLocked)ACT.lockSched();R();
  const fresh=T(S.user).roster.filter(p=>p.yr===0);console.log("  freshmen",fresh.map(p=>p.n+"("+p.ovr+"/"+potGrade(p.pot)+(p.promise?" promised":"")+")").join(", "));
  console.log("  dev report breakouts",S.devReport&&S.devReport.breakouts.length,"rows",S.devReport&&S.devReport.rows.length,"top",S.devReport&&S.devReport.rows[0]&&S.devReport.rows[0].n+" "+S.devReport.rows[0].from+"->"+S.devReport.rows[0].to);
  S.tab="roster";R();if(!/Eligibility/.test(els.app.innerHTML)||!/development plans/.test(els.app.innerHTML))throw new Error("roster extras missing");
}
// potential distribution sanity
let late=0,bust=0,n=0;for(const t of S.teams)for(const p of t.roster){n++;if(p.dev==="late")late++;if(p.dev==="bust")bust++}console.log("players",n,"late bloomers",late,"busts",bust,"news sample:",S.news.filter(x=>/Promise|redshirt|🎯/.test(x)).slice(0,3).join(" | "));
`);
