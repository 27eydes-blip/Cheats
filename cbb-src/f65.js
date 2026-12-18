// ===================== FRESH START: 5 YEARS + A REDSHIRT =====================
// New dynasties can start with every player in the country as a freshman. Players then get five
// years of eligibility (FR, SO, JR, SR, 5TH) and can still redshirt once for a sixth year in school.
// Old saves keep the four-year rules (S.el5 is only set here).
function el5Start65(){
  if(TITLE.el5===false)return;S.el5=1;
  for(const t of S.teams)for(const p of t.roster){p.yr=0;delete p.rsUsed;delete p.medUsed;delete p.pot;delete p.dev;if(typeof rollPot==="function")rollPot(p)}
}
function elPick65(){
  const on=TITLE.el5!==false;
  return `<div class="rr64"><span class="eyebrow">Eligibility</span><div class="seg">
    <button class="${on?"on":""}" data-act="el5" data-v="1">🎓 Everyone a freshman · 5 years + redshirt</button><button class="${on?"":"on"}" data-act="el5" data-v="0">📅 Normal classes · 4 years</button></div>
    <p class="sub">${on?"Every player starts as a freshman and can play five seasons. A redshirt adds a sixth year in school.":"Players keep their real class and get the usual four years, plus a redshirt."}</p></div>`;
}
function patch65(){Object.assign(ACT,{el5(d){TITLE.el5=d.v==="1"}})}
