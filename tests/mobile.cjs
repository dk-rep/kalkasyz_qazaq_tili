const {JSDOM,VirtualConsole}=require('jsdom');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const resource=name=>fs.readFileSync(path.join(__dirname,'../dist',name),'utf8');
const errors=[],vc=new VirtualConsole();
vc.on('jsdomError',e=>{errors.push(e);console.error(e)});
const dom=new JSDOM(resource('index.html'),{
  url:'https://example.test/',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc
});
const w=dom.window;
w.innerWidth=375;
w.visualViewport=Object.assign(new w.EventTarget(),{height:680,offsetTop:0});
w.matchMedia=q=>({matches:/max-width|prefers-reduced-motion/.test(q)});
let lastScroll=null;
w.scrollTo=opts=>{lastScroll=opts};
w.Element.prototype.scrollIntoView=()=>{};
w.HTMLDialogElement.prototype.showModal=function(){this.open=true;this.querySelector('[autofocus]')?.focus()};
w.HTMLDialogElement.prototype.close=function(){this.open=false};
w.document.head.append=script=>{
  const file=script.getAttribute('src');
  assert.equal(file,'data/channelPosts.js');
  w.eval(resource(file));
  script.onload();
};
for(const name of ['assets/icons.js','data/entries.js','engine.js','app.js']){
  require('node:vm').runInContext(resource(name),dom.getInternalVMContext(),{filename:name});
}
const $=s=>w.document.querySelector(s);
const field='input[name=q]';
const click=s=>{const el=$(s);assert(el,s);el.focus();el.click()};
const focused=s=>assert.equal(w.document.activeElement,$(s),'Expected focus on '+s);
const tick=()=>new Promise(resolve=>setTimeout(resolve,150));
const navigate=async hash=>{
  const changed=new Promise(resolve=>w.addEventListener('hashchange',resolve,{once:true}));
  w.location.hash=hash;
  await changed;
  await new Promise(resolve=>setImmediate(resolve)); // Allow the local archive loader to finish.
};
function type(value){
  const input=$(field);
  input.focus();input.value=value;
  input.dispatchEvent(new w.Event('input',{bubbles:true}));
}
function state(page,params={}){
  const [route,search]=w.location.hash.slice(1).split('?');
  assert.equal(route,page);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(search)),params);
  assert.equal($(field)?.value||'',params.q||'');
  assert.equal($('.chip[aria-pressed=true]').dataset.key,params.type||'');
  for(const [id,value] of [['filter',params.type],['sort',params.sort]]){
    const control=$('#'+id);
    assert.equal(control.value,value||'');
    assert.equal(control.dataset.active,String(!!value));
    assert(control.getAttribute('aria-label').includes(control.querySelector('.picker-text').textContent));
    assert.equal(control.getAttribute('aria-expanded'),'false');
  }
}
function choose(id,value){
  const el=$('#'+id);
  assert(el instanceof w.HTMLButtonElement);
  assert.equal(el.getAttribute('aria-haspopup'),'dialog');
  click('#'+id);
  assert.equal(el.getAttribute('aria-expanded'),'true');
  assert($('#picker-panel').open);
  assert.equal($('#picker-heading').textContent,el.dataset.label);
  const active=$('.picker-choice[aria-pressed=true]');
  assert.equal(active.dataset.key,el.value);
  assert.equal(active.textContent.trim(),el.querySelector('.picker-text').textContent);
  assert.equal(w.document.activeElement,active);
  const choice='.picker-choice[data-key="'+value+'"]';
  const title=$(choice).textContent.trim();
  click(choice);
  assert(!$('#picker-panel').open);
  assert.equal(el.value,value);
  assert.equal(el.querySelector('.picker-text').textContent,title);
  assert.equal(el.getAttribute('aria-expanded'),'false');
  assert(!w.document.body.classList.contains('locked'));
  assert.equal(w.document.activeElement,el,'Changing '+id+' must retain focus');
}

(async()=>{
  const q='туылған күн';
  const key=k=>w.document.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}));
  click('#filter');
  assert.equal(w.document.querySelectorAll('.picker-choice').length,8);
  assert.equal(w.document.querySelectorAll('.choice-check').length,1);
  assert.equal(w.document.querySelectorAll('.choice-icon .icon').length,8);
  key('ArrowUp');focused('.picker-choice[data-key=style]');
  key('Home');focused('.picker-choice[data-key=""]');
  key('ArrowDown');focused('.picker-choice[data-key=lexical]');
  key('End');focused('.picker-choice[data-key=style]');
  key('Escape');focused('#filter');
  assert.equal($('#filter').value,'');
  click('#sort');click('[data-action="dismiss-picker"]');focused('#sort');
  click('#filter');$('#picker-panel').click();focused('#filter');
  assert(!$('#picker-panel').open);
  click('#filter');$('#picker-panel').dispatchEvent(new w.Event('cancel',{cancelable:true}));
  assert(!$('#picker-panel').open);
  assert(!w.document.body.classList.contains('locked'));
  console.log('Custom list, selection marker, keyboard navigation and dismissal passed');
  choose('filter','grammar');
  assert.equal(w.document.querySelectorAll('.card .grammar').length,12);
  type(q);
  choose('sort','az'); // Change the picker before live search fires.
  await tick();
  focused('#sort');
  state('dictionary',{q,type:'grammar',sort:'az'});
  assert.equal($('.short-sort').textContent,'Әліпбимен');
  assert($('.empty [data-action=unfilter]'));
  click('[data-action=unfilter]');
  focused('#filter');
  state('dictionary',{q,sort:'az'});
  assert.equal($('.card-link strong').textContent,'Туған күн');
  choose('filter','lexical');
  state('dictionary',{q,type:'lexical',sort:'az'});
  click('.chip[data-key="grammar"]');
  focused('.chip[data-key="grammar"]');
  state('dictionary',{q,type:'grammar',sort:'az'});
  click('[data-action=example]');
  state('dictionary',{q:$('.examples button').textContent,sort:'az'});
  console.log('Picker buttons, pending query, filter removal and chip synchronization passed');

  // Simulate the available viewport contracting when the keyboard opens.
  $('.heading-copy').getBoundingClientRect=()=>({bottom:218});
  $('.searchbox').getBoundingClientRect=()=>({bottom:66});
  type(q);await tick();
  assert.equal(lastScroll.top,218);
  assert.equal($('#matches').style.getPropertyValue('--available'),'596px');
  w.visualViewport.height=300;
  w.visualViewport.dispatchEvent(new w.Event('resize'));
  assert.equal($('#matches').style.getPropertyValue('--available'),'216px');
  const hit=$('#matches [role=option][data-key=f1] strong');
  assert(hit&&!$('#matches').hidden);
  const press=name=>hit.dispatchEvent(new w.MouseEvent(name,{bubbles:true,cancelable:true,button:0}));
  assert.equal(press('pointerdown'),false);
  assert.equal(press('mousedown'),false,'Pointer selection must prevent blur before click');
  focused(field);
  hit.click();
  assert($('dialog[open] .pair').textContent.includes('Туған күн'));
  assert($('#matches').hidden);
  assert.equal($(field).getAttribute('aria-expanded'),'false');
  state('dictionary',{q,sort:'az',open:'f1'});
  click('dialog .bookmark');
  focused('dialog .bookmark[aria-pressed=true]');
  click('dialog [data-action=close]');
  focused(field);
  state('dictionary',{q,sort:'az'});
  console.log('Pointer choice, detail opening and return to search passed');
  type(q);await tick();
  const touched=$('#matches [role=option][data-key=f1]');
  touched.dispatchEvent(new w.MouseEvent('click',{detail:1,bubbles:true,cancelable:true}));
  assert($('dialog[open]'));
  click('dialog [data-action=close]');
  assert.notEqual(w.document.activeElement,$(field),'Closing a tapped suggestion should not bring the keyboard back');
  assert.equal($(field).value,q);
  console.log('Viewport changes and tap behavior passed');

  const grammar={q:'бару керекпін',type:'grammar',sort:'old'};
  await navigate('#dictionary?'+new URLSearchParams({...grammar,open:'f2'}));
  assert.match($('dialog[open] .pair').textContent,/Баруым керек/);
  click('dialog [data-action=close]');
  state('dictionary',grammar);
  assert.equal($('.card-link').dataset.key,'f2');
  await navigate('#archive?type=photo&sort=old&q=4663&open=p4663');
  assert.match($('dialog[open] .byline').textContent,/№4663/);
  click('dialog [data-action=close]');
  state('archive',{q:'4663',type:'photo',sort:'old'});
  click('.post-card .bookmark[data-key=p4663]');
  focused('.post-card .bookmark[data-key=p4663][aria-pressed=true]');
  choose('filter','video');
  state('archive',{q:'4663',type:'video',sort:'old'});
  click('[data-action=unfilter]');
  focused('#filter');
  state('archive',{q:'4663',sort:'old'});
  assert.equal($('.post-title').dataset.key,'p4663');
  click('[data-action=clear]');
  focused(field);
  choose('filter','video');
  const oldest=Number($('.post-title').dataset.key.slice(1));
  choose('sort','');
  assert(Number($('.post-title').dataset.key.slice(1))>oldest);
  state('archive',{type:'video'});
  console.log('Dictionary and archive links, combined post query and chronological sorting passed');

  await navigate('#saved?type=posts&sort=old&q=4663');
  state('saved',{q:'4663',type:'posts',sort:'old'});
  assert.equal($('.post-title').dataset.key,'p4663');
  choose('filter','');
  state('saved',{q:'4663',sort:'old'});
  assert($('.empty [data-action=reset]'));
  click('[data-action=reset]');
  focused(field);
  assert.equal($('.card-link').dataset.key,'f1');
  choose('sort','recent');
  choose('filter','posts');
  state('saved',{type:'posts',sort:'recent'});
  click('.post-card .bookmark');
  assert.equal($('#saved-count').textContent,'1');
  assert.match($('.filter-label .picker-text').textContent,/\(0\)/);
  assert($('.empty a[href="#archive"]'));
  choose('filter','');
  state('saved',{sort:'recent'});
  assert.match($('.filter-label .picker-text').textContent,/\(1\)/);
  assert.equal($('.card-link').dataset.key,'f1');
  assert.equal(errors.length,0);
  console.log('Saved view, switching sources and live option counts passed');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>w.close());
