// In-memory Workers runtime and KV. Only LIVE=1 forwards scheduled reads to Telegram.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import http from 'node:http';
import {join, resolve} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {Miniflare, convertV4MiniflareOptions} from 'miniflare';

const dir = resolve(process.env.WORKER_DIR || fileURLToPath(new URL('../worker/', import.meta.url)));
const config = JSON.parse(readFileSync(join(dir, '../wrangler.jsonc'), 'utf8'));
const jpeg = readFileSync(join(dir, '../dist/assets/channel/4663.jpg'));
const channel = 'https://t.me/s/kalkastop';
const cdn = 'https://cdn4.telesco.pe/file/';
const feed = '/api/data/updates.json', status = '/api/status.json';
const image = id => '/api/assets/channel/' + id + '.jpg';
const html = body => new Response(body, {headers:{'Content-Type':'text/html; charset=utf-8'}});
const photo = bytes => new Response(bytes, {headers:{'Content-Type':'image/jpeg'}});
function post(id, text, url='') {
  const media = url ? `<a class="tgme_widget_message_photo_wrap" style="background-image:url('${url}')"></a>` : '';
  return `<div class="tgme_widget_message_wrap"><div data-post="kalkastop/${id}">${media}
    <div class="tgme_widget_message_text">${text}</div>
    <time datetime="2026-12-21T16:00:00+00:00"></time></div></div>`;
}

async function start(t, live=false) {
  const replies = new Map(), requests = [], unexpected = [];
  const runtime = new Miniflare(convertV4MiniflareOptions({cf:false, workers:[{
    name:'archive', modulesRoot:dir,
    modules:['index.mjs','telegram.mjs','moderation.mjs','pairs.mjs','baseline.mjs'].map(file=>({type:'ESModule', path:join(dir,file)})),
    compatibilityDate:config.compatibility_date, compatibilityFlags:config.compatibility_flags,
    kvNamespaces:['ARCHIVE'],
    durableObjects:{MODERATION:{className:'ReviewQueue',useSQLite:true}},
    bindings:{MODERATION_TOKEN:'separate-temporary-test-key-without-real-access'},
    serviceBindings:{ASSETS:req=>new Response('static ' + new URL(req.url).pathname)},
    async outboundService(req) {
      const url = req.url;
      requests.push(url);
      if (req.method === 'GET') {
        if (live && (/^https:\/\/t\.me\/s\/kalkastop(?:\?before=\d+)?$/.test(url) ||
            /^https:\/\/[\w.-]+\.(?:telesco\.pe|telegram-cdn\.org|cdn-telegram\.org|telegram\.org|t\.me)\//i.test(url))) {
          return fetch(url, {redirect:'manual', signal:AbortSignal.timeout(14000)});
        }
        if (replies.has(url)) return replies.get(url)();
      }
      unexpected.push(url);
      return new Response(null, {status:403});
    },
  }]}));
  t.after(async () => {
    await runtime.dispose();
    assert.deepEqual(unexpected, [], 'Unexpected upstream request');
  });
  const worker = await runtime.getWorker();
  async function cron(outcome='ok') {
    const scheduledTime = Date.now();
    const result = await worker.scheduled({scheduledTime, cron:config.triggers.crons[0]});
    assert.equal(result.outcome, outcome);
    return new Date(scheduledTime).toISOString();
  }
  async function api(path, code=200, method='GET') {
    const response = await runtime.dispatchFetch('https://example.test'+path, {
      method, headers:{Origin:'https://other.test'},
    });
    assert.equal(response.status, code, method+' '+path);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    if (method === 'HEAD') assert.equal(await response.text(), '');
    return response;
  }
  async function read(path) {
    const response = await api(path);
    assert.match(response.headers.get('content-type'), /^application\/json/);
    return response.json();
  }
  return {runtime, cron, api, read, replies, requests};
}

test('Cron imports overlapping pages, stores JPEGs, deduplicates replays and updates captions', async t => {
  const {runtime, cron, api, read, replies, requests} = await start(t);
  assert.deepEqual(await read(feed), []);
  assert.equal((await read(status)).latestId, 4663);
  assert.equal(await (await runtime.dispatchFetch('https://example.test/style.css')).text(), 'static /style.css');
  await api('/api/unknown', 404);
  await api(image(4663), 404);
  await api(feed, 405, 'POST');
  await api(status, 405, 'PUT');
  await api(feed, 200, 'HEAD');
  assert.deepEqual(requests, []);

  const latest = post(4665,'Фото',cdn+'abc') + post(4668,'Тіл &amp; <b>сөз</b>');
  replies.set(channel, () => html(latest));
  replies.set(channel+'?before=4665', () => html(post(4663,'Бұрынғы') + post(4664,'Жаңа') + post(4665,'Ескі мәтін')));
  replies.set(cdn+'abc', () => photo(jpeg));
  const time = await cron();
  assert.deepEqual(requests, [channel, channel+'?before=4665', cdn+'abc']);
  const report = await read(status);
  assert.equal(report.lastCronAt, time);
  assert(Number.isFinite(Date.parse(report.checkedAt)));
  assert.equal(report.latestId, 4668);
  const rows = [
    {id:4668, text:'Тіл & сөз', date:'2026-12-21', media:'', local:false},
    {id:4665, text:'Фото', date:'2026-12-21', media:'photo', local:true},
    {id:4664, text:'Жаңа', date:'2026-12-21', media:'', local:false},
  ];
  assert.deepEqual(await read(feed), rows);
  const response = await api(image(4665));
  assert.equal(response.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), jpeg);
  await api(image(4665), 200, 'HEAD');
  await api(image('04665'), 404);
  await api(image(4665), 405, 'DELETE');
  await cron();
  assert.deepEqual(await read(feed), rows);
  assert.equal((await read(status)).added, 0);
  assert.equal(requests.filter(url=>url === cdn+'abc').length, 1);
  replies.set(channel, () => html(post(4665,'Жаңа мәтін',cdn+'abc')));
  await cron();
  rows[1].text = 'Жаңа мәтін';
  assert.deepEqual(await read(feed), rows);
  assert.equal((await read(status)).edited, 1);
});

test('Incomplete, duplicate or stalled older pages cannot advance the cursor or lose earlier rows', async t => {
  const {cron, read, replies} = await start(t);
  replies.set(channel, () => html(post(4663,'Бастапқы') + post(4664,'Сөз')));
  await cron();
  const previous = await read(feed), report = await read(status);
  replies.set(channel, () => html(post(4670,'Қосымша')));
  for (const older of ['<html>Login</html>', post(4664,'A')+post(4664,'B'), post(4670,'Қосымша')]) {
    replies.set(channel+'?before=4670', () => html(older));
    await cron('exception');
    assert.deepEqual(await read(feed), previous);
    assert.deepEqual(await read(status), report);
  }
  replies.set(channel+'?before=4670', () => html(post(4664,'Сөз') + post(4667,'Тіл')));
  await cron();
  assert.deepEqual((await read(feed)).map(p=>p.id), [4670,4667,4664]);
});

test('Failed, redirected and invalid images keep captions and links. A later cron can retry.', async t => {
  const {cron, api, read, replies} = await start(t);
  replies.set(channel, () => html(post(4663,'Бастапқы') + post(4665,'Фото',cdn+'retry') +
    post(4666,'Бүлінген',cdn+'truncated') + post(4667,'Сілтеме',cdn+'redirect') +
    post(4668,'Бөгде','https://cdn.telesco.pe.example/file') + post(4669,'Мәтін',cdn+'wrong-type')));
  replies.set(cdn+'retry', () => new Response(null, {status:503}));
  replies.set(cdn+'truncated', () => photo(jpeg.subarray(0,-2)));
  replies.set(cdn+'redirect', () => Response.redirect('https://example.org/image'));
  replies.set(cdn+'wrong-type', () => html(jpeg));
  await cron();
  const rows = await read(feed);
  assert.deepEqual(rows.map(row=>row.text), ['Мәтін','Бөгде','Сілтеме','Бүлінген','Фото']);
  assert(rows.every(row=>row.media === 'photo' && !row.local));
  for (const row of rows) await api(image(row.id), 404);
  replies.set(cdn+'retry', () => photo(jpeg));
  await cron();
  assert.deepEqual((await read(feed)).filter(p=>p.local).map(p=>p.id), [4665]);
  assert.deepEqual(Buffer.from(await (await api(image(4665))).arrayBuffer()), jpeg);
});

test('Optional live cron reads the public preview and serves its result', {skip:process.env.LIVE !== '1'}, async t => {
  if (http.setGlobalProxyFromEnv) t.after(http.setGlobalProxyFromEnv());
  const {cron, read, requests} = await start(t, true);
  const time = await cron();
  const rows = await read(feed), report = await read(status);
  assert.equal(requests[0], channel);
  assert.equal(report.lastCronAt, time);
  assert.equal(report.latestId, rows[0]?.id ?? 4663);
  assert(rows.every((p,i)=>p.id>4663 && (!i || p.id<rows[i-1].id)));
});

const admin='/api/moderation', published='/api/data/approved.json';
async function review(runtime, payload, expected=200) {
  const res=await runtime.dispatchFetch('https://example.test'+admin, {
    method:payload?'POST':'GET',headers:{Authorization:'Bearer separate-temporary-test-key-without-real-access','Content-Type':'application/json'},
    body:payload ? JSON.stringify(payload):undefined,
  });
  const data=await res.json();
  assert.equal(res.status,expected,data.error);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'),null);
  assert.match(res.headers.get('Cache-Control'),/no-store/);
  return data;
}

test('Private drafts, no implicit approvals, stale decisions and retries, publishing and withdrawal', async t=>{
  const {runtime,cron,replies,read,api}=await start(t);
  for (const method of ['GET','POST','OPTIONS']) {
    for (const key of ['', 'Bearer invalid']) {
      const res=await runtime.dispatchFetch('https://example.test'+admin,{method,headers:{Authorization:key,'oai-authenticated-user-id':'forged'}});
      assert.equal(res.status,403);
      assert.equal(res.headers.get('Access-Control-Allow-Origin'),null);
    }
  }
  await api(published,405,'POST');
  assert.deepEqual(await read(published),[]);
  let snapshot=await review(runtime);
  console.log('Recent source IDs in queue',snapshot.rows.map(r=>r.post));
  assert(snapshot.rows.every(r=>r.status==='pending'));
  assert(snapshot.rows.some(r=>r.post===4656));
  assert(!snapshot.rows.some(r=>r.post===4661));
  replies.set(channel,()=>html(post(4663,'Бар')+post(4664,'❌ Сынақтаңбасы<br>✅ Сынаққалам')+post(4665,'Сурет туралы жазба')));
  await cron();
  await cron();
  snapshot=await review(runtime);
  assert.equal(snapshot.rows.filter(r=>r.post===4664).length,1);
  assert(!snapshot.rows.some(r=>r.post===4665));
  const item=snapshot.rows.find(r=>r.post===4664);
  assert.equal(item.status,'pending');
  assert.deepEqual(await read(published),[]);
  await review(runtime,{action:'approve',...item,cat:'bad'},400);
  await review(runtime,{action:'approve',...item,good:[item.bad]},400);
  await review(runtime,{action:'approve',...item,bad:'<b>сынақ</b>'},400);
  const saved=(await review(runtime,{...item,action:'save',good:['Қарындаш']})).rows.find(r=>r.id===item.id);
  assert.equal(saved.status,'pending');
  await review(runtime,{...item,action:'approve'},409);
  assert.deepEqual(await read(published),[]);
  const approved=(await review(runtime,{...saved,action:'approve',post:99})).rows.find(r=>r.id===item.id);
  assert.equal(approved.status,'approved');
  const rows=await read(published);
  assert.equal(rows.length,1);
  assert.equal(rows[0].post,4664);
  assert.deepEqual(rows[0].good,['Қарындаш']);
  assert(!('revision' in rows[0]) && !('status' in rows[0]));
  replies.set(channel,()=>html(post(4663,'Бар')+post(4664,'❌ Сынақтаңбасы<br>✅ Өзгерді')));
  await cron();
  assert.deepEqual(await read(published),rows);
  const updated=(await review(runtime,{...approved,action:'approve',example:'Қарындаш.',good:['Қалам']})).rows.find(r=>r.id===item.id);
  assert.deepEqual((await read(published))[0].good,['Қалам']);
  const reopened=(await review(runtime,{...updated,action:'reopen'})).rows.find(r=>r.id===item.id);
  assert.deepEqual(await read(published),[]);
  const rejected=(await review(runtime,{...reopened,action:'reject'})).rows.find(r=>r.id===item.id);
  await cron();
  await review(runtime,{...rejected,action:'approve'},409);
  assert.equal((await review(runtime)).rows.filter(r=>r.post===4664&&r.status==='rejected').length,1);
  assert.deepEqual(await read(published),[]);
  await review(runtime,{...rejected,action:'reopen'});
  const create={action:'create',post:4665,cat:'lexical',bad:'Сынақтаңба',good:['Сынақсыз']};
  await review(runtime,{...create,post:99999999},400);
  const manual=(await review(runtime,{...create,status:'approved'})).rows.find(r=>r.post===4665);
  assert.equal(manual.status,'pending');
  await review(runtime,create,409);
  assert.deepEqual(await read(published),[]);
  const decisions=await Promise.all(['approve','reject'].map(action=>runtime.dispatchFetch('https://example.test'+admin,{
    method:'POST', headers:{Authorization:'Bearer separate-temporary-test-key-without-real-access','Content-Type':'application/json'},
    body:JSON.stringify({...manual,action}),
  })));
  assert.deepEqual(decisions.map(r=>r.status).sort(),[200,409]);
});
