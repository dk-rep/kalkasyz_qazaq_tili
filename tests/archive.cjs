const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {once}=require('node:events');
const {setImmediate:tick}=require('node:timers/promises');
const {JSDOM,VirtualConsole}=require('jsdom');
const resource=name=>fs.readFileSync(path.join(__dirname,'../dist',name),'utf8');

async function launch(t,width){
  const errors=[],vc=new VirtualConsole();
  vc.on('jsdomError',e=>errors.push(e));
  const dom=new JSDOM(resource('index.html'),{
    url:'https://example.test/#archive',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc
  });
  const w=dom.window;
  t.after(()=>{w.close();assert.deepEqual(errors,[])});
  w.innerWidth=width;
  w.matchMedia=()=>({matches:false});
  w.scrollTo=()=>{};
  w.Element.prototype.scrollIntoView=()=>{};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
  w.HTMLDialogElement.prototype.close=function(){this.open=false};
  w.document.head.append=script=>{
    assert.equal(script.getAttribute('src'),'data/channelPosts.js');
    w.eval(resource('data/channelPosts.js'));
    script.onload();
  };
  for(const name of ['assets/icons.js','data/entries.js','engine.js','app.js']){
    vm.runInContext(resource(name),dom.getInternalVMContext(),{filename:name});
  }
  await tick();
  const $=s=>w.document.querySelector(s);
  const click=s=>{const el=$(s);assert(el,s);el.focus();el.click()};
  const params=()=>new URLSearchParams(w.location.hash.split('?')[1]);
  async function navigate(action){
    const changed=once(w,'hashchange',{signal:AbortSignal.timeout(2000)});
    action();await changed;await tick();
  }
  function pick(id,value){
    click('#'+id);
    click('#picker-panel[open] [data-action=pick][data-key="'+value+'"]');
    assert.equal($('#picker-panel').open,false);
    assert.equal(w.document.activeElement,$('#'+id));
  }
  function search(value){
    const input=$('input[name=q]');
    input.value=value;
    input.dispatchEvent(new w.Event('input',{bubbles:true}));
    $('.searchbox').requestSubmit();
  }
  function checkRows(media){
    const expected=w.channelPosts.filter(p=>p.date.startsWith('2021-')&&(!media||p.media===media));
    const actual=Array.from(w.document.querySelectorAll('.post-title'),el=>el.dataset.key);
    assert(expected.length);
    assert.deepEqual(actual,Array.from(expected.slice(0,12),p=>'p'+p.id));
    assert.equal(params().get('year'),'2021');
    assert.equal(params().get('type'),media||null);
  }
  function checkDetail(post){
    const detail=$('#detail[open]');
    assert(detail);
    assert.doesNotMatch(detail.innerHTML,/назг[үу]л|[қк]ожабек/iu);
    if(post)assert(detail.querySelector('a[href="https://t.me/kalkastop/'+post+'"]'));
  }
  return {w,$,click,navigate,pick,search,checkRows,checkDetail};
}

test('Mobile archive combines year and media and restores both on return from Saved',async t=>{
  const {w,click,pick,navigate,checkRows}=await launch(t,375);
  pick('year','2021');checkRows();
  pick('filter','photo');checkRows('photo');
  click('.post-card .bookmark');
  await navigate(()=>click('.save-nav'));
  assert.match(w.location.hash,/^#saved/);
  await navigate(()=>click('.save-nav'));
  assert.match(w.location.hash,/^#archive/);
  checkRows('photo');
});

test('Desktop archive chips keep the year, number search opens the post and text matches are marked',async t=>{
  const {w,$,click,pick,search,navigate,checkRows,checkDetail}=await launch(t,1280);
  pick('year','2021');
  click('.chip[data-key="video"]');checkRows('video');
  click('.chip[data-key=""]');checkRows();
  await navigate(()=>{w.location.hash='#archive'});
  search('№4663');
  assert.equal($('.post-title').dataset.key,'p4663');
  click('.post-title');
  assert.match($('#detail[open] .byline').textContent,/№4663/);
  checkDetail(4663);
  click('#detail [data-action=close]');
  search('керек');
  assert.match($('.post-copy mark').textContent,/керек/iu);
  click('.post-title');
  assert.match($('#detail .full-text mark').textContent,/керек/iu);
  click('#detail [data-action=close]');
  search('№4663');
  pick('year','2021');
  assert($('.empty'));
  click('[data-action=unfilter]');
  assert.equal($('#year').value,'');
  assert.equal($('input[name=q]').value,'№4663');
  assert.equal($('.post-title').dataset.key,'p4663');
});

test('Names stay out of details, loaded sources and About while the profile and source data remain intact',async t=>{
  const {w,$,click,navigate,checkDetail}=await launch(t,375);
  for(const route of ['archive?open=p2063','dictionary?open=d1638','dictionary?open=f1']){
    await navigate(()=>{w.location.hash='#'+route});
    const details=$('#detail .context');
    if(route.startsWith('dictionary')){
      assert(details);
      if(!details.open){
        const toggled=once(details,'toggle',{signal:AbortSignal.timeout(2000)});
        details.open=true;
        await toggled;
      }
      await tick();
      assert($('#detail .source-inner a'));
    }
    checkDetail(route.endsWith('f1')?194:2063);
    click('#detail [data-action=close]');
  }
  assert.match(w.channelPosts.find(p=>p.id===2063).text,/Назгүл Қожабек/);
  assert.match(w.entries.find(d=>d.id==='d1638').bad,/Назгүл Қожабек/);
  const name=/назг[үу]л|[қк]ожабек/iu;
  for(const post of w.channelPosts.filter(p=>name.test(p.text))){
    w.openDetail('p'+post.id);
    checkDetail(post.id);
  }
  for(const d of w.entries.filter(d=>name.test(JSON.stringify(d)))){
    w.openDetail(d.id);
    await tick();
    checkDetail(d.post);
    click('#detail .bookmark');
    checkDetail(d.post);
  }
  click('#detail [data-action=close]');
  click('[data-action=about]');
  checkDetail();
  await navigate(()=>click('#detail .about a[href="#author"]'));
  assert.equal($('main h1').textContent,'Назгүл Қожабек');
});
