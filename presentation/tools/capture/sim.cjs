// Keeps 25 simulated cabin PCs connected. Commands on stdin: hand N | lower N | pause N | resume N | quit
const path = require('path');
const fs = require('fs');
const readline = require('readline');
const root = path.resolve(__dirname, '../../..');
const { io } = require(path.join(root, 'client/node_modules/socket.io-client'));

const cfg = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')); // { url, cabins: [{n, token, image}] }
const SPEAKING = new Set([2, 6, 9, 12, 17, 21, 24]);
const NO_CAM = new Set([4, 13, 22]);
const socks = new Map();
const hands = new Set();
let tick = 0;
const level = {};

function connect(c) {
  const s = io(cfg.url, { auth: { token: c.token }, transports: ['websocket'] });
  s.on('connect', () => {
    s.emit('register-session', {});
    setTimeout(() => {
      s.emit('cabin-screen-frame', { screenData: c.image });
      s.emit('webcam-active', { active: !NO_CAM.has(c.n) });
      if (hands.has(c.n)) s.emit('raise-hand', {});
    }, 300);
  });
  s.on('cabin-snapshot', () => {});
  s.on('broadcast:incoming', (d) => s.emit('broadcast:viewer-ready', { professorSocketId: d.professorSocketId }));
  s.on('connect_error', (e) => console.log('ERR', c.n, e.message));
  socks.set(c.n, s);
}
cfg.cabins.forEach(connect);

setInterval(() => {
  tick++;
  for (const c of cfg.cabins) {
    const s = socks.get(c.n);
    if (!s || !s.connected) continue;
    let v;
    if (SPEAKING.has(c.n)) v = 52 + 30 * Math.sin(tick * 0.9 + c.n) + 14 * Math.sin(tick * 2.3 + c.n * 3);
    else v = 5 + 6 * Math.abs(Math.sin(tick * 0.7 + c.n * 1.7));
    level[c.n] = Math.round(Math.max(2, Math.min(96, v)));
    s.emit('audio-level-update', { level: level[c.n] });
  }
}, 240);
// a dashboard opened later still gets the thumbnails from the snapshot; refresh anyway
setInterval(() => { for (const c of cfg.cabins) socks.get(c.n)?.emit('cabin-screen-frame', { screenData: c.image }); }, 8000);

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const [cmd, arg] = line.trim().split(' ');
  const n = Number(arg);
  const c = cfg.cabins.find((x) => x.n === n);
  if (cmd === 'hand') { hands.add(n); socks.get(n)?.emit('raise-hand', {}); }
  else if (cmd === 'lower') { hands.delete(n); socks.get(n)?.emit('lower-hand', {}); }
  else if (cmd === 'pause') { socks.get(n)?.disconnect(); socks.delete(n); }
  else if (cmd === 'resume') { if (c && !socks.has(n)) connect(c); }
  else if (cmd === 'quit') process.exit(0);
}).on('close', () => process.exit(0));
