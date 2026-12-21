// Produce the standalone Sites worker outside dist/ so the public Worker
// never serves management UI or a copy of server code as static assets.
import {readFileSync,writeFileSync,readdirSync,mkdirSync,cpSync} from 'node:fs';
import {resolve,extname,relative,join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {strict as assert} from 'node:assert';

const output=resolve(process.argv[2]);
const source=resolve('dist');
assert(relative(source,output).startsWith('..'), 'Choose an output directory outside dist');
const assets={};
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8',
  '.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8',
  '.woff2':'font/woff2','.txt':'text/plain; charset=utf-8','.svg':'image/svg+xml',
  '.jpg':'image/jpeg','.webp':'image/webp'};
function add(key,file) {
  let data=readFileSync(file);
  if(key==='/index.html'){
    const footer='<div class="footlinks">';
    assert(data.toString().includes(footer));
    data=Buffer.from(data.toString().replace(footer,footer+'<a href="/moderation" target="_top">Сөздікті толықтыру</a>'));
  }
  const type=mime[extname(file)];
  assert(type,'Unexpected asset '+file);
  assets[key]=[type,gzipSync(data,{level:9}).toString('base64')];
}
for (const name of readdirSync(source,{recursive:true,withFileTypes:true})) {
  if(!name.isFile())continue;
  const file=join(name.parentPath,name.name);
  add('/'+relative(source,file),file);
}
add('/moderation','moderator/index.html');
add('/moderator.js','moderator/moderator.js');
add('/moderator.css','moderator/moderator.css');
const script=readFileSync('worker/private-gateway.mjs','utf8').replace('/* BUNDLED_FILES */{}',()=>JSON.stringify(assets));
const manifest=JSON.parse(readFileSync('.openai/hosting.json','utf8'));
assert(manifest.project_id && !manifest.static && manifest.d1==='DB');
const journal=JSON.parse(readFileSync('drizzle/meta/_journal.json','utf8'));
assert.deepEqual(journal.entries.map(m=>m.tag+'.sql').sort(), readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort());
// Retain the ordered migrations alongside both the source and compiled Worker.
for (const dir of ['drizzle','dist/drizzle','dist/server/drizzle']) {
  cpSync('drizzle',join(output,dir),{recursive:true});
}
mkdirSync(join(output,'dist/server'),{recursive:true});
for(const dir of ['.openai','dist/.openai']) {
  mkdirSync(join(output,dir),{recursive:true});
  writeFileSync(join(output,dir,'hosting.json'),JSON.stringify(manifest)+'\n');
}
writeFileSync(join(output,'dist/server/index.js'),script);
console.log(Object.keys(assets).length,'assets, gzip size',gzipSync(script).length);
