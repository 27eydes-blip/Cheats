eval(require('fs').readFileSync(__dirname+'/head.js','utf8'));
eval(js+`
render();ACT.pick({id:String(TEAMS0.findIndex(r=>r[1]==="LAM"))});ACT.magDone();ACT.lockSched();render();jugSetup();
const J=T(S.jug.id);console.log("jug",J.name,CONFS[J.conf],"ovr",ovr(J),"rank among all",S.teams.filter(t=>ovr(t)>ovr(J)).length+1);
while(S.phase==="regular")ACT.sim();console.log("jug record",recStr(J.id),"rank",rankOf(J.id));
// status change path
const before=progTier();T(S.user).pres=4.9;S.history.push({team:S.user,season:S.season-1,w:30,l:3,result:"Won the national title",champ:S.user});statusCheck(before);console.log("status",PTIERS[before][0],"->",PTIERS[progTier()][0],"news:",S.news[0]);
`);
