"""Generate static data from the two documented snapshots and the channel export."""
from collections import Counter
import json
import re
import sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
base, pairs, recent = map(Path, sys.argv[1:])
output = root / 'dist' / 'data'
output.mkdir(exist_ok=True)
posts = json.loads(base.read_text()) + json.loads(recent.read_text())
post_index = {p['id']: p for p in posts}
archive = []
for n, p in sorted(post_index.items(), reverse=True):
    media = p.get('media', {}).get('type', '')
    archive.append(dict(id=n, text=p['text'].strip(), date=p['date'][:10], media=media,
                        local=(root/'dist'/'assets'/'channel'/f'{n}.jpg').exists()))
def write(name, data):
    string=json.dumps(data,ensure_ascii=False,separators=(',',':'))
    (output/(name+'.js')).write_text('window.'+name+'='+string+';\n')
write('channelPosts',archive)
print(len(archive),'posts',Counter(p['media'] for p in archive))

entries = []
seen = set()
def clean(s):
    return ' '.join(s.replace('\u00ad','').split()).strip('«»" .')
def key(s):
    return re.sub(r'[^а-яёәіңғүұқөһ0-9]', '',s.casefold())
def add(idx,post,category,wrong,correct,**data):
    token = key(wrong)
    if token in seen or not token or post not in post_index: return
    seen.add(token)
    entries.append(dict(id=idx,post=post,cat=category,bad=wrong,good=correct,**data))

lines = (root/'scripts'/'featured.txt').read_text().splitlines()
for i,line in enumerate(lines):
    if not line.strip(): continue
    post,cat,wrong,correct,why,example=line.split('|')
    add(f'f{i+1}',int(post),cat,wrong,[correct],why=why,example=example)
print(len(entries),'curated')
for i,line in enumerate(pairs.read_text().splitlines()):
    d = json.loads(line)
    if d['confidence']!='high' or not d['wrong'] or not d['correct']: continue
    wrong=clean(d['wrong'])
    correct=[clean(t) for t in d['correct'] if t.strip()]
    if not correct or not 4<=len(wrong)<=100 or not 2<=len(correct[0])<=110: continue
    # Ambiguous partial fragments and multi-pair extractions are available in the full archive.
    if re.search(r'[A-Za-z/*()…=\[\]<>]|\.{2,}',wrong+correct[0]) or any(x in wrong for x in [',',';',':','бірбәлелік','бірнәрсе','осындай-осындай']): continue
    if not re.search('[а-яА-Я]',wrong) or key(wrong)==key(correct[0]) or not key(correct[0]): continue
    if wrong.lower() in ['болып табылады','жатыр','біреумен','сондай-ақ','деген','халық','баратыны','белгілі','жаңа','өтті','қазақ','жақсы','және','бірдеңе','жоқ','кейін','осы','адам','біз','көп','қатты','кетті','мүмкін','қабылдау','барлығы','келесі','шығанақ','біреу','орын ауыстырды','қолжетімді','сенің','жатқан','үшін','айтты','оның','маған','құрайды','станция','болады','нәтижесінде','туралы','дейін','өмір','бекітілген','белгілі','бола','астында','егер']: continue
    if d['post'] in [3,6,19,26,27,40,75,3066,2367,2369,1487,3904,4145,4179,65,1530,4615]: continue
    # Examples whose extracted alternatives refer to a different subject or just
    # part of the original phrase are better read in the source post.
    if d['post'] in {1188,1441,1485,1607,1626,1664,1668,2446,2557,2605,2851,2941,3511,3840,3898,4089,4148,4472,4569} or 2408<=d['post']<=2416: continue
    alts=[s for s in correct[1:4] if not re.search(r'[A-Za-z/*()…=]',s)]
    ru=d.get('russian','')
    ru=ru if ru and len(ru)<100 and not re.search('[a-zA-Z]',ru) else ''
    add(f'd{i+1}',d['post'],d['category'],wrong,[correct[0],*alts],ru=ru)
write('entries',entries)
print(len(entries),'entries',Counter(i['cat'] for i in entries))
