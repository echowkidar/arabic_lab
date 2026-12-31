"""Fresh demo database + demo content. Run once before capture.py."""
import datetime as dt, random, sqlite3, subprocess, shutil, wave, os
from PIL import ImageDraw, ImageFont
from stack import *

db = CACHE / 'demo.db'
for f in (db,):
    if f.exists(): f.unlink()
for d in ('media', 'student', 'recordings'):
    shutil.rmtree(CACHE / d, ignore_errors=True); (CACHE / d).mkdir()

PRISMA = str(SERVER / 'node_modules' / 'prisma' / 'build' / 'index.js')
subprocess.run(['node', PRISMA, 'db', 'push', '--skip-generate', '--schema', str(SERVER / 'prisma' / 'schema.prisma')], env=env(), cwd=CACHE, check=True)
subprocess.run(['node', TSX, str(SERVER / 'src' / 'seed.ts')], env=env(), cwd=CACHE, check=True, stdout=subprocess.DEVNULL)

RENAME = {'Adnan Sami': 'Daniyal Akhtar', 'Salman Farsi': 'Imran Siddiq', 'Haroon Rasheed': 'Kashif Nadeem',
          'Tariq Ziyad': 'Faisal Anwar', 'Mahmood Ghaznavi': 'Junaid Hashmi'}
c = sqlite3.connect(db)
for old, new in RENAME.items():
    c.execute('update User set name = replace(name, ?, ?)', (old, new))
c.execute("update User set name='Professor' where username='professor'")
c.commit(); c.close()

# ---- speech audio (offline Windows SAPI) ----
TEXTS = {
 'makharij': 'Lesson three. The points of articulation. Listen carefully. The letter ayn comes from the middle of the throat. Repeat after me. Ayn, ain, ilm, arab.',
 'market': 'At the market. Peace be upon you. How much are these apples? Ten riyals for one kilo. I would like one kilo, please. Here you are. Thank you.',
 'routine': 'My daily routine. I wake up early. I drink coffee in the morning. Then I go to the university, and I study Arabic every day.',
 'dictation': 'Dictation, unit four. The boy went to school. Once more. The boy went to school. The pen is on the desk.',
 'take1': 'As salamu alaykum. My name is student five. I am learning the letter ayn. Ayn. Ilm. Arab. Asal.',
 'take2': 'Second attempt. Ayn, from the middle of the throat. Ilm. Arab. Ayn. I think this one is better.',
 'take3': 'Third attempt, a little slower. Ilm. Arab. Asal. Thank you, professor.',
}
audio = {}
for k, text in TEXTS.items():
    out = CACHE / 'tmp' / f'{k}.wav'
    if not out.exists():
        ps = ("Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
              f"$s.Rate = 1; $s.SetOutputToWaveFile('{out}'); $s.Speak('{text}'); $s.Dispose()")
        subprocess.run(['powershell', '-NoProfile', '-Command', ps], check=True, env=env())
    with wave.open(str(out)) as w:
        audio[k] = (out.read_bytes(), round(w.getnframes() / w.getframerate(), 2))
    print(k, audio[k][1])

def pdf(title, lines):
    im = Image.new('RGB', (1240, 1754), 'white'); d = ImageDraw.Draw(im)
    big = ImageFont.truetype(r'C:\Windows\Fonts\segoeuib.ttf', 52); sm = ImageFont.truetype(r'C:\Windows\Fonts\segoeui.ttf', 34)
    d.rectangle((0, 0, 1240, 24), fill='#10b981'); d.text((100, 130), title, font=big, fill='#111')
    for i, l in enumerate(lines): d.text((100, 280 + i * 70), l, font=sm, fill='#333')
    b = io.BytesIO(); im.save(b, 'PDF'); return b.getvalue()

start_server()
try:
    prof = login('professor')['token']
    media = {}
    items = [
        ('makharij', 'Lesson 3 - Makharij al-Huruf'), ('market', 'Dialogue - At the Market'),
        ('routine', 'Listening - My Daily Routine'), ('dictation', 'Dictation - Unit 4'),
        ('grammar', 'Grammar Notes - The Nominal Sentence'), ('vocab', 'Vocabulary List - Unit 2'),
    ]
    for key, title in reversed(items):
        if key in audio:
            f = (f'{key}.wav', audio[key][0], 'audio/wav'); dur = round(audio[key][1])
        else:
            f = (f'{key}.pdf', pdf(title, ['Unit 2 - classroom handout', 'Read the examples aloud.', 'Practise with your partner.']), 'application/pdf'); dur = 0
        media[key] = call('POST', '/media', token=prof, files={'media': f}, fields={'title': title, 'durationSec': dur})['media']['id']
        time.sleep(0.05)
    call('POST', '/media-shares', {'mediaIds': [media[k] for k in ('makharij', 'market', 'dictation', 'grammar', 'vocab')], 'targetType': 'ALL'}, token=prof)
    call('POST', '/media-shares', {'mediaIds': [media['routine']], 'targetType': 'CABINS', 'cabins': [3, 5, 8, 11]}, token=prof)

    names = {}
    c = sqlite3.connect(db)
    for n, name in c.execute('select cabinNumber, name from User where cabinNumber is not null'):
        names[n] = name.split(' (')[0]
    c.close()

    learners = {}
    for n in (5, 7, 2, 11, 14, 18, 23):
        tok = login(f'cabin{n:02d}')['token']
        l = call('POST', '/learners/register', {'rollNo': f'ARB-24{n:02d}', 'name': names[n], 'pin': '4826'}, token=tok)
        learners[n] = (tok, {'X-Learner-Token': l['learnerToken']})

    recs = [  # cabin, title, audio, marks, remark  (oldest first)
        (23, 'Dialogue practice - At the Market', 'market', 8, 'Clear and confident. Watch the long vowels.'),
        (18, 'Reading aloud - My Daily Routine', 'routine', 7.5, 'Good effort. Slow down a little.'),
        (14, 'Letter Ayn - pronunciation', 'take2', None, None),
        (11, 'Dictation - Unit 4', 'dictation', None, None),
        (2, 'Greetings - self introduction', 'take1', 8.5, 'Very nice intonation.'),
        (7, 'Lesson 3 - Makharij practice', 'makharij', 9, 'Excellent pronunciation, well done! Your ayn is much clearer now. Keep it up.'),
        (5, 'Market dialogue - second try', 'take3', None, None),
    ]
    for n, title, a, marks, remark in recs:
        tok, lh = learners[n]
        r = call('POST', '/student-recordings', token=tok, headers=lh, files={'audio': ('r.wav', audio[a][0], 'audio/wav')},
                 fields={'title': title, 'durationSec': round(audio[a][1])})['recording']
        if marks is not None:
            call('PATCH', f"/student-recordings/{r['id']}/grade", {'marks': marks, 'maxMarks': 10, 'remark': remark}, token=prof)
        time.sleep(0.05)

    def practice(n, title, ref, takes, review=None):
        tok, lh = learners[n]
        s = call('POST', '/practice/sessions/mine', {'title': title, 'referenceMediaId': media[ref]}, token=tok, headers=lh)['session']
        for i, (a, off) in enumerate(takes, 1):
            call('POST', f"/practice/sessions/mine/{s['id']}/tracks", token=tok, headers=lh,
                 files={'audio': ('take.wav', audio[a][0], 'audio/wav')}, fields={'name': f'Take {i}', 'offsetSec': off, 'durationSec': audio[a][1]})
        call('POST', f"/practice/sessions/mine/{s['id']}/submit", token=tok, headers=lh)
        if review:
            call('PATCH', f"/practice/sessions/{s['id']}/review", review, token=prof)

    practice(11, 'Dictation practice', 'dictation', [('take2', 0.5)])
    practice(7, 'Market dialogue practice', 'market', [('take1', 0.3), ('take3', 1.0)], {'marks': 8, 'maxMarks': 10, 'remark': 'Good rhythm.'})
    practice(5, 'Lesson 3 - Makharij practice', 'makharij', [('take1', 0.4), ('take2', 0.9), ('take3', 1.5)])

    log_cabins = [(7, 'SCREEN_VIEW', 3), (7, 'AUDIO_LISTEN', 4), (12, 'SCREEN_VIEW', 26), (3, 'WEBCAM_VIEW', 47), (18, 'SCREEN_VIEW', 75),
                  (21, 'AUDIO_LISTEN', 140), (5, 'SCREEN_VIEW', 1450), (9, 'WEBCAM_VIEW', 1490), (2, 'SCREEN_VIEW', 2880), (16, 'AUDIO_LISTEN', 2930)]
    ids = [(call('POST', '/audit/log', {'cabinNumber': n, 'action': a}, token=prof)['log']['id'], m) for n, a, m in log_cabins]
finally:
    stop_all()

c = sqlite3.connect(db)
now = int(time.time() * 1000)
for i, mins in ids:
    c.execute('update MonitoringLog set startedAt=?, endedAt=? where id=?', (now - mins * 60000, now - mins * 60000 + 90000, i))
# spread the recording dates over the last days
for k, (rid,) in enumerate(c.execute('select id from StudentRecording order by recordedAt desc').fetchall()):
    t = now - (k * 205 + 12) * 60000
    c.execute('update StudentRecording set recordedAt=?, submittedAt=? where id=?', (t, t, rid))
c.commit(); c.close()
print('seeded')
