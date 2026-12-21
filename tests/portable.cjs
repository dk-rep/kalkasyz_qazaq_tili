const {JSDOM,VirtualConsole}=require('jsdom'),fs=require('node:fs'),assert=require('node:assert/strict');
const vc=new VirtualConsole().sendTo(console), errors=[];
vc.on('jsdomError',e=>errors.push(e));
const dom=new JSDOM(fs.readFileSync(process.argv[2],'utf8'),{url:'file:///Kalkasyz.html',runScripts:'dangerously',virtualConsole:vc,beforeParse(w){
  w.scrollTo=()=>{};w.Element.prototype.scrollIntoView=()=>{};w.matchMedia=()=>({matches:false});
}});
const doc=dom.window.document;
console.log(doc.title,doc.querySelector('#count').textContent,doc.querySelectorAll('.card').length);
assert.equal(doc.querySelectorAll('.card').length,12);
assert(doc.querySelector('.brand img').src.startsWith('data:image/svg+xml;base64,'));
assert.equal(doc.querySelector('link[rel=icon]').href,doc.querySelector('.brand img').src);
assert(doc.querySelector('.cover-photo img').src.startsWith('data:image/webp;base64,'));
assert.equal(doc.querySelector('#author-page').content.querySelector('img'),null);
assert.equal(doc.querySelector('#support-page').content.querySelectorAll('img').length,1);
assert(doc.querySelector('#support-page').content.querySelector('.support-qr').src.startsWith('data:image/svg+xml;base64,'));
assert(!doc.querySelector('style').textContent.match(/underline|line-through|ink-stroke/));
doc.querySelector('.examples button').click();
console.log(doc.querySelector('#count').textContent,doc.querySelector('.card strong').textContent);
assert.equal(doc.querySelectorAll('.card').length,3);
doc.querySelector('a[href="#archive"]').click();
setTimeout(()=>{
  console.log(doc.querySelector('#count').textContent,doc.querySelector('.post-title').textContent);
  assert.equal(doc.querySelectorAll('.post-card').length,12);
  assert(doc.querySelector('.intro .cover-photo img').src.startsWith('data:image/webp;base64,'));
  assert(doc.querySelector('.thumb img').src.startsWith('data:image/jpeg;base64,'));
  assert.equal(errors.length,0);
  dom.window.close();
},120);
