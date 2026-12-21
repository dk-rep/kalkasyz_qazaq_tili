import assert from 'node:assert/strict';
import {after, test} from 'node:test';
import {execFileSync} from 'node:child_process';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

const worker = new Miniflare(convertV4MiniflareOptions({
  workers:[{name:'parse',modules: [
    {type:'ESModule', path:'worker/parse-preview.mjs', contents:`
      import {readPage} from './telegram.mjs';
      export default {
        async fetch(request) {
          try {
            const data = new Response(request.body, {headers:{'Content-Type':'text/html; charset=utf-8'}});
            return Response.json(await readPage(data));
          } catch(error) {
            return new Response(error.message, {status:422});
          }
        }
      }
    `},
    {type:'ESModule', path:'worker/telegram.mjs'},
  ], compatibilityDate:'2025-08-01'}], cf:false, verbose:false,
}));
after(async () => worker.dispose());

async function parse(html) {
  const result = await worker.dispatchFetch('https://example.test/', {method:'POST', body:html});
  if (!result.ok) throw new Error(await result.text());
  return result.json();
}
function post(id, body, channel='kalkastop', stamp='2026-02-18T23:01:00-05:00') {
  return `<div class="tgme_widget_message_wrap"><div data-post="${channel}/${id}">${body}
    <span class="tgme_widget_message_views">40</span>
    <a class="tgme_widget_message_date"><time datetime="${stamp}">10:30</time></a>
  </div></div>`;
}
const text = markup => '<div class="tgme_widget_message_text js-message_text">' + markup + '</div>';
const photo = url => '<a class="tgme_widget_message_photo_wrap js-message_photo" style="background-image:url(\'' + url + '\')"></a>';

test('Only public kalkastop IDs, oldest first. Preserve visible link text and original day.', async () => {
  const html = post(13, text('secret'), 'other') +
    post(12, text('Кітап <b>пен</b> <a href="https://example.test">қалам</a><br> &amp; &lt; &amp;lt; &quot; &nbsp;&#x1F4DA;&#33;')) +
    post(7, text('Тіл') + '<div class="tgme_widget_message_link_preview">Ignored</div>');
  assert.deepEqual(await parse(html), [
    {id:7, date:'2026-02-18', text:'Тіл', media:'web_page', photoUrl:''},
    {id:12, date:'2026-02-18', text:'Кітап пен қалам\n & < &lt; " \u00a0📚!', media:'', photoUrl:''},
  ]);
});

test('Photo captions, albums, video priority, and safe CDN hosts', async () => {
  const safe = 'https://cdn4.telesco.pe/img?x=3&amp;y=4';
  const html = post(4, photo(safe)+photo(safe+'z')+text('Сурет')) +
    post(9, photo('https://cdn.telesco.pe.example/foo')) +
    post(10, photo('http://cdn4.telesco.pe/foo')) +
    post(11, photo(safe)+'<div class="tgme_widget_message_video_player"></div>');
  const rows = await parse(html);
  assert.deepEqual(rows[0], {id:4,date:'2026-02-18',media:'photo',text:'Сурет',photoUrl:safe.replace('&amp;', '&')});
  assert.deepEqual(rows.slice(1).map(p=>[p.media,p.photoUrl]), [['photo',''], ['photo',''], ['video','']]);
});

test('Voice, audio, file, sticker, unsupported posts, poll questions', async () => {
  const html = ['voice','audio','document','sticker','error'].map((type,i)=>
    post(i+1, '<div class="tgme_widget_message_'+type+'_wrap"></div>')).join('') +
    post(6, '<div class="tgme_widget_message_poll"><div class="tgme_widget_message_poll_question">Қалай?</div></div>');
  const rows = await parse(html);
  assert.deepEqual(rows.map(p=>p.media),['audio','audio','document','sticker','other','poll']);
  assert.equal(rows.at(-1).text,'Қалай?');
});

test('Reject missing, incomplete and duplicate posts or invalid dates, with no partial success', async () => {
  const valid = post(88, text('valid'));
  for (const html of ['<html></html>', valid + valid, valid + post(4,''), valid.slice(0, -15),
                      post(5,text('x'),'kalkastop','2026-02-30'), post(4,text('x'.repeat(16385)))]) {
    await assert.rejects(parse(html));
  }
});

test('Live channel and older albums and polls', {skip: !process.env.LIVE}, async () => {
  for (const page of ['', '?before=3501', '?before=3013']) {
    const html = execFileSync('curl', ['-fsS','--max-time','25','https://t.me/s/kalkastop'+page]);
    const rows = await parse(html);
    assert(rows.length>0 && rows.length===Array.from(html.toString().matchAll(/data-post="kalkastop\/\d+"/g)).length);
    assert(rows.every((p,i)=>!i || p.id>rows[i-1].id));
    assert(rows.filter(p=>p.media==='photo').every(p=>p.photoUrl.startsWith('https://')));
    if(page==='?before=3501')assert.equal(rows.find(p=>p.id===3491)?.text,'Күлейін бе, жылайын ба?');
    if(page==='?before=3013')assert(rows.some(p=>p.media==='video'));
    console.log('Parsed',rows.length,'posts',rows[0].id,'…',rows.at(-1).id,rows.at(-1).date);
  }
});
