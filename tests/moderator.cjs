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
async function open(t,reply) {
  const errors=[],requests=[],vc=new VirtualConsole();
  vc.on('jsdomError',e=>errors.push(e));
  const dom = new JSDOM(resource('index.html'),{url:'https://private.test/moderation',runScripts:'outside-only',virtualConsole:vc});
  t.after(()=>{dom.window.close();assert.deepEqual(errors,[])});
  const w=dom.window, $=s=>w.document.querySelector(s);
  w.fetch=async (url,options)=>{
    assert.equal(url,'/api/moderation');
    assert.equal(options.credentials,'same-origin');
    assert.equal(options.cache,'no-store');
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
  return {w,$,click,input,requests};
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
  const {$,click}=await open(t,()=>attempts++?response(payload([row])):new Response(null,{status:403}));
  assert($('#inbox').hidden);
  assert.match($('#notice').textContent,/сайт иесі/);
  await click('#refresh');
  assert(!$('#inbox').hidden);
  assert.equal($('#bad').value,row.bad);
});
