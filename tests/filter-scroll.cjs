// jsdom doesn't lay out a page. Model focus restoration and the scroll range
// explicitly, including a mobile tap that leaves the search input focused.
const {JSDOM}=require('jsdom');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const read=file=>fs.readFileSync(__dirname+'/../dist/'+file,'utf8');

for(const width of [375,768,1280]){
  const dom=new JSDOM(read('index.html'),{url:'https://example.test/',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window,doc=w.document,$=s=>doc.querySelector(s);
  w.innerWidth=width;
  w.innerHeight=800;
  w.matchMedia=()=>({matches:false});
  const scrolls=[];
  w.scrollTo=(opts,y)=>{
    w.scrollY=typeof opts==='object'?opts.top:y;
    scrolls.push(w.scrollY);
  };
  w.Element.prototype.scrollIntoView=function(){scrolls.push('scrollIntoView')};
  const panel=$('#picker-panel');
  let returnTarget,simulateDrift=false;
  panel.showModal=function(){
    returnTarget=doc.activeElement;
    this.open=true;
    this.querySelector('[autofocus]')?.focus();
    if(simulateDrift)w.scrollY=0;
  };
  panel.close=function(){
    this.open=false;
    returnTarget.focus({preventScroll:true});
    if(simulateDrift)w.scrollY+=35;
  };
  for(const name of ['assets/icons.js','data/entries.js','engine.js','app.js']){
    vm.runInContext(read(name),dom.getInternalVMContext(),{filename:name});
  }
  w.scrollY=192;
  scrolls.length=0;
  const owner=width<=1000?$('#filter'):$('#sort');
  const results=$('#results');
  results.getBoundingClientRect=()=>({top:310-w.scrollY});
  Object.defineProperty($('footer'),'offsetHeight',{value:110});
  const focus=w.HTMLElement.prototype.focus;
  w.HTMLElement.prototype.focus=function(opts){
    if(this.matches('.picker-choice,.picker')&&!opts?.preventScroll)scrolls.push('unprotected focus');
    focus.call(this,opts);
  };
  const key=key=>doc.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  // A classic scrollbar can disappear even with scrollbar-gutter:stable.
  // Simulate a 15px gutter on two widths and overlay scrollbars on the third.
  const root=doc.documentElement,gutter=width===768?0:15;
  doc.body.getBoundingClientRect=()=>({width:width-(root.classList.contains('picker-open')?0:gutter)});
  $('input[name=q]').focus();
  owner.click();
  assert.equal(root.style.getPropertyValue('--picker-gutter'),gutter?'15px':'');
  assert.equal(returnTarget,owner,'dialog must not return to the search field');
  const list=$('.picker-list');
  list.getBoundingClientRect=()=>({top:300,bottom:500});
  $('.picker-choice:last-child').getBoundingClientRect=()=>({top:560,bottom:610});
  key('End');
  assert.equal(list.scrollTop,110,'keyboard navigation moves only the list');
  key('Escape');
  assert.equal(root.style.getPropertyValue('--picker-gutter'),'');
  assert(!root.classList.contains('picker-open'));
  assert.equal(doc.activeElement,owner);
  assert.deepEqual(scrolls,[]);

  // A category can shorten the page enough to clamp scrollY to zero.
  $('input[name=q]').value='бару керекпін';
  const category=id=>{
    if(width<=1000){
      owner.click();
      $('.picker-choice[data-key="'+id+'"]').click();
    }else $('.chip[data-key="'+id+'"]').click();
  };
  category('grammar');
  assert.equal(doc.querySelectorAll('.card').length,1);
  category('spelling');
  assert($('.empty'));
  assert.equal(results.style.minHeight,'calc(100dvh - 228px)');
  assert.equal(w.scrollY,192);
  assert.deepEqual(scrolls,[]);

  simulateDrift=true;
  owner.click();
  assert.equal(w.scrollY,192);
  $('[data-action=dismiss-picker]').click();
  assert.equal(w.scrollY,192);
  assert.equal(doc.activeElement,owner);
  w.scrollY=0;
  $('input[name=q]').value='';
  category('');
  assert.equal(results.style.minHeight,'');
  $('[data-action=more]').click();
  category('');
  assert.equal(doc.querySelectorAll('.card').length,24,'reselecting the category keeps expanded results');
  dom.window.close();
  console.log(width,'picker focus, scroll restoration, short results and repeat selection passed');
}
