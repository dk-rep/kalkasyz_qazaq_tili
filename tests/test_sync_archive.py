"""Offline sync tests. No account, Telegram requests or project writes."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import call, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import channel
from sync_archive import sync

PHOTO = 'https://cdn4.telesco.pe/file/abc'
JPEG = b'\xff\xd8\xfftest\xff\xd9'


def message(key, text='Сөз', photo=''):
    image = f"""<a class="tgme_widget_message_photo_wrap" style="background-image:url('{photo}')"></a>""" if photo else ''
    return (f'<div class="tgme_widget_message_wrap js-widget_message_wrap">'
            f'<div data-post="kalkastop/{key}">{image}'
            f'<div class="tgme_widget_message_text js-message_text">{text}</div>'
            '<time datetime="2026-12-22T15:21:00+00:00"></time></div></div>')


class SyncTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        data = self.root / 'data'
        data.mkdir()
        self.baseline = data / 'channelPosts.js'
        self.baseline.write_text('window.channelPosts=[{"id":10}];\n')
        self.updates = data / 'updates.json'
        self.updates.write_text('[]\n')
        self.photo = self.root / 'assets/channel/12.jpg'
        fake = patch.object(channel, 'download')
        self.download = fake.start()
        self.addCleanup(fake.stop)

    def read(self):
        return json.loads(self.updates.read_text(encoding='utf-8'))

    def test_multiple_pages_overlap_gaps_plain_text_and_noop(self):
        body = '<b>Тіл</b> &amp; сөз<br/>&lt;/script&gt; data-post="example/888"'
        current = (message(14, body) + message(15)).encode()
        self.download.side_effect = [current, (message(10) + message(12) + message(14)).encode()]
        self.assertEqual(sync(self.root), (3, 0))
        self.assertEqual(self.download.call_args.args[0], channel.CHANNEL + '?before=14')
        self.assertEqual([p['id'] for p in self.read()], [15, 14, 12])
        self.assertEqual(self.read()[1]['text'], 'Тіл & сөз\n</script> data-post="example/888"')
        self.assertNotIn(b'</script>', self.updates.read_bytes())
        stamp = self.updates.stat().st_mtime_ns
        self.download.side_effect = [current]
        self.assertEqual(sync(self.root), (0, 0))
        self.assertEqual(stamp, self.updates.stat().st_mtime_ns)
        self.download.side_effect = [message(15, 'Түзету').encode()]
        self.assertEqual(sync(self.root), (0, 1))
        self.assertEqual(self.read()[0]['text'], 'Түзету')
        self.assertEqual(len(self.read()), 3)
        self.assertEqual(self.baseline.read_text(), 'window.channelPosts=[{"id":10}];\n')

    def test_invalid_or_stalled_pages_do_not_advance(self):
        newest = message(12, '', PHOTO).encode()
        for invalid in (b'', b'<html>Login</html>', newest, message(9).replace('datetime=', 'x=').encode(),
                        (message(9) + message(11).replace('data-post=', 'wrong=')).encode(),
                        message(9).replace('kalkastop/', 'another/').encode()):
            with self.subTest(invalid=invalid):
                self.download.side_effect = [newest, invalid]
                with self.assertRaises(ValueError):
                    sync(self.root)
                self.assertEqual(self.read(), [])
                self.assertFalse(self.photo.exists())

    def test_failed_photo_retries_next_run_and_keeps_caption(self):
        page = (message(10) + message(12, 'Сурет', PHOTO)).encode()
        self.download.side_effect = [page, TimeoutError(), page, JPEG, page]
        self.assertEqual(sync(self.root), (1, 0))
        self.assertEqual(self.read()[0], dict(id=12, date='2026-12-22', text='Сурет', media='photo', local=False))
        self.assertFalse(self.photo.exists())
        self.assertEqual(sync(self.root), (0, 1))
        self.assertTrue(self.read()[0]['local'])
        self.assertEqual(self.photo.read_bytes(), JPEG)
        self.assertEqual(sync(self.root), (0, 0))
        self.assertEqual(self.download.call_args_list.count(call(PHOTO, 'image/jpeg', channel.MAX_PHOTO)), 2)

    def test_only_telegram_jpegs(self):
        for url in ('https://elsewhere.example/?a=.t.me', 'http://cdn4.telesco.pe/x',
                    'https://cdn4.telesco.pe.example/x', 'https://cdn4.telesco.pe:8000/img'):
            with self.assertRaises(ValueError):
                channel.photo_bytes(url)
        self.download.assert_not_called()
        self.download.return_value = JPEG[:-2]
        with self.assertRaises(ValueError):
            channel.photo_bytes(PHOTO)

    def test_corrupt_archive_is_not_overwritten(self):
        self.updates.write_text('[{"id":10}]')
        with self.assertRaises(ValueError):
            sync(self.root)
        self.download.assert_not_called()
        self.assertEqual(self.updates.read_text(), '[{"id":10}]')


if __name__ == '__main__':
    unittest.main()
