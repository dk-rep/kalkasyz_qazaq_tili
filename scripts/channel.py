"""Extend the archive snapshot with more recent public channel entries."""
import json
import re
import sys
from html import unescape
from pathlib import Path
from urllib.request import urlopen
from urllib.parse import urlparse

channel='https://t.me/s/kalkastop'
def read_page(before):
    suffix='?before='+str(before) if before else ''
    with urlopen(channel+suffix,timeout=20) as response:
        html=response.read().decode()
    parts=re.split(r'data-post="kalkastop/(\d+)"',html)[1:]
    for key,block in zip(parts[::2],parts[1::2]):
        date=re.search(r'<time[^>]+datetime="([^"]+)"',block)
        body=re.search(r'<div class="tgme_widget_message_text[^>]*>(.*?)</div>',block,re.S)
        photo=re.search(r'''<a class="tgme_widget_message_photo_wrap[^>]+background-image:url\('([^']+)''',block)
        kind='video' if 'tgme_widget_message_video' in block else 'photo' if photo else ''
        if not kind:
            for media in ['voice','audio','document','poll','link_preview','sticker']:
                if 'tgme_widget_message_'+media in block:
                    kind={'voice':'audio','link_preview':'web_page'}.get(media,media)
                    break
        if not date: continue
        txt=re.sub(r'<br\s*/?>','\n',body[1]) if body else ''
        yield (int(key),date[1],unescape(re.sub('<[^>]+>','',txt)).strip(),kind,photo[1] if photo else '')

def sync(target,cutoff=4589):
    root=Path(__file__).resolve().parent.parent
    album=root/'dist'/'assets'/'channel'
    album.mkdir(parents=True,exist_ok=True)
    before=None
    posts={}
    for _ in range(8):
        page=list(read_page(before))
        if not page: break
        for key,date,txt,kind,photo in page:
            if key<=cutoff: continue
            if kind=='photo' and photo and not (album/f'{key}.jpg').exists():
                host=urlparse(photo).hostname or ''
                if not host.endswith(('.telesco.pe','.telegram-cdn.org','.cdn-telegram.org','.telegram.org','.t.me')): continue
                with urlopen(photo,timeout=20) as img:
                    if img.headers.get_content_type()=='image/jpeg':
                        (album/f'{key}.jpg').write_bytes(img.read())
            posts[key]=dict(id=key,date=date,text=txt,media=dict(type=kind))
        earliest=min(row[0] for row in page)
        if earliest<=cutoff or earliest==before: break
        before=earliest
    target.write_text(json.dumps(list(posts.values()),ensure_ascii=False))
    print('Loaded',len(posts),'public posts and',len(list(album.glob('*.jpg'))),'photos')
if __name__=='__main__':
    sync(Path(sys.argv[1]))
