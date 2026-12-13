// ===================== ULTRA POLISH =====================
// A finishing layer over every screen: a living arena backdrop (team-color light that drifts, spotlight beams,
// film grain), deeper cards that rise in, glossy buttons that press, glass bottom bar, light sweeps across the
// team header and game card, and crisper type. Injected last so it sits on top of both themes.

const CSS56=`
html{-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;text-rendering:optimizeLegibility;-webkit-tap-highlight-color:transparent}
#amb56{position:fixed;inset:0;z-index:-1;pointer-events:none;overflow:hidden;background:radial-gradient(ellipse 130% 70% at 50% -15%,color-mix(in srgb,var(--ta,#3b82f6) 45%,#1d3350),transparent 70%),linear-gradient(180deg,color-mix(in srgb,var(--ta,#3b82f6) 18%,#14263b),#08111d 85%)}
#amb56 i{position:absolute;border-radius:50%;opacity:.55;will-change:transform}
#amb56 .a1{width:70vmax;height:70vmax;left:-25vmax;top:-30vmax;background:radial-gradient(circle,color-mix(in srgb,var(--ta,#3b82f6) 70%,#fff),transparent 65%);animation:amb56a 26s ease-in-out infinite alternate}
#amb56 .a2{width:60vmax;height:60vmax;right:-25vmax;bottom:-25vmax;background:radial-gradient(circle,color-mix(in srgb,var(--ta,#3b82f6) 55%,#7dd3fc),transparent 65%);opacity:.35;animation:amb56b 32s ease-in-out infinite alternate}
#amb56 b{position:absolute;top:-10vh;width:18vw;height:90vh;background:linear-gradient(180deg,rgba(255,250,230,.13),rgba(255,250,230,0) 80%);clip-path:polygon(42% 0,58% 0,100% 100%,0 100%);transform-origin:50% 0;animation:amb56c 9s ease-in-out infinite alternate}
#amb56 b:nth-of-type(1){left:8vw;transform:rotate(14deg)}#amb56 b:nth-of-type(2){left:41vw;animation-delay:-3s;opacity:.7}#amb56 b:nth-of-type(3){right:6vw;transform:rotate(-14deg);animation-delay:-6s}
#amb56 u{position:absolute;inset:0;opacity:.07;mix-blend-mode:overlay;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23n)'/%3E%3C/svg%3E")}
@keyframes amb56a{to{transform:translate(18vmax,12vmax) scale(1.12)}}
@keyframes amb56b{to{transform:translate(-14vmax,-10vmax) scale(1.08)}}
@keyframes amb56c{from{opacity:.45}to{opacity:1}}
body.ice .panel{box-shadow:inset 0 1px 0 rgba(255,255,255,.95),0 0 0 1px rgba(10,30,55,.05),0 2px 4px rgba(6,18,36,.08),0 14px 34px -10px rgba(4,12,28,.45)!important}
body:not(.ice) .panel{box-shadow:inset 0 1px 0 rgba(255,255,255,.07),0 0 0 1px rgba(110,210,255,.06),0 16px 40px -12px rgba(0,0,0,.65)!important}
.in52 .panel{animation:up56 .5s cubic-bezier(.2,.8,.2,1) both}
.in52 .panel:nth-child(2){animation-delay:.05s}.in52 .panel:nth-child(3){animation-delay:.1s}.in52 .panel:nth-child(4){animation-delay:.15s}.in52 .panel:nth-child(n+5){animation-delay:.2s}
@keyframes up56{from{opacity:0;transform:translateY(14px) scale(.985)}to{opacity:1;transform:none}}
.btn{position:relative;overflow:hidden;transition:transform .12s ease,box-shadow .2s ease,filter .2s ease!important}
.btn:not(.ghost){background-image:linear-gradient(180deg,rgba(255,255,255,.22),rgba(255,255,255,0) 48%,rgba(0,0,0,.08))!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 6px 18px -6px color-mix(in srgb,var(--ta,#3b82f6) 70%,transparent)!important}
.btn:active,.tab:active,.bb:active,.uchip:active,.small-btn:active{transform:scale(.965)!important}
.btn.big:not(.ghost)::after{content:"";position:absolute;inset:0;background:linear-gradient(105deg,transparent 35%,rgba(255,255,255,.38) 50%,transparent 65%);transform:translateX(-120%);animation:sh56 4.5s ease-in-out infinite;pointer-events:none}
@keyframes sh56{0%,62%{transform:translateX(-120%)}82%,100%{transform:translateX(120%)}}
.tab.on{box-shadow:0 6px 16px -6px color-mix(in srgb,var(--ta,#3b82f6) 85%,transparent),inset 0 1px 0 rgba(255,255,255,.3)!important;background-image:linear-gradient(180deg,rgba(255,255,255,.18),rgba(255,255,255,0))!important}
.botbar{backdrop-filter:blur(20px) saturate(1.7)!important;-webkit-backdrop-filter:blur(20px) saturate(1.7)!important;box-shadow:0 -10px 30px -12px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.5)!important}
body.ice .botbar{background:rgba(250,252,255,.74)!important}
.bb.on{background:linear-gradient(180deg,color-mix(in srgb,var(--ta,#3b82f6) 22%,#fff),color-mix(in srgb,var(--ta,#3b82f6) 10%,#fff))!important;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ta,#3b82f6) 25%,transparent),0 6px 16px -8px color-mix(in srgb,var(--ta,#3b82f6) 80%,transparent)!important}
body:not(.ice) .bb.on{background:linear-gradient(180deg,color-mix(in srgb,var(--ta,#3b82f6) 40%,transparent),color-mix(in srgb,var(--ta,#3b82f6) 18%,transparent))!important}
.logo.hasimg{box-shadow:0 0 0 3px rgba(255,255,255,.9),0 0 0 6px color-mix(in srgb,var(--b1,#000) 55%,transparent),0 10px 26px -6px color-mix(in srgb,var(--b1,#000) 80%,transparent)!important}
.teamband,.gameday{position:relative;isolation:isolate}
.sh56{position:absolute;inset:0;border-radius:inherit;overflow:hidden;pointer-events:none;z-index:2}
.sh56::before{content:"";position:absolute;top:-50%;bottom:-50%;width:40%;left:-60%;background:linear-gradient(100deg,transparent,rgba(255,255,255,.16) 45%,rgba(255,255,255,.28) 50%,rgba(255,255,255,.16) 55%,transparent);transform:skewX(-18deg);animation:sw56 7s ease-in-out infinite}
.gameday .sh56::before{animation-delay:-3.5s}
@keyframes sw56{0%,55%{left:-60%}85%,100%{left:130%}}
.tabbody .num,.chip b,.chip strong{font-variant-numeric:tabular-nums}
::-webkit-scrollbar{width:0;height:0}
@media (prefers-reduced-motion:reduce){#amb56 *,.sh56::before,.btn.big::after,.in52 .panel{animation:none!important}}
`;
function patch56(){
  try{if(typeof document!=="undefined"&&document.head&&!document.getElementById("css56")){const st=document.createElement("style");st.id="css56";st.textContent=CSS56;document.head.appendChild(st);
    const a=document.createElement("div");a.id="amb56";a.setAttribute("aria-hidden","true");a.innerHTML="<i class=a1></i><i class=a2></i><b></b><b></b><b></b><u></u>";document.body.prepend(a)}}catch(e){}
  const r0=render;render=function(){r0();try{if(app.querySelectorAll)for(const el of app.querySelectorAll(".teamband,.gameday"))if(!el.querySelector(":scope>.sh56"))el.insertAdjacentHTML("beforeend",'<i class="sh56" aria-hidden="true"></i>')}catch(e){}};
}
