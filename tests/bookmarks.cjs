const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {setTimeout:delay}=require('node:timers/promises');
const {JSDOM,VirtualConsole}=require('jsdom');
const resource=name=>fs.readFileSync(path.join(__dirname,'../dist',name),'utf8');

function launch(t,hash,storage={}){
  const errors=[],vc=new VirtualConsole();
  vc.on('jsdomError',e=>errors.push(e));
  const dom=new JSDOM(resource('index.html'),{
    url:'https://example.test/'+hash,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc
  });
  const w=dom.window;
  t.after(()=>{w.close();assert.deepEqual(errors,[])});
  for(const [name,value] of Object.entries(storage))w.localStorage.setItem(name,value);
  w.innerWidth=375;
  w.matchMedia=q=>({matches:/max-width|prefers-reduced-motion/.test(q)});
  w.scrollTo=()=>{};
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
    vm.runInContext(resource(name),dom.getInternalVMContext(),{filename:name});
  }

  const $=selector=>w.document.querySelector(selector);
  const click=selector=>{const el=$(selector);assert(el,selector);el.focus();el.click()};
  const snapshot=()=>({...w.localStorage});
  function count(n){
    assert.equal($('#saved-count').hidden,n===0);
    if(n){
      assert.equal($('#saved-count').textContent,String(n));
      assert($('.save-nav').getAttribute('aria-label').includes(String(n)));
    }
  }
  function marked(selector,on){
    assert($(selector),selector);
    assert.equal($(selector).getAttribute('aria-pressed'),String(on),selector);
  }
  function route(name,params){
    const [page,search]=w.location.hash.slice(1).split('?');
    assert.equal(page,name);
    assert.equal($('.save-nav').getAttribute('aria-current'),name==='saved'?'page':null);
    if(params){
      assert.deepEqual(Object.fromEntries(new URLSearchParams(search)),params);
      assert.equal($('input[name=q]').value,params.q||'');
      assert.equal($('.chip[aria-pressed=true]').dataset.key,params.type||'');
    }
  }
  async function toggle(name,params){
    click('.save-nav');
    // Wait for the actual navigation, including the hashchange render.
    for(let i=0;i<30;i++){
      if(w.location.hash.split('?')[0]==='#'+name&&!!$('.save-nav[aria-current=page]')===(name==='saved'))break;
      await delay(10);
    }
    route(name,params);
  }
  return {w,$,click,count,marked,route,toggle,snapshot};
}

test('Pressing Saved again restores the dictionary query, category and ordering',async t=>{
  const params={q:'бару керекпін',type:'grammar',sort:'old'};
  const {$,click,count,marked,toggle}=launch(t,'#dictionary?'+new URLSearchParams(params));
  const bookmark='.card .bookmark[data-key=f2]';
  count(0);
  click(bookmark);
  count(1);
  await toggle('saved');
  marked(bookmark,true);
  await toggle('dictionary',params);
  assert.equal($('.card-link').dataset.key,'f2');
  marked(bookmark,true);
  count(1);
});

test('A filtered Saved view returns to the archive and preserves the previous media search',async t=>{
  const params={q:'4663',type:'photo',sort:'old'};
  const {$,click,count,marked,toggle}=launch(t,'#archive?'+new URLSearchParams(params));
  await delay(0); // Resolve the lazy archive load.
  const bookmark='.post-card .bookmark[data-key=p4663]';
  click(bookmark);
  count(1);
  await toggle('saved');
  marked(bookmark,true);
  $('input[name=q]').value='466';
  $('.searchbox').requestSubmit();
  await toggle('archive',params);
  assert.equal($('.post-title').dataset.key,'p4663');
  marked(bookmark,true);
  click(bookmark);
  marked(bookmark,false);
  count(0);
});

test('Opening Saved directly uses the dictionary as its return destination',async t=>{
  const {$,count,route,toggle}=launch(t,'#saved');
  route('saved');
  count(0);
  assert($('.empty'));
  await toggle('dictionary',{});
  assert($('.card-link'));
});

test('Returning from Saved keeps expanded results and captures a search still being typed',async t=>{
  const filters={type:'grammar',sort:'old'};
  const {w,$,click,toggle}=launch(t,'#dictionary?'+new URLSearchParams(filters));
  click('[data-action=more]');
  const last='#items .card:nth-child(24) .bookmark';
  const key=$(last).dataset.key;
  click(last);
  await toggle('saved');
  await toggle('dictionary',filters);
  assert.equal($(last).dataset.key,key);
  const input=$('input[name=q]');
  input.focus();
  const q='бару керекпін';
  input.value=q;
  input.dispatchEvent(new w.Event('input',{bubbles:true}));
  await toggle('saved');
  await toggle('dictionary',{...filters,q});
  assert.equal($('.card-link').dataset.key,'f2');
});

test('Bookmarks synchronize between list and detail and persist across fresh documents',t=>{
  const list='.card .bookmark[data-key=f1]',detail='dialog[open] .bookmark[data-key=f1]';
  const open='.card-link[data-key=f1]',close='dialog [data-action=close]';
  const first=launch(t,'#dictionary');
  first.click(list);
  first.click(open);
  first.marked(detail,true);
  first.click(detail);
  first.marked(detail,false);
  first.count(0);
  first.click(close);
  first.marked(list,false);
  first.click(open);
  first.click(detail);
  first.click(close);
  first.marked(list,true);
  first.click('.card .bookmark[data-key=f2]');
  first.count(2);

  const saved=launch(t,'#saved',first.snapshot());
  saved.count(2);
  saved.marked(list,true);
  saved.click(open);
  saved.click(detail);
  saved.click(close);
  saved.count(1);
  assert.equal(saved.$(list),null);
  assert(saved.$('.card-link[data-key=f2]:focus'));
  saved.click('.card .bookmark[data-key=f2]');
  saved.count(0);
  assert(saved.$('.empty'));
  assert(saved.$('.empty a:focus,.save-nav:focus'));
  assert.equal(saved.$('.card'),null);

  const reopened=launch(t,'#dictionary',saved.snapshot());
  reopened.count(0);
  reopened.marked(list,false);
  reopened.marked('.card .bookmark[data-key=f2]',false);
});
