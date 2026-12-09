const fs=require('fs');const js=fs.readFileSync(__dirname+'/../src/test.js.txt','utf8');
function device(){
  const el=()=>({innerHTML:"",value:"",hidden:true,classList:{add(){},remove(){},contains(){return false}},offsetWidth:1,style:{setProperty(){},removeProperty(){},getPropertyValue(){return ""}},scrollIntoView(){},focus(){},select(){},appendChild(){},textContent:"",dataset:{}});
  const els={},store={};
  const ctx={document:{getElementById:id=>els[id]||(els[id]=el()),addEventListener(){},body:el(),documentElement:el(),createElement:()=>el(),querySelector:()=>null},window:{},
    localStorage:{getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=v},removeItem:k=>{delete store[k]}},matchMedia:()=>({matches:false}),scrollTo:()=>{},setTimeout:()=>0,clearTimeout:()=>{},requestAnimationFrame:()=>0,
    navigator:{clipboard:{writeText:()=>Promise.resolve()}}};
  const f=new Function(...Object.keys(ctx),js+`;return {ACT,get S(){return S},set SAVED(v){SAVED=v},get SAVED(){return SAVED},H2H,TITLE,loadSlots,save,saveChain:()=>saveChain,h2hStore,decodeCode,render,simUserDay,els:arguments[0]};`);
  const api=f(...Object.values(ctx));api.els=els;api.store=store;return api;
}
const tick=()=>new Promise(r=>setImmediate(r));
(async()=>{
  const A=device(),B=device();
  A.SAVED=await A.loadSlots();A.ACT.pick({id:"69"});A.ACT.magDone();A.ACT.lockSched();for(let i=0;i<5;i++)A.simUserDay();A.save();await A.saveChain();A.ACT.menu();await A.saveChain();A.SAVED=await A.loadSlots();
  const d=A.h2hStore();d.coach="Sammy";A.store["cbb-h2h"]=JSON.stringify(d);
  A.ACT.titleMode({m:"h2h"});A.render();A.ACT.h2hSite({v:"h"});await A.ACT.h2hCreate();for(let i=0;i<400&&!A.H2H.code;i++)await tick();
  const code=A.H2H.code;console.log("challenge code",!!code,(code||"").slice(0,14));
  B.SAVED=await B.loadSlots();B.ACT.titleMode({m:"h2h"});B.ACT.h2hTab({k:"accept"});B.render();B.els.h2hIn={value:code};B.ACT.h2hLoad({want:"CH"});for(let i=0;i<400&&!B.H2H.incoming;i++)await tick();
  B.ACT.h2hSrc({w:"me",v:"prog"});B.H2H.myProg=0;const I=(await B.decodeCode(code)).data;
  const finals=[];for(let k=0;k<4;k++){B.H2H.incoming=I;B.H2H.result=null;B.ACT.h2hPlay({live:"0"});for(let i=0;i<400&&!(B.H2H.result&&B.H2H.result.code);i++)await tick();const r=B.H2H.result.R;finals.push(r.a.s+"-"+r.b.s+"|"+r.plays.length)}
  console.log("4 replays:",finals.join("  "),"identical:",new Set(finals).size===1,"S restored:",B.S===null);
  const f=new Function("api","return api");
  B.H2H.incoming=I;B.H2H.result=null;B.ACT.h2hPlay({live:"1"});for(let i=0;i<200&&!B.H2H.result;i++){await tick();try{B.ACT.wSkip();B.ACT.wDone()}catch(e){}}
  for(let i=0;i<400&&!(B.H2H.result&&B.H2H.result.code);i++)await tick();const L=B.H2H.result&&B.H2H.result.R;console.log("live result",L?L.a.s+"-"+L.b.s+"|"+L.plays.length:"none","same as sim:",L&&(L.a.s+"-"+L.b.s+"|"+L.plays.length)===finals[0]);
  B.render();console.log("result screen ok:",/You (win|lose)/.test(B.els.app.innerHTML));
})().catch(e=>{console.log("FAIL",e.message);process.exit(1)});
