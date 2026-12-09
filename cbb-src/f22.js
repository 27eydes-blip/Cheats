// ===================== ICE COLD THEME =====================
// A light, frosty look whose accent color is the team you coach.
const themeName=()=>{try{return localStorage.getItem("cbb-theme")||"ice"}catch(e){return "ice"}};
function iceTheme(){
  const b=document.body;if(!b||!b.style||!b.classList)return;const H=document.documentElement;
  // Live games keep the dark arena look; everything else goes ice.
  const ice=themeName()==="ice"&&!(typeof WATCH!=="undefined"&&WATCH);
  if(!ice){b.classList.remove("ice");if(H&&H.style)H.style.removeProperty("background");if(!b.style.getPropertyValue("--ta-d"))b.style.setProperty("--ta-d","var(--ta,#f5b83d)");return}
  b.classList.add("ice");if(H&&H.style)H.style.background="#132234";
  // With no team (title screen) or team colors off, the accent is the default ice blue.
  if(!b.classList.contains("tt")){b.style.setProperty("--ta","#0b84d8");b.style.setProperty("--ta-ink","#ffffff")}
  else{// On a light page, dark team colors read best, so use the real primary color unless it's nearly white.
    const t=T(S.user),ok=c=>/^#/.test(c)&&lum(c)<.55,a=ok(t.c1)?t.c1:ok(t.c2)?t.c2:`color-mix(in srgb,${t.c1} 60%,#000)`,L=/^#/.test(a)?lum(a):.15;
    b.style.setProperty("--ta",a);b.style.setProperty("--ta-ink",L>.4?"#0d0f14":"#ffffff")}
  const a=b.style.getPropertyValue("--ta")||"#0b84d8",L=/^#/.test(a)?lum(a):.3;
  b.style.setProperty("--ta-d",L>.2?`color-mix(in srgb,${a} ${L>.45?48:62}%,#000)`:a);
  const m=document.querySelector&&document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content","#132234");
}
function patch22(){
  const tt0=teamTheme;teamTheme=function(){tt0();try{iceTheme()}catch(e){}};
  Object.assign(ACT,{themeT(){try{localStorage.setItem("cbb-theme",themeName()==="ice"?"midnight":"ice")}catch(e){}}});
}
