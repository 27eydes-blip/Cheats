eval(require('fs').readFileSync(__dirname+'/head.js','utf8'));
eval(js+`
render();ACT.pick({id:String(TEAMS0.findIndex(r=>r[1]===(process.env.TEAM||"DUKE")))});ACT.magDone();ACT.lockSched();S.htSim=false;render();
let meets=0,shown=0;while(S.phase==="regular"||S.phase==="ctourn"){const ug=userGame();if(ug){const o=ug.h===S.user?ug.a:ug.h;if(S.jug&&(o===S.jug.boss||o===S.jug.id)){meets++;S.tab="home";render();if(/FINAL BOSS|JUGGERNAUT/.test(els.app.innerHTML))shown++}}if(S.phase==="regular")ACT.sim();else ACT.simRound()}
console.log("boss",S.jug&&T(S.jug.boss).abbr,"jug",S.jug&&T(S.jug.id).abbr,"user",T(S.user).abbr,"meetings",meets,"banners shown",shown);
`);
