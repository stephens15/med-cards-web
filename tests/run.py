"""Runs the whole app in a real browser with made-up cards. Usage: run.py [chromium|webkit] [folder for screenshots]"""
import functools, http.server, json, os, pathlib, sys, tempfile, threading
from playwright.sync_api import sync_playwright, expect

HERE = pathlib.Path(__file__).resolve().parent
kind = sys.argv[1] if len(sys.argv) > 1 else 'chromium'
shots = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(HERE.parent)))
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f'http://localhost:{server.server_port}/'
problems = []


def step(name): print('ok  ', name, flush=True)


with sync_playwright() as p:
    args = {'args': ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']} if kind == 'chromium' else {}
    browser = getattr(p, kind).launch(**args)
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, accept_downloads=True)
    # Stand-in for the phone's share menu: records what it was given.
    ctx.add_init_script("""window.shared = []; navigator.canShare = () => true;
      navigator.share = async (d) => { shared.push({title: d.title, files: d.files.map(f => [f.name, f.type, f.size])}); window.lastShared = d.files; };
      window.readLog = []; const W = Worker; window.Worker = class extends W { constructor(...a) { super(...a);
        this.addEventListener('message', (e) => readLog.push(e.data.lines)); } };""")
    page = ctx.new_page()
    page.set_default_timeout(15000)
    page.on('pageerror', lambda e: problems.append(str(e)))
    page.on('console', lambda m: problems.append(m.text) if m.type == 'error' else None)
    page.on('request', lambda r: problems.append('outside request ' + r.url) if not r.url.startswith((URL, 'blob:', 'data:')) else None)
    button = lambda name, exact=True: page.get_by_role('button', name=name, exact=exact)

    def snap(name):
        if shots:
            page.wait_for_timeout(500)
            page.screenshot(path=str(shots / f'{name}.png'))

    def names(): return page.locator('.row b').all_text_contents()

    def choose(side, file):
        button(f'Add photo of the {side}').click()
        with page.expect_file_chooser() as fc: button('Choose a picture').click()
        fc.value.set_files(str(HERE / file))
        expect(button('Use photo')).to_be_visible()

    page.goto(URL)
    expect(page.get_by_text('No cards yet')).to_be_visible()
    snap('1-empty')
    button('Add a card').click()
    choose('front', 'front.jpg')
    # The sample fills the whole picture, so drag each dot out to the picture's own corners.
    box = page.locator('.stage canvas').bounding_box()
    scale = min((box['width'] - 64) / 1600, (box['height'] - 64) / 1009)
    w, h = 1600 * scale, 1009 * scale
    left, top = box['x'] + (box['width'] - w) / 2, box['y'] + (box['height'] - h) / 2
    fw = .88
    fh = fw
    for n, (cx, cy) in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]):
        page.mouse.move(left + w * (.5 + (cx - .5) * fw), top + h * (.5 + (cy - .5) * fh))
        page.mouse.down()
        page.mouse.move(left + w * cx, top + h * cy, steps=4)
        if n == 0: snap('2-trim')
        page.mouse.up()
    button('Use photo').click()
    expect(page.get_by_label('Member ID')).to_have_value('NFH 804 217 5563', timeout=90000)
    if os.environ.get('SHOW_TEXT'):
        # Capture exactly what the app itself hands to the reader, then read it again.
        print(page.evaluate("""async () => {
          const { parse } = await import('./js/parser.js');
          return JSON.stringify(window.readLog.map((l) => [l && l.map((x) => x.text), l && parse(l)])); }"""))
    for label, value in {'Card name': 'Northfield Health', 'Member name': 'DANA R WHITLOCK', 'Group number': '0078-4412',
                         'Plan': 'PPO Choice Plus', 'RxBIN': '610591', 'RxPCN': 'ADV'}.items():
        expect(page.get_by_label(label)).to_have_value(value)
    step('front photo trimmed, read and filled in')
    choose('back', 'back.jpg')
    button('Use photo').click()
    expect(page.get_by_label('Phone')).to_have_value('1-800-555-0142', timeout=60000)
    expect(page.get_by_label('Card name')).to_have_value('Northfield Health')
    step('back photo adds the phone number')
    snap('3-edit')

    page.go_back()
    expect(page.get_by_text('Leave without saving?')).to_be_visible()
    button('Keep editing').click()
    expect(page.get_by_label('Group number')).to_have_value('0078-4412')
    step('going back warns before losing changes')
    button('Save card').click()

    expect(button('Email front and back')).to_be_visible()
    face = page.locator('.face')
    expect(face).to_have_attribute('aria-label', 'Front. Tap the card to see the back.')
    snap('4-front')
    face.click()
    expect(face).to_have_attribute('aria-label', 'Back. Tap the card to see the front.')
    snap('5-back')
    expect(page.locator('dd a')).to_have_attribute('href', 'tel:18005550142')
    button('Email front and back').click()
    sent = page.evaluate('shared[0]')
    assert sent['title'] == 'Northfield Health (front and back of card)', sent
    assert [f[:2] for f in sent['files']] == [['Northfield Health front.jpg', 'image/jpeg'], ['Northfield Health back.jpg', 'image/jpeg']], sent
    assert all(f[2] > 20000 for f in sent['files']), sent
    step('card turns over; both photos go to the share menu')

    # Two more cards, copied straight into storage.
    page.evaluate("""async () => { const s = await import('./js/store.js'); const c = (await s.load()).cards[0];
      const ph = {}; for (const k of ['front','back','thumb']) ph[k] = await s.photo(c.id, k);
      await s.save({...c, id: crypto.randomUUID(), name: 'Brightwater Dental'}, ph);
      await s.save({...c, id: crypto.randomUUID(), name: 'Clearview Vision', values: {}}, {front: ph.front, thumb: ph.thumb}); }""")
    button('Cards').click()
    expect(page.locator('.row')).to_have_count(3)
    snap('6-index')

    def drag(i, j, shot=None):
        a, b = page.locator('.handle').nth(i).bounding_box(), page.locator('.handle').nth(j).bounding_box()
        x = a['x'] + a['width'] / 2
        page.mouse.move(x, a['y'] + a['height'] / 2)
        page.mouse.down()
        page.mouse.move(x, b['y'] + b['height'] / 2 + (12 if j > i else -12), steps=12)
        page.wait_for_timeout(500)
        if shot: snap(shot)
        page.mouse.up()
        page.wait_for_timeout(300)

    drag(0, 2, '7-dragging')
    assert names() == ['Brightwater Dental', 'Clearview Vision', 'Northfield Health'], names()
    drag(1, 0)
    want = ['Clearview Vision', 'Brightwater Dental', 'Northfield Health']
    assert names() == want, names()
    page.reload()
    expect(page.locator('.row')).to_have_count(3)
    assert names() == want, names()
    page.locator('.handle').nth(2).focus()
    page.keyboard.press('ArrowUp')
    want = ['Clearview Vision', 'Northfield Health', 'Brightwater Dental']
    assert names() == want, names()
    step('drag and arrow keys reorder, and the order is kept')

    page.get_by_text('Clearview Vision').click()
    expect(button('Email front')).to_be_visible()
    button('Edit').click()
    page.get_by_label('Card name').fill('Clearview Eye Care')
    button('Save', True).click()
    expect(page.get_by_role('heading', name='Clearview Eye Care')).to_be_visible()
    button('Cards').click()
    expect(page.locator('.row')).to_have_count(3)
    assert names()[0] == 'Clearview Eye Care', names()
    step('an edited card keeps its place')

    expect(page.get_by_text('not backed up')).to_be_visible()
    button('Back up').click()
    button('Save backup').click()
    expect(page.get_by_text('All cards are in your last backup')).to_be_visible()
    text = page.evaluate('lastShared[0].text()')
    assert len(json.loads(text)['cards']) == 3
    saved = pathlib.Path(tempfile.mkdtemp()) / 'Med Cards backup.json'
    saved.write_text(text)
    for _ in range(3):
        n = page.locator('.row').count()
        page.locator('.open').first.click()
        button('Delete card').click()
        button('Delete').click()
        expect(page.locator('.row')).to_have_count(n - 1)
    expect(page.get_by_text('No cards yet')).to_be_visible()

    def restore(path):
        with page.expect_file_chooser() as fc: button('Restore a backup').click()
        fc.value.set_files(str(path))

    restore(HERE / 'front.jpg')
    expect(page.get_by_text("That isn't a Med Cards backup")).to_be_visible()
    button('OK').click()
    restore(saved)
    expect(page.get_by_text('Restore 3 cards?')).to_be_visible()
    button('Restore').click()
    expect(page.locator('.row')).to_have_count(3)
    assert names() == ['Clearview Eye Care', 'Northfield Health', 'Brightwater Dental'], names()
    page.get_by_text('Northfield Health').click()
    expect(page.get_by_text('NFH 804 217 5563')).to_be_visible()
    assert page.evaluate("document.querySelector('.turn img').decode().then(() => document.querySelector('.turn img').naturalWidth)") == 1600
    step('delete everything, then restore it all from the backup')

    if kind == 'chromium':
        button('Cards').click()
        button('Add a card').click()
        button('Add photo of the front').click()
        button('Take a photo').click()
        expect(button('Take photo')).to_be_enabled()
        snap('8-camera')
        button('Take photo').click()
        expect(button('Use photo')).to_be_visible()
        button('Rotate').click()
        button('Use photo').click()
        expect(page.locator('.slot img')).to_have_count(1)
        step('camera with grid takes a photo')
        page.evaluate('navigator.serviceWorker.ready.then(() => 1)')
        page.wait_for_function("caches.open('reader-1').then(c => c.keys()).then(k => k.length >= 3)")
        page.goto(URL + 'README.md')
        server.shutdown()
        server.server_close()
        ctx.set_offline(True)
        page.goto(URL)
        expect(page.locator('.row')).to_have_count(3)
        lines = page.evaluate("""async () => { const s = await import('./js/store.js'), r = await import('./js/reader.js');
          const l = await r.read(await s.photo((await s.load()).cards[1].id, 'front')); return l && l.length; }""")
        assert lines and lines > 8, lines
        step('works offline, text reading included')

    browser.close()

assert not problems, problems
print('ALL PASSED', kind)
