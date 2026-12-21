"""Publish new public @kalkastop posts separately from the immutable archive."""
from datetime import date
from http.client import HTTPException
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

import channel


def validate(post, baseline):
    key = post['id']
    if type(key) is not int or not baseline < key <= 2**53 - 1:
        raise ValueError('Invalid post ID')
    if (date.fromisoformat(post['date']).isoformat() != post['date']
            or not isinstance(post['text'], str) or len(post['text']) > channel.MAX_TEXT
            or post['media'] not in channel.MEDIA or type(post['local']) is not bool
            or (post['local'] and post['media'] != 'photo')):
        raise ValueError(f'Invalid post {key}')


def sync(dist):
    data = dist / 'data'
    source = (data / 'channelPosts.js').read_text(encoding='utf-8').strip()
    baseline = max(p['id'] for p in json.loads(source.removeprefix('window.channelPosts=').removesuffix(';')))
    target = data / 'updates.json'
    existing = json.loads(target.read_text(encoding='utf-8'))
    if not isinstance(existing, list):
        raise ValueError('Expected an archive array')
    posts = {}
    for post in existing:
        validate(post, baseline)
        if post['id'] in posts:
            raise ValueError('Duplicate stored ID')
        posts[post['id']] = post

    # Keep old rows when Telegram no longer exposes them. Re-read edits on the
    # latest page. A repeated boundary on an older page cannot replace a newer row.
    latest = max(posts, default=baseline)
    incoming = {}
    for row in channel.recent_posts(latest):
        if row[0] > baseline:
            incoming.setdefault(row[0], row)

    album = dist / 'assets/channel'
    added = updated = 0
    with TemporaryDirectory(dir=dist) as tmp:
        stage = Path(tmp)
        for key, stamp, text, kind, url in incoming.values():
            post = dict(id=key, date=stamp[:10], text=text, media=kind, local=False)
            validate(post, baseline)
            if kind == 'photo':
                name = f'{key}.jpg'
                if (album / name).is_file():
                    post['local'] = True
                elif url:
                    try:
                        image = channel.photo_bytes(url)
                    except (OSError, HTTPException, ValueError):
                        # Publish the caption and Telegram link even when the CDN fails.
                        print(f'Photo unavailable on post {key}', file=sys.stderr)
                    else:
                        (stage / name).write_bytes(image)
                        post['local'] = True
            if key not in posts:
                added += 1
            elif posts[key] != post:
                updated += 1
            posts[key] = post

        ordered = [posts[k] for k in sorted(posts, reverse=True)]
        if ordered != existing:
            # Keep Telegram markup inert even if the JSON is embedded in an HTML export.
            payload = json.dumps(ordered, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c')
            (stage / target.name).write_text(payload + '\n', encoding='utf-8')
        for path in stage.glob('*.jpg'):
            album.mkdir(parents=True, exist_ok=True)
            path.replace(album / path.name)
        if ordered != existing:
            (stage / target.name).replace(target)

    print(f'Archive through #{max(posts, default=baseline)}: {added} new, {updated} updated')
    return added, updated


if __name__ == '__main__':
    sync(Path(__file__).resolve().parents[1] / 'dist')
