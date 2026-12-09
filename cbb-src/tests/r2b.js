eval(require('fs').readFileSync(__dirname+'/head.js','utf8'));
eval(js+`
render();ACT.pick({id:String(TEAMS0.findIndex(r=>r[1]==="DUKE"))});ACT.magDone();ACT.lockSched();S.htSim=false;for(let i=0;i<3;i++)ACT.sim();
const me=T(S.user),a=me.roster[2],b=me.roster[5];
a.inj=6;a.injT={n:"Hamstring strain",season:false,s:S.season,g:S.day};ACT.rushBack({id:String(a.id)});console.log("rushed:",a.inj===0,JSON.stringify(a.rush));
b.inj=gamesLeft();b.injT={n:"Torn ACL",season:true,s:S.season,g:S.day};console.log("medRS eligible:",canMedRS(b));ACT.medRS({id:String(b.id)});
S.tab="roster";render();console.log("injury report:",/Injury report/.test(els.app.innerHTML),/Medical redshirt/.test(els.app.innerHTML));
const yr0=b.yr,ov0=b.ovr;let reinj=0;for(let i=0;i<8;i++){ACT.sim();if(a.inj&&a.injT&&/Re-aggravated/.test(a.injT.n))reinj=1}console.log("rush done:",!a.rush,"reinjured:",!!reinj);
while(S.phase==="regular")ACT.sim();while(S.phase==="ctourn")ACT.simRound();ACT.selAuto();ACT.startNcaa();while(S.ncaa.champ==null)ACT.simRound();ACT.offseason();
const B=PL[b.id];console.log("med RS player after offseason: yr",yr0,"->",B&&B.yr,"medUsed",B&&B.medUsed,"ovr",ov0,"->",B&&B.ovr,"label",B&&clsLabel(B));
`);
