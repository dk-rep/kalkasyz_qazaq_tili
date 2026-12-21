const assert = require('node:assert/strict');
const {test} = require('node:test');
const {JSDOM,VirtualConsole} = require('jsdom');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {setImmediate:tick} = require('node:timers/promises');
const resource = file=>readFileSync(join(__dirname,'../moderator',file),'utf8');
const row = {id:'m12',post:4661,status:'pending',revision:1,bad:'Жаңылыс',good:['Балама'],cat:'lexical',ru:'',why:'',example:''};
const posts = [
  {id:4665,date:'2026-12-22',text:'Сурет',media:'photo',local:true},
  {id:4663,date:'2026-12-21',text:'',media:'photo',local:true},
  {id:4661,date:'2026-12-20',text:'❌ Жаңылыс\n✅ Балама\n<img src=x onerror=alert(1)>',media:'',local:false}
];
const payload = rows=>({rows,posts,checkedAt:'2026-12-21T16:00:11.000Z'});
const response = body=>Response.json(body);
const testPhrase = 'mock passphrase with spaces for the jsdom test only';
const mockTicket = 'mock-moderation-ticket';
const ticketReply = () => response({ticket:mockTicket,expiresIn:1800});
async function open(t,reply,{auto=true,grant=ticketReply}={}) {
  const paths = [];
  const errors=[],requests=[],vc=new VirtualConsole();
  vc.on('jsdomError',e=>errors.push(e));
  const dom = new JSDOM(resource('index.html'),{url:'https://private.test/moderation',runScripts:'outside-only',virtualConsole:vc});
  t.after(()=>{dom.window.close();assert.deepEqual(errors,[])});
  const w=dom.window, $=s=>w.document.querySelector(s);
  w.fetch=async (url,options)=>{
    paths.push(url);
    assert.equal(options.credentials,'same-origin');
    assert.equal(options.cache,'no-store');
    assert.equal(options.redirect,'error');
    assert.equal(options.mode,'same-origin');
    if (url==='/api/moderation/unlock') {
      assert.equal(options.method,'POST');
      assert.equal(options.headers['X-Kalkasyz-Review'],'1');
      assert.equal(options.headers['Content-Type'],'application/json');
      assert.equal(options.headers['X-Kalkasyz-Ticket'],undefined);
      assert.deepEqual(JSON.parse(options.body),{password:testPhrase});
      return grant();
    }
    assert.equal(options.headers['X-Kalkasyz-Ticket'],mockTicket);
    if (url==='/api/moderation/lock') {
      assert.equal(options.method,'POST');
      assert.equal(options.headers['X-Kalkasyz-Review'],'1');
      assert.equal(options.headers['Content-Type'],'application/json');
      assert.deepEqual(JSON.parse(options.body),{});
      return response({});
    }
    assert.equal(url,'/api/moderation');
    if (options.method==='POST') {
      assert.equal(options.headers['X-Kalkasyz-Review'],'1');
      assert.equal(options.headers['Content-Type'],'application/json');
      requests.push(JSON.parse(options.body));
      return reply(requests.at(-1));
    }
    return reply();
  };
  w.confirm=()=>true;
  w.eval(resource('moderator.js'));
  await tick();
  async function click(s) {
    const el=$(s);
    assert(el,s);
    assert(!el.hidden && !el.disabled,s);
    el.click();
    await tick();
  }
  function input(s,value){
    const el=$(s);
    el.value=value;
    el.dispatchEvent(new w.Event('input',{bubbles:true}));
  }
  async function unlock() {
    input('#password',testPhrase);
    $('#unlock').requestSubmit();
    assert.equal($('#password').value,'');
    await tick();
  }
  if (auto) await unlock();
  return {w,$,click,input,requests,paths,unlock};
}

test('Only an explicit click approves. Drafts, source and alternate terms are preserved.',async t=>{
  const {$,click,input,requests}=await open(t,p=>response(payload(p?
    [{...row,...p,status:p.action==='approve'?'approved':'pending',revision:p.revision+1}] : [row])));
  assert.equal($('#count-pending').textContent,'1');
  assert.equal($('blockquote').textContent,posts[2].text);
  assert.equal($('blockquote img'),null);
  assert.equal($('#telegram').href,'https://t.me/kalkastop/4661');
  await click('[data-record="m12"]');
  assert($('#inbox').classList.contains('reading'));
  input('#bad','Жаңа сөз');
  input('#good','Түзету');
  await click('#more');
  input('#answers .response:last-child input','Тағы бір нұсқа');
  input('#why','Сынақ');
  $('#edit').requestSubmit();
  assert.equal(requests.length,0);
  await click('[data-action=save]');
  assert.equal(requests[0].action,'save');
  assert.deepEqual(requests[0].good,['Түзету','Тағы бір нұсқа']);
  assert.equal($('#count-approved').textContent,'0');
  await click('[data-action=approve]');
  assert.deepEqual(requests[1],{
    action:'approve',id:'m12',revision:2,post:4661,bad:'Жаңа сөз',good:['Түзету','Тағы бір нұсқа'],why:'Сынақ',ru:'',example:'',cat:'lexical'
  });
  assert.equal($('#count-approved').textContent,'1');
  assert.equal($('#count-pending').textContent,'0');
  assert.equal($('#review').hidden,true);
  await click('[data-view=approved]');
  assert.equal($('#good').value,'Түзету');
  assert.equal($('[data-action=save]').hidden,true);
  await click('[data-action=reopen]');
  assert.deepEqual(requests[2],{action:'reopen',id:'m12',revision:3});
});

test('Rejecting and reopening keep approval separate',async t=>{
  const {$,click,requests}=await open(t,p=>response(payload([{...row,status:p?.action==='reject'?'rejected':'pending',revision:p?2:1}])));
  await click('[data-action=reject]');
  assert.deepEqual(requests[0],{action:'reject',id:'m12',revision:1});
  await click('[data-view=rejected]');
  assert.equal($('#fields').disabled,true);
  assert.equal($('[data-action=approve]').hidden,true);
  await click('[data-action=reopen]');
  assert.deepEqual(requests[1],{action:'reopen',id:'m12',revision:2});
  assert(!$('#fields').disabled);
});

test('A photo without a caption can be used to create a new pending suggestion',async t=>{
  const {$,click,input,requests}=await open(t,p=>response(payload(p?[{...row,...p,id:'m13'}]:[])));
  assert(!$('#empty-list').hidden);
  await click('#new');
  assert.equal($('#picture img').src,'https://kalkasyz-qazaq-tili.dkassimbekov.workers.dev/api/assets/channel/4665.jpg');
  input('#search','№4663');
  assert.equal($('#records').childElementCount,1);
  await click('[data-record="4663"]');
  assert.equal($('#picture img').src,'https://private.test/assets/channel/4663.jpg');
  input('#bad','Бастапқы');
  input('#good','Балама');
  assert($('[data-action=approve]').hidden);
  await click('[data-action=create]');
  assert.deepEqual(requests[0],{action:'create',post:4663,bad:'Бастапқы',good:['Балама'],why:'',example:'',ru:'',cat:'lexical'});
  assert.equal($('#count-pending').textContent,'1');
  assert.equal($('#count-approved').textContent,'0');
});

test('A stale tab or failed submission retains unsaved changes. No duplicate requests.',async t=>{
  let send;
  const {$,input,requests}=await open(t,p=>p?new Promise(resolve=>send=resolve):response(payload([row])));
  input('#bad','Сынақ');
  const button=$('[data-action=approve]');
  button.click();
  assert.equal(button.disabled,true);
  button.click();
  assert.equal(requests.length,1);
  send(Response.json({error:'Жазба өзгерді.'},{status:409}));
  await tick();
  assert($('#warning').textContent.includes('Жазба өзгерді.'));
  assert.equal(button.disabled,false);
  assert.equal($('#bad').value,'Сынақ');
  assert.equal($('#count-approved').textContent,'0');
});

test('Access denied does not expose a form. Retry restores the queue.',async t=>{
  let attempts=0;
  const {$,unlock}=await open(t,()=>attempts++?response(payload([row])):new Response(null,{status:403}));
  assert($('#inbox').hidden);
  assert.match($('#gate-error').textContent,/сайт иесі/);
  assert(!$('#gate').hidden);
  await unlock();
  assert(!$('#inbox').hidden);
  assert.equal($('#bad').value,row.bad);
});

test('Start locked. Showing or pasting a password never triggers a request. Lock removes all draft data.',async t=>{
  const {w,$,paths,input,unlock,click}=await open(t,()=>response(payload([row])),{auto:false});
  assert.deepEqual(paths,[]);
  assert($('#workspace').hidden && $('#lock').hidden && !$('#gate').hidden);
  assert.equal($('#password').autocomplete,'current-password');
  input('#password',testPhrase);
  await click('#reveal');
  assert.equal($('#password').type,'text');
  assert.deepEqual(paths,[]);
  await unlock();
  assert($('#gate').hidden && !$('#lock').hidden && !$('#workspace').hidden);
  assert.equal($('#password').type,'password');
  assert.equal($('#good').value,'Балама');
  input('#bad','Түзету');
  await click('#lock');
  assert.deepEqual(paths,['/api/moderation/unlock','/api/moderation','/api/moderation/lock']);
  assert(!$('#gate').hidden && $('#workspace').hidden);
  assert.equal($('#bad').value,'');
  assert.equal($('#good'),null);
  assert.equal($('#count-pending').textContent,'');
  assert.equal($('blockquote').textContent,'');
  assert.equal($('#records').childElementCount,0);
  assert.equal($('#telegram').getAttribute('href'),null);
  assert.equal(w.localStorage.length + w.sessionStorage.length,0);
  for (const value of [mockTicket,testPhrase,row.bad,row.good[0]]) {
    assert(!w.document.body.outerHTML.includes(value));
    assert(!w.location.href.includes(value));
  }
});

test('Bad password, rate limit, owner denial and service failure keep the queue locked',async t=>{
  const statuses=[401,429,403,503];
  const {paths,$,unlock}=await open(t,()=>response(payload([row])),{
    auto:false,grant:()=>Response.json({error:'Кіру шектелді.'},{status:statuses.shift()})
  });
  for(let n=1;n<=4;n++) {
    await unlock();
    assert($('#workspace').hidden && !$('#gate').hidden && !$('#password').disabled);
    assert.equal($('#gate-error').textContent,'Кіру шектелді.');
    assert.equal(paths.length,n);
    assert.equal(paths.at(-1),'/api/moderation/unlock');
  }
});

test('A frozen page cannot resume a session. A late reply after pagehide does not open the queue.',async t=>{
  let grant;
  const {w,$,unlock,paths}=await open(t,()=>response(payload([row])),{auto:false,grant:()=>new Promise(resolve=>{grant=resolve})});
  await unlock();
  w.dispatchEvent(new w.Event('pagehide'));
  grant(ticketReply());
  await tick();
  assert.deepEqual(paths,['/api/moderation/unlock']);
  assert($('#workspace').hidden && !$('#gate').hidden);
  assert.equal($('#password').value,'');
});

test('An outstanding edit response cannot undo a lock or restore a previous selection after unlocking',async t=>{
  let send;
  const {w,$,click,unlock}=await open(t,p=>p?new Promise(resolve=>{send=resolve}):response(payload([row])));
  await click('[data-action=save]');
  await click('#lock');
  await unlock();
  send(response(payload([{...row,bad:'Кешікті'}])));
  await tick();
  assert.equal($('#bad').value,row.bad);
  w.dispatchEvent(new w.Event('pagehide'));
  assert($('#workspace').hidden && !$('#gate').hidden);
  assert.equal($('#bad').value,'');
});

test('Thirty minute deadline re-locks the queue when a background tab resumes',async t=>{
  const {w,$}=await open(t,()=>response(payload([row])));
  w.Date.now=()=>Date.now()+1801*1000;
  w.document.dispatchEvent(new w.Event('visibilitychange'));
  assert($('#workspace').hidden && !$('#gate').hidden);
  assert.equal($('#bad').value,'');
  assert.match($('#gate-error').textContent,/аяқталды/);
});

test('A rejected ticket on a write clears the queue too',async t=>{
  const {$,click}=await open(t,p=>p?new Response(null,{status:401}):response(payload([row])));
  await click('[data-action=approve]');
  assert($('#workspace').hidden && !$('#gate').hidden);
  assert.equal($('#bad').value,'');
  assert.equal($('#records').childElementCount,0);
});
