const {JSDOM}=require("jsdom"),fs=require("node:fs"),assert=require('node:assert/strict');
const css=require("css-tree"),vm=require("node:vm");
// Evaluate width-dependent declarations without relying on jsdom layout.
const root=__dirname+'/../dist/';
const read=p=>fs.readFileSync(root+p,'utf8');
const ast=css.parse(read('style.css'));
for(const width of [320,360,375,390,412,415,416,430,480,540,600,680,681,736,737,768,820,821,960,1000,1001,1200,1440]){
 const rules=ast.children.toArray().map(r=>{
  if(r.type==='Atrule'&&r.name==='media'){
   const pre=css.generate(r.prelude);
   if(!/width/.test(pre)||/height/.test(pre))return '';
   if(![...pre.matchAll(/(min|max)-width:([\d.]+)(px|em)/g)].every(([,kind,w,unit])=>{
     const limit=Number(w)*(unit==='em'?16:1);
     return kind==='min'?width>=limit:width<=limit;
   }))return '';
   return r.block.children.toArray().map(rule=>css.generate(rule)).join('\n');
  }
  return css.generate(r);
 }).join('\n');
 const dom=new JSDOM(read('index.html'),{url:"https://example.test/",runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window;
 w.innerWidth=width;w.innerHeight=800;w.matchMedia=()=>({matches:false});w.scrollTo=()=>{};w.Element.prototype.scrollIntoView=()=>{};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.HTMLDialogElement.prototype.close=function(){this.open=false};
 const style=w.document.createElement("style");style.textContent=rules;w.document.head.append(style);
 for(const name of ['assets/icons.js','data/entries.js','engine.js','app.js'])vm.runInContext(read(name),dom.getInternalVMContext(),{filename:name});
 const $=s=>w.document.querySelector(s),prop=(s,p)=>w.getComputedStyle($(s))[p];
 assert.equal(prop('#menubtn','display'),width<=1000?'flex':'none');
 assert.equal(prop('#nav','display'),width<=1000?'none':'flex');
 if(width<=1000)$('#menubtn').click();
 assert.notEqual(prop('#nav','display'),'none');
 assert.equal(prop('#nav a[href="#support"]','display'),'flex');
 if(width<=1000)$('#menubtn').click();
 const pinned=prop('.search-dock','position'), mode=prop('.filter-label','display'),chips=prop('.filters','display'), layout=prop('.card .pair','display');
 const photo=$('.hero .heading-copy .cover-photo img');
 assert.equal(photo.alt,'');
 assert.equal(photo.parentNode.getAttribute('aria-hidden'),'true');
 assert.equal(prop('.hero .cover-photo','pointerEvents'),'none');
 assert.equal(prop('.hero .cover-photo img','objectFit'),'cover');
 assert.notEqual(prop('.hero .cover-photo','display'),'none');
 assert(fs.existsSync(root+photo.getAttribute('src')));
 assert.equal(prop('.card .bad','fontStyle'),'italic');
 assert.equal(prop('.card .good strong','fontWeight'),'650');
 assert.equal($('.card .citation .icon').getAttribute('aria-hidden'),'true');
 assert.equal(prop('.columns','display'),'grid');
 const columns=width<=680?'.card .pair':'.card';
 assert.equal(prop('.columns','gridTemplateColumns'),prop(columns,'gridTemplateColumns'));
 assert.equal(prop('.columns','columnGap'),prop(columns,'columnGap'));
 assert.equal($('.columns').textContent.trim(),'');
 assert.equal(w.document.querySelectorAll('.columns > svg.icon').length,2);
 if(width<=680){
   assert.equal(pinned,'sticky');
   assert.equal(prop('.hero','display'),'contents');
   assert.equal(prop('.heading-copy','display'),'block');
   assert.equal(layout,'grid');
   assert.equal(prop('.hero .cover-photo img','position'),'absolute');
   assert.equal(prop('input[name=q]','fontSize'),'1rem');
   assert.equal(prop('input[name=q]','minHeight'),'44px');
   assert.equal(prop('.searchbox .primary','minHeight'),'44px');
   assert.equal(prop('.bookmark','width'),'44px');
   assert.equal(prop('.examples button','minHeight'),'44px');
   assert.equal(prop('.results-title','display'),'grid');
   assert.equal(prop('.sort-label .picker-text','display'),'none');
   assert.equal(prop('.short-sort','display'),'inline');
 }else{
   assert.equal(prop('.hero','display'),'block');
   assert.equal(prop('.heading-copy','display'),'contents');
   assert.equal(layout,'grid');
 }
 if(width<=1000){
   assert.equal(mode,'flex');assert.equal(chips,'none');
   assert.equal(prop('.filter-label','minHeight'),'46px');
 }else{assert.equal(mode,'none');assert.equal(chips,'flex')}
 const picker=width<=1000?$('#filter'):$('#sort');
 const menu=$('#picker-panel');
 assert.equal(prop(':root','scrollbarGutter'),'stable');
 assert.equal(prop('.chip[aria-pressed="true"]','fontWeight'),prop('.chip[aria-pressed="false"]','fontWeight'));
 const sortWidth=prop('#sort','minWidth');
 assert.equal(sortWidth,width<=680?'0':width<=820?'148px':width<=1000?'222px':'12.625rem');
 assert.equal($('select'),null);
 picker.getBoundingClientRect=()=>({top:610,bottom:656,left:width-200,right:width-24});
 menu.getBoundingClientRect=()=>({height:width<=1000?460:260});
 Object.defineProperty(menu,'offsetWidth',{value:308});
 picker.click();
 assert(menu.open);
 assert.equal(prop(':root','overflow'),'hidden');
 assert.notEqual(prop('body','overflow'),'hidden');
 assert.equal(prop('#picker-panel','position'),'fixed');
 assert.equal(prop('.picker-list','overflow'),'auto');
 assert.equal(prop('.picker-choice','minHeight'),width<=680?'52px':'46px');
 assert.equal(w.document.querySelectorAll('.picker-choice').length,width<=1000?8:4);
 if(width<=680){
   assert.equal(prop('#picker-panel','width'),'100%');
   assert.equal(prop('.picker-bar .iconbtn','height'),'44px');
 }else{
   const left=parseFloat(menu.style.getPropertyValue('--picker-left'));
   assert(left>=12&&left+308<=width-12);
   assert.equal(menu.style.getPropertyValue('--picker-top'),width<=1000?'142px':'342px');
   picker.getBoundingClientRect=()=>({top:50,bottom:96,left:5,right:160});
   w.dispatchEvent(new w.Event('resize'));
   assert.equal(menu.style.getPropertyValue('--picker-top'),'104px');
   assert.equal(menu.style.getPropertyValue('--picker-left'),'12px');
 }
 $('[data-action=dismiss-picker]').click();
 assert(!menu.open);
 assert.notEqual(prop(':root','overflow'),'hidden');
 console.log(width,'dock',pinned,'filters',mode,'chips',chips,'pairs',layout,prop('.card .pair','gridTemplateColumns'));
 w.history.replaceState(null,'','#check');
 w.dispatchEvent(new w.HashChangeEvent('hashchange'));
 assert.equal($('.cover-photo'),null);
 $('[data-action=sample]').click();
 assert.equal(prop('.apply','minHeight'),'44px');
 assert.equal(prop('.apply','width'),'100%');
 assert.equal(prop('.suggestion-heading','flexWrap'),'wrap');
 assert.equal(prop('.suggestion [data-action=open]','minHeight'),'44px');
 w.history.replaceState(null,'','#archive');
 w.dispatchEvent(new w.HashChangeEvent('hashchange'));
 assert.equal($('.cover-photo'),null);
 assert.equal(prop('.search-dock','position'),pinned);
 w.history.replaceState(null,'','#support');
 w.dispatchEvent(new w.HashChangeEvent('hashchange'));
 assert.equal(prop('.support-qr','display'),width>1000?'block':'none');
 assert.equal(prop('.support-scan','display'),width>1000?'block':'none');
 assert.equal(prop('.support-action a','display'),'flex');
 w.close();
}
