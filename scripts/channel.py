"""Read Telegram's public HTML preview without an account or bot token."""
from datetime import datetime
from html import unescape
from http.client import HTTPException
import json
from pathlib import Path
import re
import sys
import time
from urllib.parse import urlsplit
from urllib.request import build_opener, HTTPRedirectHandler

CHANNEL = 'https://t.me/s/kalkastop'
PHOTO_HOSTS = ('.telesco.pe', '.telegram-cdn.org', '.cdn-telegram.org', '.telegram.org', '.t.me')
MAX_PHOTO = 8 * 1024 * 1024
MAX_TEXT = 16_384
MEDIA = {'', 'photo', 'video', 'audio', 'document', 'poll', 'web_page', 'sticker', 'other'}


class NoRedirect(HTTPRedirectHandler):
    """Neither the channel nor a photo can redirect the runner to another host."""
    def redirect_request(self, *args):
        return None


def download(url, mime, limit):
    for attempt in range(3):
        try:
            with build_opener(NoRedirect).open(url, timeout=20) as response:
                if response.status != 200 or response.headers.get_content_type() != mime:
                    raise ValueError(f'Expected {mime} from Telegram')
                data = response.read(limit + 1)
                if not data or len(data) > limit:
                    raise ValueError('Invalid Telegram response size')
                return data
        except (OSError, HTTPException):
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def photo_bytes(url):
    parsed = urlsplit(url)
    if (parsed.scheme != 'https' or parsed.username is not None or parsed.port not in (None, 443)
            or not (parsed.hostname or '').endswith(PHOTO_HOSTS)):
        raise ValueError('Unexpected photo host')
    data = download(url, 'image/jpeg', MAX_PHOTO)
    if not data.startswith(b'\xff\xd8\xff') or not data.endswith(b'\xff\xd9'):
        raise ValueError('Invalid or truncated JPEG')
    return data


def parse_page(html):
    # Never advance the cursor on an empty preview, a login screen, or a partial parse.
    parts = re.split(r"""<div\b[^>]*?\bdata-post=["']([^"']*)["']""", html)
    wrappers = re.findall(r'<div class="tgme_widget_message_wrap\b', html)
    if len(parts) == 1 or (wrappers and len(parts) // 2 != len(wrappers)):
        raise ValueError('Telegram did not return a complete @kalkastop preview')
    for address, block in zip(parts[1::2], parts[2::2]):
        if not re.fullmatch(r'kalkastop/[1-9][0-9]*', address):
            raise ValueError('Unexpected Telegram post address')
        key = int(address.split('/')[1])
        date = re.search(r'<time[^>]*\bdatetime="([^"]+)"', block)
        if not date:
            raise ValueError(f'Missing timestamp on post {key}')
        datetime.fromisoformat(date[1].replace('Z', '+00:00'))
        body = re.search(r'<div class="tgme_widget_message_text\b[^>]*>(.*?)</div>', block, re.S)
        text = re.sub(r'<br\s*/?>', '\n', body[1]) if body else ''
        text = unescape(re.sub(r'<[^>]+>', '', text)).strip()
        if len(text) > MAX_TEXT:
            raise ValueError(f'Unexpected text length on post {key}')
        photo = re.search(r"""<a class="tgme_widget_message_photo_wrap[^>]+background-image:\s*url\('([^']+)""", block)
        kind = ''
        for media in ('video', 'photo', 'voice', 'audio', 'document', 'poll', 'link_preview', 'sticker'):
            if 'tgme_widget_message_' + media in block:
                kind = {'voice': 'audio', 'link_preview': 'web_page'}.get(media, media)
                break
        if not kind and not text:
            if 'tgme_widget_message_unsupported' not in block and 'tgme_widget_message_error' not in block:
                raise ValueError(f'Missing content on post {key}')
            kind = 'other'
        yield key, date[1], text, kind, unescape(photo[1]) if photo else ''


def read_page(before):
    suffix = f'?before={before}' if before else ''
    return parse_page(download(CHANNEL + suffix, 'text/html', 4 * 1024 * 1024).decode())


def recent_posts(cutoff):
    """Follow every older page until reaching the saved cursor, across gaps in IDs."""
    before = None
    for _ in range(100):
        rows = list(read_page(before))
        if not rows:
            raise ValueError('Empty Telegram page')
        earliest = min(row[0] for row in rows)
        if before is not None and (earliest >= before or max(row[0] for row in rows) > before):
            raise ValueError('Telegram pagination stalled')
        yield from rows
        if earliest <= cutoff:
            return
        before = earliest
    raise ValueError('Could not reach the last saved post within 100 pages')


def sync(target, cutoff=4589):
    """Legacy snapshot export for build_data.py."""
    album = Path(__file__).resolve().parents[1] / 'dist/assets/channel'
    album.mkdir(parents=True, exist_ok=True)
    posts = {}
    for key, date, txt, kind, photo in recent_posts(cutoff):
        if key <= cutoff:
            continue
        path = album / f'{key}.jpg'
        if kind == 'photo' and photo and not path.exists():
            path.write_bytes(photo_bytes(photo))
        posts[key] = dict(id=key, date=date, text=txt, media=dict(type=kind))
    target.write_text(json.dumps(list(posts.values()), ensure_ascii=False), encoding='utf-8')
    print('Loaded', len(posts), 'public posts and', len(list(album.glob('*.jpg'))), 'photos')


if __name__ == '__main__':
    sync(Path(sys.argv[1]))
