// Compile only the recent posts and normalized dictionary keys into the cron Worker.
import {readFileSync,writeFileSync} from 'node:fs';
import {normalizeTerm} from '../worker/pairs.mjs';
const data = name => {
  const source = readFileSync(new URL('../dist/data/'+name+'.js', import.meta.url),'utf8').trim();
  return JSON.parse(source.slice(source.indexOf('=')+1).replace(/;$/, ''));
};
const recent = data('channelPosts').slice(0,20);
const existing = Object.create(null);
for (const {bad,good} of data('entries')) {
  (existing[normalizeTerm(bad)] ??= []).push(...good.map(normalizeTerm));
}
writeFileSync(new URL('../worker/baseline.mjs', import.meta.url),
  'export const recent = '+JSON.stringify(recent)+';\nexport const existing = '+JSON.stringify(existing)+';\n');
