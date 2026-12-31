import * as THREE from 'three';
import type { Shot } from './kaaba';
import { canvas, environment, finial, glow, gold, lathe, lerp, mesh, minaret, mirrorFloor, NOISE, rng, smooth, texture, type Ctx } from './util';

// The Prophet's Mosque in Madina at dawn, seen from the south as one comes to it: the Green Dome, the
// smaller silver dome before it, and the minaret at the south-east corner. x is east, z is south, metres.
const ROOF = 11.6, WEST = -84, EAST = 24, BAY = 6;

function pointedArch(s: THREE.Shape | THREE.Path, x: number, y: number, w: number, spring: number, top: number) {
  s.moveTo(x - w / 2, y); s.lineTo(x - w / 2, spring); s.quadraticCurveTo(x - w / 2, spring + (top - spring) * 0.62, x, top); s.quadraticCurveTo(x + w / 2, spring + (top - spring) * 0.62, x + w / 2, spring); s.lineTo(x + w / 2, y); s.closePath();
}
/** Cut stone, one square is 6 by 6 metres. */
function ashlar(c: Ctx, base: [number, number, number], spread: number, seed: number) {
  const r = rng(seed), n = 12, W = c.canvas.width, hh = W / n;
  for (let j = 0; j < n; j++) for (let i = -1; i < 6; i++) {
    const k = 1 + (r() - 0.5) * spread, x = (i + (j % 2) / 2) * (W / 6);
    c.fillStyle = `rgb(${base.map((v) => Math.round(v * k)).join(',')})`; c.fillRect(x, j * hh, W / 6, hh);
    c.fillStyle = 'rgba(70,48,34,.28)'; c.fillRect(x, j * hh, W / 6, 1.6); c.fillRect(x, j * hh, 1.6, hh); c.fillStyle = 'rgba(255,245,225,.16)'; c.fillRect(x, j * hh + 1.6, W / 6, 1.4);
  }
}
/** Brass lattice of the tall windows, with the lamps of the mosque behind it. */
function lattice(c: Ctx) {
  const W = c.canvas.width, H = c.canvas.height, g = c.createRadialGradient(W / 2, H * 0.4, 8, W / 2, H * 0.5, H * 0.6);
  g.addColorStop(0, '#ffe2a4'); g.addColorStop(0.4, '#dc9444'); g.addColorStop(1, '#4a2410'); c.fillStyle = g; c.fillRect(0, 0, W, H);
  c.strokeStyle = '#2c180c'; c.lineWidth = 4; const s = W / 6;
  for (let y = 0; y < H / s + 1; y++) for (let x = 0; x < 7; x++) { c.save(); c.translate(x * s, y * s); for (let k = 0; k < 2; k++) { c.rotate(Math.PI / 4); c.strokeRect(-s * 0.36, -s * 0.36, s * 0.72, s * 0.72); } c.restore(); }
  c.lineWidth = 12; c.strokeRect(0, 0, W, H); c.fillStyle = '#2c180c'; c.fillRect(W / 2 - 5, 0, 10, H);
}

/** A dome that comes to a gentle point. */
function dome(r: number, h: number): [number, number][] {
  const p: [number, number][] = [];
  for (let i = 0; i <= 40; i++) { const t = i / 40, a = t * Math.PI / 2; const x = Math.cos(a) ** 0.92 * (1 + 0.035 * Math.sin(t * Math.PI)), y = Math.sin(a) + 0.1 * t ** 5; p.push([x * r, (y / 1.1) * h]); }
  return p;
}

export function madinaShot(renderer: THREE.WebGLRenderer, aspect: number): Shot {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(31, aspect, 1, 1500);
  scene.fog = new THREE.FogExp2('#b98f78', 0.0023);
  scene.environment = environment(renderer, '#5d86b4', '#8a6a52', [['#ffb469', 10, 0.35, 5, 40], ['#ffd9b0', 3, 1.4, 14, 30], ['#a9c8f0', 2.4, 3.0, 22, 40]]);
  scene.environmentIntensity = 0.42;

  // ---- sky: night gives way to dawn ----
  const day = { value: 0 }, time = { value: 0 };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1100, 64, 40), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { day, t: time },
    vertexShader: 'varying vec3 v; void main(){ v=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: /* glsl */ `varying vec3 v; uniform float day,t; ${NOISE}
      void main(){ vec3 d=normalize(v); float h=max(d.y,0.); vec3 sun=normalize(vec3(.70,.03,-.71)); float s=max(dot(d,sun),0.), near=max(dot(normalize(d.xz),normalize(sun.xz)),0.);
        vec3 top=mix(vec3(.010,.026,.075),vec3(.075,.165,.33),day), mid=mix(vec3(.030,.060,.13),vec3(.30,.40,.50),day), low=mix(vec3(.16,.115,.12),mix(vec3(.62,.42,.36),vec3(1.30,.66,.28),near*near),day);
        vec3 c=mix(low,mid,smoothstep(0.,.17,h)); c=mix(c,top,smoothstep(.12,.62,h)); c+=vec3(1.5,.72,.25)*pow(s,22.)*.30*day;
        vec2 q=d.xz/(h+.10); float w=fbm(vec3(q*vec2(.75,1.9)+vec2(t*.035,0.),t*.03)), cl=smoothstep(.47,.80,w)*smoothstep(.015,.10,h)*(1.-smoothstep(.40,.75,h));
        vec3 lit=mix(vec3(.05,.06,.10),mix(vec3(.62,.44,.44),vec3(1.65,.82,.42),pow(near,3.)*(1.-smoothstep(.05,.42,h))+.12),day); c=mix(c,lit,cl*.72);
        float st=step(.9985,hash(floor(d*420.)))*(1.-day)*smoothstep(.12,.5,h); c+=vec3(.8,.9,1.)*st*.9; gl_FragColor=vec4(c,1.); }`,
  }));
  scene.add(sky);

  // ---- stone, lead and paint ----
  const rosy = texture(canvas(1024, 1024, (c) => ashlar(c, [201, 172, 146], 0.17, 3))), pale = texture(canvas(1024, 1024, (c) => ashlar(c, [226, 214, 196], 0.09, 5)));
  rosy.repeat.set(1 / BAY, 1 / BAY); const box = pale.clone(); box.repeat.set(2, 6); box.needsUpdate = true;
  const wallStone = new THREE.MeshStandardMaterial({ map: rosy, roughness: 0.82 }), trim = new THREE.MeshStandardMaterial({ color: '#e7d9c2', roughness: 0.7 }), dark = new THREE.MeshStandardMaterial({ color: '#8d6f5b', roughness: 0.8 });
  const tower = new THREE.MeshStandardMaterial({ map: box, color: '#f3ead9', roughness: 0.66 }), lead = new THREE.MeshStandardMaterial({ color: '#a3a9ad', roughness: 0.48, metalness: 0.35 });
  const lamps = new THREE.MeshBasicMaterial({ color: new THREE.Color('#e8953c').multiplyScalar(0.62) });
  const inst = (g: THREE.BufferGeometry, m: THREE.Material, places: [number, number, number, number?][]) => {
    const o = new THREE.InstancedMesh(g, m, places.length), M = new THREE.Matrix4(); places.forEach(([x, y, z, a], i) => o.setMatrixAt(i, M.makeRotationY(a ?? 0).setPosition(x, y, z))); o.castShadow = o.receiveShadow = true; scene.add(o); return o;
  };

  // ---- the long southern wall ----
  const bays = Math.round((EAST - WEST) / BAY), xs = Array.from({ length: bays }, (_, i) => WEST + (i + 0.5) * BAY);
  const face = new THREE.Shape(); face.moveTo(-BAY / 2, 0); face.lineTo(BAY / 2, 0); face.lineTo(BAY / 2, ROOF); face.lineTo(-BAY / 2, ROOF); face.closePath();
  const hole = new THREE.Path(); pointedArch(hole, 0, 1.1, 2.7, 5.2, 7.2); const eye = new THREE.Path(); eye.absarc(0, 8.9, 0.62, 0, Math.PI * 2, true); face.holes.push(hole, eye);
  inst(new THREE.ExtrudeGeometry(face, { depth: 0.9, bevelEnabled: false, curveSegments: 20 }), wallStone, xs.map((x) => [x, 0, -0.9]));
  const win = texture(canvas(384, 1024, lattice)), pane = new THREE.MeshBasicMaterial({ map: win, color: new THREE.Color(0.95, 0.95, 0.95) });
  inst(new THREE.PlaneGeometry(2.9, 8.8), pane, xs.map((x) => [x, 5.2, -0.72])).castShadow = false;
  const rim = new THREE.Shape(); pointedArch(rim, 0, 0.8, 3.5, 5.2, 7.75); const inner = new THREE.Path(); pointedArch(inner, 0, 0.8, 2.7, 5.2, 7.2); rim.holes.push(inner);
  inst(new THREE.ExtrudeGeometry(rim, { depth: 0.22, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, curveSegments: 20 }), trim, xs.map((x) => [x, 0, 0]));
  inst(new THREE.TorusGeometry(0.7, 0.11, 10, 36), trim, xs.map((x) => [x, 8.9, 0.04]));
  const posts = Array.from({ length: bays + 1 }, (_, i) => WEST + i * BAY);
  inst(new THREE.BoxGeometry(0.85, ROOF - 0.6, 0.5), wallStone, posts.map((x) => [x, (ROOF - 0.6) / 2, 0.2])); inst(new THREE.BoxGeometry(1.15, 0.9, 0.75), trim, posts.map((x) => [x, 0.45, 0.22])); inst(new THREE.BoxGeometry(1.1, 0.35, 0.7), trim, posts.map((x) => [x, ROOF - 1.35, 0.2]));
  const mid = (WEST + EAST) / 2, long = EAST - WEST;
  scene.add(mesh(new THREE.BoxGeometry(long + 1.4, 0.35, 1.3), trim, mid, ROOF - 0.85, 0.1), mesh(new THREE.BoxGeometry(long + 1, 0.75, 0.9), wallStone, mid, ROOF - 0.35, 0), mesh(new THREE.BoxGeometry(long + 1.7, 0.3, 1.6), trim, mid, ROOF + 0.12, 0.12), mesh(new THREE.BoxGeometry(long, 1, 0.5), trim, mid, 0.5, 0.05));
  const merlon = new THREE.Shape(); merlon.moveTo(-0.42, 0); merlon.lineTo(0.42, 0); merlon.lineTo(0.42, 0.55); merlon.lineTo(0.27, 0.55); merlon.lineTo(0.27, 0.9); merlon.quadraticCurveTo(0.2, 1.2, 0, 1.45); merlon.quadraticCurveTo(-0.2, 1.2, -0.27, 0.9); merlon.lineTo(-0.27, 0.55); merlon.lineTo(-0.42, 0.55); merlon.closePath();
  inst(new THREE.ExtrudeGeometry(merlon, { depth: 0.35, bevelEnabled: false }), trim, Array.from({ length: Math.floor(long / 1.2) }, (_, i) => [WEST + 0.6 + i * 1.2, ROOF + 0.25, 0.1]));
  scene.add(mesh(new THREE.BoxGeometry(long, 0.5, 90), dark, mid, ROOF - 0.3, -45.4), mesh(new THREE.BoxGeometry(0.9, ROOF, 90), wallStone, EAST, ROOF / 2, -45));
  // small lead domes over the prayer hall
  const small: [number, number, number][] = []; for (let r = 0; r < 4; r++) for (let x = WEST + 5; x < EAST - 3; x += 7.2) if (Math.hypot(x - 4, -8 - r * 7.4 + 15) > 12.5 && Math.hypot(x + 13, -8 - r * 7.4 + 8) > 7.5) small.push([x, ROOF, -8 - r * 7.4]);
  inst(new THREE.CylinderGeometry(2.65, 2.75, 1, 32), trim, small.map(([x, y, z]) => [x, y + 0.4, z])); inst(lathe(dome(2.6, 2.7), 36), lead, small.map(([x, y, z]) => [x, y + 0.9, z])); inst(lathe([[0.12, 0], [0.05, 0.3], [0.16, 0.5], [0.14, 0.7], [0.03, 0.85], [0.02, 1.5]], 10), gold, small.map(([x, y, z]) => [x, y + 3.5, z]));

  // ---- the Green Dome ----
  const paint = texture(canvas(2048, 1024, (c) => { // sheets of lead under old and new coats of green
    const r = rng(9); c.fillStyle = '#1f7f4b'; c.fillRect(0, 0, 2048, 1024);
    for (let i = 0; i < 64; i++) for (let j = 0; j < 9; j++) { const k = 0.9 + r() * 0.2; c.fillStyle = `rgba(${Math.round(30 * k)},${Math.round(128 * k)},${Math.round(76 * k)},.75)`; c.fillRect(i * 32, j * 114 + (i % 2) * 57, 32, 114); }
    for (let i = 0; i < 700; i++) { c.fillStyle = `rgba(${r() < 0.5 ? '12,60,36' : '120,190,140'},${0.03 + r() * 0.05})`; c.fillRect(r() * 2048, r() * 1024, 2 + r() * 8, 40 + r() * 200); }
    c.fillStyle = 'rgba(8,48,28,.55)'; for (let i = 0; i < 64; i++) c.fillRect(i * 32, 0, 2.5, 1024); c.fillStyle = 'rgba(150,215,170,.22)'; for (let i = 0; i < 64; i++) c.fillRect(i * 32 + 3, 0, 1.5, 1024);
  }));
  const ribs = texture(canvas(2048, 32, (c) => { c.fillStyle = '#777'; c.fillRect(0, 0, 2048, 32); for (let i = 0; i < 64; i++) { const g = c.createLinearGradient(i * 32 - 5, 0, i * 32 + 5, 0); g.addColorStop(0, '#777'); g.addColorStop(0.5, '#fff'); g.addColorStop(1, '#777'); c.fillStyle = g; c.fillRect(i * 32 - 5, 0, 10, 32); } }), false);
  const green = new THREE.MeshStandardMaterial({ map: paint, bumpMap: ribs, color: '#c9cdbb', bumpScale: 1.6, roughness: 0.5, metalness: 0.08, envMapIntensity: 1.3 }), plain = new THREE.MeshStandardMaterial({ color: '#1b7443', roughness: 0.5 });
  const D = new THREE.Group(); D.position.set(4, ROOF - 0.1, -15); scene.add(D);
  const oct = mesh(new THREE.CylinderGeometry(9.3, 9.5, 3.2, 8), tower, 0, 1.6, 0); oct.rotation.y = Math.PI / 8; D.add(oct); const lip = mesh(new THREE.CylinderGeometry(9.8, 9.5, 0.45, 8), trim, 0, 3.35, 0); lip.rotation.y = Math.PI / 8; D.add(lip);
  D.add(mesh(new THREE.CylinderGeometry(8.05, 8.15, 4.4, 72), plain, 0, 5.6, 0));
  for (let i = 0; i < 20; i++) { // windows round the drum
    const a = (i / 20) * Math.PI * 2 + 0.08, g = new THREE.Group(); g.position.set(Math.sin(a) * 8.12, 3.6, Math.cos(a) * 8.12); g.rotation.y = a;
    const o = new THREE.Shape(); pointedArch(o, 0, 0.55, 1.75, 2.6, 3.65); const h = new THREE.Path(); pointedArch(h, 0, 0.85, 1.1, 2.55, 3.25); o.holes.push(h); g.add(mesh(new THREE.ExtrudeGeometry(o, { depth: 0.16, bevelEnabled: false, curveSegments: 12 }), trim, 0, 0, -0.05));
    const l = new THREE.Shape(); pointedArch(l, 0, 0.85, 1.1, 2.55, 3.25); g.add(new THREE.Mesh(new THREE.ShapeGeometry(l, 12), lamps)); D.add(g);
  }
  D.add(mesh(lathe([[8.1, 7.7], [8.55, 7.85], [8.65, 8.1], [8.45, 8.3], [8.0, 8.4]], 72), trim), mesh(lathe(dome(8.15, 9.1), 128), green, 0, 8.3, 0));
  D.add(mesh(lathe([[1.15, 0], [0.9, 0.18], [0.5, 0.5], [0.2, 0.8]], 32), gold, 0, 17.2, 0)); const top = finial(1.42); top.position.y = 17.55; D.add(top);

  // ---- the silver dome over the prayer niche ----
  const S = new THREE.Group(); S.position.set(-13, ROOF - 0.1, -8.5); scene.add(S);
  const so = mesh(new THREE.CylinderGeometry(5, 5.1, 1.7, 8), tower, 0, 0.85, 0); so.rotation.y = Math.PI / 8; S.add(so, mesh(new THREE.CylinderGeometry(4.45, 4.5, 1.9, 48), trim, 0, 2.6, 0));
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, l = new THREE.Shape(); pointedArch(l, 0, 0, 0.62, 0.8, 1.2); const w = new THREE.Mesh(new THREE.ShapeGeometry(l, 8), lamps); w.position.set(Math.sin(a) * 4.53, 1.95, Math.cos(a) * 4.53); w.rotation.y = a; S.add(w); }
  S.add(mesh(lathe([[4.45, 3.5], [4.8, 3.62], [4.75, 3.85], [4.4, 3.95]], 48), trim), mesh(lathe(dome(4.5, 4.9), 64), lead, 0, 3.9, 0)); const sf = finial(0.78); sf.position.y = 8.7; S.add(sf);

  // ---- minarets: the old ones at the corners, the tall new ones far behind ----
  const main = minaret(43, tower, lamps, 1.12); main.position.set(EAST + 4.2, 0, -4.5); scene.add(main); const west = minaret(38, tower, lamps, 1.1); west.position.set(WEST - 4, 0, -5); scene.add(west);
  for (const [x, z, h] of [[-128, -250, 86], [-58, -285, 86], [74, -270, 86], [132, -215, 86]]) { const m = minaret(h, trim, lamps, 0.8); m.position.set(x, 0, z); scene.add(m); }
  scene.add(mesh(new THREE.BoxGeometry(520, 15, 60), trim, 0, 7.5, -260));

  // ---- lamps along the foot of the wall ----
  const wash = texture(canvas(256, 256, (c) => { const g = c.createRadialGradient(128, 250, 4, 128, 250, 235); g.addColorStop(0, 'rgba(255,214,150,1)'); g.addColorStop(0.35, 'rgba(255,176,96,.42)'); g.addColorStop(1, 'rgba(255,150,70,0)'); c.fillStyle = g; c.fillRect(0, 0, 256, 256); }));
  const washes = new THREE.MeshBasicMaterial({ map: wash, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5 });
  inst(new THREE.PlaneGeometry(5.4, 10), washes, posts.map((x) => [x, 5.2, 0.62])).castShadow = false;
  for (const x of posts) scene.add(glow('#ffd092', 2.6, 0.55, x, 0.7, 1.2));

  // ---- the marble court ----
  scene.add(mirrorFloor(700, /* glsl */ `
    vec2 g=p.xz/9.; vec2 f=abs(fract(g)-.5); vec2 w=fwidth(g); float e=max(f.x,f.y), dm=f.x+f.y; float fade=smoothstep(170.,30.,length(cameraPosition-p));
    float band=smoothstep(.415-w.y,.415+w.y,e)*(1.-smoothstep(.445-w.y,.445+w.y,e)); float star=smoothstep(.33+w.y*1.5,.33-w.y*1.5,abs(dm-.30)*4.+.18)+smoothstep(.10+w.y,.10-w.y,max(e,dm*.72));
    vec2 t2=abs(fract(p.xz/1.5)-.5); vec2 w2=fwidth(p.xz/1.5); float grout=1.-smoothstep(.0,.02+w2.y,.5-max(t2.x,t2.y)); grout*=step(w2.y,.35);
    vec3 m=mix(vec3(.88,.86,.84),vec3(.43,.29,.25),clamp(band+star*.8,0.,1.)*fade*.75); m*=.93+.14*fbm(vec3(p.xz*.5,1.)); m*=1.-.14*grout*fade;
    vec3 dawnL=mix(vec3(.055,.075,.125),vec3(.27,.205,.185),day); float wall=exp(-max(p.z,0.)*.20)*.30; col=m*(dawnL+vec3(1.,.62,.30)*wall); gloss=.95;`, { day }, 0.03));

  // ---- pigeons ----
  const r = rng(21), N = 26, bird = Array.from({ length: N }, () => { const u = r(); return { x: -62 + u * 34 + r() * 14, y: 20 + u * 12 + r() * 9, z: 14 - r() * 30, v: 6.5 + r() * 2, f: 7 + r() * 3, s: r() * 6.28, k: 0.62 + r() * 0.25, a: 0.85 + r() * 0.35 }; });
  const bp = new Float32Array(N * 18), bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(bp, 3));
  const flock = new THREE.Mesh(bg, new THREE.MeshBasicMaterial({ color: '#2b2730', side: THREE.DoubleSide })); flock.frustumCulled = false; scene.add(flock);

  const hemi = new THREE.HemisphereLight('#86a8d8', '#d0a582', 1); scene.add(hemi);
  const sun = new THREE.DirectionalLight('#ffab66', 1); sun.position.set(110, 34, 62); sun.target.position.set(-6, 8, -12); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -95, right: 60, top: 60, bottom: -40, near: 1, far: 320 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.12; scene.add(sun, sun.target);
  const flood = (x: number, y: number, z: number, tx: number, ty: number, tz: number, color: string, power: number, angle: number) => { const s = new THREE.SpotLight(color, power, 0, angle, 0.8, 1.5); s.position.set(x, y, z); s.target.position.set(tx, ty, tz); scene.add(s, s.target); return s; };
  const floods = [flood(-10, 13, 14, 4, 23, -15, '#f3ffe6', 640, 0.5), flood(22, 13, 12, 4, 25, -15, '#fff0d2', 420, 0.5), flood(12, 2, 22, 28, 26, -4, '#fff0d8', 760, 0.5)];

  const lens = { focus: 96, range: 40, most: 3 };
  return {
    scene, camera, lens,
    update(t) {
      const d = smooth(0.2, 4.6, t); day.value = d; time.value = t;
      hemi.intensity = lerp(0.5, 1.25, d); sun.intensity = lerp(0.15, 3.1, d); floods.forEach((f, i) => { f.intensity = [640, 420, 760][i] * lerp(1.0, 0.3, d); }); washes.opacity = lerp(0.62, 0.34, d);
      (scene.fog as THREE.FogExp2).color.set('#3a4258').lerp(new THREE.Color('#c79a7c'), d); scene.environmentIntensity = lerp(0.2, 0.45, d);
      bird.forEach((b, i) => { // body along the flight, two swept wings that beat
        const hx = Math.cos(b.a), hz = -Math.sin(b.a), wx = -hz, wz = hx, x = b.x + hx * b.v * t, y = b.y + t * 0.9 + Math.sin(t * 0.9 + b.s) * 0.7, z = b.z + hz * b.v * t, q = Math.sin(t * b.f * 2 + b.s) * 0.62 + 0.18, o = i * 18, k = b.k;
        [1, -1].forEach((side, j) => bp.set([x + hx * 0.34 * k, y, z + hz * 0.34 * k, x - hx * 0.3 * k, y, z - hz * 0.3 * k, x + (wx * side * 1.15 - hx * 0.42) * k, y + q * k, z + (wz * side * 1.15 - hz * 0.42) * k], o + j * 9));
      });
      bg.attributes.position.needsUpdate = true;
      // down from the sky, past the crescent, to the court
      const k = smooth(-0.6, 3.0, t), s = t / 4.5;
      camera.position.set(lerp(-15, -7, k) + s * 1.5, lerp(16, 6.2, k), lerp(74, 92, k) - s * 4); camera.lookAt(lerp(5, 1.5, k), lerp(52, 15.6, k), -12);
      lens.focus = camera.position.z + 14;
    },
  };
}
