eval(require('fs').readFileSync(__dirname+'/head.js','utf8'));
eval(js+`
R0=()=>render();R0();ACT.pick({id:String(TEAMS0.findIndex(r=>r[1]==="DUKE"))});ACT.magDone();ACT.lockSched();
// force a clutch three to check replay review
let rv=0,fl=0,tries=0;
while(rv<6&&tries<400){tries++;ACT.watch();const W=WATCH;W.pp=null;W.paused=false;const g=W.g;
  while(!(g.half===2&&g.clock<110)&&!g.over)wStep(1);
  if(!g.over){g.score[g.home]=g.score[g.away];const p=g.lu[g.home][0];W.rv={h:g.score[g.home],a:g.score[g.away]};g.score[g.home]+=3;g.box[p.id]=g.box[p.id]||{pts:0,tpm:0,tpa:0};g.box[p.id].pts+=3;g.box[p.id].tpm++;g.box[p.id].tpa++;g.tstat[g.home].tpm++;g.tstat[g.home].tpa++;g.lsh=p.id;g.log.unshift({txt:p.n+" drains a three from the wing.",t:""});const before=g.score[g.home];reviewStep(W);if(W.review){rv++;if(W.review.flip){fl++;if(g.score[g.home]!==before-1)throw new Error("flip score")}}}
  ACT.wSkip();WATCH=null}
console.log("reviews",rv,"flips",fl,"tries",tries,"log",S.lastGame?"":"");
// clutch loop path: wLoop with suspense
ACT.watch();const W=WATCH;W.pp=null;W.paused=false;W.speed=3;const g=W.g;while(!(g.half===2&&g.clock<58)&&!g.over)wStep(1);if(W.ht)W.ht.done=1;W.paused=false;g.score[g.home]=g.score[g.away];
let sus=0,steps=0;for(let i=0;i<40&&!g.over;i++){const c=g.clock;wLoop();if(W.sus)sus++;if(g.clock!==c)steps++}
console.log("clutch loop: suspense beats",sus,"steps",steps,"overlay",/CLUTCH TIME/.test(overlayHTML(W)));
`);
