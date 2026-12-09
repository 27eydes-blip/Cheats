const fs=require('fs');
var js=fs.readFileSync(__dirname+'/../src/test.js.txt','utf8');
var el=()=>({innerHTML:"",value:"",hidden:true,classList:{add(){},remove(){}},offsetWidth:1,style:{setProperty(){},removeProperty(){}},scrollIntoView(){},focus(){},select(){},textContent:""});
var els={};global.document={getElementById:id=>els[id]||(els[id]=el()),addEventListener(){},body:el(),createElement:()=>el()};
global.window={};global.localStorage={_:{},getItem(k){return this._[k]||null},setItem(k,v){this._[k]=v},removeItem(k){delete this._[k]}};
global.matchMedia=()=>({matches:false});global.requestAnimationFrame=()=>0;global.scrollTo=()=>{};global.setTimeout=()=>0;global.clearTimeout=()=>{};
