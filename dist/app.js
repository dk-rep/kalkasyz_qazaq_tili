'use strict';
const $=(sel,scope=document)=>scope.querySelector(sel);
const $$=(sel,scope=document)=>Array.from(scope.querySelectorAll(sel));
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ico=(n,size=20)=>`<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${glyphs[n]||''}</svg>`;
const handleIcons=()=>$$('[data-icon]').forEach(el=>el.outerHTML=ico(el.dataset.icon,el.dataset.icon==='Search'?24:21));
const num=x=>String(x).replace(/\B(?=(\d{3})+(?!\d))/g,'\u00a0');
let dict=window.entries;
let lang=createLanguageTools(dict);
const featured=window.entries.filter(d=>d.why);
const cats={lexical:['Сөз қолданысы','BookOpen'],phrase:['Сөз тіркесі','MessageCircle'],grammar:['Грамматика','SpellCheck'],bureaucratic:['Кеңсе тілі','BriefcaseBusiness'],'word-order':['Сөз тәртібі','AlignLeft'],spelling:['Емле','PenLine'],style:['Стиль','Feather']};
const mediaLabels={photo:'Сурет',video:'Бейне',audio:'Аудио',document:'Құжат',web_page:'Сілтеме',sticker:'Стикер',poll:'Сауалнама',other:'Медиа'};
const titles={dictionary:'Сөздік',saved:'Сақталғандар',check:'Мәтінді тексеру',archive:'Мұрағат',quiz:'Жаттығу',author:'Жоба авторы',support:'Қолдау'};
const main=$('main'),dialog=$('#detail'),pickerPanel=$('#picker-panel');
const hero=$('#dictionary-page').content.querySelector('.hero');
const read=(k,fallback)=>{try{return JSON.parse(localStorage.getItem('kk-'+k))??fallback}catch{return fallback}};
const write=(k,v)=>{try{localStorage.setItem('kk-'+k,JSON.stringify(v));return true}catch{return false}};
const saved=new Set(read('saved',[]));
// Keep the bookmark itself if its entry is unavailable or withdrawn.
const personal=()=>Array.from(saved).filter(k=>typeof k==='string'&&(!k.startsWith('m')||lang.byID.has(k))).reverse();
const archiveUrl='https://web-tau-ten-13.vercel.app';
const telegram=id=>'https://t.me/kalkastop'+(id?'/'+Number(id):'');
const external=(url,label,icon='Link2')=>`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${ico(icon,15)}${label}</a>`;
let liveTimer,feedbackTimer,dockObserver;
let route='',query='',filter='',sorting='',limit=12,archiveReady;
let savedReturn={hash:'#dictionary',page:'dictionary',limit:12};
let lastTarget=null,sharedKey='',quizState=null;
let drafts='',checked=false,found=[],undoStack=[];
let rendered=[],postMap,postSearch;
let archiveYear='',archiveYears=[];
const posting=()=>route==='archive'||(route==='saved'&&filter==='posts');
function feedback(msg) {
  const host=dialog.open?$('.modal-feedback',dialog):$('#feedback');
  if (!host)return;
  clearTimeout(feedbackTimer);
  $$('#feedback,.modal-feedback').forEach(x=>x.classList.remove('show'));
  host.textContent=msg;
  host.classList.add('show');
  feedbackTimer=setTimeout(()=>host.classList.remove('show'),2350);
}
async function copy(text,label='Көшірілді') {
  try { await navigator.clipboard.writeText(text);feedback(label); }
  catch {
    const input=document.createElement('textarea');
    input.value=text;
    (dialog.open?dialog:document.body).append(input);input.select();
    if(document.execCommand('copy')){input.remove();feedback(label)}
    else feedback('Мәтінді белгілеп, көшіріп алыңыз');
  }
}
function themeIcon() {
  const dark=document.documentElement.dataset.theme==='dark';
  const label=dark?'Күндізгі режим':'Түнгі режим';
  const btn=$('#theme');
  btn.innerHTML=ico(dark?'Sun':'Moon',22);
  btn.setAttribute('aria-label',label);
  btn.title=label;
  $('meta[name="theme-color"]').content=dark?'#0d192b':'#ffffff';
}
function toggleMenu(open){
  const nav=$('#nav'),menu=$('#menubtn');
  if(nav.classList.contains('expanded')===open)return;
  nav.classList.toggle('expanded',open);
  menu.setAttribute('aria-expanded',String(open));
  menu.setAttribute('aria-label',open?'Мәзірді жабу':'Мәзірді ашу');
  menu.innerHTML=ico(open?'X':'Menu',21)+'<span>'+(open?'Жабу':'Мәзір')+'</span>';
  if(open)($('a[aria-current]',nav)||$('a',nav)).focus({preventScroll:true});
}
window.addEventListener('resize',()=>{
  if($('#nav').classList.contains('expanded')&&!$('#menubtn').getClientRects().length)toggleMenu(false);
});
document.addEventListener('focusin',e=>{
  if(!e.target.closest('header'))toggleMenu(false);
});
function bookmarkState(key) {
  const on=saved.has(key);
  const label=on?'Сақталғандардан алып тастау':'Сақтау';
  const item=key.startsWith('p')?'№'+key.slice(1):lang.byID.get(key)?.bad;
  return {on,label,description:label+' · '+popupText(item)};
}
function bookmark(key){
  const {on,label,description}=bookmarkState(key);
  return `<button class="iconbtn bookmark ${on?'marked':''}" data-action="save" data-key="${key}" aria-pressed="${on}" aria-label="${esc(description)}" title="${label}">${ico('Bookmark',21)}</button>`;
}
function updateCount() {
  const count=personal().length;
  $('#saved-count').hidden=!count;
  $('#saved-count').textContent=num(count);
  const nav=$('.save-nav');
  nav.title=route==='saved'?'Сақталғандарды жабу · '+titles[savedReturn.page]:'Сақталғандар';
  nav.setAttribute('aria-label',nav.title+(count?' · '+num(count):''));
}
function syncSaved(){
  updateCount();
  for(const button of $$('.bookmark')){
    const {on,label,description}=bookmarkState(button.dataset.key);
    button.classList.toggle('marked',on);
    button.setAttribute('aria-pressed',String(on));
    button.setAttribute('aria-label',description);
    button.title=label;
  }
  if(route==='saved')refreshKeepingFocus();
}
function refreshKeepingFocus(){
  const from=dialog.open?lastTarget:document.activeElement;
  const article=from?.closest('#items article');
  const index=article?Array.from($('#items').children).indexOf(article):-1;
  refreshResults();
  if(index<0)return;
  const rows=$$('#items article');
  const row=rows.find(r=>$('.bookmark',r).dataset.key===$('.bookmark',article).dataset.key)||rows[Math.min(index,rows.length-1)];
  const next=row?.querySelector(from.matches('.bookmark')?'.bookmark':'.card-link,.post-title')||$('#items .empty a,#items .empty button')||$('.save-nav');
  if(dialog.open)lastTarget=next;
  else next?.focus({preventScroll:true});
}
function toggleSave(key) {
  if(saved.has(key))saved.delete(key);else saved.add(key);
  const ok=write('saved',[...saved]);
  syncSaved();
  feedback(!ok?'Тек осы бет ашық тұрғанда сақталады':saved.has(key)?'Сақталды':'Сақталғандардан алынды');
}
// Cloudflare publishes one cumulative snapshot above the bundled archive.
const updateRoot=['localhost','127.0.0.1','[::1]'].includes(location.hostname)
  ? '/api/' : 'https://kalkasyz-qazaq-tili.dkassimbekov.workers.dev/api/';
const onlineData=typeof fetch==='function'&&/^https?:$/.test(location.protocol);
let approvedPending=null,approvedSnapshot='[]';

// Unlike the archive, the approved list is authoritative. Validate the entire
// snapshot before replacing the index, since missing IDs mean withdrawals.
function approvedEntries(rows){
  if(!Array.isArray(rows))return;
  const ids=new Set(),entries=[];
  const text=(s,max)=>typeof s==='string'&&s.length<=max&&!/[\p{Cc}\p{Cf}<>]/u.test(s);
  const term=s=>text(s,160)&&/\p{L}/u.test(s);
  const note=(s,max)=>s===undefined||text(s,max);
  for(const row of rows){
    if(!row)return;
    const {id,post,cat,bad,good,ru,why,example}=row;
    if(typeof id!=='string'||!/^m[1-9]\d*$/.test(id)||!Number.isSafeInteger(Number(id.slice(1)))||ids.has(id)||
      !Number.isSafeInteger(post)||post<=0||typeof cat!=='string'||!Object.hasOwn(cats,cat)||
      !term(bad)||!/^[\p{L}\p{N}]+(?:[- ][\p{L}\p{N}]+)*$/u.test(bad)||
      !Array.isArray(good)||!good.length||good.length>8||!good.every(term)||
      new Set([bad,...good].map(lang.normalize)).size!==good.length+1||
      !note(ru,240)||!note(why,800)||!note(example,400))return;
    ids.add(id);
    entries.push({id,post,cat,bad,good,ru,why,example});
  }
  return entries;
}
function replaceApproved(rows){
  const entries=approvedEntries(rows);
  if(!entries)return;
  const snapshot=JSON.stringify(entries);
  if(snapshot===approvedSnapshot)return;
  const open=dialog.open&&sharedKey.startsWith('m')&&lang.byID.get(sharedKey);
  // Stable search/check ordering puts newer reviewed pairs first on exact ties.
  // Retain the bundled rows, including the original quiz pool.
  dict=entries.concat(window.entries);
  lang=createLanguageTools(dict);
  approvedSnapshot=snapshot;
  updateCount();
  if(route==='dictionary'||(route==='saved'&&!posting())){
    const matches=$('#matches');
    const suggest=matches&&(!matches.hidden||!rendered.length);
    hideMatches();
    refreshKeepingFocus();
    if(suggest&&$('input[name=q]').value===query)showMatches();
  }else if(route==='saved')syncPickers();
  else if(route==='check'&&checked){
    // Leave the textarea, caret, scroll position, and undo stack untouched.
    const focused=dialog.open?lastTarget:document.activeElement;
    const suggestion=focused?.closest('.suggestion');
    const id=suggestion&&$('[data-action=open]',suggestion).dataset.key;
    updateCheck();
    if(suggestion){
      const match=$$('#suggestions [data-action=open]').find(b=>b.dataset.key===id);
      if(dialog.open)lastTarget=match||$('#editor');
      else (match?.closest('.suggestion').querySelector('[data-action=locate]')||$('#editor')).focus({preventScroll:true});
    }
  }
  if(open&&JSON.stringify(open)!==JSON.stringify(lang.byID.get(sharedKey))){
    if(lang.byID.has(sharedKey)){
      const expanded=$('.context',dialog).open;
      openDetail(sharedKey);
      if(expanded)$('.context',dialog).open=true;
    }else{
      closeDialog();
      dialog.replaceChildren();
      feedback('Мысал сөздіктен алынды');
    }
  }
}
async function fetchApproved(){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),10000);
  let rows;
  try{
    const response=await fetch(updateRoot+'data/approved.json',{
      credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:controller.signal
    });
    if(!response.ok)return;
    rows=await response.json();
  }catch{
    return; // Keep the last verified snapshot during an outage.
  }finally{clearTimeout(timer)}
  replaceApproved(rows);
}
function requestApproved(){
  if(!approvedPending)approvedPending=fetchApproved().finally(()=>{approvedPending=null});
  return approvedPending;
}
function refreshApproved(){
  if(!document.hidden)requestApproved();
}

const refreshPeriod=5*60*1000;
let archiveBase=0,updatesPending=null,checkedAt=0;
function mergeUpdates(rows) {
  if(!Array.isArray(rows))return false;
  const valid=p=>p&&Number.isSafeInteger(p.id)&&p.id>archiveBase&&
    typeof p.text==='string'&&p.text.length<=32768&&typeof p.local==='boolean'&&(!p.local||p.media==='photo')&&
    typeof p.media==='string'&&(p.media===''||p.media==='other'||Object.hasOwn(mediaLabels,p.media))&&
    typeof p.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(p.date)&&Number.isFinite(Date.parse(p.date));
  if(!rows.every(valid)||new Set(rows.map(row=>row.id)).size!==rows.length)return false;
  let changed=false;
  for(const {id,text,date,media,local} of rows){
    const old=postMap.get(id);
    if(old&&old.text===text&&old.date===date&&old.media===media&&old.local===local)continue;
    const post={id,text,date,media,local,remote:true};
    postMap.set(id,post);
    postSearch.set(id,lang.fold(lang.normalize(postContent(post))));
    changed=true;
  }
  if(changed){
    window.channelPosts=[...postMap.values()].sort((a,b)=>b.id-a.id);
    archiveYears=[...new Set(channelPosts.map(p=>p.date.slice(0,4)))].sort().reverse();
  }
  return changed;
}
function checkUpdates(force=false){
  if(!postMap||updatesPending||!onlineData)return;
  if(!force&&Date.now()-checkedAt<refreshPeriod-1000)return;
  checkedAt=Date.now();
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),10000);
  let changed=false;
  updatesPending=fetch(updateRoot+'data/updates.json',{
    credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:controller.signal
  }).then(async response=>{
    if(!response.ok)throw new Error('HTTP '+response.status);
    const rows=await response.json();
    changed=mergeUpdates(rows);
    // Bound the offline cache to leave space for saved words and quiz scores.
    if(changed&&JSON.stringify(rows).length<500000)write('archive-cache',rows);
  }).catch(()=>{
    // The installed archive and previously fetched posts remain usable.
    checkedAt=0;
  }).finally(()=>{
    clearTimeout(timer);
    updatesPending=null;
    if(posting()&&(changed||(archiveYear&&!archiveYears.includes(archiveYear))))refreshResults();
    const source=changed&&dialog.open&&$('.context[open]',dialog);
    if(source&&$('.source-inner a',source))renderSource(source);
  });
}
function refreshVisibleArchive(){
  if(posting()&&!document.hidden)checkUpdates();
}

function loadPosts() {
  if(!archiveReady)archiveReady=new Promise((resolve,reject)=>{
    function prepare(){
      postMap=new Map(channelPosts.map(p=>[p.id,p]));
      postSearch=new Map(channelPosts.map(p=>[p.id,lang.fold(lang.normalize(postContent(p)))]));
      archiveYears=[...new Set(channelPosts.map(p=>p.date.slice(0,4)))].sort().reverse();
      archiveBase=channelPosts[0]?.id||0;
      if(onlineData){
        mergeUpdates(read('archive-cache',[]));
        checkUpdates();
        setInterval(refreshVisibleArchive,refreshPeriod);
        document.addEventListener('visibilitychange',refreshVisibleArchive);
        window.addEventListener('online',refreshVisibleArchive);
      }
      resolve();
    }
    if(window.channelPosts)return prepare();
    const script=document.createElement('script');
    script.src='data/channelPosts.js';script.onload=prepare;
    script.onerror=()=>{script.remove();archiveReady=null;reject(new Error('Мұрағат жүктелмеді.'))};
    document.head.append(script);
  });
  return archiveReady;
}
function locationState() {
  const [name,params]=location.hash.slice(1).split('?');
  return {page:Object.hasOwn(titles,name)?name:'dictionary',params:new URLSearchParams(params)};
}
function routeHash(item='',term=query) {
  const params=new URLSearchParams();
  if(['dictionary','archive','saved'].includes(route)){
    if(term)params.set('q',term);
    if(filter)params.set('type',filter);
    if(route==='archive'&&archiveYear)params.set('year',archiveYear);
    if(sorting)params.set('sort',sorting);
  }
  if(item)params.set('open',item);
  return '#'+route+(params.size?'?'+params:'');
}
function setAddress(item='') {
  if(location.protocol==='file:')return;
  try { history.replaceState(null,'',routeHash(item)); }
  catch(error) { if(error.name!=='SecurityError')throw error; }
}
const lookup=(page,term)=>'#'+page+'?q='+encodeURIComponent(term);
const chip=(id,text)=>`<button type="button" data-action="filter" data-key="${id}" class="chip" aria-pressed="${filter===id}">${text}</button>`;
function category(id) {
  return `<span class="tag ${id}">${cats[id][0]}</span>`;
}
function comparison(d) {
  const long=Math.max(d.bad.length,d.good[0].length)>25;
  return `<span class="pair${long?' long':''}"><span class="variant bad"><span class="visually-hidden">Бастапқы нұсқа</span><span>${esc(lang.cap(d.bad))}</span></span>
     <span class="variant good"><span class="visually-hidden">Қазақша баламасы</span><strong>${esc(lang.cap(d.good[0]))}</strong></span></span>`;
}
function card(d) {
  return `<article class="card">
    <button class="card-link" data-action="open" data-key="${d.id}">${comparison(d)}</button>
    <div class="card-head">${category(d.cat)}
      <a class="citation" href="${telegram(d.post)}" target="_blank" rel="noopener noreferrer" aria-label="№${d.post} жазбаны Telegram-нан оқу" title="Telegram-нан оқу">${ico('Link2',15)}№${d.post}</a>
      ${bookmark(d.id)}</div>
    ${d.why?`<p class="card-teaser">${esc(d.why)}</p>`:''}
  </article>`;
}
function searchBox(placeholder,label=placeholder){
  const form=$('form',hero).cloneNode(true);
  const input=$('input',form);
  input.setAttribute('value',query);
  input.setAttribute('placeholder',placeholder);
  input.setAttribute('aria-label',label);
  input.maxLength=140;
  if(route==='dictionary'){
    input.setAttribute('role','combobox');
    input.setAttribute('aria-autocomplete','list');
    input.setAttribute('aria-expanded','false');
    input.setAttribute('aria-controls','matches');
    form.insertAdjacentHTML('beforeend','<div id="matches" role="listbox" aria-label="Сөздіктегі нұсқалар" hidden></div>');
  }
  input.insertAdjacentHTML('afterend',`<button type="button" class="iconbtn clear" data-action="clear" aria-label="Іздеуді тазалау" ${query?'':'hidden'}>${ico('X')}</button>`);
  return form.outerHTML;
}
function makeHero() {
  const block=hero.cloneNode(true);
  const form=$('form',block);
  form.outerHTML=searchBox('Сөз не тіркес','Сөздіктен сөз не тіркес іздеу');
  $('.hero-inner',block).insertAdjacentHTML('beforeend',`<div class="examples"><span>Мысалы</span>${['болып табылады','туылған күн','жұмыс жасау'].map(s=>`<button data-action="example">${s}</button>`).join('')}</div>`);
  return block.outerHTML;
}
function filterOptions(){
  if(route==='saved'){
    const keys=personal(),p=keys.filter(k=>k.startsWith('p')).length;
    return [['',`Сөздік (${num(keys.length-p)})`],['posts',`Мұрағат (${num(p)})`]];
  }
  if(route==='archive')return [['','Барлық жазба'],['text','Тек мәтін'],['media','Медиамен'],['photo','Сурет'],['video','Бейне'],['audio','Аудио'],['document','Құжат']];
  return [['','Барлық санат'],...Object.entries(cats).map(([id,[n]])=>[id,n])];
}
function sortOptions(){
  const recent=['recent','Жаңалары алдымен','Жаңалары'],old=['old','Ескілері алдымен','Ескілері'];
  if(route==='archive')return [['',recent[1],recent[2]],old];
  if(route==='saved')return [['','Сақталған ретпен','Сақталған'],recent,old];
  return [['','Ұсынылған ретпен','Ұсынылған'],['az','Әліпби бойынша','Әліпбимен'],recent,old];
}
function yearOptions(){
  return [['','Барлық жыл'],...archiveYears.map(year=>[year,year+' жыл'])];
}
const pickerOptions={filter:filterOptions,sort:sortOptions,year:yearOptions};
const pickerValue=id=>({filter,sort:sorting,year:archiveYear})[id];
function selectControl(id,label,icon,options,value){
  const current=options.find(o=>o[0]===value)||options[0];
  return `<button type="button" class="picker ${id}-label" data-active="${!!value}" id="${id}" value="${value}"
    data-action="picker" data-label="${label}" aria-label="${label} · ${esc(current[1])}"
    aria-haspopup="dialog" aria-controls="picker-panel" aria-expanded="false">
    ${ico(icon,18)}<span class="picker-text">${esc(current[1])}</span>
    ${id==='sort'?`<span class="short-sort">${esc(current[2])}</span>`:''}${ico('ChevronDown',16)}
  </button>`;
}
function toolsRow() {
  const head=route==='archive'?'Жазбалар':route==='saved'?'Жинағым':'Сөздік';
  const label=route==='archive'?'Жазба түрі':route==='saved'?'Жинақ':'Санат бойынша сүзу';
  return `<div class="results-title"><div class="section-heading"><h2>${head}</h2><span id="count" role="status"></span></div>
    ${route==='archive'?selectControl('year','Жылды таңдау','CalendarDays',yearOptions(),archiveYear):''}
    ${selectControl('filter',label,'SlidersHorizontal',filterOptions(),filter)}
    ${selectControl('sort','Сұрыптау','ArrowDownUp',sortOptions(),sorting)}</div>`;
}
function filterRow(){
  return filterOptions().map(([id,name])=>chip(id,(id||route==='saved')?name:'Барлығы')).join('');
}
function syncPickers(){
  const opts=filterOptions();
  for(const [index,button] of $$('.chip').entries()){
    button.setAttribute('aria-pressed',String(button.dataset.key===filter));
    if(route==='saved')button.textContent=opts[index][1];
  }
  for(const control of $$('.results-title .picker')){
    const id=control.id,value=pickerValue(id),choices=pickerOptions[id]();
    const [,full,short]=choices.find(([key])=>key===value)||choices[0];
    if(id==='year')control.disabled=!postMap;
    control.value=value;
    control.dataset.active=String(!!value);
    control.setAttribute('aria-label',control.dataset.label+' · '+full);
    $('.picker-text',control).textContent=full;
    if(short)$('.short-sort',control).textContent=short;
  }
}
function optionIcon(id,key){
  if(id==='year')return 'CalendarDays';
  if(id==='sort'){
    if(!key)return route==='saved'?'BookMarked':route==='archive'?'Clock3':'List';
    return {recent:'Clock3',old:'History',az:'Type'}[key];
  }
  if(route==='dictionary')return cats[key]?.[1]||'Layers';
  if(route==='saved')return key?'Newspaper':'BookOpen';
  return {text:'AlignLeft',media:'Images',photo:'Image',video:'Video',audio:'Play',document:'FileText'}[key]||'Layers';
}
let pickerOwner=null,pickerScrollY=0;
function restorePickerScroll(){
  if(Math.abs(scrollY-pickerScrollY)>0.5)scrollTo({top:pickerScrollY,behavior:'instant'});
}
function lockPickerScroll(){
  // Preserve the original page width even if the browser releases its
  // scrollbar gutter when locking the root. Overlay scrollbars cost nothing.
  const root=document.documentElement;
  const before=document.body.getBoundingClientRect().width;
  root.classList.add('picker-open');
  const gap=document.body.getBoundingClientRect().width-before;
  if(gap>0)root.style.setProperty('--picker-gutter',gap+'px');
}
function closePicker(restore=true){
  if(!pickerOwner)return;
  const owner=pickerOwner;
  pickerOwner=null;
  owner.setAttribute('aria-expanded','false');
  if(pickerPanel.open)pickerPanel.close();
  document.documentElement.classList.remove('picker-open');
  document.documentElement.style.removeProperty('--picker-gutter');
  if(restore&&owner.isConnected){
    owner.focus({preventScroll:true});
    restorePickerScroll();
  }
}
function focusChoice(choice){
  // Reveal an offscreen choice inside the list without scrolling any ancestor.
  choice.focus({preventScroll:true});
  const list=choice.closest('.picker-list');
  const bounds=list.getBoundingClientRect(),row=choice.getBoundingClientRect();
  if(row.top<bounds.top)list.scrollTop+=row.top-bounds.top;
  else if(row.bottom>bounds.bottom)list.scrollTop+=row.bottom-bounds.bottom;
}
function placePicker(){
  if(!pickerOwner||innerWidth<=680)return;
  if(pickerOwner.id==='filter'&&innerWidth>1000){closePicker(false);return}
  const rect=pickerOwner.getBoundingClientRect();
  const style=pickerPanel.style;
  style.removeProperty('--picker-height');
  const gap=8,edge=12;
  const above=rect.top-gap-edge,below=innerHeight-rect.bottom-gap-edge;
  const height=pickerPanel.getBoundingClientRect().height;
  const up=height>below&&above>below;
  const available=Math.max(140,up?above:below);
  const top=up?rect.top-gap-Math.min(available,height):rect.bottom+gap;
  const width=pickerPanel.offsetWidth;
  const left=pickerOwner.id==='sort'?rect.right-width:rect.left;
  style.setProperty('--picker-height',available+'px');
  style.setProperty('--picker-left',Math.max(edge,Math.min(innerWidth-width-edge,left))+'px');
  style.setProperty('--picker-top',Math.max(edge,top)+'px');
}
function openPicker(owner){
  if(pickerOwner===owner){closePicker();return}
  closePicker(false);
  hideMatches();
  pickerScrollY=scrollY;
  // Safari can leave focus in the search field when the user taps a button.
  // Give the dialog the right return target before it records the old focus.
  owner.focus({preventScroll:true});
  updateCriteria(owner.id,owner.value);
  pickerOwner=owner;
  owner.setAttribute('aria-expanded','true');
  const choices=pickerOptions[owner.id]();
  const rows=choices.map(([key,label])=>{
    const chosen=owner.value===key;
    return `<button type="button" class="picker-choice" data-action="pick" data-key="${key}" aria-pressed="${chosen}">
      <span class="choice-icon">${ico(optionIcon(owner.id,key),20)}</span><span>${esc(label)}</span>
      ${chosen?`<span class="choice-check">${ico('Check',15)}</span>`:''}
    </button>`;
  }).join('');
  pickerPanel.innerHTML=`<div class="picker-surface">
    <div class="picker-bar"><h2 id="picker-heading">${esc(owner.dataset.label)}</h2>
      <button type="button" class="iconbtn" data-action="dismiss-picker" aria-label="Жабу">${ico('X',19)}</button></div>
    <div class="picker-list">${rows}</div></div>`;
  lockPickerScroll();
  pickerPanel.showModal();
  restorePickerScroll();
  placePicker();
  if(pickerOwner)focusChoice($('.picker-choice[aria-pressed=true]',pickerPanel));
}
function applyChoice(key){
  if(!pickerOwner)return;
  const {id}=pickerOwner;
  closePicker();
  updateCriteria(id,key);
}
function updateCriteria(id,key){
  const text=$('input[name=q]')?.value||'';
  if(text===query&&key===pickerValue(id))return;
  if(id==='sort')sorting=key;
  else if(id==='year')archiveYear=key;
  else if(id==='unfilter')archiveYear=filter='';
  else filter=key;
  // If only a few rows remain, keep enough height for the current viewport.
  // Reserving the whole old list would leave a long empty tail.
  const results=$('#results');
  const inset=results.getBoundingClientRect().top+$('footer').offsetHeight;
  results.style.minHeight=scrollY>0?`calc(100dvh - ${inset}px)`:'';
  searchResults(text);
}
pickerPanel.addEventListener('cancel',e=>{e.preventDefault();closePicker()});
pickerPanel.addEventListener('click',e=>{if(e.target===pickerPanel)closePicker()});
window.addEventListener('resize',placePicker);
pickerPanel.addEventListener('keydown',e=>{
  if(e.key==='Escape'){e.preventDefault();closePicker();return}
  if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
  e.preventDefault();
  const options=$$('.picker-choice',pickerPanel);
  const index=options.indexOf(document.activeElement);
  const next=e.key==='Home'?0:e.key==='End'?options.length-1:
    e.key==='ArrowUp'?(index<=0?options.length-1:index-1):(index+1)%options.length;
  focusChoice(options[next]);
});
function intro(title,subtitle='',extra=''){
  return `<section class="intro${extra?' with-search':''}"><div class="wrap"><div class="heading-copy"><h1>${title}</h1>${subtitle?`<p>${subtitle}</p>`:''}</div>${extra?`<div class="search-dock">${extra}</div>`:''}</div></section>`;
}
function browsePage() {
  if(posting()&&postMap)checkUpdates();
  let banner=route==='dictionary'?makeHero():route==='archive'?
    intro('Мұрағат','',searchBox('Сөз не жазба нөмірі','Мұрағаттан сөз, тіркес немесе жазба нөмірі бойынша іздеу')):
    intro('Сақталғандар','Бетбелгілер осы браузерде сақталады.',saved.size?searchBox('Сақталғандардан іздеу'):'');
  main.innerHTML=banner+`<section class="wrap results${route==='archive'?' archive-results':''}" id="results"><div id="result-tools">${toolsRow()}</div>
    <div id="filters" class="filters" role="group" aria-label="Сүзгілер">${filterRow()}</div>
    <div class="columns" aria-hidden="true" hidden>${ico('X',24)}${ico('Check',24)}</div>
    <div id="items"></div><div class="more" id="more"></div></section>`;
  handleIcons();
  refreshResults();
  const dock=$('.search-dock');
  if(dock&&'IntersectionObserver' in window){
    dockObserver=new IntersectionObserver(([heading])=>{
      dock.classList.toggle('is-pinned',heading.boundingClientRect.bottom<=0);
    });
    dockObserver.observe($('.heading-copy'));
  }
}
function placeholder(title,description,button='') {
  return `<div class="empty"><h3>${title}</h3><p>${description}</p>${button}</div>`;
}
function getEntries() {
  const pool=route==='saved'?personal().map(k=>lang.byID.get(k)).filter(Boolean):dict;
  return lang.find(query,route==='saved'?'':filter,sorting,pool);
}
function getPosts() {
  const term=lang.fold(lang.normalize(query));
  const number=query.match(/^\s*[№#]\s*(\d+)\s*$/)?.[1];
  const raw=route==='saved'?personal().filter(k=>k.startsWith('p')).map(k=>postMap.get(Number(k.slice(1)))).filter(Boolean):window.channelPosts;
  const rows=raw.filter(p=>(number?p.id===Number(number):!term||postSearch.get(p.id).includes(term)||String(p.id)===term) &&
    (!archiveYear||p.date.startsWith(archiveYear)) &&
    (route==='saved'||!filter||(filter==='media'?p.media:filter==='text'?!p.media:p.media===filter)));
  if(sorting==='old')rows.sort((a,b)=>a.id-b.id);
  if(sorting==='recent')rows.sort((a,b)=>b.id-a.id);
  if(/^\d+$/.test(term))rows.sort((a,b)=>Number(b.id===Number(term))-Number(a.id===Number(term)));
  return rows;
}
function refreshResults(append=false) {
  if(!$('#items'))return;
  if(archiveYear&&postMap&&!updatesPending&&!archiveYears.includes(archiveYear))archiveYear='';
  syncPickers();
  const posts=posting();
  $('.columns').hidden=true;
  if(posts&&!postMap){
    $('#count').textContent='';
    $('#items').innerHTML='<p class="processing" role="status">Мұрағат жүктеліп жатыр…</p>';
    $('#more').innerHTML='';
    loadPosts().then(()=>{if(posting())refreshResults()}).catch(()=>{
      if(posting()&&$('#items'))$('#items').innerHTML=placeholder('Мұрағат жүктелмеді','Интернет байланысын тексеріңіз.','<button class="primary" data-action="retry">Қайталау</button>');
    });
    return;
  }
  const list=posts?getPosts():getEntries();
  const before=append?rendered.length:0;
  rendered=list.slice(0,limit);
  $('#count').textContent=route==='archive'?num(list.length):`${num(list.length)} ${posts?'жазба':'мысал'}`;
  const box=$('#items');
  if(!append)box.innerHTML='';
  box.className=posts?'archive-list':list.length?'dictionary-list':'';
  $('.columns').hidden=posts||!list.length;
  if(!list.length){
    const savedPage=route==='saved'&&!query;
    const filtered=route!=='saved'&&(filter||archiveYear);
    box.innerHTML=savedPage?placeholder(posts?'Сақталған жазба жоқ':'Сақталған мысал жоқ','Кейін оқу үшін бетбелгіні басыңыз.',`<a href="#${posts?'archive':'dictionary'}" class="primary">${posts?'Мұрағатты ашу':'Сөздікті ашу'}</a>`):
      placeholder('Ештеңе табылмады',filtered?'Сүзгіні өзгертіп көріңіз.':'Басқа сөз жазып көріңіз.',`<div class="actions">${filtered?'<button data-action="unfilter" class="primary">Сүзгіні алып тастау</button>':'<button data-action="reset" class="secondary">Іздеуді тазалау</button>'}${query&&route==='dictionary'?`<a class="secondary" href="${esc(lookup('archive',query))}">Мұрағаттан іздеу</a>`:''}</div>`);
  }else{
    box.insertAdjacentHTML('beforeend',rendered.slice(before).map(posts?postCard:card).join(''));
    if(append)box.children[before]?.querySelector('.card-link,.post-title')?.focus({preventScroll:true});
  }
  $('#more').innerHTML=list.length>limit?`<button data-action="more" class="secondary">Тағы көрсету ${ico('ChevronDown',18)}</button>`:'';
}
function hideMatches(){
  const list=$('#matches');
  if(!list)return;
  const input=$('input[name=q]');
  list.hidden=true;
  list.replaceChildren();
  input.setAttribute('aria-expanded','false');
  input.removeAttribute('aria-activedescendant');
}
function showMatches(){
  const list=$('#matches'),input=$('input[name=q]');
  if(!list||document.activeElement!==input||!lang.normalize(query)||!rendered.length)return;
  list.innerHTML=rendered.slice(0,4).map((d,i)=>`<div id="match-${i}" role="option" aria-selected="false" data-action="match" data-key="${d.id}">${comparison(popupEntry(d))}</div>`).join('');
  list.hidden=false;
  input.setAttribute('aria-expanded','true');
  sizeMatches();
}
function sizeMatches(){
  if(innerWidth>680)return;
  const list=$('#matches');
  if(!list||list.hidden)return;
  const viewport=window.visualViewport;
  const bottom=viewport?viewport.height+viewport.offsetTop:innerHeight;
  const room=Math.floor(bottom-$('.searchbox').getBoundingClientRect().bottom-18);
  list.style.setProperty('--available',Math.max(64,room)+'px');
}
function chooseMatch(key,tapped=false){
  hideMatches();
  if(tapped&&innerWidth<=680)$('input[name=q]').blur();
  openDetail(key);
}
function scrollSearch(){
  if(innerWidth<=680&&$('.search-dock')){
    // The field can already be pinned far down the list. Start at the first
    // result by measuring the heading in normal flow, not the sticky element.
    const top=scrollY+$('.heading-copy').getBoundingClientRect().bottom;
    scrollTo({top,behavior:'instant'});
    return;
  }
  $('.searchbox')?.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}
function searchResults(text,scroll=false) {
  clearTimeout(liveTimer);
  hideMatches();
  query=text.slice(0,140);
  const field=$('input[name=q]');
  if(field && field.value!==query)field.value=query;
  if($('.clear'))$('.clear').hidden=!query;
  limit=12;
  setAddress();
  refreshResults();
  if(scroll){
    field?.blur();
    scrollSearch();
  }
}

// Some browsers don't ship Kazakh month names. Archive dates use ISO calendar days.
const months=['қаңтар','ақпан','наурыз','сәуір','мамыр','маусым','шілде','тамыз','қыркүйек','қазан','қараша','желтоқсан'];
function dateOf(p){
  const [year,month,day]=p.date.split('-');
  return `${Number(day)} ${months[month-1]} ${year}`;
}
const hasPhoto=p=>p.media==='photo'&&(!p.remote||p.local);
const photo=p=>p.local?(p.remote?updateRoot:'')+'assets/channel/'+p.id+'.jpg':archiveUrl+'/media/images/'+p.id+'.jpg';
// An image description doubles as searchable text when there is no caption.
const imageDescriptions={4663:'«Қазақтық тіл» мен «Қазақ тілі» туралы карикатура'};
const postContent=p=>p.text||imageDescriptions[p.id]||'';
const mediaAction=p=>({photo:'Суретті көру',video:'Бейнені көру',audio:'Аудионы тыңдау',document:'Құжатты ашу',poll:'Сауалнаманы ашу'}[p.media]||'Telegram-нан оқу');

// Map a match in the folded search index back to the original spelling and punctuation.
function matchRange(text,term){
  const start=lang.fold(lang.normalize(text)).indexOf(term);
  if(start<0)return null;
  let offset=0,from;
  for(const word of text.matchAll(/[\p{L}\p{N}]+/gu)){
    const end=offset+word[0].length;
    if(from===undefined&&start<end)from=word.index+start-offset;
    if(start+term.length<=end)return [from,word.index+start+term.length-offset];
    offset=end+1;
  }
  return null;
}
function postExcerpt(text,preview=false){
  text=text.normalize('NFC');
  const term=posting()&&!/^\s*[№#]/.test(query)?lang.fold(lang.normalize(query)):'';
  const match=term&&matchRange(text,term);
  let left=0,right=text.length;
  if(preview&&text.length>175){
    const center=match?match[0]:0;
    left=Math.max(0,center-54);
    const space=text.lastIndexOf(' ',left);
    if(space>=0&&space>left-22)left=space+1;
    right=Math.min(text.length,Math.max(left+165,match?match[1]+24:0));
    const last=text.lastIndexOf(' ',right);
    if(right<text.length&&last>right-20)right=last;
  }
  const body=match?esc(text.slice(left,match[0]))+'<mark>'+esc(text.slice(...match))+'</mark>'+esc(text.slice(match[1],right)):esc(text.slice(left,right));
  return (left?'… ':'')+body+(right<text.length?'…':'');
}
function postPreview(p){
  const text=postContent(p).trim();
  if(!text)return esc(mediaAction(p));
  // Only reformat complete two-variant examples. A search always shows the matching passage.
  const pair=!query&&text.length<=180&&text.match(/^❌\s*([^\n]+?)\s*(?:⁉️?\s*[^\n]+\s*)?✅\s*([^\n]+)$/u);
  if(pair)return `<span class="post-pair"><em>${esc(pair[1])}</em>${ico('ArrowRight',18)}<strong>${esc(pair[2])}</strong></span>`;
  return postExcerpt(text.replace(/\s+/g,' '),true);
}
function postCard(p){
  const thumb=hasPhoto(p)?`<span class="thumb"><img loading="lazy" src="${photo(p)}" alt=""></span>`:'';
  const type=p.media?`<span class="post-type">${esc(mediaLabels[p.media]||'Медиа')}</span>`:'';
  return `<article class="post-card">
    <button data-action="open" data-key="p${p.id}" class="post-title">
      <span class="post-meta"><time datetime="${esc(p.date)}">${dateOf(p)}</time><span>№${p.id}${type}</span></span>
      <span class="post-main">${thumb}<span class="post-copy">${postPreview(p)}</span></span>
    </button>
    <div class="post-links"><a class="iconbtn" href="${telegram(p.id)}" target="_blank" rel="noopener noreferrer" aria-label="№${p.id} жазбаны Telegram-нан оқу" title="Telegram-нан оқу">${ico('Send',19)}</a>
      ${bookmark('p'+p.id)}</div>
  </article>`;
}
function shareButton(key) {
  return `<button data-action="link" data-key="${key}" class="secondary">${ico('Link2',18)}Сілтемені көшіру</button>`;
}
function showDialog(title,body,top='',className=''){
  const previous=dialog.open&&dialog.contains(document.activeElement)&&document.activeElement;
  dialog.className=className;
  dialog.innerHTML=`<div class="modal-frame"><div class="dialog-tools">${top||'<span></span>'}<button class="iconbtn" data-action="close" aria-label="Жабу" autofocus>${ico('X',23)}</button></div>
    <h2 id="detail-title" class="${title?'':'visually-hidden'}">${title||'Сөздік мысалы'}</h2>${body}</div><div class="modal-feedback" role="status"></div>`;
  if(!dialog.open)dialog.showModal();
  else if(previous){
    const match=previous.matches('summary')?$('summary',dialog):
      $$('[data-action]',dialog).find(b=>b.dataset.action===previous.dataset.action);
    (match||$('[autofocus]',dialog)).focus({preventScroll:true});
  }
  document.body.classList.add('locked');
  dialog.scrollTop=0;
}
function closeDialog(){
  sharedKey='';
  if(dialog.open)dialog.close();
  document.body.classList.remove('locked');
  setAddress();
  if(lastTarget?.isConnected)lastTarget.focus({preventScroll:true});
  lastTarget=null;
}
// Use initials only in reading views. Keep the channel and dictionary data intact.
function popupText(text=''){
  return text.replace(/Назг[үу]ль?|[ҚК]ожабек(?:ова)?/giu,(name,index,source)=>{
    const letter=name[0].toUpperCase();
    return letter+'.'+(/^\p{L}/u.test(source.slice(index+name.length))?'-':'');
  });
}
function popupEntry(d){
  return {...d,bad:popupText(d.bad),good:d.good.map(popupText),ru:popupText(d.ru),
    why:popupText(d.why),example:popupText(d.example)};
}
function openDetail(key,reviewed=false) {
  if(!dialog.open)lastTarget=document.activeElement;
  sharedKey=key;
  const entry=lang.byID.get(key);
  if(entry){
    const d=popupEntry(entry);
    setAddress(key);
    const excerpt=`<div class="modal-variants">${comparison(d)}</div>
      ${d.good.length>1?`<p><b>Басқа нұсқалар</b><br>${d.good.slice(1).map(esc).join(' · ')}</p>`:''}
      ${d.why?`<div class="note"><h3>Неліктен?</h3><p>${esc(d.why)}</p></div>`:''}
      ${d.example?d.id.startsWith('vf')?`<div class="note"><h3>Мысал</h3><p class="usage-example">${esc(d.example)}</p></div>`:`<blockquote>${esc(d.example)}</blockquote>`:''}
      ${d.ru?`<div class="note"><h3>Орысша нұсқасы</h3><p lang="ru">${esc(d.ru)}</p></div>`:''}
      <div class="source"><div>${external(telegram(d.post),'@kalkastop')} · №${d.post}</div>
      <details class="context" data-id="${d.post}" ${d.why?'':'open'}><summary>Автордың жазбасы</summary><div class="source-inner"></div></details></div>
      <div class="actions"><button class="primary" data-action="copy-good" data-key="${key}">${ico('Copy',18)}Баламаны көшіру</button>${shareButton(key)}</div>`;
    showDialog('',excerpt,category(d.cat)+bookmark(key),'word-detail');
    const context=$('.context',dialog);
    context.ontoggle=()=>{if(context.open&&!$('.source-inner',context).textContent)showSource(context)};
    if(context.open)showSource(context);
    return;
  }
  if(/^m[1-9]\d*$/.test(key)&&onlineData&&!reviewed){
    setAddress(key);
    showDialog('Сөздік','<p>Мысал жүктеліп жатыр…</p>');
    requestApproved().then(()=>{if(sharedKey===key)openDetail(key,true)});
    return;
  }
  if(/^p\d+$/.test(key)) {
    setAddress(key);
    const id=Number(key.slice(1));
    if(!postMap||(!postMap.has(id)&&updatesPending)){
      showDialog('Мұрағат','<p>Жазба жүктеліп жатыр…</p>');
      const waiting=postMap?updatesPending:loadPosts();
      waiting.then(()=>{if(sharedKey===key)openDetail(key)}).catch(()=>showDialog('Мұрағат','<p>Жазба жүктелмеді. '+external(telegram(key.slice(1)),'Telegram-нан оқу')+'</p>'));
      return;
    }
    const p=postMap.get(id);
    if(p){
      const isPhoto=hasPhoto(p);
      const media=isPhoto?`<button class="full-photo" data-action="zoom" aria-pressed="false" aria-label="Сурет өлшемін өзгерту"><img alt="${esc(imageDescriptions[p.id]||`№${p.id} жазбасының суреті`)}" src="${photo(p)}"><span>${ico('ZoomIn')}</span></button>`:'';
      const linkText=isPhoto?'Telegram-нан оқу':mediaAction(p);
      showDialog(dateOf(p),`${media}
        ${p.text?`<p class="full-text">${postExcerpt(popupText(p.text))}</p>`:!isPhoto?'<p>Толық жазба Telegram-да жарияланған.</p>':''}
        <div class="actions"><a class="primary" href="${telegram(p.id)}" target="_blank" rel="noopener">${ico('Send',18)}${linkText}</a>${shareButton(key)}</div>`,
        `<span class="byline">№${p.id} · ${esc(mediaLabels[p.media]||'Мәтін')}</span>${bookmark(key)}`,'post-detail');
      // Open a long article at the passage the reader saw in the search results.
      const hit=$('.full-text mark',dialog);
      if(hit){
        const reveal=()=>{
          if(!hit.isConnected||!dialog.open)return;
          const box=dialog.getBoundingClientRect(),line=hit.getBoundingClientRect();
          if(line.bottom>box.bottom-18)dialog.scrollTop+=line.top-box.top-Math.max(80,box.height*.36);
        };
        const image=$('.full-photo img',dialog);
        if(image&&!image.complete)image.addEventListener('load',reveal,{once:true});
        reveal();
      }
      return;
    }
  }
  closeDialog();feedback('Мысал табылмады');
}
async function showSource(details) {
  const id=Number(details.dataset.id);
  const txt=$('.source-inner',details);
  txt.textContent='Жүктеліп жатыр…';
  try {
    // Newly approved entries can cite a post newer than the last archive poll.
    if(postMap&&id>archiveBase&&!postMap.has(id))checkUpdates(true);
    await loadPosts();
    if(!postMap.has(id)&&updatesPending)await updatesPending;
    renderSource(details);
  }catch{txt.innerHTML=external(telegram(id),'Telegram-нан оқу')}
}
function renderSource(details){
  const id=Number(details.dataset.id),p=postMap.get(id);
  $('.source-inner',details).innerHTML=`${p?.text?`<p class="full-text">${esc(popupText(p.text))}</p>`:''}${p&&hasPhoto(p)?`<img loading="lazy" src="${photo(p)}" alt="Жазбадағы сурет">`:''}
      ${external(telegram(id),'Түпнұсқаны Telegram-нан оқу')}`;
}
function about() {
  lastTarget=document.activeElement;
  showDialog('Жоба туралы',`<div class="about"><p>Бұл бейресми сөздік ${external(telegram(),'«Калькасыз қазақ тілі»')} арнасындағы жазбаларға сүйенеді. Мысалды ашсаңыз, автордың жазбасын оқи аласыз. Жазба нөмірі түпнұсқаны Telegram-да ашады.</p>
    <p><a href="#author">Жоба авторы ${ico('ArrowRight',16)}</a></p>
    <h3>Калька деген не?</h3>
    <p>Бір тілдегі тіркестің құрылымын екінші тілге сол күйі көшіргенде калька пайда болады. Мәселен, орысша «большой опыт» дегенді сөзбе-сөз аударсақ, «үлкен тәжірибе» шығады. Қазақша «тәжірибесі мол» дейміз.</p>
    <h3>Дереккөздер</h3>
    <p>Сөздікке ${external('https://github.com/kosbay/kazakh-language-without-calque','Орынбасар Қосбай жинаған мысалдардың')} бір бөлігі өңделіп енгізілді (${external('https://creativecommons.org/licenses/by/4.0/','CC BY 4.0')}). Жаттығулар мен қысқаша түсіндірмелер осы сайтқа арнап жазылды.</p>
    <p>Мұрағатқа ${external(archiveUrl,'ашық мұрағаттағы')} ${external('https://github.com/Azamaperdeev05/kalkastop-archive','мәтіндер мен суреттер')} және арнаның кейінгі жазбалары енді.</p>
    <h3>Мәтінді тексеру</h3>
    <p>Тексергіш сөздіктегі үлгілерді ғана табады. Баламаны сөйлемнің мағынасына қарай таңдаңыз. Мәтініңіз серверге жіберілмейді. Бетбелгілер мен ең жоғары ұпайыңыз осы браузерде сақталады.</p></div>`);
}

const sample='Кеше ауылда қызық оқиға орын алды. Мектепке мол тәжірибесі бар маман келді. Ертең оның сабағына бару керекпін.';
function checkPage() {
  main.innerHTML=intro('Мәтінді тексеру','Тексергіш мәтіндегі сөздер мен тіркестерді сөздікпен салыстырады.')+
   `<section class="wrap workarea">
     <div class="panel editor"><div class="panel-top"><h2>Мәтініңіз</h2><button class="text-btn" data-action="sample">Мысал енгізу</button></div>
       <div class="editor-paper"><div class="highlights" aria-hidden="true"></div>
         <textarea id="editor" maxlength="15000" spellcheck="false" aria-label="Тексергіңіз келетін мәтін" placeholder="Мәтінді осында жазыңыз немесе көшіріп қойыңыз"></textarea>
       </div>
       <div class="editor-tools"><span id="length" class="muted"></span>
        <button class="iconbtn" data-action="undo" aria-label="Соңғы түзетуді қайтару" title="Соңғы түзетуді қайтару">${ico('Undo2')}</button>
        <button class="iconbtn" data-action="copy-text" aria-label="Мәтінді көшіру" title="Мәтінді көшіру">${ico('Copy')}</button>
        <button class="iconbtn" data-action="empty" aria-label="Мәтінді өшіру" title="Мәтінді өшіру">${ico('Eraser')}</button></div>
       <button class="primary" id="check" data-action="check">Тексеру</button>
       <p class="privacy">Мәтініңіз серверге жіберілмейді.</p>
     </div>
     <div id="suggestions" class="panel" aria-live="polite"></div>
   </section>`;
  $('#editor').value=drafts;
  $('#editor').addEventListener('scroll',syncHighlights);
  updateCheck();
}
// A noninteractive copy underneath the textarea paints the matched ranges.
// Both layers use the textarea's width, native wrapping and scrollbar gutter.
function syncHighlights(){
  const editor=$('#editor'),overlay=$('.highlights');
  if(!editor||!overlay)return;
  overlay.scrollTop=editor.scrollTop;
  overlay.scrollLeft=editor.scrollLeft;
}
function paintHighlights(){
  const overlay=$('.highlights');
  overlay.replaceChildren();
  if(!found.length)return;
  const lines=document.createDocumentFragment();
  let cursor=0;
  for(const item of found){
    const mark=document.createElement('mark');
    mark.textContent=item.source;
    lines.append(drafts.slice(cursor,item.start),mark);
    cursor=item.end;
  }
  lines.append(drafts.slice(cursor)+'\u200b');
  overlay.append(lines);
  syncHighlights();
}
function suggestionRow(item,i){
  const note=item.remove?'Бастауыш та, баяндауыш та зат есім болса, бұл тіркесті алып тастап, арасына сызықша қойыңыз.':item.d.why;
  const choices=item.remove?['Тіркесті алып тастау']:item.suggestions;
  return `<div class="suggestion">
    <div class="suggestion-heading">
      <button data-action="locate" data-key="${i}" title="Мәтіннен көрсету">${esc(item.source)}</button>
      <button class="text-btn" data-action="open" data-key="${item.d.id}" aria-haspopup="dialog">${item.d.why?'Түсіндірме':'Автордың жазбасы'}</button>
    </div>
    ${note?`<p>${esc(note)}</p>`:''}
    ${choices.map((s,j)=>`<button class="apply" data-action="apply" data-key="${i}" data-variant="${j}">${ico('ArrowRight',17)}${esc(s)}</button>`).join('')}
  </div>`;
}
function updateCheck(){
  $('#length').textContent=num(drafts.length)+' / 15 000';
  $('#check').disabled=!drafts.trim();
  $('[data-action="undo"]').disabled=!undoStack.length;
  for(const name of ['empty','copy-text'])$(`[data-action="${name}"]`).disabled=!drafts;
  const box=$('#suggestions');
  found=checked?lang.inspect(drafts):[];
  paintHighlights();
  if(!checked||!found.length) {
    box.innerHTML=placeholder(checked?'Ұсыныс жоқ':'Ұсыныстар',checked?'Мәтінде сөздіктегі үлгілер кездеспеді. Емле мен тыныс белгілерін бөлек тексеріңіз.':'«Тексеру» түймесін басыңыз. Ұсыныстар осында шығады.',checked?'<button class="secondary" data-action="copy-text">Мәтінді көшіру</button>':'');
    return;
  }
  box.innerHTML=`<div class="panel-top"><h2>Ұсыныстар (${num(found.length)})</h2></div>
    <p class="muted">Сөйлемнің мағынасына сай келетін нұсқаны таңдаңыз.</p>
    <div class="suggestion-list">${found.slice(0,30).map(suggestionRow).join('')}</div>
    ${found.length>30?'<p class="muted">Алғашқы 30 тіркес көрсетілді. Түзеткен сайын келесі ұсыныстар шығады.</p>':''}`;
}
function changeText(next,show=false) {
  if(drafts!==next)undoStack=[...undoStack.slice(-25),drafts];
  $('#editor').value=drafts=next;
  checked=show;
  updateCheck();
}
function runCheck(){
  if(!drafts.trim())return;
  checked=true;updateCheck();
  if(innerWidth<=820)$('#suggestions').scrollIntoView({block:'start'});
}
function newQuiz(pool=featured) {
  quizState={items:lang.quiz(pool),answers:[],done:false};
  showQuiz();
}
function showQuiz(){
  if(!quizState)quizState={items:lang.quiz(featured),answers:[],done:false};
  const {items,answers,done}=quizState;
  const correct=answers.filter(a=>a.isRight).length;
  const wrong=answers.filter(a=>!a.isRight).map(a=>a.d);
  const pos=answers.length-(quizState.picked?1:0);
  const high=read('best',0);
  const q=items[pos], total=items.length;
  const current=answers[pos];
  main.innerHTML=intro('Жаттығу')+
    `<section class="wrap quiz-wrap"><div class="panel quiz-panel">${done?
      `<div class="score"><h2>${correct===total?'Бәрі дұрыс!':'Жаттығу аяқталды'}</h2>
      <div class="points">${correct} / ${total}</div>
      ${total===10?`<p class="muted">Ең жақсы нәтижеңіз – ${high} / 10</p>`:''}</div>
      ${wrong.map(d=>`<button class="review" data-action="open" data-key="${d.id}">${comparison(d)}</button>`).join('')}
      <div class="actions centered">${wrong.length?'<button class="secondary" data-action="mistakes">Қайта жауап беру</button>':''}
      <button class="primary" data-action="new-quiz">Жаңа жаттығу</button></div>`:
      `<div class="quiz-head"><span>${pos+1} / ${total}</span><span>${correct} дұрыс жауап</span></div>
      <progress aria-label="Жаттығу барысы" max="${total}" value="${answers.length}"></progress>
      <div class="card-head">${category(q.d.cat)}${bookmark(q.d.id)}</div>
      <h2>Қай нұсқа дұрыс?</h2>
      ${q.options.map((op,i)=>`<button class="answer ${current?(op===q.d.good[0]?'right':i===current.choice?'miss':''):''}" data-action="answer" data-key="${i}" ${current?'disabled':''}><span>${i===0?'А':'Ә'}</span>${esc(op)}${current?ico(op===q.d.good[0]?'Check':'X'):''}</button>`).join('')}
      ${current?`<div class="explain" role="status"><h3>${current.isRight?'Дұрыс!':'Дұрыс жауап – «'+esc(q.d.good[0])+'»'}</h3><p>${esc(q.d.why)}</p><p><i>${esc(q.d.example)}</i></p></div>
         <div class="actions split"><button class="text-btn" data-action="open" data-key="${q.d.id}">Жазбаны оқу</button><button class="primary" data-action="next">${answers.length===total?'Нәтижені көру':'Келесі сұрақ'}</button></div>`:''}`}
     </div></section>`;
}
function answer(index) {
  const state=quizState;
  if(!state||state.picked||state.done)return;
  const q=state.items[state.answers.length];
  state.answers.push({choice:index,d:q.d,isRight:q.options[index]===q.d.good[0]});
  state.picked=true;
  showQuiz();
  $('[data-action="next"]').focus({preventScroll:true});
  $('[data-action="next"]').scrollIntoView({block:'nearest'});
}
function nextQuestion() {
  if(!quizState.picked)return;
  quizState.picked=false;
  if(quizState.answers.length===quizState.items.length) {
    const n=quizState.answers.filter(x=>x.isRight).length;
    quizState.done=true;
    if(quizState.items.length===10)write('best',Math.max(n,read('best',0)));
  }
  showQuiz();
  $('.quiz-panel').scrollIntoView({block:'nearest'});
  $('[data-action="answer"]')?.focus({preventScroll:true});
}

function page() {
  clearTimeout(liveTimer);
  closePicker(false);
  dockObserver?.disconnect();
  const {page:name,params}=locationState();
  if(name==='saved'&&route&&route!=='saved'){
    savedReturn={hash:routeHash('',$('input[name=q]')?.value??query),page:route,limit};
  }
  const restoring=route==='saved'&&location.hash===savedReturn.hash;
  route=name;
  updateCount();
  if(dialog.open)dialog.close();
  sharedKey='';
  document.body.classList.remove('locked');
  toggleMenu(false);
  document.title=route==='dictionary'?'Калькасыз қазақ тілі':titles[route]+' · Калькасыз қазақ тілі';
  $$('header a').forEach(el=>{
    if(el.hash==='#'+route&& !el.classList.contains('brand'))el.setAttribute('aria-current','page');else el.removeAttribute('aria-current');
  });
  query=(params.get('q')||'').slice(0,140);
  archiveYear=route==='archive'&&/^\d{4}$/.test(params.get('year'))?params.get('year'):'';
  const requested=params.get('type');
  filter=filterOptions().some(([key])=>key===requested)?requested:'';
  if(route==='saved'&&!params.has('type')&&saved.size&&[...saved].every(k=>k.startsWith('p')))filter='posts';
  const sort=params.get('sort');
  sorting=sortOptions().some(([key])=>key===sort)?sort:'';
  limit=restoring?savedReturn.limit:12;
  if(route==='check')checkPage();
  else if(route==='quiz')showQuiz();
  else if(route==='author'||route==='support'){
    main.replaceChildren($('#'+route+'-page').content.cloneNode(true));
    handleIcons();
  }else browsePage();
  scrollTo(0,0);
  if(params.has('open'))openDetail(params.get('open'));
  if(query&&!dialog.open)scrollSearch();
}
// The input keeps DOM focus while its listbox is open. Selecting an option
// shows the complete dictionary entry without replacing the original query.
main.addEventListener('focusin',e=>{
  if(e.target.name!=='q'||innerWidth>680)return;
  requestAnimationFrame(()=>{
    if(e.target!==document.activeElement)return;
    scrollSearch();
    sizeMatches();
  });
});
window.visualViewport?.addEventListener('resize',sizeMatches);
window.visualViewport?.addEventListener('scroll',sizeMatches);
main.addEventListener('mousedown',e=>{
  if(e.target.closest('#matches [role=option]'))e.preventDefault();
});
main.addEventListener('focusout',e=>{
  if(e.target.name==='q')hideMatches();
});
document.addEventListener('pointerdown',e=>{
  if(e.target.closest('#matches [role=option]'))e.preventDefault();
  if(!e.target.closest('.searchbox'))hideMatches();
});
document.addEventListener('click',e=>{
  const btn=e.target.closest('[data-action]');
  const anchor=e.target.closest('a[href^="#"]');
  if(anchor){
    toggleMenu(false);
    if(anchor.hash==='#content'){e.preventDefault();main.focus();return}
    if(anchor.matches('.save-nav')&&route==='saved'&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){
      e.preventDefault();
      location.hash=savedReturn.hash;
      return;
    }
    if(anchor.hash===location.hash){e.preventDefault();page()}
    return;
  }
  if(e.target.id==='nav'||!e.target.closest('header'))toggleMenu(false);
  if(!btn)return;
  const {action,key,variant}=btn.dataset;
  switch(action) {
    case 'picker':openPicker(btn);break;
    case 'dismiss-picker':closePicker();break;
    case 'pick':applyChoice(key);break;
    case 'match':chooseMatch(key,e.detail>0);break;
    case 'menu':toggleMenu($('#menubtn').getAttribute('aria-expanded')==='false');break;
    case 'theme':{
      const next=document.documentElement.dataset.theme==='dark'?'light':'dark';
      document.documentElement.dataset.theme=next;
      try{localStorage.setItem('kk-theme',next)}catch{}
      themeIcon();break;
    }
    case 'save':toggleSave(key);break;
    case 'about':about();break;
    case 'close':closeDialog();break;
    case 'open':openDetail(key);break;
    case 'copy-good':copy(popupText(lang.byID.get(key).good[0]),'Балама көшірілді');break;
    case 'link':{
      const url=location.protocol==='file:'?telegram(key.startsWith('p')?key.slice(1):lang.byID.get(key).post):location.href.split('#')[0]+'#'+(key.startsWith('p')?'archive':'dictionary')+'?open='+key;
      copy(url,'Сілтеме көшірілді');break;
    }
    case 'zoom':btn.setAttribute('aria-pressed',String(btn.classList.toggle('zoomed')));break;
    case 'filter':
    case 'unfilter':{
      updateCriteria(action,key||'');
      if(action==='unfilter'){
        const selected=$('.chip[aria-pressed=true]');
        (selected.getClientRects().length?selected:$('#filter')).focus({preventScroll:true});
      }
      break;
    }
    case 'retry':refreshResults();break;
    case 'example':filter='';searchResults(btn.textContent,true);break;
    case 'reset':searchResults('');$('input[name=q]')?.focus();break;
    case 'clear':searchResults('');$('input[name=q]').focus({preventScroll:true});if(innerWidth<=680)scrollSearch();break;
    case 'more':limit+=12;refreshResults(true);break;
    case 'sample':changeText(sample,true);$('#editor').focus({preventScroll:true});break;
    case 'check':runCheck();break;
    case 'empty':changeText('');$('#editor').focus();break;
    case 'undo':$('#editor').value=drafts=undoStack.pop()||'';checked=!!drafts;updateCheck();break;
    case 'apply':{
      const issue=found[key];
      if(!issue)break;
      const replacement=issue.remove?'':issue.suggestions[variant];
      changeText(lang.apply(drafts,issue,replacement),true);
      const next=$$('[data-action=locate]');
      const target=next[Math.min(Number(key),next.length-1)]||$('#editor');
      target.focus({preventScroll:true});
      target.scrollIntoView({block:'nearest'});
      feedback('Мәтін түзетілді');break;
    }
    case 'locate':$('#editor').focus();$('#editor').setSelectionRange(found[key].start,found[key].end);break;
    case 'copy-text':copy(drafts,'Мәтін көшірілді');break;
    case 'answer':answer(Number(key));break;
    case 'next':nextQuestion();break;
    case 'mistakes':newQuiz(quizState.answers.filter(a=>!a.isRight).map(a=>a.d));break;
    case 'new-quiz':newQuiz();break;
  }
});
main.addEventListener('input',e=>{
  if(e.target.name==='q'){
    $('.clear').hidden=!e.target.value;
    clearTimeout(liveTimer);
    hideMatches();
    liveTimer=setTimeout(()=>{searchResults(e.target.value);showMatches()},110);
  }else if(e.target.id==='editor'){
    drafts=e.target.value;checked=false;undoStack=[];updateCheck();
  }
});
main.addEventListener('submit',e=>{
  e.preventDefault();
  searchResults($('input[name=q]').value.trim(),true);
});
document.addEventListener('keydown',e=>{
  if(dialog.open||pickerPanel.open||e.isComposing)return;
  if(e.target.name==='q'&&$('#matches')){
    const list=$('#matches');
    if(e.key==='Escape'&&!list.hidden){
      e.preventDefault();hideMatches();return;
    }
    if(e.key==='Enter'&&!list.hidden){
      const selected=$('[aria-selected=true]',list);
      if(selected){
        e.preventDefault();chooseMatch(selected.dataset.key);return;
      }
    }
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      if(list.hidden){searchResults(e.target.value);showMatches()}
      if(list.hidden)return;
      e.preventDefault();
      const options=$$('[role=option]',list);
      const current=options.indexOf($('[aria-selected=true]',list));
      const step=e.key==='ArrowDown'?1:-1;
      const index=current<0?(step>0?0:options.length-1):(current+options.length+step)%options.length;
      options.forEach((o,i)=>o.setAttribute('aria-selected',String(i===index)));
      e.target.setAttribute('aria-activedescendant',options[index].id);
      options[index].scrollIntoView({block:'nearest'});
      return;
    }
  }
  if(e.key==='Escape'){
    if($('#nav').classList.contains('expanded')){$('#menubtn').focus();toggleMenu(false)}
    else if(e.target.name==='q'){e.preventDefault();searchResults('')}
  }
  if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&e.target.id==='editor')runCheck();
  if(e.key==='/'&&!/^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName)&&$('input[name=q]')){
    e.preventDefault();$('input[name=q]').focus();
  }
});
document.addEventListener('error',e=>{
  if(!e.target.matches?.('.thumb img,.full-photo img,.source-inner img'))return;
  if(e.target.closest('.thumb'))e.target.closest('.thumb').innerHTML=ico('Image',31);
  else if(e.target.closest('.full-photo'))e.target.closest('.full-photo').outerHTML='<p>Суретті төмендегі сілтемеден көре аласыз.</p>';
  else e.target.remove();
},true);
dialog.addEventListener('cancel',e=>{e.preventDefault();closeDialog()});
dialog.addEventListener('click',e=>{if(e.target===dialog)closeDialog()});
window.addEventListener('hashchange',page);
window.addEventListener('storage',e=>{
  if(e.key==='kk-saved'||e.key===null){
    saved.clear();for(const key of read('saved',[]))saved.add(key);
    syncSaved();
  }
});
if(onlineData){
  requestApproved();
  setInterval(refreshApproved,60000);
  document.addEventListener('visibilitychange',refreshApproved);
  window.addEventListener('online',refreshApproved);
}
handleIcons();themeIcon();page();
