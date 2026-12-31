import React, { useEffect, useMemo, useState } from 'react';
import { AbsoluteFill, Img, continueRender, delayRender, interpolate, staticFile, useCurrentFrame } from 'remotion';
import { ThreeCanvas } from '@remotion/three';
import * as THREE from 'three';
import boxes from '../data/previews.json';
import { AIN, C, H, Logo, Rise, SceneTitle, TL, W, clamp, ease, easeIO, ramp, rnd, sans, scene, serif, useFonts } from '../lib/core';
import { Cam, Dust, FRONT_Z, Lab, N, Ring, cabinPos, samplePoints } from '../lib/Lab';
import { Backdrop, Letters, Shot, Spot, Stage } from '../lib/ui';

const FOV = 38;
const PLANE_H = 2 * 10 * Math.tan((FOV / 2) * Math.PI / 180); // world height seen at distance 10
const level = (f: number) => TL.levels[Math.max(0, Math.min(TL.levels.length - 1, Math.round(f)))] ?? 0;

/* ---- textures (loaded once per tab) ---- */
type Tex = { atlas: THREE.Texture; cast: THREE.Texture; wallTex: THREE.Texture };
let texP: Promise<Tex> | null = null;
const loadTex = () => (texP ??= (async () => {
  const L = new THREE.TextureLoader();
  const [atlas, cast, wallTex] = await Promise.all([L.loadAsync(staticFile('cabins/atlas.jpg')), L.loadAsync(staticFile('cabins/cast.jpg')), L.loadAsync(staticFile('cabins/cast.jpg'))]);
  for (const t of [atlas, cast]) { t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; }
  wallTex.colorSpace = THREE.SRGBColorSpace; wallTex.anisotropy = 8;
  return { atlas, cast, wallTex };
})());
export const useTex = () => {
  const [t, set] = useState<Tex | null>(null); const [h] = useState(() => delayRender('textures'));
  useEffect(() => { loadTex().then((x) => { set(x); continueRender(h); }); }, [h]);
  return t;
};
const Three: React.FC<{ children: React.ReactNode; style?: React.CSSProperties }> = ({ children, style }) => (
  <ThreeCanvas width={W} height={H} flat dpr={1} gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }} style={{ position: 'absolute', inset: 0, ...style }}>{children}</ThreeCanvas>
);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
type V3 = [number, number, number];
const mix3 = (a: V3, b: V3, k: number): V3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
const smooth = (f: number, stops: number[], pts: V3[]): V3 => [0, 1, 2].map((q) => interpolate(f, stops, pts.map((p) => p[q]), { ...clamp, easing: easeIO })) as V3;

/* ================= shapes for the particles ================= */
const NP = 15000;
const G: V3 = [0, 6.2, 2];                              // where the letter hangs above the lab
let shapes: { scatter: Float32Array; wave: Float32Array; ain: Float32Array; seats: Float32Array } | null = null;
const getShapes = () => {
  if (shapes) return shapes;
  const scatter = new Float32Array(NP * 3), wave = new Float32Array(NP * 3), seats = new Float32Array(NP * 3);
  for (let i = 0; i < NP; i++) {
    const a = rnd(i) * 6.283, r = 3 + rnd(i + 0.3) * 11;
    scatter.set([Math.cos(a) * r * 1.3, (rnd(i + 0.6) - 0.5) * 9, Math.sin(a) * r * 0.6 - 2], i * 3);
    const bar = Math.floor(rnd(i * 1.9) * 96), u = (bar + 0.5) / 96, x = (u - 0.5) * 14.5;
    const env = Math.pow(Math.sin(Math.PI * u), 1.3) * (0.25 + 0.75 * Math.abs(Math.sin(u * 21) * Math.sin(u * 8.3 + 1))) * (0.55 + 0.45 * rnd(bar + 4));
    wave.set([x + (rnd(i + 0.1) - 0.5) * 0.055, (rnd(i + 0.8) * 2 - 1) * (0.06 + env * 1.75), (rnd(i + 0.4) - 0.5) * 0.14], i * 3);
    const c = cabinPos(i % N), q = rnd(i + 7) * 6.283, s = Math.sqrt(rnd(i + 11)) * 0.42;
    seats.set([c.x + Math.cos(q) * s - G[0], 1.1 + (rnd(i + 13)) * 0.7 - G[1], c.z + 0.6 + Math.sin(q) * s - G[2]], i * 3);
  }
  const ain = samplePoints(NP, 700, 700, 6.0, (x) => { x.font = '700 520px Amiri'; x.textAlign = 'center'; x.textBaseline = 'alphabetic'; x.fillText('ع', 350, 395); }, 0.34, 3);
  return (shapes = { scatter, wave, ain, seats });
};

/* ================= 1. HOOK: sound becomes a letter ================= */
export const Hook: React.FC = () => {
  const f = useCurrentFrame(), s = scene('hook'), p = s.p, ok = useFonts();
  const morph = p[2][0] - 4;
  const lv = level(s.from + f), end = s.dur;
  const camX = interpolate(f, [morph, morph + 55, end], [0, -1.95, -2.15], { ...clamp, easing: easeIO });
  const camZ = interpolate(f, [0, morph, morph + 60, end], [12.5, 10.2, 9.4, 10], { ...clamp, easing: easeIO });
  if (!ok) return null;
  const sh = getShapes();
  const inWave = ramp(f, 6, 74, ease), k = f < morph ? 0 : ramp(f, morph, morph + 52, (t) => t);
  // before the voice starts the line takes two breaths of its own
  const breath = f < 84 ? 0.62 * Math.pow(Math.max(0, Math.sin((f - 16) / 34 * Math.PI)), 2) * ramp(f, 16, 40) * (1 - ramp(f, 72, 84)) : 0;
  const yScale = lerp(0.22 + Math.max(breath, lv * 0.95), 1, k);
  return (
    <AbsoluteFill style={{ background: C.ink }}>
      <AbsoluteFill style={{ background: `radial-gradient(ellipse 60% 55% at ${50 + camX * -12 * 0.9}% 47%, rgba(16,120,86,${0.18 + 0.16 * k + 0.12 * lv}) 0%, rgba(5,11,9,0) 70%)` }} />
      <Letters a={morph + 26} out={end + 60} amount={0.75} />
      <AbsoluteFill style={{ opacity: k, background: 'linear-gradient(90deg, rgba(4,9,7,.97) 0%, rgba(4,9,7,.9) 38%, rgba(4,9,7,0) 60%)' }} />
      <Three>
        <Cam pos={[camX, 0, camZ]} look={[camX, 0, 0]} fov={FOV} />
        <group scale={[1, yScale, 1]} position={[0, 0.55 * (1 - k), 0]}>
          {f < morph
            ? <Dust from={sh.scatter} to={sh.wave} mix={inWave} t={f / 30} size={64} alpha={ramp(f, 0, 40)} c1="#5eead4" c2="#ffe08a" />
            : <Dust from={sh.wave} to={sh.ain} mix={k} t={f / 30} size={lerp(64, 52, k)} alpha={lerp(1, 0.72, k)} jig={1 + lv * 2} />}
        </group>
      </Three>
      <div style={{ position: 'absolute', left: 0, right: 0, top: 742 }}>
        <Rise text="A language you hear" at={p[0][0] + 4} out={morph - 6} size={104} align="center" />
        <Rise text="before you read it." at={p[1][0] + 8} out={morph - 4} size={104} align="center" color={C.mint} />
      </div>
      <div style={{ position: 'absolute', left: 128, top: 330, width: 900 }}>
        <Rise text="Arabic" at={p[2][0] + 26} size={150} color={C.goldHi} style={{ marginBottom: 14 }} out={end - 16} />
        <Rise text="Every letter has its place." at={p[3][0]} size={74} out={end - 14} />
        <Rise text="And its own voice." at={p[4][0]} size={74} color={C.mint} out={end - 12} />
      </div>
      {(() => { const a = ramp(f, p[3][0] + 14, p[3][0] + 34) * (1 - ramp(f, end - 18, end - 6)); return (
        <div style={{ position: 'absolute', left: 132, top: 742, opacity: a, display: 'flex', alignItems: 'center', gap: 18, fontFamily: sans, color: C.ivory }}>
          <div style={{ width: 70 * a, height: 2, background: C.gold }} />
          <div style={{ fontSize: 40, fontFamily: serif }}><span style={{ color: C.goldHi }}>ʿayn</span> <span style={{ color: '#b9cdc4' }}>comes from the middle of the throat</span></div>
        </div>); })()}
    </AbsoluteFill>
  );
};

/* ================= 2. PROBLEM: 25 voices, one teacher ================= */
export const Problem: React.FC = () => {
  const f = useCurrentFrame(), s = scene('problem'), p = s.p, tex = useTex(), ok = useFonts();
  const start: V3 = [-2.15, G[1], G[2] + 10];
  const pos = smooth(f, [0, 62, s.dur], [start, [0.6, 3.5, 17.6], [-0.4, 2.5, 15.2]]);
  const look = smooth(f, [0, 62, s.dur], [[-2.15, G[1], G[2]], [0, 1.5, 3], [0, 1.7, 0]]);
  const fall = ramp(f, 2, 58, (t) => t), lights = ramp(f, 14, 54);
  const visit = Math.floor(Math.max(0, f - p[1][0]) / 13), who = Math.floor(rnd(visit * 3.7 + 2) * N);
  const vis = (i: number) => (f > p[1][0] && i === who ? 1 - 0.75 * ((f - p[1][0]) % 13) / 13 : 0);
  const rings: Ring[] = [];
  for (let k = 0; k < 25; k++) {                         // voices that die before they reach the front
    const period = 54, ph = f - 40 - rnd(k) * 60, t = ((ph % period) + period) % period / period; if (ph < 0) continue;
    const c = cabinPos(k); rings.push({ x: c.x, z: c.z + 0.6, r: t * 2.3, a: Math.pow(1 - t, 1.3) * 1.15 * lights, c: C.amber });
  }
  if (!tex || !ok) return null;
  const sh = getShapes(), black = ramp(f, s.dur - 14, s.dur - 1);
  return (
    <AbsoluteFill style={{ background: C.ink }}>
      <Three>
        <Cam pos={pos} look={look} fov={FOV} />
        <Lab {...tex} desks={lights} people={1} wall={0.3 * lights} on={(i) => (0.42 + 0.08 * Math.sin(f / 9 + i * 2)) * lights + vis(i) * 1.1} tint={(i) => (vis(i) > 0 ? '#7fe8c4' : '#e09a55')} rings={rings} grid={0.5 * lights} />
        <group position={G}><Dust from={sh.ain} to={sh.seats} mix={fall} t={(f + scene('hook').dur) / 30} size={lerp(52, 95, fall)} alpha={lerp(0.72, 1, fall) * (1 - ramp(f, 56, 96))} /></group>
      </Three>
      <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(3,8,6,.86) 0%, rgba(3,8,6,.45) 26%, rgba(3,8,6,0) 48%)', opacity: lights }} />
      <div style={{ position: 'absolute', left: 0, right: 0, top: 96, textAlign: 'center' }}>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 44 }}>
          <Rise text="25 students." at={p[0][0] + 14} out={p[2][0] - 6} size={118} />
          <Rise text="One teacher." at={p[1][0]} out={p[2][0] - 6} size={118} color={C.goldHi} />
        </div>
      </div>
      <Rise text="Who hears every voice?" at={p[2][0] + 6} out={s.dur - 14} size={140} align="center" style={{ position: 'absolute', left: 0, right: 0, top: 104 }} hi={{ every: C.mint, 'voice?': C.mint }} />
      <AbsoluteFill style={{ background: '#000', opacity: black }} />
    </AbsoluteFill>
  );
};

/* ================= 3. REVEAL ================= */
const REV_END: { pos: V3; look: V3 } = { pos: [0, 5.4, 19.4], look: [0, 1.5, 1.5] };
export const Reveal: React.FC = () => {
  const f = useCurrentFrame(), s = scene('reveal'), hit = TL.revealHit, tex = useTex(), ok = useFonts();
  const t = f - hit;
  const pos = smooth(f, [0, hit, hit + 26, s.dur], [[0, 2.5, 16.4], [0, 2.15, 14.6], [0, 3.3, 15.5], REV_END.pos]);
  const look = smooth(f, [0, hit, hit + 26, s.dur], [[0, 1.8, -5], [0, 1.9, -5], [0, 1.9, -1], REV_END.look]);
  const on = (i: number) => { const d = 2 + Math.floor(i / 5) * 4.2 + Math.abs(i % 5 - 2) * 1.2, a = t - d; return a < 0 ? (t < 0 ? 0.05 * ramp(f, 6, hit) : 0) : 1 + 0.9 * Math.exp(-a / 7); };
  const wall = t < 0 ? 0.7 * ramp(f, 2, hit) : 1 + 1.4 * Math.exp(-t / 9);
  if (!tex || !ok) return null;
  const rings: Ring[] = [0, 9, 20].map((d) => ({ x: 0, z: FRONT_Z, r: Math.max(0, (t - d) * 0.72), a: t > d ? Math.max(0, 1 - (t - d) / 44) : 0, c: C.em }));
  const flash = t >= 0 ? Math.exp(-t / 4.5) : 0, logoIn = ramp(f, hit + 3, hit + 34, ease), name = s.p[1][0], out = ramp(f, s.dur - 16, s.dur - 2);
  return (
    <AbsoluteFill style={{ background: '#010302' }}>
      <Three>
        <Cam pos={pos} look={look} fov={FOV} />
        <Lab {...tex} desks={t < 0 ? 0.55 * ramp(f, 6, hit) : 1} people={1} wall={wall} wallImage={0} on={on} rings={rings} grid={t < 0 ? 0.8 * ramp(f, 2, hit) : 1} />
      </Three>
      {t < 0 && <AbsoluteFill style={{ background: '#010302', opacity: 1 - 0.92 * ramp(f, 2, hit - 10) }} />}
      <AbsoluteFill style={{ opacity: logoIn * (1 - out), background: 'radial-gradient(ellipse 62% 56% at 50% 44%, rgba(2,8,6,.93) 0%, rgba(2,8,6,.72) 45%, rgba(2,8,6,0) 100%)' }} />
      <AbsoluteFill style={{ alignItems: 'center', opacity: 1 - out, transform: `scale(${1 + 0.05 * ramp(f, hit, s.dur, (x) => x) + out * 0.12})` }}>
        <div style={{ marginTop: 188, filter: `drop-shadow(0 0 60px rgba(16,185,129,${0.55 * logoIn}))`, transform: `scale(${0.8 + 0.2 * logoIn})`, opacity: t < 0 ? 0 : 1 }}><Logo size={252} p={logoIn} /></div>
        <Rise text="Arabic Language Lab" at={[name - 2, name + 9, name + 22]} size={158} weight={700} align="center" style={{ marginTop: 34 }} />
        <Rise text="مختبر اللغة العربية" at={name + 26} size={92} align="center" dir="rtl" color={C.goldHi} style={{ marginTop: 4, lineHeight: 1.5 }} />
      </AbsoluteFill>
      <AbsoluteFill style={{ background: '#d9fff0', opacity: flash * 0.85 }} />
    </AbsoluteFill>
  );
};

/* ================= 4. DASHBOARD: the monitors become the app ================= */
const wallMatrix = (px: number[], pos: V3, look: V3) => {     // put a 16:9 plane exactly over a pixel box
  const cam = new THREE.PerspectiveCamera(FOV, W / H, 0.1, 100); cam.position.set(...pos); cam.lookAt(...look); cam.updateMatrixWorld(true);
  const D = 6, h = 2 * D * Math.tan((FOV / 2) * Math.PI / 180), u = h / H;
  const m = new THREE.Matrix4().compose(new THREE.Vector3((px[0] + px[2] / 2 - W / 2) * u, (H / 2 - px[1] - px[3] / 2) * u, -D), new THREE.Quaternion(), new THREE.Vector3(px[2] * u, px[3] * u / 0.5625, 1));
  return new THREE.Matrix4().multiplyMatrices(cam.matrixWorld, m);
};
export const Dashboard: React.FC = () => {
  const f = useCurrentFrame(), s = scene('dashboard'), p = s.p, tex = useTex(), ok = useFonts();
  const mats = useMemo(() => (boxes as any).preview.map((b: number[]) => wallMatrix(b, REV_END.pos, REV_END.look)), []);
  const land = 58, ui = ramp(f, land - 8, land + 8);
  const fly = (i: number) => ({ k: ramp(f, 4 + (4 - Math.floor(i / 5)) * 3 + (i % 5) * 1.6, 40 + (4 - Math.floor(i / 5)) * 3 + (i % 5) * 1.2), m: mats[i] });
  if (!tex || !ok) return null;
  const raise = p[3][0], seq = f < raise ? Math.floor(f / 7) % 8 : f < raise + 12 ? 8 + Math.floor((f - raise) / 4) % 4 : 16 + Math.floor(f / 7) % 8;
  const c = (n: number) => (boxes as any).card[n - 1] as [number, number, number, number], pv = (n: number) => (boxes as any).preview[n - 1] as number[];
  const mic = (n: number): [number, number, number, number] => { const a = c(n), b = pv(n); return [b[0] + b[2] + 6, b[1] + 1, a[0] + a[2] - b[0] - b[2] - 12, 17]; };
  const c7 = (boxes as any).raised as [number, number, number, number], sp = (boxes as any).speaker as number, cs = c(sp);
  return (
    <AbsoluteFill style={{ background: C.ink }}>
      <Backdrop />
      {f < land + 10 && <AbsoluteFill style={{ background: C.ink, opacity: 1 - ui }}><Three>
        <Cam pos={REV_END.pos} look={REV_END.look} fov={FOV} />
        <Lab {...tex} desks={1 - ramp(f, 10, 40)} people={1 - ramp(f, 6, 30)} wall={1 - ramp(f, 8, 40)} on={() => 1} fly={fly} grid={1 - ramp(f, 8, 40)} />
      </Three></AbsoluteFill>}
      <AbsoluteFill style={{ opacity: ui }}>
        <Stage keys={[{ f: land, x: 960, y: 540, z: 1 }, { f: p[1][0] + 6, x: 960, y: 540, z: 0.9, rx: 5, ry: -9 }, { f: p[2][0] - 8, x: 940, y: 560, z: 1.02, rx: 4, ry: 7 },
          { f: p[2][0] + 12, x: cs[0] + cs[2] / 2, y: cs[1] + cs[3] / 2, z: 2.05, rx: 1, ry: 4 }, { f: raise - 4, x: cs[0] + cs[2] / 2 + 14, y: cs[1] + cs[3] / 2, z: 2.12, rx: 1, ry: 2 },
          { f: raise + 16, x: c7[0] + c7[2] / 2, y: c7[1] + c7[3] / 2, z: 2.05, rx: 2, ry: -4 }, { f: p[4][0] + 4, x: c7[0] + c7[2] / 2 + 10, y: c7[1] + c7[3] / 2, z: 2.1, rx: 2, ry: -2 },
          { f: p[4][0] + 34, x: 960, y: 560, z: 0.93, rx: 6, ry: 6 }, { f: s.dur, x: 960, y: 560, z: 0.97, rx: 5, ry: 3 }]}>
          <Shot n={`dash_seq_${String(seq).padStart(2, '0')}`} />
          <Spot b={mic(sp)} a={p[2][0] + 6} out={raise - 6} color={C.mint} pad={4} r={10} />
          <Spot b={c7} a={raise + 8} out={p[4][0] + 6} color="#fb923c" pad={2} />
        </Stage>
      </AbsoluteFill>
      <div style={{ position: 'absolute', right: 104, bottom: 96, fontFamily: sans, fontSize: 26, color: C.ivory, background: 'rgba(3,8,6,.88)', borderRadius: 10, padding: '10px 20px', opacity: ramp(f, p[0][0] + 34, p[0][0] + 48) * (1 - ramp(f, p[2][0] - 14, p[2][0] - 4)) }}>Cards shown smaller so all 25 fit. Demo data.</div>
      <SceneTitle ar="كل المقصورات في لوحة واحدة" en="Every cabin, one dashboard" at={p[0][0] + 20} out={p[2][0] - 10} />
    </AbsoluteFill>
  );
};

/* ================= 6. BROADCAST ================= */
export const Broadcast: React.FC = () => {
  const f = useCurrentFrame(), s = scene('broadcast'), p = s.p, tex = useTex(), ok = useFonts();
  const go = p[1][0], t = f - go;                       // the word "broadcast" launches the wave
  if (!tex || !ok) return null;
  const R = Math.max(0, t) * 0.36, src = { x: 0, z: FRONT_Z };
  const dist = (i: number) => { const c = cabinPos(i); return Math.hypot(c.x - src.x, c.z - src.z); };
  const hitAt = (i: number) => dist(i) / 0.36;
  const rings: Ring[] = [0, 26, 52, 78, 104, 130].map((d) => ({ ...src, r: Math.max(0, (t - d) * 0.36), a: t > d ? Math.max(0, 1 - (t - d) / 78) * 0.95 : 0, c: d % 52 ? C.gold : C.em }));
  const pos = smooth(f, [go - 6, go + 60, s.dur], [[7.4, 1.9, 1.2], [6.4, 3.4, 13.2], [0.8, 7.4, 18.6]]);
  const look = smooth(f, [go - 6, go + 60, s.dur], [[-1.6, 2.5, FRONT_Z], [-0.6, 1.5, 1.2], [0, 0.6, 2.6]]);
  const cut = ramp(f, go - 7, go + 3), b = (boxes as any).broadcast as [number, number, number, number];
  return (
    <AbsoluteFill style={{ background: C.ink }}>
      {f > go - 9 && <Three>
        <Cam pos={pos} look={look} fov={42} />
        <Lab {...tex} wall={1.1 + 0.5 * level(s.from + f)} wallImage={1} on={(i) => { const a = t - hitAt(i); return a < 0 ? 0.42 : 1 + 0.75 * Math.exp(-a / 8); }} castMix={(i) => ramp(t, hitAt(i), hitAt(i) + 5)} tint={(i) => (t > hitAt(i) ? '#7fe8c4' : '#4a7567')} rings={rings} />
      </Three>}
      {f < go + 4 && <AbsoluteFill style={{ opacity: 1 - cut }}><Backdrop />
        <Stage blur={cut * 14} keys={[{ f: 0, x: 960, y: 560, z: 0.9, rx: 5, ry: 8 }, { f: go - 14, x: lerp(960, b[0] + b[2] / 2, 0.35), y: lerp(540, b[1] + b[3] / 2, 0.35), z: 1.06, rx: 3, ry: 3 }, { f: go + 4, x: b[0] + b[2] / 2, y: b[1] + b[3] / 2, z: 2.6 }]}>
          <Shot n="broadcast" />
          {/* the shared lesson is the same slide that then lights up the wall and all 25 screens */}
          <Img src={staticFile('cabins/cast.jpg')} style={{ position: 'absolute', left: 449, top: 322, width: 1022, height: 575 }} />
          <Shot n="broadcast" style={{ clipPath: 'circle(72px at 1383px 808px)' }} /><Spot b={b} a={go - 18} out={go + 20} pad={4} dim={0.25} />
        </Stage></AbsoluteFill>}
      <SceneTitle ar="صوت واحد يصل إلى الجميع" en="One voice, every cabin" at={p[2][0] - 2} out={s.dur - 14} />
    </AbsoluteFill>
  );
};

/* ================= 11. FINALE ================= */
const LOGO_PX = 270, LOGO_Y = 330;
let logoPts: Float32Array | null = null;
const getLogoPts = () => logoPts ??= (() => {
  const a = samplePoints(NP, 480, 480, (LOGO_PX / H) * PLANE_H, (x) => {
    x.scale(10, 10); x.lineWidth = 3.2; x.lineCap = 'round'; x.stroke(new Path2D('M12 28v-4.5a12 12 0 0 1 24 0V28'));
    x.fill(new Path2D('M12.2 25.5h.8a3.2 3.2 0 0 1 3.2 3.2v4.6a3.2 3.2 0 0 1-3.2 3.2h-.8a3.2 3.2 0 0 1-3.2-3.2v-4.6a3.2 3.2 0 0 1 3.2-3.2zM35 25.5h.8a3.2 3.2 0 0 1 3.2 3.2v4.6a3.2 3.2 0 0 1-3.2 3.2H35a3.2 3.2 0 0 1-3.2-3.2v-4.6a3.2 3.2 0 0 1 3.2-3.2z'));
    x.translate(24, 27.3); x.scale(1.14, 1.14); x.fill(new Path2D(AIN));
  }, 0.02, 5);
  const dy = ((H / 2 - LOGO_Y) / H) * PLANE_H; for (let i = 0; i < NP; i++) a[i * 3 + 1] += dy; return a;
})();
const FIN_POS: V3 = [0, 9.6, 20.5], FIN_LOOK: V3 = [0, 1.2, 2.2];
let liftPts: Float32Array | null = null;
const getLift = () => liftPts ??= (() => {
  const cam = new THREE.PerspectiveCamera(FOV, W / H, 0.1, 100); cam.position.set(...FIN_POS); cam.lookAt(...FIN_LOOK); cam.updateMatrixWorld(true); cam.updateProjectionMatrix();
  const out = new Float32Array(NP * 3), v = new THREE.Vector3();
  for (let i = 0; i < NP; i++) { const c = cabinPos(i % N); v.set(c.x + (rnd(i) - 0.5) * 0.5, 1.4 + Math.pow(rnd(i + 0.2), 1.5) * 3.4, c.z + 0.6 + (rnd(i + 0.7) - 0.5) * 0.4).project(cam); out.set([v.x * PLANE_H / 2 * (W / H), v.y * PLANE_H / 2, (rnd(i + 0.9) - 0.5) * 0.3], i * 3); }
  return out;
})();
export const Finale: React.FC = () => {
  const f = useCurrentFrame(), s = scene('finale'), p = s.p, hit = TL.finaleHit, tex = useTex(), ok = useFonts();
  if (!tex || !ok) return null;
  const rise = p[3][0], up = ramp(f, rise - 4, rise + 26, ease), lv = level(s.from + f), t = f - hit;
  const pos = smooth(f, [0, p[1][0] - 6, rise - 6, hit], [[-9.5, 2.6, 13.5], [-6.8, 2.7, 9], [-3.0, 5.2, 16.5], FIN_POS]);
  const look = smooth(f, [0, p[1][0] - 6, rise - 6, hit], [[1, 1.2, 3], [-3.4, 1.7, FRONT_Z], [0, 1.5, 0], FIN_LOOK]);
  const beam = (i: number) => up * (1.2 + 2.6 * (0.35 + 0.65 * lv) * (0.45 + 0.55 * Math.abs(Math.sin(f / 5.5 + i * 1.9)))) * (1 - ramp(f, hit - 2, hit + 16));
  const rings: Ring[] = Array.from({ length: 25 }, (_, k) => { const c = cabinPos(k), per = 40, q = ((f - rise + rnd(k) * per) % per + per) % per / per; return { x: c.x, z: c.z + 0.6, r: q * 4.6, a: up * (1 - q) * 0.5, c: k % 3 ? C.em : C.gold }; });
  const gather = ramp(f, hit - 10, hit + 26, (x) => x), solid = ramp(f, hit + 20, hit + 44, ease), dark = ramp(f, hit - 2, hit + 26);
  const flash = t >= 24 ? Math.exp(-(t - 24) / 9) * 0.4 : 0, fade = ramp(f, s.dur - 26, s.dur - 1);
  return (
    <AbsoluteFill style={{ background: C.ink }}>
      <Three>
        <Cam pos={pos} look={look} fov={FOV} />
        <Lab {...tex} wall={1} wallImage={0.9} castMix={() => 0} on={(i) => 1 + 0.35 * up * Math.abs(Math.sin(f / 6 + i))} beam={beam} tint={(i) => (i % 3 ? '#4be3b0' : '#ffd277')} rings={up > 0 ? rings : []} />
      </Three>
      <AbsoluteFill style={{ background: `radial-gradient(ellipse 75% 75% at 50% 40%, #0b2d22 0%, ${C.ink} 75%)`, opacity: dark * 0.93 }} />
      {f > hit - 12 && <Three><Cam pos={[0, 0, 10]} look={[0, 0, 0]} fov={FOV} />
        <Dust from={getLift()} to={getLogoPts()} mix={gather} t={f / 30} size={34} alpha={ramp(f, hit - 10, hit + 2) * (1 - solid) * 0.9} jig={0.2} c1="#d8fff0" /></Three>}
      <AbsoluteFill style={{ opacity: 1 - ramp(f, hit - 6, hit + 6), background: 'linear-gradient(180deg, rgba(3,8,6,.88) 0%, rgba(3,8,6,.42) 25%, rgba(3,8,6,0) 46%)' }} />
      <div style={{ position: 'absolute', left: 0, right: 0, top: 88, display: 'flex', justifyContent: 'center', gap: 44 }}>
        <Rise text="25 cabins." at={p[0][0]} out={p[2][0] - 8} size={118} /><Rise text="One professor." at={p[1][0]} out={p[2][0] - 8} size={118} color={C.goldHi} />
      </div>
      <Rise text="Every voice, heard." at={rise - 2} out={hit - 8} size={156} align="center" style={{ position: 'absolute', left: 0, right: 0, top: 78 }} hi={{ 'heard.': C.mint }} />
      <div style={{ position: 'absolute', left: W / 2 - LOGO_PX / 2, top: LOGO_Y - LOGO_PX / 2, opacity: solid, filter: `drop-shadow(0 0 70px rgba(16,185,129,.55))` }}><Logo size={LOGO_PX} p={1} /></div>
      <div style={{ position: 'absolute', left: 0, right: 0, top: 512, textAlign: 'center' }}>
        <Rise text="Arabic Language Lab" at={hit + 30} size={150} weight={700} align="center" />
        <Rise text="مختبر اللغة العربية" at={hit + 44} size={88} dir="rtl" align="center" color={C.goldHi} style={{ lineHeight: 1.5 }} />
        <Rise text="Every voice, heard." at={hit + 62} size={52} align="center" color="#b9cdc4" style={{ marginTop: 24, fontFamily: serif }} />
      </div>
      <AbsoluteFill style={{ background: '#e6fff5', opacity: flash }} />
      <AbsoluteFill style={{ background: '#000', opacity: fade }} />
    </AbsoluteFill>
  );
};
