const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {once}=require('node:events');
const {setImmediate:tick,setTimeout:delay}=require('node:timers/promises');
const {JSDOM,VirtualConsole}=require('jsdom');
const resource=name=>fs.readFileSync(path.join(__dirname,'../dist',name),'utf8');
const api='https://kalkasyz-qazaq-tili.dkassimbekov.workers.dev/api/data/';
const word={id:'m12',post:4665,cat:'lexical',bad:'жолқұжатша',good:['жолдама','жолсапар қағазы'],
  ru:'путёвка',example:'Жолдамаңызды көрсетіңіз.'};
const pair={id:'m11',post:194,cat:'lexical',bad:'Туылған күн',good:['Туған күніңіз'],
  why:'Сынақтүсіндірме «&»',example:'Бүгін туған күніңіз.'};
const post={id:4665,date:'2026-12-24',media:'',local:false,text:'Түпнұсқа <b>мәтін</b>'};
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {resolve,promise}};

async function launch(t,{hash='#dictionary',approved=[],posts=[],saved=[],url='https://example.test/'}={}){
  const errors=[],vc=new VirtualConsole(),calls=[],intervals=new Map(),source={approved,posts};
  vc.on('jsdomError',e=>errors.push(e));
  const dom=new JSDOM(resource('index.html'),{
    url:url+hash,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc
  });
  const w=dom.window,doc=w.document,$=s=>doc.querySelector(s);
  t.after(()=>{
    w.close();
    assert.deepEqual(errors,[]);
    for(const {url,options} of calls){
      assert([api+'approved.json',api+'updates.json'].includes(url),url);
      assert.equal(options.credentials,'omit');
      assert.equal(options.referrerPolicy,'no-referrer');
      assert.equal(options.body,undefined);
    }
  });
  if(saved.length)w.localStorage.setItem('kk-saved',JSON.stringify(saved));
  const copied=[];
  w.navigator.clipboard={writeText:async text=>copied.push(text)};
  w.matchMedia=()=>({matches:false});
  w.scrollTo=()=>{};
  w.Element.prototype.scrollIntoView=()=>{};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;this.querySelector('[autofocus]')?.focus()};
  w.HTMLDialogElement.prototype.close=function(){this.open=false};
  w.setInterval=(fn,ms)=>{intervals.set(ms,fn);return ms};
  w.fetch=async (url,options)=>{
    calls.push({url,options});
    const data=await (url===api+'approved.json'?source.approved:source.posts);
    if(data instanceof Error)throw data;
    return data instanceof Response?data:Response.json(data);
  };
  doc.head.append=script=>{
    assert.equal(script.getAttribute('src'),'data/channelPosts.js');
    w.eval(resource('data/channelPosts.js'));
    script.onload();
  };
  for(const name of ['assets/icons.js','data/entries.js','engine.js','app.js']){
    vm.runInContext(resource(name),dom.getInternalVMContext(),{filename:name});
  }
  await tick();
  function click(selector){const el=$(selector);assert(el,selector);el.focus();el.click()}
  function type(s,value){
    const input=$(s);input.focus();input.value=value;
    input.dispatchEvent(new w.Event('input',{bubbles:true}));
  }
  function search(q){type('input[name=q]',q);$('.searchbox').requestSubmit()}
  async function go(selector){
    const event=once(w,'hashchange',{signal:AbortSignal.timeout(2000)});
    click(selector);await event;await tick();
  }
  async function refresh(rows){
    source.approved=rows;
    assert(intervals.has(60000));
    intervals.get(60000)();
    await tick();
  }
  return {w,$,doc,calls,copied,click,type,search,go,refresh,source};
}

test('New pairs are searchable and shareable, with original entries kept on an exact tie',async t=>{
  const {w,$,calls,copied,click,search,go}=await launch(t,{approved:[word,pair],posts:[post]});
  assert.deepEqual(calls.map(c=>c.url),[api+'approved.json']);
  assert.equal($('#count').textContent.replace(/\D/g,''),'1650');
  assert.equal($('.card-link').dataset.key,'m12');
  assert.equal($('.citation').href,'https://t.me/kalkastop/4665');
  for(const q of [word.bad,word.good[1],word.ru,'жолдамаңызды']){
    search(q);
    assert.equal($('.card-link').dataset.key,'m12');
  }
  search('Сынақтүсіндірме');
  assert.equal($('.card-link').dataset.key,'m11');
  search(pair.bad);
  assert.equal($('.card-link').dataset.key,'m11');
  assert($('.card-link[data-key=f1]'));
  click('.card-link');
  click('#detail [data-action=link]');
  click('#detail [data-action=copy-good]');
  assert.deepEqual(copied,['https://example.test/#dictionary?open=m11',pair.good[0]]);
  click('#detail .bookmark');
  assert.deepEqual(JSON.parse(w.localStorage.getItem('kk-saved')),['m11']);
  click('#detail [data-action=close]');
  await go('.save-nav');
  assert.equal($('.card-link').dataset.key,'m11');
  assert($('.bookmark[aria-pressed=true]'));
});

test('A delayed direct link waits for the dictionary and then its independently loaded source',async t=>{
  const words=deferred(),archive=deferred();
  const {w,$,doc,calls,refresh}=await launch(t,{hash:'#dictionary?open=m12',approved:words.promise,posts:archive.promise});
  assert($('#detail[open]'));
  await refresh(words.promise);
  assert.equal(calls.length,1);
  words.resolve([word]);
  await tick();
  assert.equal(w.location.hash,'#dictionary?open=m12');
  assert.equal(doc.activeElement,$('#detail [data-action=close]'));
  assert.equal($('#detail .good strong').textContent,'Жолдама');
  assert.equal($('#detail blockquote').textContent,word.example);
  assert($('#detail .context[open]'));
  archive.resolve([post]);
  await tick();
  assert.equal($('.source-inner .full-text').textContent,post.text);
  assert.equal($('.source-inner b'),null);
  assert($('.source-inner a[href="https://t.me/kalkastop/4665"]'));
});

test('A link opened after startup can reference a post newer than the current archive snapshot',async t=>{
  const {w,$,calls,source}=await launch(t,{hash:'#archive'});
  source.approved=[word];
  source.posts=[post];
  const changed=once(w,'hashchange',{signal:AbortSignal.timeout(2000)});
  w.location.hash='#dictionary?open=m12';
  await changed;await tick();await delay(10);
  assert.equal($('#detail[open] .source-inner .full-text').textContent,post.text);
  assert.equal(calls.filter(c=>c.url===api+'updates.json').length,2);
});

test('Saved pairs refresh in place and disappear on withdrawal without deleting local bookmarks',async t=>{
  const pending=deferred();
  const {$,w,refresh,click}=await launch(t,{hash:'#saved',saved:['m12'],approved:pending.promise,posts:[post]});
  pending.resolve([word]);await tick();
  assert.equal($('#saved-count').textContent,'1');
  assert.equal($('.card-link').dataset.key,'m12');
  click('.card-link');
  const edited={...word,good:['рұқсатнама'],why:'Жаңартылған түсіндірме'};
  await refresh([edited]);
  assert.equal($('#items .good strong').textContent,'Рұқсатнама');
  assert.equal($('#detail[open] .good strong').textContent,'Рұқсатнама');
  assert.equal($('#detail .note p').textContent,edited.why);
  assert($('#detail .context[open]'));
  await refresh([]);
  assert.equal($('#detail').open,false);
  assert.equal(w.location.hash,'#saved');
  assert($('#saved-count').hidden);
  assert.equal($('.card-link'),null);
  assert.equal($('.chip').textContent,'Сөздік (0)');
  assert.deepEqual(JSON.parse(w.localStorage.getItem('kk-saved')),['m12']);
  await refresh([word]);
  assert($('.card .bookmark[aria-pressed=true]'));
});

test('A checked draft keeps its text, caret and undo history as rules arrive, change and disappear',async t=>{
  const {$,doc,type,click,refresh}=await launch(t,{hash:'#check'});
  const draft='Мен жолқұжатша алдым. Туылған күн.';
  type('#editor',draft);click('#check');
  const editor=$('#editor');
  editor.focus();editor.setSelectionRange(2,7);
  await refresh([word,pair]);
  assert.equal($('#editor'),editor);
  assert.equal(doc.activeElement,editor);
  assert.equal(editor.value,draft);
  assert.deepEqual([editor.selectionStart,editor.selectionEnd],[2,7]);
  assert.equal($('.highlights mark').textContent,word.bad);
  assert.equal($('.suggestion .apply').textContent,word.good[0]);
  assert.equal($('.suggestion:last-child .apply').textContent,pair.good[0]);
  click('.suggestion .apply');
  assert.equal(editor.value,draft.replace(word.bad,word.good[0]));
  await refresh([{...word,good:['рұқсатнама']}]);
  click('[data-action=undo]');
  assert.equal(editor.value,draft);
  assert.equal($('.suggestion .apply').textContent,'рұқсатнама');
  $('.suggestion .apply').focus();
  await refresh([]);
  assert.equal(doc.activeElement,editor);
  assert.equal(editor.value,draft);
  assert.equal(doc.querySelectorAll('.suggestion').length,1);
  assert.equal($('.suggestion .apply').textContent,'Туған күн');
  type('#editor',draft);
  await refresh([word]);
  assert.equal($('.suggestion'),null);
  assert.equal(editor.value,draft);
});

test('Hidden tabs pause. Returning refreshes the active search and dismisses withdrawn suggestions',async t=>{
  const {w,$,doc,type,calls,refresh}=await launch(t);
  type('input[name=q]',word.bad);await delay(150);
  assert.equal($('.card-link'),null);
  Object.defineProperty(doc,'hidden',{configurable:true,value:true});
  await refresh([word]);
  assert.equal(calls.length,1);
  Object.defineProperty(doc,'hidden',{value:false});
  doc.dispatchEvent(new w.Event('visibilitychange'));await tick();
  assert.equal($('#matches [role=option]').dataset.key,word.id);
  assert.equal(doc.activeElement,$('input[name=q]'));
  await refresh([]);
  assert.equal($('.card-link'),null);
  assert($('#matches').hidden);
  assert.equal($('input[name=q]').value,word.bad);
});

test('A failed or malformed snapshot cannot erase or partially replace the last valid one',async t=>{
  const {$,refresh}=await launch(t,{approved:[word]});
  for(const invalid of [new TypeError('offline'),new Response('[]',{status:503}),new Response('not JSON'),
    {entries:[]},[pair,pair],...[
      {id:'f1'},{id:'m0'},{id:'m2" onclick="x'},{post:0},{cat:'__proto__'},{bad:''},{good:[]},
      {good:Array(9).fill('Сөз')},{why:'<svg onload="x">'},{example:'x'.repeat(401)},{ru:7}
    ].map(change=>[pair,{...word,...change}])]){
    await refresh(invalid);
    assert.equal($('.card-link').dataset.key,word.id);
    assert.equal($('.card-link[data-key=m11]'),null);
  }
});

test('Closing a pending deep link does not reopen it. Reviews stay outside quizzes.',async t=>{
  const words=deferred();
  const {w,$,click,go}=await launch(t,{hash:'#dictionary?open=m12',approved:words.promise});
  click('#detail [data-action=close]');
  words.resolve([word,pair]);await tick();
  assert.equal($('#detail').open,false);
  w.Math.random=()=>0.99999; // Stable original pool order.
  await go('#nav a[href="#quiz"]');
  assert.equal($('.quiz-panel .bookmark').dataset.key,'f1');
});

test('A portable file never starts public feed polling',async t=>{
  const {$,calls}=await launch(t,{url:'file:///Kalkasyz.html'});
  assert.equal($('.card-link').dataset.key,'f1');
  assert.deepEqual(calls,[]);
});
