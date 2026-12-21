import {DurableObject} from 'cloudflare:workers';
import {extractPairs, normalizeTerm} from './pairs.mjs';
import {recent, existing} from './baseline.mjs';

const categories = new Set(['lexical','phrase','grammar','bureaucratic','word-order','spelling','style']);
const invalid = (error, status=400) => ({status, body:{error}});
const conflict = () => invalid('Жазба өзгерді. Бетті жаңартып, қайта тексеріңіз.',409);
const duplicate = () => invalid('Бұл тіркес сөздікте немесе тексеру тізімінде бар.',409);
const clean = s => typeof s==='string' ? s.normalize('NFC').replace(/\s+/gu,' ').trim() : '';
const checkable = /^[\p{L}\p{N}]+(?:[- ][\p{L}\p{N}]+)*$/u;
function fields(input) {
  const {cat} = input;
  const bad = clean(input.bad);
  const good = Array.isArray(input.good) ? input.good.map(clean) : [];
  const why = clean(input.why), example = clean(input.example), ru = clean(input.ru);
  if (!categories.has(cat) || !checkable.test(bad) || bad.length>160 ||
      !/\p{L}/u.test(bad) || !good.length || good.length>8 ||
      good.some(s=>!/\p{L}/u.test(s) || s.length>160) ||
      why.length>800 || example.length>400 || ru.length>240) return null;
  if (new Set([bad,...good].map(normalizeTerm)).size !== good.length+1) return null;
  if ([bad,...good,why,example,ru].some(v=>/[\p{Cc}\p{Cf}<>]/u.test(v))) return null;
  return {cat,bad,good,why,example,ru};
}
function alreadyBundled(bad, good) {
  const variants=existing[normalizeTerm(bad)];
  return Array.isArray(variants) && good.every(v=>variants.includes(normalizeTerm(v)));
}
const entry = row => ({id:'m'+row.id,post:row.post,...JSON.parse(row.fields)});

// One SQLite-backed object serializes the channel's decisions. A version check
// rejects stale tabs, including after someone edits a draft on another device.
export class ReviewQueue extends DurableObject {
  constructor(ctx,env) {
    super(ctx,env);
    this.sql=ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS sources (id INTEGER PRIMARY KEY, body TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS reviews (id INTEGER PRIMARY KEY, post INTEGER NOT NULL, original TEXT, term TEXT NOT NULL, fields TEXT NOT NULL, status TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1, changed INTEGER NOT NULL, UNIQUE(post,original))');
    this.sql.exec("CREATE UNIQUE INDEX IF NOT EXISTS one_approval ON reviews(term) WHERE status='approved'");
    if (!this.sql.exec('SELECT 1 FROM sources WHERE id=?',recent[0].id).toArray().length) this.ingest(recent);
  }

  ingest(posts) {
    // Never change an editor's decision or republish a correction automatically.
    return this.ctx.storage.transactionSync(()=>{
      let added=0;
      for (const post of posts) {
        const source = JSON.stringify(post);
        const old = this.sql.exec('SELECT body FROM sources WHERE id=?',post.id).toArray()[0];
        if (old?.body===source) continue;
        this.sql.exec('INSERT OR REPLACE INTO sources(id,body) VALUES(?,?)',post.id,source);
        if (old) this.sql.exec("UPDATE reviews SET revision=revision+1 WHERE post=? AND status='pending'",post.id);
        for (const suggestion of extractPairs(post.text)) {
          const term = normalizeTerm(suggestion.bad);
          if (!term || alreadyBundled(suggestion.bad,suggestion.good)) continue;
          if (this.sql.exec('SELECT 1 FROM reviews WHERE term=? OR (post=? AND original=?) LIMIT 1',
              term,post.id,term).toArray().length) continue;
          const draft={bad:suggestion.bad,good:suggestion.good,cat:term.includes(' ')?'phrase':'lexical',
                       ru:suggestion.ru||'',why:'',example:''};
          this.sql.exec("INSERT INTO reviews(post,original,term,fields,status,changed) VALUES(?,?,?,?,'pending',?)",
            post.id,term,term,JSON.stringify(draft),Date.now());
          added++;
        }
      }
      return added;
    });
  }

  published() {
    return this.sql.exec("SELECT id,post,fields FROM reviews WHERE status='approved' ORDER BY changed DESC, id DESC").toArray().map(entry);
  }

  list() {
    const rows=this.sql.exec('SELECT id,post,status,fields,revision FROM reviews ORDER BY post DESC, id DESC')
      .toArray().map(row=>({...entry(row),status:row.status,revision:row.revision}));
    const posts=this.sql.exec('SELECT body FROM sources ORDER BY id DESC').toArray().map(r=>JSON.parse(r.body));
    return {rows,posts};
  }

  decide(input) {
    return this.ctx.storage.transactionSync(()=>{
      if (!input || typeof input!=='object') return invalid('Өтінішті тексеріңіз.');
      const {action,revision,post}=input;
      if (!['approve','reject','save','reopen','create'].includes(action)) return invalid('Белгісіз әрекет.');
      const isNew=action==='create';
      const id = typeof input.id==='string' && /^m[1-9]\d{0,13}$/.test(input.id) ? Number(input.id.slice(1)) : 0;
      const row=!isNew && this.sql.exec('SELECT * FROM reviews WHERE id=?',id).toArray()[0];
      if (isNew) {
        if (!Number.isSafeInteger(post) || !this.sql.exec('SELECT 1 FROM sources WHERE id=?',post).toArray().length)
          return invalid('Мұрағаттан жазбаны таңдаңыз.');
      } else {
        if (!row || row.revision!==revision) return conflict();
        const allowed={pending:['approve','reject','save'],approved:['reopen','approve'],rejected:['reopen']};
        if (!allowed[row.status].includes(action)) return conflict();
      }
      const now=Date.now();
      if (action==='reopen' || action==='reject') {
        const status=action==='reopen'?'pending':'rejected';
        this.sql.exec('UPDATE reviews SET status=?,revision=revision+1,changed=? WHERE id=?',status,now,id);
      } else {
        const data=fields(input);
        if (!data) return invalid('Бастапқы нұсқада тек әріп, сан, бос орын және дефис болсын. Бір-бірінен бөлек баламаларды енгізіңіз.');
        const term=normalizeTerm(data.bad);
        if (alreadyBundled(data.bad,data.good) ||
            this.sql.exec("SELECT 1 FROM reviews WHERE term=? AND id<>? AND status<>'rejected' LIMIT 1",term,isNew?0:id).toArray().length)
          return duplicate();
        if (isNew) {
          this.sql.exec("INSERT INTO reviews(post,term,fields,status,changed) VALUES(?,?,?,'pending',?)",
            post,term,JSON.stringify(data),now);
        } else {
          const status=action==='approve'?'approved':'pending';
          this.sql.exec('UPDATE reviews SET term=?,fields=?,status=?,changed=?,revision=revision+1 WHERE id=?',
            term,JSON.stringify(data),status,now,id);
        }
      }
      return {status:200,body:this.list()};
    });
  }
}

export const queue = env => env.MODERATION.getByName('kalkastop-v1');
const lockedHeaders={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
function authenticated(request,secret) {
  if (!secret || secret.length<32) return false;
  const encode = new TextEncoder();
  const auth=encode.encode(request.headers.get('Authorization')||'');
  const expected=encode.encode('Bearer '+secret);
  return auth.length===expected.length && crypto.subtle.timingSafeEqual(auth,expected);
}

export async function moderate(request,env) {
  if (!authenticated(request,env.MODERATION_TOKEN)) return new Response(null,{status:403,headers:lockedHeaders});
  const reply = (body,status=200) => Response.json(body,{status,headers:lockedHeaders});
  const db=queue(env);
  let result;
  if (request.method==='GET') {
    result={body:await db.list(),status:200};
  } else if (request.method==='POST') {
    if (request.headers.get('Content-Type')!=='application/json') return reply({},415);
    const raw=await request.text();
    if(raw.length>12000) return reply({},413);
    let payload;
    try { payload=JSON.parse(raw); } catch { return reply({},400); }
    result=await db.decide(payload);
  } else return reply({},405);
  if (result.status===200) {
    const status=await env.ARCHIVE.get('kalkastop:status','json');
    result.body.checkedAt=status?.checkedAt??null;
  }
  return reply(result.body,result.status);
}
