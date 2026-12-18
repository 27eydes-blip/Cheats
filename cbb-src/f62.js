// ===================== STARS TAKE THE LOW NUMBERS =====================
// Each new season, a team's best players sometimes switch to a low number (0-5, 10, 11) that opened up
// when a senior left, the way real stars grab the numbers they want.
const LOWNO62=[0,1,2,3,4,5,10,11];
function renumber62(){
  if(!S||S.phase==="h2h"||S.mp)return;
  for(const t of S.teams){const top=t.roster.filter(p=>!p.star&&!p.emmett&&!p.mp&&!p.real).sort((a,b)=>b.ovr-a.ovr).slice(0,3);
    for(const p of top){if(p.no!=null&&p.no<=11)continue;const used=new Set(t.roster.map(q=>q.no)),free=LOWNO62.filter(n=>!used.has(n));if(!free.length||rnd()>.45)continue;
      const old=p.no;p.no=free[Math.floor(rnd()*free.length)];if(t.id===S.user)news(`👕 ${p.n} is switching from No. ${old} to No. ${p.no} this season.`)}}
}
function patch62(){const ss=startSeason;startSeason=function(y){const r=ss.apply(this,arguments);try{renumber62()}catch(e){}return r}}
