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

async function review(request, env) {
  if (!env.MODERATION_TOKEN) return fail(503,'Модерация қызметі бапталмаған.');
  const method=request.method;
  if (method!=='GET' && method!=='POST') return fail(405,'Рұқсат етілмеген әрекет.');
  let body;
  if (method==='POST') {
    if (!env.MODERATOR_ORIGIN || request.headers.get('Origin')!==env.MODERATOR_ORIGIN ||
        request.headers.get('X-Kalkasyz-Review')!=='1' ||
        request.headers.get('Content-Type')?.split(';')[0]!=='application/json' ||
        ![null,'same-origin'].includes(request.headers.get('Sec-Fetch-Site')))
      return fail(403,'Осы бетті қайта ашыңыз.');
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
    const admin=['/moderation','/moderation/','/moderator.js','/moderator.css','/api/moderation'].includes(path);
    if (admin && !isOwner(request,env)) return fail(403,'Бұл бетті тек жоба иесі аша алады.');
    if (path==='/api/moderation') return review(request,env);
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
