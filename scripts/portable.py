"""Create one portable HTML copy with the dictionary, text archive and local assets."""
from base64 import b64encode
from pathlib import Path
import json, re, sys

root=Path(__file__).resolve().parent.parent/'dist'
def read(file):return (root/file).read_text()
def uri(file):
    p=root/file
    mime={'.woff2':'font/woff2','.svg':'image/svg+xml','.jpg':'image/jpeg','.webp':'image/webp'}[p.suffix]
    return 'data:'+mime+';base64,'+b64encode(p.read_bytes()).decode()
def script(value):
    return '<script>'+value.replace('</script','<\\/script')+'</script>'
html=read('index.html')
html=re.sub(r'\s*<link rel="preload"[^>]+>', '', html)
html=re.sub(r'\s*<script src="[^"]+" defer></script>', '',html)
css=read('style.css')
for asset in ['fonts/Onest.woff2','fonts/Lora.woff2','fonts/Lora-Italic.woff2']:
    css=css.replace(asset,uri(asset))
html=re.sub(r'((?:src|href)=")(assets/[\w.-]+\.(?:svg|webp|jpg))"',
            lambda m: m[1]+uri(m[2])+'"',html)
html=html.replace('<link rel="stylesheet" href="style.css">','<style>'+css+'</style>')
images={p.stem:uri(p) for p in (root/'assets/channel').glob('*.jpg')}
app=read('app.js').replace("(p.remote?updateRoot:'')+'assets/channel/'+p.id+'.jpg'",'bundledPictures[p.id]')
scripts='\n'.join(script(read(k)) for k in ('assets/icons.js','data/entries.js','data/channelPosts.js','engine.js'))
# A local export includes the latest imported posts even without network access.
updates=json.loads(read('data/updates.json'))
if updates:
    payload=json.dumps(updates,ensure_ascii=False).replace('<','\\u003c')
    scripts+='\n'+script('window.channelPosts='+payload+'.concat(window.channelPosts);')
scripts+='\n'+script('const bundledPictures='+json.dumps(images)+';')+'\n'+script(app)
licenses='\n'.join(read(k) for k in ('fonts/lora-LICENSE.txt','fonts/onest-LICENSE.txt','assets/lucide-LICENSE.txt'))
html=html.replace('</body>',scripts+'\n<!--\n'+licenses.replace('--','- -')+'\n-->\n</body>')
Path(sys.argv[1]).write_text(html)
