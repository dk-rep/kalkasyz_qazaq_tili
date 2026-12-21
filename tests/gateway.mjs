import {randomBytes,createHash} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

test('Owner-only Site serves static pages, isolates credentials and blocks cross-origin decisions',async t=>{
  const site='https://private.example.test';
  const user={'oai-authenticated-user-id':'test-owner','oai-authenticated-user-email':'owner@example.test'};
  const write={...user,Origin:site,'X-Kalkasyz-Review':'1','Content-Type':'application/json'};
  const token='stand-in-for-service-secret';
  const password=randomBytes(36).toString('base64url');
  const verifier=createHash('sha256').update(password).digest('hex');
  const files={};
  for(const [key,path] of [['/index.html','dist/index.html'],['/moderation','moderator/index.html'],['/moderator.js','moderator/moderator.js'],['/data/channelPosts.js','dist/data/channelPosts.js']]) {
    files[key]=['text/plain',gzipSync(readFileSync(path)).toString('base64')];
  }
  const contents=process.env.PRIVATE_BUILD ? readFileSync(process.env.PRIVATE_BUILD,'utf8') :
    readFileSync('worker/private-gateway.mjs','utf8').replace('/* BUNDLED_FILES */{}',()=>JSON.stringify(files));
  const upstream=[];
  const mf=new Miniflare(convertV4MiniflareOptions({cf:false,workers:[{
    name:'private',compatibilityDate:'2026-01-15',modules:[{type:'ESModule',path:'private.mjs',contents}],
    d1Databases:['DB'],
    bindings:{REVIEW_PASSWORD_SHA256:verifier,MODERATION_TOKEN:token,MODERATOR_ORIGIN:site,MODERATOR_EMAIL:user['oai-authenticated-user-email']},
    async outboundService(req) {
      upstream.push({url:req.url,method:req.method,auth:req.headers.get('Authorization'),body:await req.text(),cookie:req.headers.get('Cookie'),ticket:req.headers.get('X-Kalkasyz-Ticket'),email:req.headers.get('oai-authenticated-user-email')});
      return Response.json({posts:[],rows:[]});
    }
  }]}));
  t.after(()=>mf.dispose());
  const db=await mf.getD1Database('DB','private');
  assert.equal((await mf.dispatchFetch(site+'/api/review-ready')).status,503);
  const directory=process.env.PRIVATE_BUILD ? join(dirname(process.env.PRIVATE_BUILD),'../drizzle') : 'drizzle';
  const {entries}=JSON.parse(readFileSync(join(directory,'meta/_journal.json'),'utf8'));
  for(const migration of entries){
    const sql=readFileSync(join(directory,migration.tag+'.sql'),'utf8');
    for(const statement of sql.split('--> statement-breakpoint')) await db.prepare(statement.trim()).run();
  }
  assert.equal((await mf.dispatchFetch(site+'/api/review-ready')).status,204);
  const get=(path,headers={})=>mf.dispatchFetch(site+path,{headers});
  const data=JSON.stringify({action:'reject',id:'m2',revision:1});
  const decide=headers=>mf.dispatchFetch(site+'/api/moderation',{headers,method:'POST',body:data});
  assert.match(await (await get('/')).text(),/Калькасыз қазақ тілі/);
  assert.equal(await (await get('/data/channelPosts.js')).text(),readFileSync('dist/data/channelPosts.js','utf8'));
  for(const path of ['/moderation','/moderator.js','/api/moderation','/api/moderation/unlock','/api/moderation/lock']) {
    assert.equal((await get(path)).status,403);
    assert.equal((await get(path,{...user,'oai-authenticated-user-email':'visitor@example.test'})).status,403);
  }
  for(const patch of [{Origin:'https://stranger.test'},{'X-Kalkasyz-Review':''},{'Content-Type':'text/plain'},{'Sec-Fetch-Site':'cross-site'},{'oai-authenticated-user-id':''}]) {
    assert.equal((await decide({...write,...patch})).status,403);
  }
  assert.equal(upstream.length,0);
  assert.match(await (await get('/moderation',user)).text(),/Мақұлдау/);
  const unlock=(pass,patch={})=>mf.dispatchFetch(site+'/api/moderation/unlock',{
    method:'POST',headers:{...write,...patch},body:JSON.stringify({password:pass})
  });
  const lock=key=>mf.dispatchFetch(site+'/api/moderation/lock',{
    method:'POST',headers:{...write,'X-Kalkasyz-Ticket':key},body:'{}'
  });
  assert.equal((await get('/api/moderation',user)).status,401);
  assert.equal((await decide(write)).status,401);
  assert.equal((await get('/api/moderation/unlock',user)).status,405);
  assert.equal((await unlock(password,{Origin:'https://other.test'})).status,403);
  assert.equal((await unlock(password,{'oai-authenticated-user-email':'other@example.test'})).status,403);
  for(let i=0;i<5;i++) assert.equal((await unlock('wrong')).status,401);
  assert.equal((await unlock(password)).status,429);
  await db.prepare('UPDATE review_attempts SET reset_at=0').run();
  const grant=await unlock(password);
  assert.equal(grant.status,200);
  assert.match(grant.headers.get('Cache-Control'),/no-store/);
  const {ticket,expiresIn}=await grant.json();
  assert.equal(expiresIn,1800);
  assert.match(ticket,/^[a-f0-9]{64}$/);
  assert.equal((await db.prepare('SELECT COUNT(*) FROM review_attempts').first('COUNT(*)')),0);
  const stored=await db.prepare('SELECT * FROM review_grants').first();
  assert.notEqual(stored.token_digest,ticket);
  assert(stored.expires_at>Date.now()+1790_000 && stored.expires_at<=Date.now()+1800_000);
  const access={...user,'X-Kalkasyz-Ticket':ticket};
  assert.equal((await get('/api/moderation',{...access,'oai-authenticated-user-id':'different-session-owner'})).status,401);
  assert.equal((await decide({...write,'X-Kalkasyz-Ticket':ticket,Origin:'https://other.test'})).status,403);
  assert.equal(upstream.length,0);
  const res=await get('/api/moderation?destination=evil',{...access,Cookie:'private-test'});
  assert.match(res.headers.get('Cache-Control'),/no-store/);
  assert.deepEqual(await res.json(),{rows:[],posts:[]});
  assert.equal((await decide({...write,...access})).status,200);
  const second=await (await unlock(password)).json();
  assert.notEqual(second.ticket,ticket);
  assert.equal((await lock(ticket)).status,200);
  assert.equal((await get('/api/moderation',access)).status,401);
  assert.equal((await decide({...write,...access})).status,401);
  assert.equal(await db.prepare('SELECT COUNT(*) FROM review_grants').first('COUNT(*)'),1);
  await db.prepare('UPDATE review_grants SET expires_at=0').run();
  assert.equal((await get('/api/moderation',{...user,'X-Kalkasyz-Ticket':second.ticket})).status,401);
  assert.deepEqual(upstream,['GET','POST'].map(method=>({url:'https://kalkasyz-qazaq-tili.dkassimbekov.workers.dev/api/moderation',method,auth:'Bearer '+token,body:method==='POST'?data:'',cookie:null,ticket:null,email:null})));
});
