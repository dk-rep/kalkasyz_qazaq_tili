// Drafts only. Use the same equality key as dist/engine.js, without its fuzzy folding.
export function normalizeTerm(s) {
  return s.normalize('NFC').toLocaleLowerCase('kk').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const marker = /(❌|✅|✔|⁉|🇷🇺|🇰🇿)/u;
const arrow = /(?:→|⇒|➜|➡|->|=>)/u;
const ending = /[.,!?;:]+$/u;
const quotes = /^«(.+)»$|^“(.+)”$|^„(.+)“$|^"(.+)"$|^‘(.+)’$/u;
const kazakhLetters = /[әіңғүұқөһ]/iu;
const explanation = /(?:^|\s)(?:орыс тілінде|қазақ тілінде|дәл осы жерде|бұл контексте|деген сөз|деген дұрыс|деп аталады|деп айтылады|етістігі|дұрысырақ|арнаға жазыл|каналға жазыл|сілтемеге өт)(?:\s|$)/iu;

function clean(value, max = 160) {
  let term = value.replace(/\s+/gu, ' ').trim().replace(ending, '').trim();
  const quoted = term.match(quotes);
  if (quoted) term = quoted.slice(1).find(Boolean).trim().replace(ending, '').trim();
  // Reject ambiguous fragments and prose instead of cutting words to fit the form.
  if (term.length > max || !/\p{Script=Cyrillic}/u.test(term) || explanation.test(term) ||
      /[\p{Cc}\p{Cf}()\[\]{}<>@#*~_=|:;!?…]|\.{2}|\.\s|\s[-–—]\s|\p{Extended_Pictographic}/u.test(term)) return '';
  return term;
}

function gloss(raw) {
  const ru = clean(raw.trim().replace(/^(?:орысша|на русском)\s*:\s*/iu, ''), 240);
  return kazakhLetters.test(ru) || /(?:^|\s)(?:деген|емес|деп|яғни)(?:\s|$)/iu.test(ru) ? '' : ru;
}

function alternatives(raw) {
  // Commas can belong to a sentence. Don't split a slash embedded in a phrase,
  // e.g. "Айт құтты/қабыл болсын", into two incomplete alternatives.
  if (raw.includes('/') && (raw.includes(',') || (/\S\/\S/u.test(raw) && /\s/u.test(raw.trim())))) return [];
  const terms = raw.split('/').map(s => clean(s));
  if (terms.some(s => !s) || (terms.some(s => s.includes(' ')) && terms.some(s => !s.includes(' ')))) return [];
  return terms;
}

export function extractPairs(text) {
  if (typeof text !== 'string') return [];
  const byBad = new Map();
  let bad = '', ru = '', answered = false;

  function add(raw) {
    if (!bad || bad.includes('/')) return;
    const key = normalizeTerm(bad);
    for (const good of alternatives(raw)) {
      const alt = normalizeTerm(good);
      if (alt === key) continue;
      const pair = byBad.get(key) || {bad, good: []};
      if (pair.good.length < 8 && !pair.good.some(s => normalizeTerm(s) === alt)) pair.good.push(good);
      if (ru && !pair.ru) pair.ru = ru;
      byBad.set(key, pair);
      answered = true;
    }
  }

  for (let line of text.normalize('NFC').replace(/[\u00ad\u200b\ufe0f]/g, '').split(/[\r\n\u2028\u2029]+/u)) {
    line = line.trim().replace(/\s+/gu, ' ').replace(/^(?:[•-]|\d+[.)]) /u, '').replace(/(?: #[\p{L}\p{N}_]+)+$/u, '');
    if (!line) continue;
    if (/(?:https?:|www\.|t\.me\/|[\p{L}\p{N}_-]\.[a-z]{2,}\b|[@#])/iu.test(line)) {
      bad = '';
      continue;
    }
    if (arrow.test(line)) {
      const parts = line.split(arrow);
      ru = '';
      if (parts.length === 2) {
        bad = clean(parts[0].replace(/^❌\s*/u, ''));
        add(parts[1].trim().replace(/^(?:✅|✔)\s*/u, ''));
      }
      bad = '';
      continue;
    }
    const parts = line.split(marker);
    if (parts[0].trim()) {
      // An unmarked Russian source line sometimes sits between the two signs.
      if (!bad || answered || ru || !/(?:^|\s)(?:с|в|на|за|по|для|от|из|из-за)(?:\s|$)/iu.test(line)) bad = '';
      else {
        ru = gloss(line);
        if (!ru) bad = '';
      }
      continue;
    }
    for (let i = 1; i < parts.length; i += 2) {
      const sign = parts[i], value = parts[i + 1].trim();
      if (sign === '❌') {
        bad = clean(value);
        ru = '';
        answered = false;
      } else if (sign === '⁉' || sign === '🇷🇺') {
        if (bad && !answered && !ru) ru = gloss(value);
      } else {
        add(value);
      }
    }
  }
  return [...byBad.values()];
}
