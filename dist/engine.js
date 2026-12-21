'use strict';
/* All lookups, including text checks, stay inside the visitor's browser. */
function createLanguageTools(dictionary) {
  const lower = s => s.normalize('NFC').toLocaleLowerCase('kk');
  const normalize = s => lower(s).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const keypad = {ә:'а',і:'и',ң:'н',ғ:'г',ү:'у',ұ:'у',қ:'к',ө:'о',һ:'х',ё:'е',i:'и'};
  const fold = s => s.replace(/рақмет/g,'рахмет').replace(/[әіңғүұқөһёi]/g, c=>keypad[c]);
  const searchIndex = new Map();
  const checkIndex = new Map();
  const byID = new Map();
  const preciseForms = new Map();
  for (const d of dictionary) {
    byID.set(d.id,d);
    const approved=/^m[1-9]\d*$/.test(d.id);
    const terms=[d.bad,...d.good,d.ru];
    if(approved)terms.push(d.why,d.example);
    const variants=terms.filter(Boolean).map(normalize);
    searchIndex.set(d.id,{variants,haystack:fold(variants.join(' '))});
    const key=variants[0];
    // Approved pairs are explicit rules, even for one word without a note.
    if (!key) continue;
    if (!approved && !d.why && ((!key.includes(' ') && d.cat!=='spelling') ||
        key.includes('бірдеңе') || /[?!;,–—]/.test(d.bad) || key.length>95)) continue;
    const words=key.split(' ');
    if(!checkIndex.has(words[0])) checkIndex.set(words[0],[]);
    checkIndex.get(words[0]).push({d,words});
  }
  // Index inflected examples separately so search and editing agree, while the
  // dictionary keeps just one source card for a given construction.
  function addVariant(id,from,to) {
    const d=byID.get(id);
    if(!d)return;
    const variant={...d,id:'v'+id+'-'+preciseForms.size,bad:from,good:[to]};
    if(id==='f2'){
      variant.why='Тәуелдік жалғауы «керек» сөзінің алдындағы етістікке жалғанады. «Керек» сөзі өзгермейді.';
    }
    variant.example=to[0].toLocaleUpperCase('kk')+to.slice(1)+'.';
    byID.set(variant.id,variant);
    preciseForms.set(fold(from),variant);
    searchIndex.set(variant.id,{variants:[from,to],haystack:fold(from+' '+to)});
    const words=from.split(' ');
    if(!checkIndex.has(words[0]))checkIndex.set(words[0],[]);
    checkIndex.get(words[0]).push({d:variant,words});
  }
  for(const form of ['күні','күнім','күнің','күніңіз','күнге','күнін','күніне','күнімде','күніңде','күнінде','күндер','күніңді','күніңізді','күніндей','күнімен','күнімді','күніңе','күніңізге','күніміз']) {
    addVariant('f1','туылған '+form,'туған '+form);
  }
  addVariant('f5','туылған күніңмен','туған күнің құтты болсын');
  addVariant('f5','туған күніңізбен','туған күніңіз құтты болсын');
  addVariant('f5','туылған күніңізбен','туған күніңіз құтты болсын');
  for(const [from,to] of [['жасаймын','істеймін'],['жасаймыз','істейміз'],['жасадым','істедім'],['жасадық','істедік'],['жасайды','істейді'],['жасап жатыр','істеп жатыр'],['жасап жүр','істеп жүр'],['жасаған','істеген'],['жасап отыр','істеп отыр']]) {
    addVariant('f44','жұмыс '+from,'жұмыс '+to);
  }
  const verbs=[
    ['бару алу қалу айту жасау жазу отыру тұру оқу табу қайту ұғу шығу дамыту сұрау қарау бастау қабылдау ойнау қатысу ашу жабу апару жазылу орындау ұсыну қорғау салу', ['ым','ың','ыңыз','ымыз','ыңдар','ыңыздар']],
    ['келу істеу көру жүру өту үйрену үйрету кету беру білу күту түсіну жеткізу шешу төлеу іздеу кездесу тексеру сөйлеу есту жеңу өсу түсіру', ['ім','ің','іңіз','іміз','іңдер','іңіздер']]
  ];
  const person=['пін','сің','сіз','піз','сіңдер','сіздер'];
  for(const [stems,endings] of verbs)for(const stem of stems.split(' ')){
    endings.forEach((suffix,i)=>{
      const end=' керек'+person[i];
      const target=stem+suffix+' керек';
      addVariant('f2',stem+end,target);
      addVariant('f2',stem+suffix+end,target);
    });
  }
  for(const list of checkIndex.values()) list.sort((a,b)=>b.words.length-a.words.length);
  const order=new Intl.Collator('kk');
  function find(query='',category='',sort='',pool=dictionary) {
    const q=normalize(query);
    const sq=fold(q);
    const tokens=sq.split(' ');
    let matches=[];
    for(const d of pool) {
      if(category && category!==d.cat) continue;
      let rank=0;
      if(q){
        const {variants,haystack}=searchIndex.get(d.id);
        if(!tokens.every(t=>haystack.includes(t))) continue;
        rank=variants.includes(q) ? 0 : variants.some(s=>s.startsWith(q)) ? 1 :
           variants.some(s=>s.includes(q)) ? 2 : variants.some(s=>fold(s)===sq) ? 3 :
           haystack.includes(sq) ? 4 : 5;
      }
      matches.push({d,rank});
    }
    const form=preciseForms.get(sq);
    if(pool===dictionary && form && (!category||form.cat===category) && !matches.some(m=>fold(normalize(m.d.bad))===sq)){
      matches.push({d:form,rank:0});
    }
    if(sort==='az')matches.sort((a,b)=>order.compare(a.d.bad,b.d.bad));
    else if(sort==='recent')matches.sort((a,b)=>b.d.post-a.d.post);
    else if(sort==='old')matches.sort((a,b)=>a.d.post-b.d.post);
    else if(q)matches.sort((a,b)=>a.rank-b.rank);
    return matches.map(m=>m.d);
  }
  const cap = s => s.charAt(0).toLocaleUpperCase('kk')+s.slice(1);
  function caseLike(s,t,model) {
    if (s===s.toLocaleUpperCase('kk'))return t.toLocaleUpperCase('kk');
    if (/^\p{Lu}/u.test(s))return cap(t);
    if(model.why&&!/^(Абай|Астана|Жаңа жыл|Тәуелсіздігіміз)/.test(t))return t.charAt(0).toLocaleLowerCase('kk')+t.slice(1);
    return t;
  }
  function inspect(text) {
    const raw=Array.from(text.matchAll(/[\p{L}\p{N}]+/gu));
    const words=raw.map(m=>lower(m[0]));
    const issues=[];
    for(let i=0;i<words.length;i++){
      const start=raw[i].index;
      let hit;
      for(const entry of checkIndex.get(words[i])||[]){
        const {d,words:pattern}=entry;
        if(!pattern.every((word,j)=>words[i+j]===word))continue;
        const last=raw[i+pattern.length-1];
        const end=last.index+last[0].length;
        const source=text.slice(start,end);
        if(/[^\p{L}\p{N}\s-]/u.test(source))continue;
        if(lower(d.bad)==='орын алды' && /(?:\d+[-\s]?|бірінші |екінші |үшінші |төртінші |жүлделі |нешінші |соңғы |алдыңғы |[ivx]+[-\s]?)$/iu.test(text.slice(Math.max(0,start-22),start)))continue;
        const suggestions=d.good.map(s=>caseLike(source,s.replace(/[.!?]+$/,''),d));
        hit={start,end,source,d,suggestions,span:pattern.length};
        break;
      }
      if(!hit && words[i]==='болып'&&words[i+1]==='табылады'&&/^\s+$/.test(text.slice(start+raw[i][0].length,raw[i+1].index))){
        const end=raw[i+1].index+raw[i+1][0].length;
        hit={start,end,source:text.slice(start,end),d:byID.get('f7'),suggestions:[],span:2,remove:true};
      }
      if(hit){ issues.push(hit); i+=hit.span-1; }
    }
    return issues;
  }
  function apply(text,issue,replacement) {
    let head=text.slice(0,issue.start);
    if(issue.remove) head=head.trimEnd();
    return head+replacement+text.slice(issue.end);
  }
  function quiz(pool,limit=10) {
    const arr=pool.slice();
    for(let n=arr.length-1;n>0;n--){
      const j=Math.floor(Math.random()*(n+1));
      [arr[n],arr[j]]=[arr[j],arr[n]];
    }
    return arr.slice(0,limit).map(d=>({d,options:Math.random()<0.5?[d.bad,d.good[0]]:[d.good[0],d.bad]}));
  }
  return {normalize,fold,cap,byID,find,inspect,apply,quiz};
}
if(typeof module!=='undefined'&&module.exports)module.exports=createLanguageTools;
