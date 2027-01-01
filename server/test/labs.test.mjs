// Licence keys and the separation of labs, tested against a running server with an empty database:
//   npm test        (builds nothing itself: run "npm run build" first)
// Everything happens in a temporary folder; the real database and files are not touched.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { io } from 'socket.io-client';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labs-test-'));
const PORT = 5600 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const env = {
  ...process.env, PORT: String(PORT), DATABASE_URL: `file:${path.join(dir, 'test.db').replace(/\\/g, '/')}`,
  JWT_SECRET: 'only-for-this-test-0123456789-0123456789',
  OWNER_PASSWORD: 'owner-pass', ADMIN_PASSWORD: 'admin-pass', PROFESSOR_PASSWORD: 'prof-pass', CABIN_PASSWORD: 'cabin-pass',
  RECORDINGS_DIR: path.join(dir, 'recordings'), MEDIA_DIR: path.join(dir, 'media'), STUDENT_REC_DIR: path.join(dir, 'student'),
};
let server;
const sockets = [];

async function api(token, method, url, body) {
  const form = body instanceof FormData;
  const res = await fetch(`${BASE}/api${url}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token.token ?? token}` } : {}), ...(token?.learner ? { 'X-Learner-Token': token.learner } : {}), ...(body && !form ? { 'Content-Type': 'application/json' } : {}) },
    body: form ? body : body && JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
async function ok(token, method, url, body) {
  const r = await api(token, method, url, body);
  assert.ok(r.status < 300, `${method} ${url} -> ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}
async function login(username, password) {
  const { token, user } = await ok(null, 'POST', '/auth/login', { username, password });
  return { token, user };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** A page: signed in to the realtime connection, remembering everything it is sent. */
async function page(who, register = true) {
  const s = io(BASE, { auth: { token: who.token }, transports: ['websocket'], reconnection: false, forceNew: true });
  sockets.push(s);
  const got = [];
  s.onAny((event, data) => got.push({ event, data }));
  await new Promise((resolve, reject) => { s.once('connect', resolve); s.once('connect_error', reject); });
  if (register) { s.emit('register-session', {}); await wait(80); }
  return {
    s, got, id: s.id,
    send: (event, data) => s.emit(event, data),
    all: (event) => got.filter((g) => g.event === event),
    forget: () => { got.length = 0; },
  };
}

// Lab A is the first lab of a new installation, lab B is made by the owner, lab C starts by itself.
const A = {}, B = {};
let owner;

before(async () => {
  const node = (...args) => execFileSync(process.execPath, args, { cwd: root, env, stdio: 'pipe' });
  node('dist/migrate.js');
  node(path.join(root, 'node_modules/prisma/build/index.js'), 'db', 'push', '--skip-generate');
  node('dist/seed.js');
  server = spawn(process.execPath, ['dist/server.js'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  server.stdout.on('data', (d) => { log += d; });
  server.stderr.on('data', (d) => { log += d; });
  for (let i = 0; ; i++) {
    if (await fetch(`${BASE}/api/health`).then((r) => r.ok, () => false)) break;
    if (i > 100) throw new Error(`The server did not start:\n${log}`);
    await wait(100);
  }
  owner = await login('owner', 'owner-pass');
  A.prof = await login('professor', 'prof-pass');
});

after(async () => {
  sockets.forEach((s) => s.disconnect());
  if (server) { server.kill(); await new Promise((r) => server.once('exit', r)); }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('without a key every cabin is shown and none is active', async () => {
  const { cabins } = await ok(A.prof, 'GET', '/cabins');
  assert.equal(cabins.length, 40);
  assert.ok(cabins.every((c) => c.status === 'LOCKED' && !c.licensed));
  assert.equal((await ok(A.prof, 'GET', '/license')).status, 'INACTIVE');
  // The professor's own part works from the start.
  await ok(A.prof, 'GET', '/media');
  await ok(A.prof, 'GET', '/recordings');
});

test('a cabin without a licence can sign in and wait, and nothing else', async () => {
  A.cabin1 = await login('cabin01', 'cabin-pass');
  assert.equal(A.cabin1.user.licensed, false);
  await ok(A.cabin1, 'GET', '/auth/me');
  for (const url of ['/cabins', '/media-shares/mine', '/files/sign?type=media&id=x']) {
    const r = await api(A.cabin1, 'GET', url);
    assert.deepEqual([r.status, r.body.error], [403, 'CABIN_LOCKED'], url);
  }
  const prof = await page(A.prof);
  const cabin = await page(A.cabin1);
  prof.forget();
  cabin.send('raise-hand', {});
  cabin.send('call-user-request', { callType: 'VIDEO', roomId: 'locked-call' });
  cabin.send('rtc:signal', { toSocketId: prof.id, sessionId: 'x', purpose: 'call' });
  await wait(150);
  assert.deepEqual(prof.got, []);
});

test('only the owner hands out keys', async () => {
  for (const who of [A.prof, A.cabin1, null]) {
    assert.ok([401, 403].includes((await api(who, 'POST', '/owner/licenses', { cabins: 10 })).status));
    assert.ok([401, 403].includes((await api(who, 'GET', '/owner/overview')).status));
  }
  for (const cabins of [0, -5, 101, 2.5, '20', null]) assert.equal((await api(owner, 'POST', '/owner/licenses', { cabins })).status, 400);
  for (const url of ['/cabins', '/media', '/recordings', '/users', '/license', '/learners', '/audit']) {
    assert.equal((await api(owner, 'GET', url)).status, 403, `the owner sees nothing of a lab: ${url}`);
  }
});

test('a key activates its cabins at once, a second one adds to them', async () => {
  const waiting = await page(A.cabin1);
  const { license } = await ok(owner, 'POST', '/owner/licenses', { cabins: 10, note: 'first' });
  assert.match(license.key, /^ALAB(-[2-9A-HJ-NP-Z]{5}){4}$/);
  assert.deepEqual(await ok(A.prof, 'POST', '/license/check', { key: license.key }), { cabins: 10, currentLimit: 0, newLimit: 10, newAccounts: 0 });
  await ok(A.prof, 'POST', '/license/activate', { key: ` ${license.key.toLowerCase().replace(/-/g, ' ')} ` });
  await wait(100);
  assert.equal(waiting.all('license:changed').length, 1);
  assert.equal((await ok(A.cabin1, 'GET', '/auth/me')).user.licensed, true);
  waiting.send('register-session', {});
  await wait(100);
  let { cabins } = await ok(A.prof, 'GET', '/cabins');
  assert.equal(cabins[0].status, 'ONLINE');
  assert.equal(cabins[9].status, 'OFFLINE');
  assert.equal(cabins[10].status, 'LOCKED');

  // 10 + 20 = 30: cabins 26 to 30 have no account yet and need a password
  const second = (await ok(owner, 'POST', '/owner/licenses', { cabins: 20, labId: 'main' })).license;
  assert.equal((await ok(A.prof, 'POST', '/license/check', { key: second.key })).newAccounts, 5);
  assert.equal((await api(A.prof, 'POST', '/license/activate', { key: second.key })).body.error, 'PASSWORD_NEEDED');
  const done = await ok(A.prof, 'POST', '/license/activate', { key: second.key, cabinPassword: 'new-cabins' });
  assert.deepEqual(done.createdAccounts, ['cabin26', 'cabin27', 'cabin28', 'cabin29', 'cabin30']);
  assert.equal(done.license.cabinLimit, 30);
  assert.equal(done.license.licenses.length, 2);
  assert.ok(!JSON.stringify(done).includes(second.key), 'the professor gets the key masked');
  assert.equal((await login('cabin30', 'new-cabins')).user.licensed, true);
  A.license = second;
});

test('wrong, used, stopped and foreign keys are refused', async () => {
  const refused = async (key, code) => assert.equal((await api(A.prof, 'POST', '/license/activate', { key, cabinPassword: 'secret1' })).body.error, code);
  await refused('hello', 'KEY_INVALID');
  await refused(A.license.key.slice(0, -1) + (A.license.key.endsWith('A') ? 'B' : 'A'), 'KEY_INVALID');
  await refused({ $ne: null }, 'KEY_INVALID');
  await refused(A.license.key, 'KEY_USED');
  const { license } = await ok(owner, 'POST', '/owner/licenses', { cabins: 5 });
  await ok(owner, 'PATCH', `/owner/licenses/${license.id}`, { blocked: true, reason: 'mistake' });
  await refused(license.key, 'KEY_BLOCKED');
  // Two people with the same key at the same moment: one of them gets it.
  await ok(owner, 'PATCH', `/owner/licenses/${license.id}`, { blocked: false });
  const both = await Promise.all([1, 2].map(() => api(A.prof, 'POST', '/license/activate', { key: license.key, cabinPassword: 'secret1' })));
  assert.equal(both.filter((r) => r.status === 200).length, 1);
  assert.equal((await ok(A.prof, 'GET', '/license')).cabinLimit, 35);
  await ok(owner, 'PATCH', `/owner/licenses/${license.id}`, { blocked: true });
});

test('the owner makes a second lab', async () => {
  const form = { name: 'English Language Lab', code: 'eng', professorName: 'Prof. B', username: 'prof.b', password: 'prof-b-pass' };
  const { lab } = await ok(owner, 'POST', '/owner/labs', form);
  B.id = lab.id;
  assert.equal((await api(owner, 'POST', '/owner/labs', { ...form, username: 'other' })).body.error, 'CODE_TAKEN');
  assert.equal((await api(owner, 'POST', '/owner/labs', { ...form, code: 'eng2' })).body.error, 'USERNAME_TAKEN');
  assert.equal((await api(owner, 'POST', '/owner/labs', { ...form, code: 'eng2', username: 'cabin77' })).body.error, 'USERNAME_INVALID');
  B.prof = await login('prof.b', 'prof-b-pass');
  // A key made for lab B is of no use in lab A.
  const { license } = await ok(owner, 'POST', '/owner/licenses', { cabins: 3, labId: B.id });
  assert.equal((await api(A.prof, 'POST', '/license/check', { key: license.key })).body.error, 'KEY_OTHER_LAB');
  assert.equal((await api(null, 'POST', '/license/register', { key: license.key })).body.error, 'KEY_OTHER_LAB');
  const { createdAccounts } = await ok(B.prof, 'POST', '/license/activate', { key: license.key, cabinPassword: 'eng-cabins' });
  assert.deepEqual(createdAccounts, ['eng-cabin01', 'eng-cabin02', 'eng-cabin03']);
  B.cabin1 = await login('eng-cabin01', 'eng-cabins');
});

test('files, students and accounts of a lab do not exist for another lab', async () => {
  // Lab A fills everything there is.
  const upload = (field, name, type, more = {}) => {
    const f = new FormData();
    Object.entries(more).forEach(([k, v]) => f.set(k, v));
    f.set(field, new Blob(['x'.repeat(2000)], { type }), name);
    return f;
  };
  const media = (await ok(A.prof, 'POST', '/media', upload('media', 'a.mp3', 'audio/mpeg', { title: 'A only' }))).media;
  const doc = (await ok(A.prof, 'POST', '/media', upload('media', 'a.pdf', 'application/pdf'))).media;
  const share = (await ok(A.prof, 'POST', '/media-shares', { mediaIds: [media.id, doc.id], targetType: 'ALL' })).shares[0];
  const recording = (await ok(A.prof, 'POST', '/recordings/upload', upload('video', 'a.webm', 'video/webm', { cabinNumber: '1' }))).recording;
  const reg = await ok(A.cabin1, 'POST', '/learners/register', { rollNo: 'R1', name: 'Student A', pin: '1234' });
  const studentA = { ...A.cabin1, learner: reg.learnerToken };
  const voice = (await ok(studentA, 'POST', '/student-recordings', upload('audio', 'v.webm', 'audio/webm'))).recording;
  const practice = (await ok(studentA, 'POST', `/practice/sessions/mine/from-recording/${voice.id}`)).session;
  await ok(A.prof, 'POST', '/audit/log', { cabinNumber: 1, action: 'SCREEN_VIEW' });
  Object.assign(A, { media, doc });
  const cabinUser = (await ok(A.prof, 'GET', '/users')).users.find((u) => u.username === 'cabin01');

  // Lab B sees empty lists ...
  for (const [url, field] of [['/media', 'media'], ['/media-shares', 'shares'], ['/recordings', 'recordings'], ['/learners', 'learners'],
    ['/student-recordings', 'recordings'], ['/practice/sessions', 'sessions'], ['/audit', 'logs']]) {
    assert.deepEqual((await ok(B.prof, 'GET', url))[field], [], url);
    assert.ok((await ok(A.prof, 'GET', url))[field].length > 0, `lab A still sees ${url}`);
  }
  assert.deepEqual(await ok(B.prof, 'GET', '/submissions/pending'), { recordings: 0, practice: 0 });
  assert.deepEqual((await ok(B.cabin1, 'GET', '/media-shares/mine')).items, []);
  assert.ok((await ok(B.prof, 'GET', '/users')).users.every((u) => /^(prof\.b|eng-cabin)/.test(u.username)));
  assert.deepEqual((await ok(B.cabin1, 'GET', '/cabins')).cabins.length, 3);

  // ... and cannot use an id it should not know.
  const closed = [
    ['PATCH', `/media/${media.id}`, { title: 'taken' }], ['DELETE', `/media/${media.id}`], ['DELETE', `/media-shares/${share.id}`],
    ['PATCH', `/recordings/${recording.id}`, { title: 'taken' }], ['DELETE', `/recordings/${recording.id}`],
    ['POST', `/learners/${reg.learner.id}/reset-pin`, { pin: '9999' }],
    ['PATCH', `/student-recordings/${voice.id}/grade`, { marks: 1 }], ['PATCH', `/student-recordings/${voice.id}/lock`, { locked: true }],
    ['DELETE', `/student-recordings/${voice.id}`],
    ['GET', `/practice/sessions/${practice.id}`], ['PATCH', `/practice/sessions/${practice.id}/review`, { marks: 1 }], ['DELETE', `/practice/sessions/${practice.id}`],
    ['DELETE', `/practice/tracks/${practice.tracks[0].id}`],
    ['POST', '/users/reset-password', { userId: cabinUser.id, newPassword: 'taken-over' }], ['PATCH', `/users/${cabinUser.id}/toggle-active`],
    ['PATCH', '/users/update-cabin', { userId: cabinUser.id, cabinNumber: 9 }],
    ['GET', `/files/sign?type=media&id=${media.id}`], ['GET', `/files/sign?type=recording&id=${recording.id}`],
    ['GET', `/files/sign?type=student&id=${voice.id}`], ['GET', `/files/sign?type=track&id=${practice.tracks[0].id}`],
  ];
  for (const [method, url, body] of closed) assert.equal((await api(B.prof, method, url, body)).status, 404, `${method} ${url}`);
  assert.equal((await api(B.cabin1, 'GET', `/files/sign?type=media&id=${media.id}`)).status, 404);
  assert.deepEqual((await ok(B.prof, 'POST', '/media-shares', { mediaIds: [media.id], targetType: 'ALL' })).shares, []);
  assert.equal((await api(B.prof, 'POST', '/audit/log', { studentId: cabinUser.id })).status, 400);

  // The same Roll No is a different student there, and a PIN from lab A opens nothing in lab B.
  assert.equal((await api({ ...B.cabin1, learner: reg.learnerToken }, 'GET', '/student-recordings/mine')).status, 401);
  assert.equal((await api(B.cabin1, 'POST', '/learners/unlock', { rollNo: 'R1', pin: '1234' })).status, 404);
  await ok(B.cabin1, 'POST', '/learners/register', { rollNo: 'R1', name: 'Student B', pin: '1234' });

  // Permissions of "all cabins" are those of the own lab.
  await ok(B.prof, 'PATCH', '/cabins/permissions', { cabins: 'ALL', allowPeerCalls: true });
  assert.ok((await ok(A.prof, 'GET', '/cabins')).cabins.every((c) => !c.student?.allowPeerCalls));

  // Everything is still there and unchanged.
  assert.equal((await ok(A.prof, 'GET', '/media')).media.find((m) => m.id === media.id).title, 'A only');
  await login('cabin01', 'cabin-pass');
  await ok(A.cabin1, 'GET', `/files/sign?type=media&id=${media.id}`);
});

test('nothing said in the realtime connection of a lab reaches another lab', async () => {
  const [cabinA, cabinB, profA, profB] = [await page(A.cabin1), await page(B.cabin1), await page(A.prof), await page(B.prof)];
  const snapshot = profB.all('cabin-snapshot')[0].data;
  assert.equal(snapshot[1].studentName, 'Cabin 01');
  assert.equal(snapshot[1].socketId, cabinB.id, 'cabin 1 of lab B is not cabin 1 of lab A');
  [profA, cabinA, profB, cabinB].forEach((p) => p.forget());

  // Everything lab B can say, also with connection ids and file ids of lab A.
  cabinA.send('raise-hand', {});
  cabinA.send('tracks:list', { tracks: [{ id: 'a1', name: 'Track of lab A' }] });
  await wait(100);
  [profA, cabinA].forEach((p) => p.forget());
  cabinB.send('raise-hand', {});
  cabinB.send('audio-level-update', { level: 50 });
  cabinB.send('cabin-screen-frame', { screenData: 'data:image/jpeg;base64,AAAA' });
  cabinB.send('tracks:list', { tracks: [{ id: 't1', name: 'Track' }] });
  cabinB.send('rtc:signal', { toSocketId: profA.id, sessionId: 's', purpose: 'call' });
  cabinB.send('call-user-request', { callType: 'VIDEO', roomId: 'b-to-prof' });
  cabinB.send('call-user-request', { callType: 'VIDEO', roomId: 'b-to-a', targetCabin: 2, targetSocketId: cabinA.id });
  profB.send('rtc:signal', { toSocketId: cabinA.id, sessionId: 's', purpose: 'monitor' });
  profB.send('monitor:request', { cabinNumber: 1, sessionId: 'm1' });
  profB.send('broadcast:start', { type: 'ALL', title: 'B', options: { hasScreen: true } });
  profB.send('media:control', { targets: 'ALL', mediaId: A.media.id, action: 'play', time: 0 });
  profB.send('doc:open', { mediaId: A.doc.id, targets: 'ALL' });
  profB.send('call-user-request', { callType: 'VIDEO', roomId: 'pb-1', targetCabin: 1 });
  profB.send('call-user-request', { callType: 'VIDEO', roomId: 'pb-2', targetCabin: 9, targetSocketId: cabinA.id });
  profB.send('tracks:control', { cabin: 1, action: 'play' });
  profB.send('tracks:remove', { cabin: 1, id: 'a1' });
  profB.send('hand:lower', { cabinNumber: 1 });
  await wait(400);
  assert.deepEqual(profA.got, []);
  assert.deepEqual(cabinA.got, []);
  // It did work inside lab B.
  for (const event of ['hand-raised', 'cabin-audio-level', 'cabin-screen-update', 'tracks:list', 'incoming-call', 'broadcast:targets']) assert.ok(profB.all(event).length, event);
  for (const event of ['monitor:start', 'broadcast:incoming', 'incoming-call']) assert.ok(cabinB.all(event).length, event);
  assert.equal(cabinB.all('media:control').length + cabinB.all('doc:open').length, 0, 'files of lab A do not open in lab B');

  cabinA.send('tracks:list', { tracks: [] });
  cabinA.send('lower-hand', {});

  // A running call of lab A cannot be answered, replaced or ended from lab B.
  profA.send('call-user-request', { callType: 'VIDEO', roomId: 'a-call', targetCabin: 1 });
  await wait(100);
  assert.equal(cabinA.all('incoming-call').length, 1);
  profB.send('call-response', { roomId: 'a-call', accepted: true });
  profB.send('call-user-request', { callType: 'VIDEO', roomId: 'a-call', targetCabin: 1 });
  cabinA.send('call-response', { roomId: 'a-call', accepted: true });
  await wait(100);
  assert.equal(profA.all('call-response-received')[0].data.responderSocketId, cabinA.id);
  profB.send('call-ended', { roomId: 'a-call' });
  profB.send('call-ended', { roomId: 'x', targetSocketId: cabinA.id });
  await wait(100);
  assert.equal(profA.all('call-ended-by-peer').length + cabinA.all('call-ended-by-peer').length, 0);

  // A professor of lab A who comes now is told nothing about lab B.
  const late = await page(A.prof);
  assert.equal(late.all('cabin-snapshot')[0].data[1].socketId, cabinA.id);
  assert.deepEqual(late.all('tracks:all')[0].data, []);
  const lateCabin = await page(await login('cabin02', 'cabin-pass'));
  assert.equal(lateCabin.all('broadcast:incoming').length, 0);
});

test('a stopped key turns its cabins off at once, and on again', async () => {
  const twelve = await login('cabin12', 'cabin-pass');
  const cabin12 = await page(twelve);
  const cabin1 = await page(A.cabin1);
  cabin12.forget(); cabin1.forget();
  const onlineInA = async (n) => (await ok(A.prof, 'GET', '/cabins')).cabins[n - 1].online;
  assert.equal(await onlineInA(12), true);
  await ok(owner, 'PATCH', `/owner/licenses/${A.license.id}`, { blocked: true, reason: 'not paid' });
  assert.equal(await onlineInA(12), false, 'not online any more, even before its connection has ended');
  await wait(350);
  assert.equal(cabin12.s.connected, false);
  assert.equal(cabin1.s.connected, true, 'cabins 1-10 have their own key');
  assert.equal((await api(twelve, 'GET', '/cabins')).body.error, 'CABIN_LOCKED');
  const view = await ok(A.prof, 'GET', '/license');
  assert.equal(view.cabinLimit, 10);
  assert.equal(view.licenses.find((l) => l.status === 'BLOCKED' && l.cabins === 20).blockReason, 'not paid');
  const again = await page(twelve);
  await ok(owner, 'PATCH', `/owner/licenses/${A.license.id}`, { blocked: false });
  await wait(100);
  assert.equal(again.all('license:changed').length, 1);
  await ok(twelve, 'GET', '/cabins');
  const { licenses } = await ok(owner, 'GET', '/owner/overview');
  assert.deepEqual(licenses.find((l) => l.id === A.license.id).events.map((e) => e.action), ['ISSUED', 'ACTIVATED', 'BLOCKED', 'UNBLOCKED']);
});

test('a blocked key can be hidden from the lab, a working one cannot', async () => {
  const { license } = await ok(owner, 'POST', '/owner/licenses', { cabins: 1, labId: A.prof.user.lab.id });
  const url = `/owner/licenses/${license.id}`;
  const seen = async () => (await ok(A.prof, 'GET', '/license')).licenses.some((l) => l.number === license.number);
  await ok(A.prof, 'POST', '/license/activate', { key: license.key, cabinPassword: 'cabin-pass' });
  assert.equal((await api(owner, 'PATCH', `${url}/hidden`, { hidden: true })).status, 409);
  assert.equal(await seen(), true);

  await ok(owner, 'PATCH', url, { blocked: true, reason: 'test' });
  assert.equal(await seen(), true, 'blocking alone hides nothing: the professor must see why cabins stopped');
  const { cabinLimit } = await ok(A.prof, 'GET', '/license');
  assert.equal((await api(owner, 'PATCH', `${url}/hidden`, {})).status, 400);
  assert.equal((await api(A.prof, 'PATCH', `${url}/hidden`, { hidden: true })).status, 403);
  assert.equal((await ok(owner, 'PATCH', `${url}/hidden`, { hidden: true })).license.hidden, true);
  assert.equal(await seen(), false);
  assert.equal((await ok(A.prof, 'GET', '/license')).cabinLimit, cabinLimit);
  assert.equal((await api(A.prof, 'POST', '/license/check', { key: license.key })).body.error, 'KEY_USED');
  assert.ok((await ok(owner, 'GET', '/owner/overview')).licenses.find((l) => l.id === license.id).hidden, 'the owner still sees it');
  await ok(owner, 'PATCH', `${url}/hidden`, { hidden: false });
  assert.equal(await seen(), true);

  await ok(owner, 'PATCH', `${url}/hidden`, { hidden: true });
  const { license: working } = await ok(owner, 'PATCH', url, { blocked: false });
  assert.equal(working.hidden, false);
  assert.equal(await seen(), true, 'a key that works again is seen again');
  assert.deepEqual(working.events.map((e) => e.action), ['ISSUED', 'ACTIVATED', 'BLOCKED', 'HIDDEN', 'SHOWN', 'HIDDEN', 'UNBLOCKED']);
  await ok(owner, 'PATCH', url, { blocked: true });
});

test('a new lab starts by itself with its first key', async () => {
  const { license } = await ok(owner, 'POST', '/owner/licenses', { cabins: 2 });
  const form = { key: license.key, labName: 'Urdu Lab', code: 'urdu', professorName: 'Prof. C', username: 'prof.c', password: 'prof-c-pass', cabinPassword: 'urdu-cabins' };
  assert.equal((await api(null, 'POST', '/license/register', { ...form, username: 'professor' })).body.error, 'USERNAME_TAKEN');
  assert.equal((await api(null, 'POST', '/license/register', { ...form, cabinPassword: '123' })).body.error, 'PASSWORD_SHORT');
  const c = await ok(null, 'POST', '/license/register', form);
  assert.deepEqual(c.createdAccounts, ['urdu-cabin01', 'urdu-cabin02']);
  assert.equal(c.user.lab.cabinLimit, 2);
  assert.equal(c.user.role, 'PROFESSOR');
  const { labs } = await ok(owner, 'GET', '/owner/overview');
  assert.ok(labs.find((l) => l.code === 'urdu').professors[0].lastLoginAt);
  assert.deepEqual((await ok(c, 'GET', '/media')).media, []);
  assert.equal((await api(null, 'POST', '/license/register', { ...form, code: 'urdu2', username: 'prof.d' })).body.error, 'KEY_USED');
});

test('the owner looks after labs and professors', async () => {
  const { lab } = await ok(owner, 'POST', '/owner/labs', { name: 'By mistake', code: 'oops', professorName: 'X', username: 'prof.x', password: 'prof-x-pass' });
  const x = await login('prof.x', 'prof-x-pass');
  assert.equal((await ok(owner, 'PATCH', `/owner/labs/${lab.id}`, { name: 'Renamed' })).lab.name, 'Renamed');
  await ok(owner, 'POST', `/owner/users/${x.user.id}/password`, { newPassword: 'another-one' });
  assert.equal((await api(x, 'GET', '/auth/me')).status, 403);
  const again = await login('prof.x', 'another-one');
  await ok(owner, 'PATCH', `/owner/users/${x.user.id}/active`, { isActive: false });
  assert.equal((await api(again, 'GET', '/auth/me')).status, 401);
  await ok(owner, 'DELETE', `/owner/labs/${lab.id}`);
  assert.equal((await api(owner, 'DELETE', `/owner/labs/${B.id}`)).body.error, 'LAB_IN_USE');
  assert.equal((await api(owner, 'DELETE', '/owner/labs/main')).body.error, 'LAB_IN_USE');
  // Only professors and lab admins, never the owner's own or a cabin's account.
  assert.equal((await api(owner, 'POST', `/owner/users/${owner.user.id}/password`, { newPassword: 'another-one' })).status, 404);
  assert.equal((await api(owner, 'POST', `/owner/users/${A.cabin1.user.id}/password`, { newPassword: 'another-one' })).status, 404);
});

test('one new password for all cabins of a lab, and of no other lab', async () => {
  const cabin = await login('cabin03', 'cabin-pass');
  const open = await page(cabin);
  const { users } = await ok(A.prof, 'GET', '/users');
  assert.equal((await api(A.prof, 'POST', '/users/cabin-password', { newPassword: 'short' })).status, 400);
  assert.equal((await api(cabin, 'POST', '/users/cabin-password', { newPassword: 'from-a-cabin' })).status, 403);
  assert.equal((await api(null, 'POST', '/users/cabin-password', { newPassword: 'from-nobody' })).status, 401);

  const { changed } = await ok(A.prof, 'POST', '/users/cabin-password', { newPassword: 'all-new-pass' });
  assert.equal(changed, users.filter((u) => u.role === 'STUDENT').length);
  await wait(300);
  assert.deepEqual(open.all('session:revoked').map((e) => e.data.reason), ['PASSWORD_RESET']);
  assert.equal(open.s.connected, false);
  assert.equal((await api(cabin, 'GET', '/auth/me')).status, 403);
  assert.equal((await api(null, 'POST', '/auth/login', { username: 'cabin03', password: 'cabin-pass' })).status, 401);
  for (const name of ['cabin01', 'cabin03']) await login(name, 'all-new-pass');
  // The professor, the admin and the cabins of lab B keep theirs.
  await login('professor', 'prof-pass'); await login('admin', 'admin-pass'); await login('eng-cabin01', 'eng-cabins');
  assert.equal((await api(A.prof, 'GET', '/users')).status, 200);
  await ok(A.prof, 'POST', '/users/cabin-password', { newPassword: 'cabin-pass' });
});

test('the desktop app takes its sign-in along to the other address: once, and only that account', async () => {
  const cabin = await login('cabin04', 'cabin-pass');
  const take = (code) => api(null, 'POST', '/auth/handover/take', { code });
  assert.equal((await api(null, 'POST', '/auth/handover')).status, 401);
  for (const bad of [undefined, '', 'made-up', { a: 1 }]) assert.equal((await take(bad)).status, 403);

  // The old connection ends with it, but nobody can end the connection of somebody else.
  const [mine, other] = [await page(cabin), await page(await login('cabin05', 'cabin-pass'))];
  await take((await ok(cabin, 'POST', '/auth/handover', { socketId: other.id })).code);
  const given = await ok(cabin, 'POST', '/auth/handover', { socketId: mine.id });
  assert.equal(given.staysSignedIn, true);
  await wait(150);
  assert.deepEqual([mine.s.connected, other.s.connected], [true, true]);
  const taken = await take(given.code);
  await wait(150);
  assert.deepEqual([mine.s.connected, other.s.connected], [false, true]);
  assert.equal(taken.status, 200);
  assert.equal((await ok(taken.body.token, 'GET', '/auth/me')).user.id, cabin.user.id);
  assert.equal((await take(given.code)).status, 403); // used up

  assert.equal((await ok(A.prof, 'POST', '/auth/handover')).staysSignedIn, false);
  // A new password ends a code that is still on its way.
  const late = await ok(cabin, 'POST', '/auth/handover');
  await ok(A.prof, 'POST', '/users/cabin-password', { newPassword: 'one-more-pass' });
  assert.equal((await take(late.code)).status, 403);
  await ok(A.prof, 'POST', '/users/cabin-password', { newPassword: 'cabin-pass' });
});

test('a call goes on while a side is without the server, and is over when picture and voice are', async () => {
  const who = [await login('professor', 'prof-pass'), await login('cabin01', 'cabin-pass')];
  const drop = (p) => p.s.io.engine.close(); // the line breaks; nobody signs out
  const ask = (p, event, data) => new Promise((done) => p.s.emit(event, data, done));
  const inCall = async () => { const p = await page(who[0]); const r = p.all('cabin-snapshot')[0].data[1].inCall; p.s.disconnect(); return r; };
  let n = 0;
  /** A running call. `runs`: what each page says about its picture and voice. */
  const start = async (runs = [true, true]) => {
    const [prof, cab] = [await page(who[0]), await page(who[1])];
    const roomId = `kept-${++n}`;
    [prof, cab].forEach((p, i) => p.s.on('call-peer-lost', (_d, answer) => answer(runs[i])));
    prof.send('call-user-request', { targetCabin: 1, callType: 'VIDEO', roomId });
    await wait(100);
    cab.send('call-response', { accepted: true, callerSocketId: prof.id, roomId });
    await wait(100);
    assert.equal(prof.all('call-response-received')[0]?.data.accepted, true);
    return { prof, cab, roomId };
  };
  const ended = (p) => p.all('call-ended-by-peer').length;

  // The professor loses the server and comes back on a new connection.
  let { prof, cab, roomId } = await start();
  drop(prof); await wait(200);
  assert.deepEqual([cab.all('call-peer-lost').length, ended(cab)], [1, 0]);
  assert.equal(await inCall(), true);
  const stranger = await page(await login('cabin02', 'cabin-pass'));
  assert.equal((await ask(stranger, 'call-resume', { roomId })).ok, false);
  const back = await page(who[0]);
  assert.deepEqual(await ask(back, 'call-resume', { roomId }), { ok: true, peerSocketId: cab.id });
  await wait(100);
  assert.deepEqual(cab.all('call-peer-back')[0].data, { roomId, socketId: back.id });
  back.send('call-ended', { roomId }); await wait(100);
  assert.equal(ended(cab), 1);
  assert.equal(await inCall(), false);

  // Both lose it, and come back one after the other.
  ({ prof, cab, roomId } = await start());
  drop(prof); drop(cab); await wait(200);
  const cab2 = await page(who[1]);
  assert.deepEqual(await ask(cab2, 'call-resume', { roomId }), { ok: true, peerSocketId: '' });
  assert.equal(await inCall(), true);
  const prof2 = await page(who[0]);
  assert.deepEqual(await ask(prof2, 'call-resume', { roomId }), { ok: true, peerSocketId: cab2.id });
  await wait(100);
  assert.equal(cab2.all('call-peer-back')[0].data.socketId, prof2.id);
  // Two cabins could now signal each other the same way: the server knows the new connections.
  cab2.send('rtc:signal', { toSocketId: prof2.id, sessionId: roomId, purpose: 'call', meta: { hold: 'on' } }); await wait(100);
  assert.equal(prof2.all('rtc:signal')[0].data.fromSocketId, cab2.id);
  cab2.send('call-ended', { roomId }); await wait(100);
  assert.equal(ended(prof2), 1);

  // Back before the server noticed anything: the end of the old connection ends nothing.
  ({ prof, cab, roomId } = await start());
  const early = await page(who[0]);
  assert.equal((await ask(early, 'call-resume', { roomId })).ok, true);
  drop(prof); await wait(200);
  assert.deepEqual([cab.all('call-peer-lost').length, ended(cab), await inCall()], [0, 0, true]);
  early.send('call-ended', { roomId }); await wait(50);

  // No picture and voice any more: over. And at once for somebody who signs out.
  ({ prof, cab, roomId } = await start([false, false]));
  drop(cab); await wait(200);
  assert.equal(ended(prof), 1);
  assert.equal((await ask(await page(who[1]), 'call-resume', { roomId })).ok, false);
  ({ prof, cab, roomId } = await start());
  prof.s.disconnect(); await wait(200);
  assert.deepEqual([cab.all('call-peer-lost').length, ended(cab), await inCall()], [0, 1, false]);
});

test('a document open on a cabin can be read there, also without being shared, and only as long as it is open', async () => {
  const who = [await login('professor', 'prof-pass'), await login('cabin01', 'cabin-pass'), await login('cabin02', 'cabin-pass')];
  const [prof, one] = [await page(who[0]), await page(who[1])];
  const f = new FormData();
  f.set('media', new Blob(['lesson'], { type: 'application/pdf' }), 'lesson.pdf');
  const { id } = (await ok(who[0], 'POST', '/media', f)).media;
  const read = async () => Promise.all([who[1], who[2], B.cabin1].map(async (w) => (await api(w, 'GET', `/files/sign?type=media&id=${id}`)).status));
  assert.deepEqual(await read(), [403, 403, 404]);
  prof.send('doc:open', { mediaId: id, targets: [1] }); await wait(150);
  assert.equal(one.all('doc:open').at(-1).data.mediaId, id);
  assert.deepEqual(await read(), [200, 403, 404]);
  prof.send('doc:close'); await wait(100);
  assert.deepEqual(await read(), [403, 403, 404]);
});

test('a raised hand goes down when the professor answers it', async () => {
  const [prof, cab, other] = [await page(await login('professor', 'prof-pass')), await page(await login('cabin01', 'cabin-pass')), await page(await login('cabin02', 'cabin-pass'))];
  const lowered = (p) => p.all('hand-lowered').map((g) => g.data.cabinNumber);
  const isUp = async () => { const p = await page(await login('professor', 'prof-pass')); const r = p.all('cabin-snapshot')[0].data[1].handRaised; p.s.disconnect(); return r; };
  const raise = async () => { cab.send('raise-hand', {}); await wait(80); [prof, cab, other].forEach((p) => p.forget()); assert.equal(await isUp(), true); };

  // The professor calls: down when the student has the call, not while it rings.
  await raise();
  prof.send('call-user-request', { targetCabin: 1, callType: 'AUDIO', roomId: 'hand-1' }); await wait(100);
  assert.equal(await isUp(), true);
  cab.send('call-response', { accepted: true, callerSocketId: prof.id, roomId: 'hand-1' }); await wait(100);
  assert.deepEqual([lowered(prof), lowered(cab), lowered(other)], [[1], [1], []]);
  assert.equal(await isUp(), false);
  prof.send('call-ended', { roomId: 'hand-1' }); await wait(50);

  // The student calls and the professor answers.
  await raise();
  cab.send('call-user-request', { callType: 'AUDIO', roomId: 'hand-2' }); await wait(100);
  prof.send('call-response', { accepted: true, callerSocketId: cab.id, roomId: 'hand-2' }); await wait(100);
  assert.deepEqual([lowered(prof), lowered(cab)], [[1], [1]]);
  prof.send('call-ended', { roomId: 'hand-2' }); await wait(50);

  // Seen without a call. Another student cannot do that, and the list never carries the big picture.
  await raise();
  cab.send('cabin-screen-frame', { screenData: 'data:image/jpeg;base64,AAAA' });
  other.send('hand:lower', { cabinNumber: 1 }); await wait(80);
  assert.equal(await isUp(), true);
  prof.send('hand:lower', { cabinNumber: 1 }); await wait(80);
  assert.deepEqual([lowered(prof), lowered(cab), lowered(other), await isUp()], [[1], [1], [], false]);
  assert.ok(prof.all('cabin-updated').length > 0 && prof.all('cabin-updated').every((g) => !('screenData' in g.data)));
  assert.equal(prof.all('cabin-screen-update').length, 1);
});

test('a track of the professor is deleted by the professor only, a track of the student by both', async () => {
  const prof = await login('professor', 'prof-pass'), cabin = await login('cabin01', 'cabin-pass');
  const reg = await ok(cabin, 'POST', '/learners/register', { rollNo: 'R77', name: 'Student T', pin: '1234' });
  const student = { ...cabin, learner: reg.learnerToken };
  const files = () => fs.readdirSync(path.join(dir, 'student', 'practice')).length;
  const had = files();
  const session = async () => (await ok(student, 'POST', '/practice/sessions/mine', { title: 'T' })).session.id;
  const add = async (id, fromProfessor) => {
    const f = new FormData();
    if (fromProfessor) f.set('fromProfessor', 'true');
    f.set('audio', new Blob(['x'.repeat(500)], { type: 'audio/webm' }), 't.webm');
    return (await ok(student, 'POST', `/practice/sessions/mine/${id}/tracks`, f)).track.id;
  };
  const left = async (id) => (await ok(prof, 'GET', `/practice/sessions/${id}`)).session.tracks.map((t) => t.id);

  const id = await session();
  const [model, take1, take2] = [await add(id, true), await add(id, false), await add(id, false)];
  // The student: the own take yes, again and again; the professor's track and the session with it no.
  await ok(student, 'DELETE', `/practice/tracks/mine/${take1}`);
  const again = await add(id, false);
  await ok(student, 'DELETE', `/practice/tracks/mine/${again}`);
  assert.equal((await api(student, 'DELETE', `/practice/tracks/mine/${model}`)).status, 403);
  assert.equal((await api(student, 'DELETE', `/practice/sessions/mine/${id}`)).status, 403);
  assert.equal((await api(student, 'DELETE', `/practice/tracks/${model}`)).status, 403, 'the professor\'s address is closed to students');
  assert.deepEqual(await left(id), [model, take2]);

  // The professor: both, also after the review, and the student's page hears about it.
  const screen = await page(cabin);
  await ok(prof, 'PATCH', `/practice/sessions/${id}/review`, { marks: 5 });
  assert.equal((await api(student, 'DELETE', `/practice/tracks/mine/${take2}`)).status, 403, 'reviewed work stays');
  await ok(prof, 'DELETE', `/practice/tracks/${take2}`);
  await ok(prof, 'DELETE', `/practice/tracks/${model}`);
  assert.equal((await api(prof, 'DELETE', `/practice/tracks/${model}`)).status, 404);
  await wait(80);
  assert.ok(screen.all('practice:updated').some((g) => g.data.sessionId === id));
  assert.deepEqual(await left(id), []);
  assert.equal(files(), had, 'the sound files are gone too');

  // Without a professor's track the student may delete the whole session.
  const own = await session();
  await add(own, false);
  await ok(student, 'DELETE', `/practice/sessions/mine/${own}`);

  // Tracks that are only on the student's screen: the professor's page asks, the student's page removes.
  const [profPage, other] = [await page(prof), await page(await login('cabin02', 'cabin-pass'))];
  screen.send('tracks:list', { tracks: [{ id: 'm1', name: 'Model', fromProfessor: true }, { id: 's1', name: 'Take 1' }] }); await wait(80);
  other.send('tracks:remove', { cabin: 1, id: 'm1' });
  profPage.send('tracks:remove', { cabin: 1, id: 'unknown' });
  profPage.send('tracks:remove', { cabin: 1, id: 's1' }); await wait(80);
  assert.deepEqual(screen.all('tracks:remove').map((g) => g.data), [{ id: 's1' }]);
  screen.send('tracks:list', { tracks: [] }); await wait(50);
});
