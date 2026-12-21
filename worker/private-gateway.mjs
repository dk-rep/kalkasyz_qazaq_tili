// Only the owner-private Sites build has this entry point. Cloudflare's public
// Worker never serves the management interface or receives the visitor's identity.
const assets = /* BUNDLED_FILES */{};
const endpoint = 'https://kalkasyz-qazaq-tili.dkassimbekov.workers.dev/api/moderation';
const privateHeaders={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const fail=(status,error)=>Response.json({error},{status,headers:privateHeaders});

function isOwner(request,env) {
  // The Sites dispatcher supplies the signed-in identity. Service callers have none.
  const id=request.headers.get('oai-authenticated-user-id');
  const email=request.headers.get('oai-authenticated-user-email');
  return !!id && !!email && !!env.MODERATOR_EMAIL &&
    email.toLowerCase()===env.MODERATOR_EMAIL.toLowerCase();
}

// This is a second check for the owner, scoped only to the moderation API.
// The verifier is for a 48-character machine-generated, high-entropy password.
const grantSeconds=30*60;
const attemptWindow=10*60*1000;
const encode=new TextEncoder();
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const digest=async value=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',encode.encode(value))));
const grantDigest=(owner,verifier,ticket)=>digest(JSON.stringify(['review-v1',owner,verifier,ticket]));
const json=data=>Response.json(data,{headers:privateHeaders});

async function unlock(request,env,owner,verifier) {
  if (Number(request.headers.get('Content-Length'))>1024) return fail(413,'Сұрау тым ұзын.');
  const raw=await request.text();
  if (raw.length>1024) return fail(413,'Сұрау тым ұзын.');
  let input;
  try { input=JSON.parse(raw); } catch { return fail(400,'Құпиясөзді енгізіңіз.'); }
  if (typeof input?.password!=='string') return fail(400,'Құпиясөзді енгізіңіз.');

  // Reserve attempts atomically, including requests from multiple devices.
  const now=Date.now();
  const attempt=await env.DB.prepare(
    'INSERT INTO review_attempts(owner_key, attempts, reset_at) VALUES(?1, 1, ?2) '+
    'ON CONFLICT(owner_key) DO UPDATE SET '+
    'attempts=CASE WHEN reset_at<=?3 THEN 1 ELSE attempts+1 END, '+
    'reset_at=CASE WHEN reset_at<=?3 THEN excluded.reset_at ELSE reset_at END '+
    'WHERE attempts<5 OR reset_at<=?3 RETURNING attempts'
  ).bind(owner,now+attemptWindow,now).first();
  if (!attempt) return fail(429,'Кіру әрекеті тым көп. 10 минуттан кейін қайталаңыз.');
  const given=await digest(input.password);
  if (!crypto.subtle.timingSafeEqual(encode.encode(given),encode.encode(verifier))) {
    return fail(401,'Құпиясөз қате. Қайта енгізіңіз.');
  }

  const ticket=hex(crypto.getRandomValues(new Uint8Array(32)));
  const key=await grantDigest(owner,verifier,ticket);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM review_attempts WHERE owner_key=?').bind(owner),
    env.DB.prepare('DELETE FROM review_grants WHERE expires_at<=?').bind(now),
    env.DB.prepare('INSERT INTO review_grants(token_digest,expires_at) VALUES(?,?)').bind(key,now+grantSeconds*1000),
  ]);
  return json({ticket,expiresIn:grantSeconds});
}

async function moderationAPI(request,env,path) {
  const {method}=request;
  const action=path.slice('/api/moderation'.length);
  if (method!=='POST' && (method!=='GET' || action)) return fail(405,'Рұқсат етілмеген әрекет.');
  if (method==='POST' && (!env.MODERATOR_ORIGIN ||
      request.headers.get('Origin')!==env.MODERATOR_ORIGIN ||
      request.headers.get('X-Kalkasyz-Review')!=='1' ||
      request.headers.get('Content-Type')?.split(';')[0]!=='application/json' ||
      ![null,'same-origin'].includes(request.headers.get('Sec-Fetch-Site'))))
    return fail(403,'Осы бетті қайта ашыңыз.');

  const verifier=env.REVIEW_PASSWORD_SHA256;
  const unavailable=()=>fail(503,'Кіру қызметі уақытша қолжетімсіз. Кейінірек қайталаңыз.');
  if (!env.DB || !env.MODERATION_TOKEN || !/^[a-f0-9]{64}$/.test(verifier||'')) return unavailable();
  try {
    const owner=await digest(request.headers.get('oai-authenticated-user-id'));
    if (action==='/unlock') return await unlock(request,env,owner,verifier);
    const ticket=request.headers.get('X-Kalkasyz-Ticket');
    const locked=()=>fail(401,'Құпиясөзді қайта енгізіңіз.');
    if (!/^[a-f0-9]{64}$/.test(ticket||'')) return locked();
    const key=await grantDigest(owner,verifier,ticket);
    if (action==='/lock') {
      await env.DB.prepare('DELETE FROM review_grants WHERE token_digest=?').bind(key).run();
      return json({locked:true});
    }
    const valid=await env.DB.prepare('SELECT 1 FROM review_grants WHERE token_digest=? AND expires_at>?')
      .bind(key,Date.now()).first();
    if (!valid) return locked();
    return await review(request,env);
  } catch {
    return unavailable();
  }
}

async function review(request,env) {
  const {method}=request;
  let body;
  if (method==='POST') {
    if (Number(request.headers.get('Content-Length'))>24000) return fail(413,'Мәтін тым ұзын.');
    body=await request.text();
    if (body.length>12000) return fail(413,'Мәтін тым ұзын.');
  }
  // Fixed destination and fresh headers: no cookies, visitor headers or query strings.
  try {
    const result=await fetch(endpoint,{method,body,redirect:'manual',signal:AbortSignal.timeout(16000),
      headers:{Authorization:'Bearer '+env.MODERATION_TOKEN,'Content-Type':'application/json'}});
    if ([200,400,409,413].includes(result.status) && result.headers.get('Content-Type')?.startsWith('application/json')) {
      return new Response(result.body,{status:result.status,headers:{...privateHeaders,'Content-Type':'application/json; charset=utf-8'}});
    }
  } catch { /* Keep provider details and credentials server-side. */ }
  return fail(502,'Қазір тізімді жаңарту мүмкін емес. Қайталап көріңіз.');
}

export default {
  async fetch(request,env) {
    const path=new URL(request.url).pathname;
    // This Site only allows the owner and its service callers. No identifiers,
    // credentials, queue content or user activity are included in the check.
    if (path==='/api/review-ready' && request.method==='GET') {
      try {
        if (!env.MODERATION_TOKEN || !env.MODERATOR_EMAIL || !env.MODERATOR_ORIGIN ||
            !/^[a-f0-9]{64}$/.test(env.REVIEW_PASSWORD_SHA256||'')) return new Response(null,{status:503,headers:privateHeaders});
        await env.DB.batch([
          env.DB.prepare('SELECT owner_key,attempts,reset_at FROM review_attempts LIMIT 0'),
          env.DB.prepare('SELECT token_digest,expires_at FROM review_grants LIMIT 0'),
        ]);
        return new Response(null,{status:204,headers:privateHeaders});
      } catch { return new Response(null,{status:503,headers:privateHeaders}); }
    }
    const api=['/api/moderation','/api/moderation/unlock','/api/moderation/lock'].includes(path);
    const admin=api || ['/moderation','/moderation/','/moderator.js','/moderator.css'].includes(path);
    if (admin && !isOwner(request,env)) return fail(403,'Бұл бетті тек жоба иесі аша алады.');
    if (api) return moderationAPI(request,env,path);
    if (!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405});
    const key=path==='/'?'/index.html':path==='/moderation/'?'/moderation':path;
    if (!Object.hasOwn(assets,key)) return new Response(null,{status:404});
    const [mime,compressed]=assets[key];
    const headers={...privateHeaders,'Content-Type':mime};
    if (admin) headers['Content-Security-Policy']="default-src 'self'; base-uri 'none'; frame-ancestors 'self' https://chatgpt.com; form-action 'self'; img-src 'self' https://kalkasyz-qazaq-tili.dkassimbekov.workers.dev";
    if(request.method==='HEAD') return new Response(null,{headers});
    const bytes=Uint8Array.fromBase64(compressed);
    return new Response(new Response(bytes).body.pipeThrough(new DecompressionStream('gzip')),{headers});
  },
};
