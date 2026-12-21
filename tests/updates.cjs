const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {once}=require('node:events');
const {setImmediate:tick}=require('node:timers/promises');
const {JSDOM,VirtualConsole}=require('jsdom');
const resource=name=>fs.readFileSync(path.join(__dirname,'../dist',name),'utf8');
const raw='https://kalkasyz-qazaq-tili.dkassimbekov.workers.dev/api/';
const feedURL=raw+'data/updates.json',photoURL=raw+'assets/channel/4665.jpg';
const post={id:4664,date:'2026-12-22',text:'Жаңа жазба',media:'',local:false};
const photo={id:4665,date:'2027-01-02',text:'Сынақтаңба <b>мәтін</b> & сурет',media:'photo',local:true};
const json=data=>new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}});

// Advance only the page's timers, leaving jsdom events and Node's test runner alone.
function clock(w){
  let now=w.Date.now(),seq=0;
  const tasks=new Map();
  w.Date.now=()=>now;
  for(const name of ['Timeout','Interval']){
    w['clear'+name]=id=>tasks.delete(id);
    w['set'+name]=(fn,ms,...args)=>{
      const delay=Math.max(1,Number(ms)||0);
      tasks.set(++seq,{at:now+delay,repeat:name==='Interval'?delay:0,run:()=>fn(...args)});
      return seq;
    };
  }
  return async ms=>{
    const until=now+ms;
    for(;;){
      const next=[...tasks].sort((a,b)=>a[1].at-b[1].at)[0];
      if(!next||next[1].at>until)break;
      const [id,task]=next;
      now=task.at;
      if(task.repeat)task.at+=task.repeat;else tasks.delete(id);
      task.run();await tick();
    }
    now=until;
  };
}

async function launch(t,reply,hash='#archive',useClock=false,cached=[]){
  const events=[],requests=[],vc=new VirtualConsole();
  vc.on('jsdomError',e=>events.push(e));
  const dom=new JSDOM(resource('index.html'),{
    url:'https://example.test/'+hash,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc
  });
  const w=dom.window,advance=useClock?clock(w):null;
  t.after(()=>{
    w.close();assert.deepEqual(events,[]);
    assert(requests.length,'Archive must request the updates feed');
    for(const url of requests)assert.equal(url.origin+url.pathname,feedURL);
  });
  w.localStorage.setItem('kk-archive-cache',JSON.stringify(cached));
  w.matchMedia=()=>({matches:false});
  w.scrollTo=()=>{};
  w.Element.prototype.scrollIntoView=()=>{};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
  w.HTMLDialogElement.prototype.close=function(){this.open=false};
  w.fetch=async (input,options)=>{
    assert.equal(options.credentials,'omit');
    assert.equal(options.referrerPolicy,'no-referrer');
    const url=new URL(input.url||input,w.location.href);
    if(url.href===raw+'data/approved.json')return json([]);
    requests.push(url);
    return reply(requests.length);
  };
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
  const ids=()=>Array.from(w.document.querySelectorAll('.post-title'),el=>Number(el.dataset.key.slice(1)));
  const count=()=>Number($('#count').textContent.replace(/\D/g,''));
  async function go(selector){
    const changed=once(w,'hashchange',{signal:AbortSignal.timeout(2000)});
    click(selector);await changed;await tick();
  }
  function search(q){
    const input=$('input[name=q]');
    input.value=q;
    input.dispatchEvent(new w.Event('input',{bubbles:true}));
    $('.searchbox').requestSubmit();
  }
  return {w,$,click,go,search,ids,count,advance,requests};
}

test('First archive visit merges and indexes new text and photos without rendering HTML',async t=>{
  const {w,$,click,go,search,ids,count,requests}=await launch(t,()=>json([post,photo]),'#dictionary');
  assert.equal(requests.length,0);
  await go('#nav a[href="#archive"]');
  assert.deepEqual(ids().slice(0,3),[4665,4664,4663]);
  assert.equal(count(),4535);
  assert.equal($('.post-copy').textContent,photo.text);
  assert.equal($('.post-copy b'),null);
  assert.equal($('.post-title .thumb img').src,photoURL);
  assert($('.post-links a[href="https://t.me/kalkastop/4665"]'));
  click('#year');
  click('#picker-panel [data-action=pick][data-key="2027"]');
  assert.deepEqual(ids(),[4665]);
  assert.equal(new URLSearchParams(w.location.hash.split('?')[1]).get('year'),'2027');
  search('сынақтаңба');
  assert.equal($('.post-copy mark').textContent,'Сынақтаңба');
  search('№4665');
  assert.deepEqual(ids(),[4665]);
  click('.post-title');
  assert.equal($('#detail[open] .full-text').textContent,photo.text);
  assert.equal($('#detail .full-text b'),null);
  assert.equal($('#detail .full-photo img').src,photoURL);
  click('#detail .bookmark');
  click('#detail [data-action=close]');
  await go('.save-nav');
  assert.deepEqual(ids(),[4665]);
  assert($('.post-card .bookmark[aria-pressed=true]'));
});

test('An archive deep link resolves a new post even when the feed arrives later',async t=>{
  let deliver;
  const pending=new Promise(resolve=>{deliver=resolve});
  const {$,w}=await launch(t,()=>pending,'#archive?open=p4665');
  deliver(json([photo]));
  await tick();
  assert.match($('#detail[open] .byline').textContent,/№4665/);
  assert($('#detail a[href="https://t.me/kalkastop/4665"]'));
  assert.equal(new URLSearchParams(w.location.hash.split('?')[1]).get('open'),'p4665');
});

test('The visible archive refreshes within five minutes and repeated feed items appear once',async t=>{
  const {advance,ids,count,requests}=await launch(t,n=>json(n===1?[post]:[photo,post]),'#archive',true);
  assert.equal(ids()[0],4664);
  await advance(300_000);
  assert(requests.length>=2);
  assert.deepEqual(ids().slice(0,3),[4665,4664,4663]);
  assert.equal(count(),4535);
  await advance(300_000);
  assert.equal(count(),4535);
  assert.equal(new Set(ids()).size,ids().length);
});

for(const [failure,reply] of [
  ['offline',()=>{throw new TypeError('Offline')}],
  ['HTTP failure',()=>new Response(JSON.stringify([photo]),{status:503})],
  ['duplicate ID',()=>json([post,post])],
  ['invalid JSON',()=>new Response('not JSON')],
  ['wrong shape',()=>json({posts:[photo]})],
  ['invalid record',()=>json([{...photo,id:'4665',date:'invalid'}])]
]){
  test('Bundled posts remain searchable after '+failure,async t=>{
    const {ids,count,search,$}=await launch(t,reply);
    assert.equal(count(),4533);
    assert.equal(ids()[0],4663);
    search('№4663');
    assert.deepEqual(ids(),[4663]);
    assert.equal($('.post-title .thumb img').getAttribute('src'),'assets/channel/4663.jpg');
  });
}

test('Posts saved from Cloudflare can still be searched during an outage',async t=>{
  const {ids,count,search,$}=await launch(t,()=>new Response(null,{status:503}),'#archive',false,[photo,post]);
  assert.deepEqual(ids().slice(0,3),[4665,4664,4663]);
  assert.equal(count(),4535);
  search('Жаңа жазба');
  assert.equal(ids()[0],4664);
  assert.equal($('.post-copy').textContent,post.text);
});

test('A corrected caption is reindexed without a second entry',async t=>{
  const edited={...photo,text:'Түзетілгенмәтін'};
  const {ids,count,search,$}=await launch(t,()=>json([edited,post]),'#archive',false,[photo,post]);
  assert.equal(count(),4535);
  search('Түзетілгенмәтін');
  assert.deepEqual(ids(),[4665]);
  assert.equal($('.post-copy').textContent,edited.text);
});
