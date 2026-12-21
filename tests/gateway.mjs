import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

test('Owner-only Site serves static pages, isolates credentials and blocks cross-origin decisions',async t=>{
  const site='https://private.example.test';
  const user={'oai-authenticated-user-id':'test-owner','oai-authenticated-user-email':'owner@example.test'};
  const write={...user,Origin:site,'X-Kalkasyz-Review':'1','Content-Type':'application/json'};
  const token='stand-in-for-service-secret';
  const files={};
  for(const [key,path] of [['/index.html','dist/index.html'],['/moderation','moderator/index.html'],['/moderator.js','moderator/moderator.js'],['/data/channelPosts.js','dist/data/channelPosts.js']]) {
    files[key]=['text/plain',gzipSync(readFileSync(path)).toString('base64')];
  }
  const contents=process.env.PRIVATE_BUILD ? readFileSync(process.env.PRIVATE_BUILD,'utf8') :
    readFileSync('worker/private-gateway.mjs','utf8').replace('/* BUNDLED_FILES */{}',()=>JSON.stringify(files));
  const upstream=[];
  const mf=new Miniflare(convertV4MiniflareOptions({cf:false,workers:[{
    name:'private',compatibilityDate:'2026-01-15',modules:[{type:'ESModule',path:'private.mjs',contents}],
    bindings:{MODERATION_TOKEN:token,MODERATOR_ORIGIN:site,MODERATOR_EMAIL:user['oai-authenticated-user-email']},
    async outboundService(req) {
      upstream.push({url:req.url,method:req.method,auth:req.headers.get('Authorization'),body:await req.text(),cookie:req.headers.get('Cookie'),email:req.headers.get('oai-authenticated-user-email')});
      return Response.json({posts:[],rows:[]});
    }
  }]}));
  t.after(()=>mf.dispose());
  const get=(path,headers={})=>mf.dispatchFetch(site+path,{headers});
  const data=JSON.stringify({action:'reject',id:'m2',revision:1});
  const decide=headers=>mf.dispatchFetch(site+'/api/moderation',{headers,method:'POST',body:data});
  assert.match(await (await get('/')).text(),/Калькасыз қазақ тілі/);
  assert.equal(await (await get('/data/channelPosts.js')).text(),readFileSync('dist/data/channelPosts.js','utf8'));
  for(const path of ['/moderation','/moderator.js','/api/moderation']) {
    assert.equal((await get(path)).status,403);
    assert.equal((await get(path,{...user,'oai-authenticated-user-email':'visitor@example.test'})).status,403);
  }
  for(const patch of [{Origin:'https://stranger.test'},{'X-Kalkasyz-Review':''},{'Content-Type':'text/plain'},{'Sec-Fetch-Site':'cross-site'},{'oai-authenticated-user-id':''}]) {
    assert.equal((await decide({...write,...patch})).status,403);
  }
  assert.equal(upstream.length,0);
  assert.match(await (await get('/moderation',user)).text(),/Мақұлдау/);
  const res=await get('/api/moderation?destination=evil',{...user,Cookie:'private-test'});
  assert.match(res.headers.get('Cache-Control'),/no-store/);
  assert.deepEqual(await res.json(),{rows:[],posts:[]});
  assert.equal((await decide(write)).status,200);
  assert.deepEqual(upstream,['GET','POST'].map(method=>({url:'https://kalkasyz-qazaq-tili.dkassimbekov.workers.dev/api/moderation',method,auth:'Bearer '+token,body:method==='POST'?data:'',cookie:null,email:null})));
});
