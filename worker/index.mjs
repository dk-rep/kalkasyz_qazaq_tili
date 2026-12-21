import {moderate, queue} from './moderation.mjs';
export {ReviewQueue} from './moderation.mjs';
import {readPage} from './telegram.mjs';

const CHANNEL = 'https://t.me/s/kalkastop';
const BASELINE = 4663; // Last ID bundled in dist/data/channelPosts.js
const FEED = 'kalkastop:posts';
const STATUS = 'kalkastop:status';
const imageKey = id => 'kalkastop:photo:' + id;
const mime = response => response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();

async function recentPosts(cutoff) {
  // Walk back to the stored cursor, even across deleted messages and album ID gaps.
  const posts = new Map();
  let before = 0;
  for (let page = 0; page < 20; page++) {
    const response = await fetch(CHANNEL + (before ? '?before=' + before : ''), {
      redirect: 'manual', signal: AbortSignal.timeout(15000),
    });
    if (mime(response) !== 'text/html') throw new Error('Unexpected Telegram content type');
    const items = await readPage(response);
    const first = items[0].id;
    if (before && (first >= before || items.at(-1).id > before)) throw new Error('Telegram pagination stalled');
    for (const row of items) {
      if (row.id > BASELINE && !posts.has(row.id)) posts.set(row.id, row);
    }
    if (first <= cutoff) return posts;
    before = first;
  }
  throw new Error('Saved Telegram cursor was not reached');
}

async function savePhoto(kv, id, url) {
  // readPage only returns HTTPS links on Telegram CDN hosts. Never follow redirects.
  const response = await fetch(url, {redirect:'manual', signal:AbortSignal.timeout(12000)});
  const maxSize = 8 * 1024 * 1024;
  if (response.status !== 200 || mime(response) !== 'image/jpeg' || !response.body ||
      Number(response.headers.get('content-length')) > maxSize) return false;
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > maxSize) return false;
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff ||
      bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) return false;
  await kv.put(imageKey(id), bytes);
  return true;
}

async function sync(env, scheduledTime) {
  const kv=env.ARCHIVE;
  const stored = await kv.get(FEED, 'json') ?? [];
  const posts = new Map(stored.map(post => [post.id, post]));
  const cutoff = stored[0]?.id ?? BASELINE;
  // Validate all pages before writing. Missing posts remain available in the archive.
  const incoming = await recentPosts(cutoff);
  let added = 0, edited = 0, photos = 0;
  for (const {id, text, media, date, photoUrl} of incoming.values()) {
    const old = posts.get(id);
    let local = media === 'photo' && !!old?.local;
    if (photoUrl && !local && photos < 24) {
      photos++;
      try {
        local = await savePhoto(kv, id, photoUrl);
      } catch {
        // Keep the Telegram link and caption. Retry on the next overlapping page.
        console.warn('Photo unavailable', id);
      }
    }
    if (!old) added++;
    else if (old.text !== text || old.media !== media || old.date !== date || old.local !== local) edited++;
    else continue;
    posts.set(id, {id, text, media, date, local});
  }
  const rows = [...posts.values()].sort((a, b) => b.id - a.id);
  // The cursor is the head of this same snapshot. Never publish it separately.
  if (added || edited) await kv.put(FEED, JSON.stringify(rows));
  const report = {
    latestId: rows[0]?.id ?? BASELINE, count: rows.length, added, edited,
    checkedAt: new Date().toISOString(), lastCronAt: new Date(scheduledTime).toISOString(),
  };
  await kv.put(STATUS, JSON.stringify(report));
  console.log('kalkastop', report);
  // Retry the latest persisted snapshot if the last queue update failed.
  if (rows.length) await queue(env).ingest(rows);
}

const publicHeaders = {
  'Access-Control-Allow-Origin':'*',
  'X-Content-Type-Options':'nosniff',
  'Cache-Control':'no-store',
};

async function serve(request, env) {
  const path = new URL(request.url).pathname;
  if (!path.startsWith('/api/')) {
    return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', {status:404});
  }
  if (path === '/api/moderation') return moderate(request,env);
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, {status:405, headers:{...publicHeaders, Allow:'GET, HEAD'}});
  }
  const head = request.method === 'HEAD';
  if (path === '/api/data/approved.json') {
    const approved=await queue(env).published();
    return new Response(head ? null : JSON.stringify(approved), {
      headers:{...publicHeaders,'Content-Type':'application/json; charset=utf-8'},
    });
  }
  if (path === '/api/data/updates.json' || path === '/api/status.json') {
    const feed = path === '/api/data/updates.json';
    const json = await env.ARCHIVE.get(feed ? FEED : STATUS);
    const empty = feed ? '[]' : JSON.stringify({latestId:BASELINE, checkedAt:null, lastCronAt:null});
    return new Response(head ? null : json ?? empty, {
      headers:{...publicHeaders,'Content-Type':'application/json; charset=utf-8'},
    });
  }
  const photo = /^\/api\/assets\/channel\/([1-9]\d{0,14})\.jpg$/.exec(path);
  if (photo && Number(photo[1]) > BASELINE) {
    const image = await env.ARCHIVE.get(imageKey(photo[1]), 'stream');
    if (image) return new Response(head ? null : image, {
      headers:{...publicHeaders,'Content-Type':'image/jpeg','Cache-Control':'public, max-age=86400'},
    });
  }
  return new Response('Not found', {status:404,headers:publicHeaders});
}

export default {
  async scheduled(event, env) {
    await sync(env, event.scheduledTime ?? Date.now());
  },
  fetch: serve,
};
