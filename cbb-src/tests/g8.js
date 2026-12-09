eval(require('fs').readFileSync(__dirname+'/head.js','utf8'));
eval(js+`render();ACT.pick({id:"5"});ACT.magDone();ACT.lockSched();for(let i=0;i<5;i++)ACT.sim();S.tab="home";render();console.log("jug set:",!!S.jug,"tile/banner:",/Juggernaut|JUGGERNAUT/i.test(els.app.innerHTML),"posts:",S.feed.filter(p=>/juggernaut/i.test(p.txt)).length)`);
