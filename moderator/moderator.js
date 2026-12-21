'use strict';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const label = (tag, text) => {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
};
try {
  if (localStorage.getItem('kk-theme') === 'dark') document.documentElement.dataset.theme = 'dark';
} catch {}
const empty = {
  pending: 'Кезекте ұсыныс жоқ. Жазбадан өзіңіз де сөз қоса аласыз.',
  approved: 'Әзірге сөздікке жаңа сөз қосылған жоқ.',
  rejected: 'Қабылданбаған ұсыныс жоқ.',
  manual: 'Жазба табылмады.'
};
const titles = {pending:'Ұсыныстар', approved:'Сөздікке қосылғандар', rejected:'Қабылданбағандар', manual:'Жазбаны таңдаңыз'};
const done = {
  reject:'Ұсыныс қабылданбады.', approve:'Сөздік пен мәтін тексергіш жаңарды.',
  save:'Өзгерістер сақталды. Ұсыныс әлі кезекте.', create:'Ұсыныс кезекке қосылды. Мақұлдаған соң жарияланады.',
  reopen:'Ұсыныс кезекке қайтарылды.'
};
let rows = [], posts = new Map(), current = null, view = 'pending', busy = false, dirty = false;
const canLeave = () => !busy && (!dirty || confirm('Сақталмаған өзгерістерден бас тартасыз ба?'));
const key = item => String(item.id);
const reading = () => $('#inbox').classList.contains('reading');
function notice(message = '', error = false) {
  $('#notice').textContent = message;
  $('#notice').classList.toggle('error',error);
}
function warn(message = '') {
  const box = $('#warning');
  box.hidden = !message;
  box.textContent = message;
  if (message) box.scrollIntoView?.({block:'nearest'});
}
function answer(value = '') {
  const row = document.createElement('div');
  row.className = 'response';
  const input = document.createElement('input');
  input.maxLength = 160;
  input.required = true;
  input.value = value;
  row.append(input);
  if ($('#good')) {
    input.setAttribute('aria-label','Қосымша балама');
    const remove = label('button','×');
    remove.type = 'button';
    remove.setAttribute('aria-label','Баламаны алып тастау');
    remove.onclick = () => {
      row.remove();
      $('#more').hidden = false;
      dirty = true;
      $('#more').focus();
    };
    row.append(remove);
  } else input.id = 'good';
  $('#answers').append(row);
  $('#more').hidden = $$('#answers input').length >= 8;
  return input;
}
function showRecord(item) {
  current = item;
  dirty = false;
  warn();
  $('#review').hidden = !item;
  if (!item) {
    $('#inbox').classList.remove('reading');
    return;
  }
  const manual = view === 'manual';
  const id = manual ? item.id : item.post;
  const post = posts.get(id);
  $('#review-title').textContent = '№' + id + (post ? ' · ' + post.date.split('-').reverse().join('.') : '');
  $('#telegram').href = 'https://t.me/kalkastop/' + id;
  $('blockquote').textContent = post?.text || (post?.local ? '' : 'Түпнұсқаны Telegram-нан ашыңыз.');
  $('blockquote').hidden = !$('blockquote').textContent;
  $('#picture').hidden = !post?.local || post.media !== 'photo';
  if (!$('#picture').hidden) {
    const prefix = id > 4663 ? 'https://kalkasyz-qazaq-tili.dkassimbekov.workers.dev/api' : '';
    $('#picture').href = $('#picture img').src = prefix + '/assets/channel/' + id + '.jpg';
  }
  for (const field of ['bad','why','example','ru']) $('#'+field).value = item[field] || '';
  $('#cat').value = item.cat || 'lexical';
  $('#answers').replaceChildren();
  for (const term of item.good?.length ? item.good : ['']) answer(term);
  $('details').open = Boolean(item.why || item.example || item.ru);
  $('#fields').disabled = view === 'rejected';
  const options = {
    manual:['create'], pending:['approve','save','reject'],
    approved:['approve','reopen'], rejected:['reopen']
  };
  for (const button of $$('[data-action]')) button.hidden = !options[view].includes(button.dataset.action);
  $('[data-action=approve]').textContent = view === 'approved' ? 'Өзгерісті жариялау' : 'Мақұлдау';
  $('[data-action=reopen]').textContent = view === 'approved' ? 'Жариялауды тоқтату' : 'Кезекке қайтару';
}
function list() {
  const query = $('#search').value.toLocaleLowerCase('kk').replace(/^№\s*/, '').trim();
  const pool = view === 'manual' ? [...posts.values()] : rows.filter(r => r.status === view);
  const matches = query ? pool.filter(item => [item.post || item.id, item.text, item.bad, ...(item.good || []), item.ru]
    .join(' ').toLocaleLowerCase('kk').includes(query)) : pool;
  // Keep the selected source and editor together when the queue is filtered.
  if (!dirty && !matches.includes(current)) showRecord(matches[0]);
  const records = $('#records');
  records.replaceChildren();
  for (const item of matches) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.record = key(item);
    button.setAttribute('aria-current', String(item === current));
    if (view === 'manual') {
      button.append(label('strong',item.text || (item.media === 'photo' ? 'Сурет' : 'Медиа')), label('small','№'+item.id+' · '+item.date));
    } else {
      button.append(label('strong',item.bad),label('span',item.good.join(' · ')),label('small','№'+item.post));
    }
    button.onclick = () => {
      if (item !== current) {
        if (!canLeave()) return;
        showRecord(item);
        for (const el of $$('#records button')) el.setAttribute('aria-current', String(el === button));
      }
      notice();
      $('#inbox').classList.add('reading');
      $('#review-title').focus({preventScroll:true});
      $('#review').scrollIntoView?.({block:'nearest'});
    };
    records.append(button);
  }
  $('#empty-list').hidden = matches.length !== 0;
  $('#empty-list').textContent = query ? 'Ештеңе табылмады.' : empty[view];
}
function openView(next,selected,readingMode = false) {
  view = next;
  $('#inbox').hidden = false;
  $('#inbox').classList.toggle('reading',readingMode);
  $('#queue-title').textContent = titles[view];
  $('#new').textContent = view === 'manual' ? '← Ұсыныстарға оралу' : '＋ Жазбадан қосу';
  for (const button of $$('[data-view]')) {
    button.setAttribute('aria-pressed',String(view === button.dataset.view));
    $('#count-'+button.dataset.view).textContent = rows.filter(r => r.status === button.dataset.view).length;
  }
  const pool = view === 'manual' ? [...posts.values()] : rows.filter(r => r.status === view);
  $('#search').value = '';
  showRecord(pool.find(r => r.id === selected) || pool[0]);
  list();
  $('#queue').scrollTop = 0;
  $('#records [aria-current=true]')?.scrollIntoView?.({block:'nearest'});
}
function setBusy(value) {
  busy = value;
  $('#inbox').setAttribute('aria-busy',String(busy));
  for (const el of $$('button, #search')) el.disabled = busy;
  $('#fields').disabled = busy || view === 'rejected';
  if ($('#inbox').hidden) for (const el of $$('#new,[data-view]')) el.disabled = true;
}
async function request(payload) {
  if (busy) return;
  setBusy(true);
  notice(payload ? 'Сақталып жатыр…' : 'Ұсыныстар жүктеліп жатыр…');
  warn();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(),20000);
  try {
    const options = {credentials:'same-origin',cache:'no-store',signal:controller.signal};
    if (payload) Object.assign(options,{
      method:'POST',headers:{'Content-Type':'application/json','X-Kalkasyz-Review':'1'},body:JSON.stringify(payload)
    });
    const res = await fetch('/api/moderation',options);
    const data = await res.json().catch(() => null);
    if (!res.ok || !Array.isArray(data?.rows) || !Array.isArray(data?.posts)) {
      let error = data?.error || ([401,403].includes(res.status)
        ? 'Бұл бетке сайт иесі ғана кіре алады. Аккаунтыңызды тексеріңіз.'
        : 'Деректерді алу мүмкін болмады. Бетті жаңартыңыз.');
      if (res.status === 409 && !data?.error) error = 'Тізімді жаңартып, қайта тексеріңіз.';
      notice(error,true);
      if (payload) {
        warn(error);
        if (res.status===409) {
          const refresh = label('button','Тізімді жаңарту');
          refresh.type = 'button';
          refresh.className = 'text-btn';
          refresh.onclick = () => { if (canLeave()) request(); };
          $('#warning').append(refresh);
        }
      }
      return;
    }
    const previous = new Set(rows.map(r => r.id));
    rows = data.rows;
    posts = new Map(data.posts.map(post => [post.id,post]));
    const date = new Date(data.checkedAt);
    $('#checked').textContent = data.checkedAt && Number.isFinite(date.getTime())
      ? 'Арна тексерілді · ' + date.toLocaleString('kk-KZ',{dateStyle:'short',timeStyle:'short'}) : '';
    const action = payload?.action;
    if (action === 'create') openView('pending', rows.find(r=>!previous.has(r.id)&&r.post===payload.post)?.id);
    else if (action === 'reopen') openView('pending',payload.id);
    else openView(view,current?.id,reading() && (action==='save'||action==='approve'&&view==='approved'));
    notice(done[action] || '');
    if (payload) $('#notice').scrollIntoView?.({block:'nearest'});
  } catch {
    const error = 'Байланыс үзілді. Тізімді жаңартып, нәтижені тексеріңіз.';
    notice(error,true);
    if (payload) warn(error);
  } finally {
    clearTimeout(timer);
    setBusy(false);
  }
}
function decide(action) {
  if (busy || !current) return;
  const payload = {action};
  if (action !== 'create') Object.assign(payload,{id:current.id,revision:current.revision});
  if (action === 'reject' || action === 'reopen') {
    if (view==='approved' && !confirm('Жариялауды тоқтатсаңыз, сөз сөздіктен де, мәтін тексергіштен де алынады. Кезекке қайтарасыз ба?')) return;
    if (dirty && view!=='approved' && !canLeave()) return;
  } else {
    if (!$('#edit').reportValidity()) return;
    Object.assign(payload,{
      post: action === 'create' ? current.id : current.post,
      good: $$('#answers input').map(input => input.value.trim())
    });
    for (const field of ['bad','cat','why','example','ru']) payload[field] = $('#'+field).value.trim();
    if (!/^[\p{L}\p{N}]+(?:[ -][\p{L}\p{N}]+)*$/u.test(payload.bad.replace(/\s+/g,' ')) || !/\p{L}/u.test(payload.bad)) {
      warn('Бастапқы нұсқада әріп, сан, бос орын және дефис қана болсын.');
      $('#bad').focus();
      return;
    }
    if (payload.good.some(term => !term)) return warn('Әр баламаны толтырыңыз немесе бос жолды алып тастаңыз.');
  }
  request(payload);
}
for (const button of $$('[data-view]')) button.onclick = () => {
  if (!canLeave()) return;
  notice();
  openView(button.dataset.view);
};
for (const button of $$('[data-action]')) button.onclick = () => decide(button.dataset.action);
$('#new').onclick = () => {
  if (!canLeave()) return;
  notice();
  openView(view==='manual' ? 'pending' : 'manual');
};
$('#back').onclick = () => {
  if (!canLeave()) return;
  $('#inbox').classList.remove('reading');
  showRecord(current);
  $('#records [aria-current=true]')?.focus();
};
$('#search').oninput = list;
$('#refresh').onclick = () => { if (canLeave()) request(); };
$('#more').onclick = () => { if ($$('#answers input').length < 8) { dirty = true; answer().focus(); } };
$('#edit').onsubmit = event => event.preventDefault();
$('#edit').oninput = () => { dirty = true; warn(); };
window.addEventListener('beforeunload',event => {
  if (dirty || busy && !$('#inbox').hidden) {
    event.preventDefault();
    event.returnValue = true;
  }
});
request();
