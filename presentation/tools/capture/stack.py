"""Starts and stops only our own processes: demo API (5055), static client (5190), cabin simulators."""
import base64, io, json, os, shutil, subprocess, sys, time, urllib.request, uuid, mimetypes
from PIL import Image
from common import *

API = 'http://127.0.0.1:5055'
WEB = 'http://localhost:5190'
SERVER = ROOT / 'server'
SECRETS = CACHE / 'demo-secrets.json'  # test values for the throwaway local database only
if not SECRETS.exists():
    SECRETS.write_text(json.dumps({k: 'demo-' + uuid.uuid4().hex for k in ('JWT_SECRET', 'PROFESSOR_PASSWORD', 'ADMIN_PASSWORD', 'CABIN_PASSWORD')}))
SEC = json.loads(SECRETS.read_text())

def env():
    e = dict(os.environ)
    e.update(SEC)
    e.update(PORT='5055', DATABASE_URL='file:' + (CACHE / 'demo.db').as_posix(),
             RECORDINGS_DIR=str(CACHE / 'recordings'), MEDIA_DIR=str(CACHE / 'media'), STUDENT_REC_DIR=str(CACHE / 'student'),
             CLIENT_ORIGIN=WEB, TEMP=str(CACHE / 'tmp'), TMP=str(CACHE / 'tmp'), NODE_OPTIONS='--max-old-space-size=384')
    return e

TSX = str(SERVER / 'node_modules' / 'tsx' / 'dist' / 'cli.mjs')
procs = []

def assert_free(port):
    import socket
    with socket.socket() as sk:
        if sk.connect_ex(('127.0.0.1', port)) == 0:
            raise RuntimeError(f'port {port} is already in use: another capture run is still going')

def start_server():
    assert_free(5055)
    log = open(CACHE / 'server.log', 'a', encoding='utf-8')
    # cwd is the demo folder, so relative paths (downloads, .jwt-secret) never point into the repo
    procs.append(subprocess.Popen(['node', TSX, str(SERVER / 'src' / 'server.ts')], cwd=CACHE, env=env(), stdout=log, stderr=log))
    for _ in range(120):
        try:
            urllib.request.urlopen(API + '/api/health', timeout=2); return
        except Exception:
            time.sleep(1)
    raise RuntimeError('server did not start')

def start_web():
    assert_free(5190)
    log = open(CACHE / 'web.log', 'a')
    procs.append(subprocess.Popen([sys.executable, '-m', 'http.server', '5190', '--bind', '127.0.0.1', '--directory', str(CACHE / 'client-dist')], stdout=log, stderr=log))
    time.sleep(1.5)

def thumb(n):
    b = io.BytesIO()
    Image.open(CABINS / f'{n:02d}.jpg').resize((640, 360), Image.LANCZOS).save(b, 'JPEG', quality=82)
    return 'data:image/jpeg;base64,' + base64.b64encode(b.getvalue()).decode()

def start_sim():
    cfg = {'url': API, 'cabins': [{'n': i, 'token': login(f'cabin{i:02d}')['token'], 'image': thumb(i)} for i in range(1, 26)]}
    f = CACHE / 'sim.json'; f.write_text(json.dumps(cfg))
    log = open(CACHE / 'sim.log', 'a')
    p = subprocess.Popen(['node', str(PRES / 'tools' / 'capture' / 'sim.cjs'), str(f)], stdin=subprocess.PIPE, stdout=log, stderr=log, env=env(), text=True)
    procs.append(p)
    def send(cmd):
        p.stdin.write(cmd + '\n'); p.stdin.flush()
    time.sleep(4)
    if p.poll() is not None: raise RuntimeError('simulator exited, see sim.log')
    return send

def stop_all():
    for p in reversed(procs):
        p.terminate()
        try: p.wait(10)
        except Exception: p.kill()
    procs.clear()

def call(method, path, body=None, token=None, headers=None, files=None, fields=None):
    h = dict(headers or {})
    data = None
    if token: h['Authorization'] = 'Bearer ' + token
    if files:
        bnd = uuid.uuid4().hex
        parts = []
        for k, v in (fields or {}).items():
            parts.append(f'--{bnd}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
        for k, (name, content, mime) in files.items():
            parts.append(f'--{bnd}\r\nContent-Disposition: form-data; name="{k}"; filename="{name}"\r\nContent-Type: {mime}\r\n\r\n'.encode() + content + b'\r\n')
        data = b''.join(parts) + f'--{bnd}--\r\n'.encode()
        h['Content-Type'] = 'multipart/form-data; boundary=' + bnd
    elif body is not None:
        data = json.dumps(body).encode(); h['Content-Type'] = 'application/json'
    req = urllib.request.Request(API + '/api' + path, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        raise RuntimeError(f'{method} {path}: {e.code} {e.read()[:300]}')

def password_for(user):
    return SEC['PROFESSOR_PASSWORD' if user == 'professor' else 'ADMIN_PASSWORD' if user == 'admin' else 'CABIN_PASSWORD']

def login(user):
    return call('POST', '/auth/login', {'username': user, 'password': password_for(user), 'consent': True})
