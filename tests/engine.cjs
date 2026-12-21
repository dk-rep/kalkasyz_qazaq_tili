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

// These suffixes are public bookmark and deep-link IDs. The featured cards
// still have priority for four spellings that are also in the inflection index.
const featuredFirst={'vf2-28':'f2','vf2-66':'f47','vf2-190':'f56','vf2-419':'f40'};
const examples=new Set();
function checkForm(id,bad,good){
  const d=L.byID.get(id);
  assert(d,id);
  const source=L.byID.get(id.slice(1,id.indexOf('-')));
  assert.deepEqual([d.id,d.bad,d.good,d.post,d.cat],[id,bad,[good],source.post,source.cat],id);
  const expected=featuredFirst[id]||id;
  assert.equal(L.find(bad)[0].id,expected,bad);
  assert.equal(L.find(bad,'','',[d])[0].id,id,'Saved: '+bad);
  assert.equal(L.inspect(bad)[0].d.id,expected,bad);
  assert.equal(correct(bad),good,bad);
  const example=d.example, text=example.toLocaleLowerCase('kk');
  assert.match(example,/^\p{Lu}.*[.!?]$/u,id);
  assert.doesNotMatch(example,/[{}|_…]|\s{2,}|[.?!]{2,}/u,id);
  assert(text.includes(good),id+' '+example);
  assert(/\p{L}{2}/u.test(text.replace(good,'')),'Missing context: '+example);
  assert.deepEqual(L.inspect(example),[],example);
  examples.add(example);
}
const birthday='күні күнім күнің күніңіз күнге күніне күнімде күніңде күндер күніңді күніңізді күніндей күнімен күнімді күніңізге күніміз'.split(' ');
birthday.forEach((form,i)=>checkForm('vf1-'+i,'туылған '+form,'туған '+form));
['күнін','күнінде','күніңе'].forEach((form,i)=>checkForm('vf1-'+(640+i),'туылған '+form,'туған '+form));
assert.equal(L.byID.get('vf1-13').example,'Туған күнімді отбасыммен атап өттім.');
checkForm('vf5-16','туылған күніңмен','туған күнің құтты болсын');
checkForm('vf5-17','туған күніңізбен','туған күніңіз құтты болсын');
checkForm('vf5-18','туылған күніңізбен','туған күніңіз құтты болсын');
const work='жасаймын,жасаймыз,жасадым,жасадық,жасайды,жасап жатыр,жасап жүр,жасаған,жасап отыр'.split(',');
const workTargets='істеймін,істейміз,істедім,істедік,істейді,істеп жатыр,істеп жүр,істеген,істеп отыр'.split(',');
work.forEach((form,i)=>checkForm('vf44-'+(19+i),'жұмыс '+form,'жұмыс '+workTargets[i]));

const back='бару алу қалу айту жасау жазу отыру тұру оқу табу қайту ұғу шығу дамыту сұрау қарау бастау қабылдау ойнау қатысу ашу жабу апару жазылу орындау ұсыну қорғау салу';
const front='келу істеу көру жүру өту үйрену үйрету кету беру білу күту түсіну жеткізу шешу төлеу іздеу кездесу тексеру сөйлеу есту жеңу өсу түсіру';
let suffix=28;
for(const stems of [back,front]){
  const endings=stems===back?['ым','ың','ыңыз','ымыз','ыңдар','ыңыздар']:['ім','ің','іңіз','іміз','іңдер','іңіздер'];
  const possessives=endings.slice(0,4).concat(stems===back?['ларың','ларыңыз']:['лерің','леріңіз']);
  for(const stem of stems.split(' ')){
    ['пін','сің','сіз','піз','сіңдер','сіздер'].forEach((person,i)=>{
      const target=stem+possessives[i]+' керек';
      for(const start of [stem,stem+endings[i]])checkForm('vf2-'+suffix++,start+' керек'+person,target);
    });
  }
}
assert.equal(suffix,640);
assert.equal(L.byID.size,rows.length+643);
assert.equal(examples.size,337); // 31 fixed examples plus six contexts per infinitive.
assert.equal(correct('Сендер бару керексіңдер. Сіздер баруыңыздар керексіздер.'),'Сендер баруларың керек. Сіздер баруларыңыз керек.');
assert.equal(correct('Сендер келуіңдер керексіңдер. Сіздер келу керексіздер.'),'Сендер келулерің керек. Сіздер келулеріңіз керек.');

for(let i=0;i<100;i++){
  const questions=L.quiz(curated);
  assert.equal(new Set(questions.map(x=>x.d.id)).size,10);
  for(const q of questions)assert(q.options.includes(q.d.good[0])&&q.options.includes(q.d.bad));
}
console.log('Dictionary references, local media, search, 643 inflected forms, examples, edits and quiz batches passed');
