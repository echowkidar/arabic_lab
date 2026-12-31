"""Screenshots of the real app (demo data) into public/ui/*.jpg + boxes.json.
Usage: python capture.py [dash seq monitor call broadcast media submissions review audit login student studio]"""
import json, sys, time, traceback
from playwright.sync_api import sync_playwright
from stack import *

STUBS = (PRES / 'tools' / 'capture' / 'stubs.js').read_text(encoding='utf-8')
BOXES = UI / 'boxes.json'
boxes = json.loads(BOXES.read_text(encoding='utf-8')) if BOXES.exists() else {}
want = sys.argv[1:] or ['dash', 'seq', 'monitor', 'call', 'broadcast', 'media', 'submissions', 'review', 'audit', 'login', 'student', 'studio']

# Capture-only "video wall" layout: the app cannot show 25 cards on one screen, so for the dashboard
# the same card elements are re-arranged with CSS (header on top, screen left, mic + buttons right).
WALL = """
body > #root > div { max-width: none !important; padding-bottom: 16px !important; }
.cabin-grid { grid-template-columns: repeat(5, minmax(0,1fr)) !important; grid-auto-rows: 228px; gap: 12px !important; }
.cabin-grid > article { display: grid !important; grid-template-columns: minmax(0,1fr) 196px; grid-template-rows: auto auto minmax(0,1fr); height: 228px; }
.cabin-grid > article > div:has(> h3), .cabin-grid > article > div:has(h3) { grid-column: 1 / -1; grid-row: 2; padding: 8px 10px !important; }
.cabin-grid > article > div.bg-orange-500 { grid-column: 1 / -1; grid-row: 1; padding-top: 2px !important; padding-bottom: 2px !important; }
.cabin-grid > article > button { grid-column: 1; grid-row: 3; margin: 0 0 10px !important; margin-inline-start: 10px !important; aspect-ratio: auto !important; height: auto; min-height: 0; align-self: stretch; }
.cabin-grid > article > button img { width: 100%; height: 100%; object-fit: cover; }
.cabin-grid > article > div:nth-last-child(2) { grid-column: 2; grid-row: 3; align-self: start; padding: 2px 10px 0 !important; }
.cabin-grid > article > div:last-child { grid-column: 2; grid-row: 3; align-self: end; grid-template-columns: 1fr !important; gap: 4px !important; padding: 0 10px 10px !important; margin: 0 !important; }
.cabin-grid > article > div:last-child > button { height: 28px !important; min-height: 0 !important; padding-top: 0 !important; padding-bottom: 0 !important; }
.cabin-grid > article.hand-raised > div:last-child { gap: 3px !important; padding-bottom: 8px !important; }
.cabin-grid > article.hand-raised > div:last-child > button { height: 23px !important; font-size: 11px !important; }
"""
NOSCROLL = '*::-webkit-scrollbar{width:0!important;height:0!important} *{caret-color:transparent!important}'

errors = []


def box(loc):
    b = loc.bounding_box()
    return [round(b['x']), round(b['y']), round(b['width']), round(b['height'])] if b else None


def rec(name, **locs):
    out = boxes.setdefault(name, {})
    for k, loc in locs.items():
        try:
            if loc.count():
                out[k] = box(loc.first)
        except Exception as e:
            errors.append(f'box {name}.{k}: {e}')
    BOXES.write_text(json.dumps(boxes, indent=1), encoding='utf-8')


def shot(page, name):
    page.mouse.move(1, 1)
    page.evaluate('document.activeElement && document.activeElement.blur(); document.fonts.ready')
    page.wait_for_timeout(500)
    page.screenshot(path=str(UI / f'{name}.jpg'), type='jpeg', quality=93, timeout=300000)
    print('shot', name, flush=True)


class Lab:
    def __init__(self, browser):
        self.browser = browser
        self.ctxs = []

    def page(self, user=None, lang='en', size=(1920, 1080), dsf=2, avatar='student', screen=None, css=''):
        ctx = self.browser.new_context(viewport={'width': size[0], 'height': size[1]}, device_scale_factor=dsf,
                                       color_scheme='dark', permissions=['microphone', 'camera'])
        self.ctxs.append(ctx)
        token = login(user)['token'] if user else ''
        screen_url = thumb_full(screen) if screen else ''
        ctx.add_init_script(f"window.__demo={json.dumps({'avatar': avatar, 'screen': screen_url})};"
                            f"if(!sessionStorage.__init){{sessionStorage.__init=1;localStorage.setItem('arabic_lab_lang','{lang}');"
                            + (f"localStorage.setItem('arabic_lab_token','{token}');" if token else '') + '}')
        ctx.add_init_script(STUBS)
        page = ctx.new_page()
        page.set_default_timeout(300000)
        page.on('pageerror', lambda e: errors.append(f'{user}: {e}'))
        page.on('console', lambda m: errors.append(f'{user} console: {m.text[:200]}') if m.type == 'error' else None)
        page.goto(WEB)
        page.add_style_tag(content=NOSCROLL + css)
        return page

    def close(self):
        for c in self.ctxs:
            c.close()
        self.ctxs.clear()


def thumb_full(n):
    return 'data:image/jpeg;base64,' + base64.b64encode((CABINS / f'{n:02d}.jpg').read_bytes()).decode()


def card(page, n):
    return page.locator('.cabin-grid > article').nth(n - 1)


def wait_dash(page):
    page.wait_for_function("document.querySelectorAll('.cabin-grid > article img').length === 25")
    page.wait_for_timeout(2500)


def dash_boxes(page, name):
    cards = {f'cabin{i:02d}': card(page, i) for i in range(1, 26)}
    rec(name, **cards, **{f'preview{i:02d}': card(page, i).locator('> button') for i in range(1, 26)},
        stats=page.locator('main > div').first.locator('> div').first,
        grid=page.locator('.cabin-grid'),
        navbar=page.locator('header').first,
        alert=page.locator('[role=alert]'),
        broadcastButton=page.locator('button.btn-gold'),
        langSelect=page.locator('nav select'),
        submissionsButton=page.locator('nav button:has(svg.lucide-inbox)'),
        mediaButton=page.locator('nav button:has(svg.lucide-library)'),
        cabin07_screen=card(page, 7).locator('> button'),
        cabin18_screen=card(page, 18).locator('> button'))


def do_dash(lab, send):
    send('hand 7'); send('hand 18')
    for lang in ('en', 'ar', 'ur'):
        page = lab.page('professor', lang=lang, size=(2560, 1440), dsf=1.5, css=WALL)
        wait_dash(page)
        shot(page, f'dash_{lang}')
        dash_boxes(page, f'dash_{lang}')
        if lang == 'en' and not (UI / 'dash_full_en.jpg').exists():
            # the unmodified app layout, full page, for panning shots
            stock = lab.page('professor', dsf=1)
            wait_dash(stock)
            stock.mouse.move(1, 1)
            stock.screenshot(path=str(UI / 'dash_full_en.jpg'), type='jpeg', quality=93, full_page=True)
            rec('dash_full_en', **{f'cabin{i:02d}': card(stock, i) for i in range(1, 26)})
        lab.close()
    send('lower 7'); send('lower 18')


def do_seq(lab, send):
    send('lower 7'); send('lower 18')
    page = lab.page('professor', size=(2560, 1440), dsf=1.125, css=WALL)  # 2880x1620, same as 1920x1080 @1.5
    wait_dash(page)
    page.mouse.move(1, 1)
    frames = []
    for i in range(24):
        t = time.time()
        if i == 8: send('hand 7')
        if i == 15: send('hand 18')
        if i in (8, 15):
            page.wait_for_function(f"document.querySelectorAll('article.hand-raised').length === {1 if i == 8 else 2}")
        frames.append(page.screenshot(type='jpeg', quality=93, timeout=300000))
        page.wait_for_timeout(max(20, 250 - (time.time() - t) * 1000))
    for i, f in enumerate(frames):
        (UI / f'dash_seq_{i:02d}.jpg').write_bytes(f)
    dash_boxes(page, 'dash_seq_23')
    send('lower 7'); send('lower 18')


def student_page(lab, send, n, **kw):
    send(f'pause {n}')
    page = lab.page(f'cabin{n:02d}', screen=n, **kw)
    page.get_by_text('Raise hand').first.wait_for()
    page.wait_for_timeout(1500)
    return page


def do_monitor(lab, send):
    n = 7
    stu = student_page(lab, send, n, size=(1280, 720), dsf=1, avatar='student')
    stu.get_by_role('button', name='Share my screen').click()
    stu.wait_for_timeout(1000)
    prof = lab.page('professor', avatar='professor')
    prof.wait_for_function("document.querySelectorAll('.cabin-grid > article img').length >= 24")
    prof.wait_for_timeout(1500)
    card(prof, n).get_by_role('button', name='Monitor', exact=True).click()
    prof.wait_for_function("[...document.querySelectorAll('.modal-backdrop video')].filter(v=>v.videoWidth>0).length >= 2")
    prof.wait_for_timeout(3000)
    shot(prof, 'monitor')
    m = prof.locator('.modal-backdrop > div')
    rec('monitor', modal=m, screen=m.locator('video').first, webcam=m.locator('video').nth(1).locator('..'),
        header=m.locator('> div').first, record=m.get_by_role('button', name='Record'),
        callButton=m.locator('button.btn-primary'),
        audio=m.get_by_role('button', name='Listening'))
    lab.close(); send(f'resume {n}')


def do_call(lab, send):
    n = 5
    stu = student_page(lab, send, n, size=(1280, 720), dsf=1, avatar='student')
    prof = lab.page('professor', avatar='professor')
    prof.wait_for_function("document.querySelectorAll('.cabin-grid > article img').length >= 24")
    prof.wait_for_timeout(1500)
    card(prof, n).get_by_role('button', name='Video call').click()
    prof.wait_for_function("[...document.querySelectorAll('.modal-backdrop video')].filter(v=>v.videoWidth>0).length >= 2")
    prof.wait_for_timeout(5000)
    shot(prof, 'call')
    m = prof.locator('.modal-backdrop > div')
    stage = m.locator('> div.relative')
    rec('call', modal=m, stage=stage, selfView=stage.locator('> div').last, endCall=m.locator('button.btn-danger'),
        toolbar=m.locator('> div').last, header=m.locator('> div').first)
    lab.close(); send(f'resume {n}')


def do_broadcast(lab, send):
    prof = lab.page('professor', avatar='professor', screen=1)
    prof.wait_for_function("document.querySelectorAll('.cabin-grid > article img').length >= 24")
    prof.locator('button.btn-gold').first.click()
    m = prof.locator('.modal-backdrop > div')
    m.get_by_role('button', name='Share screen').click()
    prof.wait_for_timeout(1500)
    m.locator('button.btn-gold').click()
    prof.wait_for_timeout(6000)
    shot(prof, 'broadcast')
    rec('broadcast', modal=m, preview=m.locator('video').first, webcam=m.locator('video').nth(1).locator('..'),
        onAir=m.locator('.status-badge').first, stop=m.locator('button.btn-danger'), go=m.locator('button.btn-danger'), target=m.locator('.segmented'))
    m.locator('button.btn-danger').click()
    lab.close()


def do_media(lab, send):
    prof = lab.page('professor')
    prof.wait_for_timeout(2500)
    prof.locator('nav button:has(svg.lucide-library)').click()
    m = prof.locator('.modal-backdrop > div')
    m.get_by_text('Lesson 3 - Makharij al-Huruf').wait_for()
    prof.wait_for_timeout(800)
    shot(prof, 'media')
    rows = m.locator('li')
    rec('media', modal=m, tabs=m.locator('.segmented').first, upload=m.locator('label.border-dashed'),
        item1=rows.nth(0), item2=rows.nth(1), item3=rows.nth(2))
    boxes_ = m.locator('li input[type=checkbox]')
    for i in range(3):
        boxes_.nth(i).check()
    m.locator('.segmented').first.locator('button').nth(2).click()
    m.locator('button.btn-lg').wait_for()
    m.get_by_role('button', name='Selected cabins').or_(m.locator('button[aria-pressed]:has-text("abin")')).last.click()
    for i in (3, 5, 7, 8, 11, 12):
        m.locator(f'button[aria-pressed]').filter(has_text=f'{i:02d}').first.click()
    prof.wait_for_timeout(600)
    shot(prof, 'media_share')
    rec('media_share', modal=m, tabs=m.locator('.segmented').first, shareButton=m.locator('button.btn-lg'))
    lab.close()


def open_submissions(lab):
    prof = lab.page('professor')
    prof.wait_for_timeout(2500)
    prof.locator('nav button:has(svg.lucide-inbox)').click()
    return prof, prof.locator('.modal-backdrop > div')


def do_submissions(lab, send):
    prof, m = open_submissions(lab)
    m.get_by_role('button', name='All', exact=True).click()
    m.locator('li', has_text='Lesson 3 - Makharij practice').locator('button').click()
    m.locator('form').wait_for()
    prof.wait_for_timeout(3000)
    shot(prof, 'submissions')
    rec('submissions', modal=m, list=m.locator('ul').first, gradeForm=m.locator('form'),
        marks=m.locator('form input').first, remark=m.locator('textarea'),
        player=m.locator('audio').locator('..'), selected=m.locator('li', has_text='Lesson 3 - Makharij practice'))
    rec('submissions', row=m.locator('li', has_text='Lesson 3 - Makharij practice'), panel=m.locator('form').locator('..'))
    lab.close()


def do_review(lab, send):
    prof, m = open_submissions(lab)
    m.get_by_role('button', name='Practice sessions').click()
    m.locator('li', has_text='Lesson 3 - Makharij practice').locator('button').click()
    m.locator('textarea').wait_for()
    prof.wait_for_function("document.querySelectorAll('.modal-backdrop canvas').length >= 4")
    m.locator('form input').first.fill('9')
    m.locator('textarea').fill('Well done! Your third take is excellent. The letter ayn is clear and steady.')
    prof.wait_for_timeout(1500)
    shot(prof, 'review')
    canv = m.locator('canvas')
    tl = m.locator('.overflow-x-auto').first
    rec('review', modal=m, timeline=tl, track1=canv.nth(0), track2=canv.nth(1), track3=canv.nth(2), track4=canv.nth(3),
        gradeForm=m.locator('form'), list=m.locator('ul').first)
    lab.close()


def do_audit(lab, send):
    prof = lab.page('admin')
    prof.wait_for_timeout(2500)
    prof.locator('nav button:has(svg.lucide-users)').click()
    m = prof.locator('.modal-backdrop > div')
    m.get_by_role('tab', name='Monitoring history').click()
    m.locator('tbody tr').nth(5).wait_for()
    prof.wait_for_timeout(800)
    shot(prof, 'audit')
    rec('audit', modal=m, table=m.locator('table'), row1=m.locator('tbody tr').first, tabs=m.get_by_role('tablist'))
    lab.close()


def do_login(lab, send):
    page = lab.page()
    page.locator('#login-username').wait_for()
    page.wait_for_timeout(1000)
    shot(page, 'login')
    rec('login', card=page.locator('.glass-panel-elevated').first, consent=page.locator('input[type=checkbox]').locator('..'),
        signIn=page.locator('button[type=submit]'), username=page.locator('#login-username'))
    lab.close()


def unlock(page):
    gate = page.locator('#learner-gate')
    gate.locator('input').first.fill('ARB-2405')
    gate.locator('input[type=password]').fill('4826')
    gate.locator('button[type=submit]').click()
    page.get_by_text('Lesson 3 - Makharij practice').first.wait_for()
    page.wait_for_timeout(1500)


def do_student(lab, send):
    n = 5
    send(f'pause {n}')
    page = lab.page(f'cabin{n:02d}', size=(1920, 1080), screen=n)
    page.get_by_text('Raise hand').first.wait_for()
    unlock(page)
    page.get_by_role('button', name='Dialogue', exact=True).click()  # keeps the Quran sample text out of the shot
    page.evaluate('window.scrollTo(0,0)')
    page.wait_for_timeout(1500)
    shot(page, 'student')
    header = page.locator('.glass-panel-elevated').first
    right = page.locator('.lg\\:col-span-5')
    rec('student', header=header, materials=right.locator('.glass-panel').first, rightColumn=right,
        raiseHand=header.locator('button').first, callProfessor=header.locator('button.btn-primary'),
        practiceStudio=page.locator('.glass-panel', has_text='Practice Studio').first)
    page.screenshot(path=str(UI / 'student_full.jpg'), type='jpeg', quality=93, full_page=True)
    lab.close(); send(f'resume {n}')


def do_studio(lab, send):
    n = 5
    send(f'pause {n}')
    page = lab.page(f'cabin{n:02d}', screen=n)
    page.get_by_text('Raise hand').first.wait_for()
    unlock(page)
    page.locator('button', has_text='Lesson 3 - Makharij practice').last.click()
    m = page.locator('.modal-backdrop > div')
    page.wait_for_function("document.querySelectorAll('.modal-backdrop canvas').length >= 4")
    page.wait_for_timeout(2000)
    shot(page, 'studio')
    canv = m.locator('canvas')
    up = 'xpath=ancestor::div[contains(@class,"border-b")][1]'
    rows = {k: canv.nth(i).locator(up) for i, k in enumerate(['ref', 'take1', 'take2', 'take3'])}
    bs = [canv.nth(i).bounding_box() for i in range(canv.count())]
    x0, y0 = min(b['x'] for b in bs), min(b['y'] for b in bs)
    boxes.setdefault('studio', {})['waves'] = [round(x0), round(y0), round(max(b['x'] + b['width'] for b in bs) - x0),
                                               round(max(b['y'] + b['height'] for b in bs) - y0)]
    rec('studio', **rows, modal=m, timeline=m.locator('.overflow-x-auto').first, track1=canv.nth(0), track2=canv.nth(1),
        track3=canv.nth(2), track4=canv.nth(3), recordButton=m.locator('button.btn-danger'))
    lab.close(); send(f'resume {n}')


start_server()
try:
    start_web()
    send = start_sim()
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME, args=[
            '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required',
            '--disable-features=WebRtcHideLocalIpsWithMdns', '--hide-scrollbars', '--disable-gpu',
            '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
            '--disable-backgrounding-occluded-windows'])
        lab = Lab(browser)
        for name in want:
            try:
                print('==', name, flush=True)
                globals()[f'do_{name}'](lab, send)
            except Exception:
                print('FAILED', name, flush=True)
                traceback.print_exc()
                for i, c in enumerate(lab.ctxs):
                    try:
                        c.pages[0].screenshot(path=str(CACHE / f'fail_{name}_{i}.png'), timeout=60000)
                    except Exception:
                        pass
                lab.close()
        browser.close()
finally:
    stop_all()
    print('\n'.join(errors[:40]))
