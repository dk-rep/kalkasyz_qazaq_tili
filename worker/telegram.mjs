// Public t.me/s/kalkastop preview, parsed in a Worker without running page scripts.
const entities = new Map(Object.entries({
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  laquo: '«', raquo: '»', ndash: '–', mdash: '—', hellip: '…',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bdquo: '„',
}));

// HTMLRewriter may split one entity across multiple text chunks. Decode once
// after joining the text, so "&amp;lt;" stays literal "&lt;".
function decode(value) {
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (raw, key) => {
    if (key[0] !== '#') return entities.get(key) ?? raw;
    const n = /^#x/i.test(key) ? parseInt(key.slice(2), 16) : Number(key.slice(1));
    return n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : '�';
  });
}

function photoSource(style) {
  const match = decode(style).match(/background-image\s*:\s*url\(\s*['"]?(https:\/\/[^\s'")]+)['"]?\s*\)/i);
  if (!match) return '';
  try {
    const url = new URL(match[1]);
    const allowed = /\.(?:telesco\.pe|telegram-cdn\.org|cdn-telegram\.org|telegram\.org|t\.me)$/i;
    if (url.protocol === 'https:' && !url.port && !url.username && !url.password && allowed.test(url.hostname)) {
      return url.href;
    }
  } catch { /* A bad image URL must not discard a valid caption. */ }
  return '';
}

const kinds = [
  ['video', 'video'], ['photo', 'photo'], ['voice', 'audio'], ['audio', 'audio'],
  ['document', 'document'], ['poll', 'poll'], ['link_preview', 'web_page'],
  ['sticker', 'sticker'], ['unsupported', 'other'], ['error', 'other'],
];

function finish(post) {
  const {id, stamp, classes} = post;
  const day = stamp.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(stamp) || !Number.isFinite(Date.parse(stamp)) ||
      !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) {
    throw new Error('Invalid date on Telegram post ' + id);
  }
  const text = decode(post.body.join('')).trim();
  const media = kinds.find(([key]) => classes.has(key))?.[1] ?? '';
  if ((!text && !media) || text.length > 16384) throw new Error('Invalid content on Telegram post ' + id);
  return {id, date: day, text, media, photoUrl: media === 'photo' ? post.photoUrl : ''};
}

export async function readPage(response) {
  const limit = 4 * 1024 * 1024;
  if (response.status !== 200 || !response.body || Number(response.headers.get('content-length')) > limit) {
    throw new Error('Invalid Telegram response');
  }
  const rows = new Map();
  let current = null, wrappers = 0, messages = 0;
  const rewriter = new HTMLRewriter()
    .on('div.tgme_widget_message_wrap', {element() { wrappers++; }})
    .on('div[data-post]', {element(el) {
      messages++;
      const address = el.getAttribute('data-post');
      const prior = current;
      current = null;
      el.onEndTag(() => { current = prior; });
      if (!address.startsWith('kalkastop/')) return;
      const id = Number(address.slice('kalkastop/'.length));
      if (!Number.isSafeInteger(id) || id < 1 || address !== 'kalkastop/' + id || rows.has(id)) {
        throw new Error('Invalid or duplicate Telegram post');
      }
      current = {id, stamp: '', body: [], classes: new Set(), photoUrl: ''};
      rows.set(id, current);
    }})
    .on('div[data-post] time[datetime]', {element(el) {
      if (current) current.stamp = el.getAttribute('datetime');
    }})
    .on('div[data-post] [class]', {element(el) {
      if (!current) return;
      for (const name of el.getAttribute('class').split(/\s+/)) {
        const key = name.match(/^tgme_widget_message_(video|photo|voice|audio|document|poll|link_preview|sticker|unsupported|error)(?:_|$)/);
        if (key) current.classes.add(key[1]);
        if (name === 'tgme_widget_message_photo_wrap' && !current.photoUrl) {
          current.photoUrl = photoSource(el.getAttribute('style') || '');
        }
      }
    }});
  for (const field of ['text', 'poll_question']) {
    const selector = 'div[data-post] .tgme_widget_message_' + field;
    rewriter.on(selector, {text(chunk) { current?.body.push(chunk.text); }})
      .on(selector + ' br', {element() { current?.body.push('\n'); }});
  }

  // Drive the streaming parser and discard the markup. A partial preview must
  // fail rather than advance the cursor past a message we could not parse.
  let size = 0;
  for await (const chunk of rewriter.transform(response).body) {
    size += chunk.byteLength;
    if (size > limit) throw new Error('Oversized Telegram page');
  }
  if (!rows.size || current || (wrappers && messages !== wrappers)) throw new Error('Incomplete @kalkastop preview');
  return Array.from(rows.values(), finish).sort((a, b) => a.id - b.id);
}
