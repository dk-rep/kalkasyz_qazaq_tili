import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import createLanguageTools from '../dist/engine.js';
import {extractPairs, normalizeTerm} from '../worker/pairs.mjs';

const source = readFileSync(new URL('../dist/data/channelPosts.js', import.meta.url), 'utf8').trim();
const archive = JSON.parse(source.slice(source.indexOf('=') + 1).replace(/;$/, ''));
const posts = new Map(archive.map(p => [p.id, p.text]));
const drafts = id => extractPairs(posts.get(id));

test('term keys match the browser search engine without folding Kazakh letters', () => {
  const {normalize} = createLanguageTools([]);
  for (const term of ['  ӘІҢҒҮҰҚӨҺ  ', 'Е\u0308жік', 'сөз — мәтін?!', '«Тіл»  42', 'а.б–в', '']) {
    assert.equal(normalizeTerm(term), normalize(term));
  }
  assert.notEqual(normalizeTerm('ұн'), normalizeTerm('үн'));
});

test('channel posts with multiple groups, optional spaces and Russian glosses', () => {
  assert.deepEqual(drafts(4577), [
    {bad:'жақын туыстар', good:['ағайын'], ru:'близкие родственники'},
    {bad:'алыс туыстар', good:['жамағайын'], ru:'дальние родственники'}
  ]);
  assert.deepEqual(drafts(4288), [
    {bad:'істеп жатсың ба', good:['істеп жатырсың ба']},
    {bad:'жатырған', good:['жатқан']},
    {bad:'отқан', good:['отырған']}
  ]);
  assert.deepEqual(drafts(4651), [{bad:'ЖадЫ', good:['Жад']}]);
});

test('commas stay in sentences, slashes separate complete alternatives only', () => {
  assert.deepEqual(drafts(4628), [{
    bad:'күдікпен қарсы алып, жымиыспен шығарып салды',
    good:['күмәнданып қарсы алып, жымиып шығарып салды'],
    ru:'Встретили с сомнением, провожали с улыбкой'
  }]);
  assert.deepEqual(drafts(4627), [{
    bad:'Астанада суық', good:['Астанада күн суық', 'Астана суық'], ru:'в Астане холодно'
  }]);
  assert.deepEqual(drafts(4415), [{bad:'наурыздарыңызбен', good:['Наурыз құтты болсын']}]);
  assert.deepEqual(drafts(4630), []);
});

test('collects distinct alternatives in source order and resets glosses between groups', () => {
  const text = '❌ «Жақын туыстар!» 🇷🇺 Близкие родственники. ✅ Ағайын! ✅ Ағайын-туыс.\r\n' +
    '❌ЖАҚЫН ТУЫСТАР\n✅ ағайын\n✅ ағайын туыс\n✔️ туысқан\n' +
    '❌ алыс туыстар 🇰🇿 жамағайын. #сөздік #тіл';
  assert.deepEqual(extractPairs(text), [
    {bad:'Жақын туыстар', good:['Ағайын','Ағайын-туыс','туысқан'], ru:'Близкие родственники'},
    {bad:'алыс туыстар', good:['жамағайын']}
  ]);
  assert.deepEqual(extractPairs('❌ “Осы сөз” ✅ осы-сөз.'), []);
});

test('accepts plain and decorated arrows but rejects commentary and arrow chains', () => {
  assert.deepEqual(extractPairs('1. «Жады» → «Жад»!\n• ❌ киіммен ➡️ ✅ киімшең\nа → б → в'), [
    {bad:'Жады', good:['Жад']}, {bad:'киіммен', good:['киімшең']}
  ]);
  for (const id of [4652,4647,4631,4611,4514,3990,1806]) assert.deepEqual(drafts(id), [], String(id));
});

test('ignores URLs, promotions, markup, or unrelated checkmarks', () => {
  for (const text of [
    null, '', '✅ Жад', '❌ Жады\n#мысал\n✅ Жад',
    '❌ Жады\nБасқа мысал\n✅ Жад',
    '❌ Жады\n✅ https://example.kz/жад', '❌ Жады\n✅ <a>Жад</a>',
    'Каналға жазыл ➡️ @history_of_kui', 'Жад ⇒ t.me/арна', 'Жад ➡️ сөздік.kz',
    'Жады → Жад\u202E', '❌ Жады\n✅ Жад. Бұл түсініктеме.'
  ]) assert.deepEqual(extractPairs(text), [], String(text));
});

test('enforces form limits without cutting words or phrases', () => {
  const bad = 'ө'.repeat(160), good = 'ә'.repeat(160), ru = 'я'.repeat(240);
  assert.deepEqual(extractPairs('❌'+bad+' 🇷🇺'+ru+' ✅'+good), [{bad, good:[good], ru}]);
  assert.deepEqual(extractPairs('❌'+bad+'а ✅дұрыс'), []);
  assert.deepEqual(extractPairs('❌қате ✅'+good+'а'), []);
  assert.deepEqual(extractPairs('❌қате 🇷🇺'+ru+'я ✅дұрыс'), [{bad:'қате',good:['дұрыс']}]);
  const forms = Array.from({length:9}, (_,i) => 'балама '+i);
  assert.deepEqual(extractPairs('❌қате ✅'+forms.join('✅')), [{bad:'қате',good:forms.slice(0,8)}]);
});
