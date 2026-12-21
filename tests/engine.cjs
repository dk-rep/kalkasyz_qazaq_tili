const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
global.window={};
require('../dist/data/entries.js');
require('../dist/data/channelPosts.js');
const rows=window.entries;
const L=require('../dist/engine.js')(rows);
const posts=new Map(window.channelPosts.map(post=>[post.id,post]));
assert.equal(posts.size,window.channelPosts.length);
assert.equal(posts.size,4533);
assert.equal(new Set(rows.map(d=>d.id)).size,rows.length);
assert.equal(rows.length,1648);
const curated=rows.filter(d=>d.why);
assert.equal(curated.length,60);
const notes=fs.readFileSync(path.join(__dirname,'../scripts/featured.txt'),'utf8').trim().split('\n');
assert.equal(notes.length,curated.length);
curated.forEach((entry,i)=>{
 const [id,cat,bad,good,why,example]=notes[i].split('|');
 assert.deepEqual([entry.post,entry.cat,entry.bad,entry.good[0],entry.why,entry.example],[Number(id),cat,bad,good,why,example]);
});
assert.equal(L.find('ТУЫЛҒАН КҮН')[0].id,'f1');
assert.equal(L.find('туылган кун')[0].id,'f1');
assert.equal(L.find('Туған  күн!')[0].id,'f1');
assert.equal(L.find('келу керекпін')[0].good[0],'келуім керек');
assert.equal(L.find('Үлкен тәжірибе','grammar').length,0);
assert.equal(L.find('болып табылады')[0].post,3749);
for(const post of posts.values()){
  assert(!isNaN(Date.parse(post.date)));
  if(post.local)assert(fs.statSync(path.join(__dirname,'../dist/assets/channel/'+post.id+'.jpg')).size>0);
}
for(const d of rows){
  assert(posts.has(d.post),d.id);
  assert(d.bad.trim() && d.good.every(t=>t.trim()&&t!==d.bad));
  if(d.why) {
    assert.equal(L.inspect(d.bad).length,1,d.bad);
    assert.deepEqual(L.inspect(d.example),[],d.example);
  }
}
function correct(text){
  for(const hit of L.inspect(text).reverse())text=L.apply(text,hit,hit.suggestions[0]||'');
  return text;
}
assert.equal(correct('Бүгін туылған күнім. Маған хабарлас!'),'Бүгін туған күнім. Маған хабарлас!');
assert.equal(correct('Мен келу керекпін, сен бару керексің.'),'Мен келуім керек, сен баруың керек.');
assert.equal(correct('Туылған күніңізбен!'),'Туған күніңіз құтты болсын!');
assert.equal(correct('Кітап білім бұлағы болып табылады.'),'Кітап – білім бұлағы.');
assert.equal(correct('Биыл бірінші орын алды.'),'Биыл бірінші орын алды.');
assert.equal(correct('ТУЫЛҒАН  КҮН!'),'ТУҒАН КҮН!');
assert.equal(correct('Туылған. Күн қандай!'),'Туылған. Күн қандай!');
assert.equal(correct('Қалада оқиға орын алды. Жұмыс жасаймын.'),'Қалада оқиға болды. Жұмыс істеймін.');
assert.equal(L.inspect('болып табылады')[0].remove,true);
for(let i=0;i<100;i++){
  const questions=L.quiz(curated);
  assert.equal(new Set(questions.map(x=>x.d.id)).size,10);
  for(const q of questions)assert(q.options.includes(q.d.good[0])&&q.options.includes(q.d.bad));
}
console.log('All dictionary references, local media, search, inflected forms, edits, and quiz batches passed');
