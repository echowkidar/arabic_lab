import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import boxesJ from '../data/previews.json';
import { C, H, Rise, SceneTitle, TL, W, clamp, ease, ramp, sans, scene, serif, useFonts } from '../lib/core';
import { Backdrop, Box, Shot, Spot, Stage } from '../lib/ui';
const B = boxesJ as any;
const mid = (b: Box, z: number, dx = 0, dy = 0) => ({ x: b[0] + b[2] / 2 + dx, y: b[1] + b[3] / 2 + dy, z });
const level = (f: number) => TL.levels[Math.max(0, Math.min(TL.levels.length - 1, Math.round(f)))] ?? 0;

/* 5. CONNECT: see, hear, call */
export const Connect: React.FC = () => {
  const f = useCurrentFrame(), s = scene('connect'), p = s.p; useFonts();
  const m = B.monitor as { screen: Box; audio: Box }, call = p[3][0] - 6, k = ramp(f, call, call + 20), cs = B.call.stage as Box;
  const scr = m.screen, c7 = B.raised as Box, click = p[0][0] + 17, open = ramp(f, click + 4, click + 24, ease);
  const btn = [c7[0] + c7[2] * 0.79, c7[1] + c7[3] * 0.56], mv = ramp(f, 4, click - 2), press = Math.max(0, 1 - Math.abs(f - click) / 5);
  const cx = btn[0] + (1 - mv) * 190, cy = btn[1] + (1 - mv) * 95;
  return (
    <AbsoluteFill><Backdrop />
      {k < 1 && <AbsoluteFill style={{ transform: `translateX(${-k * 1500}px)` }}>
        {/* "one click": the cursor opens the student who raised a hand in the scene before */}
        {open < 1 && <Stage blur={open * 10} keys={[{ f: 0, ...mid(c7, 1.9, 0, 0), rx: 2, ry: -4 }, { f: click, ...mid(c7, 2.35, 40, 6), rx: 1, ry: -1 }, { f: click + 24, ...mid(c7, 2.8, 60, 10), rx: 1, ry: 0 }]}>
          <Shot n="dash_seq_17" />
          <div style={{ position: 'absolute', left: btn[0] - 40, top: btn[1] - 40, width: 80, height: 80, borderRadius: 80, border: `2px solid ${C.goldHi}`, transform: `scale(${0.2 + 1.3 * ramp(f, click, click + 14)})`, opacity: f < click ? 0 : 1 - ramp(f, click, click + 14) }} />
          <svg viewBox="0 0 24 24" width="26" height="26" style={{ position: 'absolute', left: cx - 4, top: cy - 2, transform: `scale(${1 - press * 0.22})`, filter: 'drop-shadow(0 3px 5px rgba(0,0,0,.7))' }}><path d="M4 2l15 11.5-6.6.9 3.8 7-2.8 1.4-3.7-7.1L4 20.500z" fill="#fff" stroke="#111" strokeWidth="1.1" /></svg>
        </Stage>}
        <Stage opacity={open} keys={[{ f: 0, x: 960, y: 540, z: 0.5, rx: 2, ry: 0 }, { f: click + 2, x: 960, y: 540, z: 0.5, rx: 2, ry: 0 }, { f: click + 28, x: 960, y: 552, z: 1.12, rx: 3, ry: -5 }, { f: p[1][0] - 8, x: 950, y: 550, z: 1.2, rx: 3, ry: -3 },
          { f: p[1][0] + 14, ...mid(scr, 1.24, 0, 60), rx: 1, ry: 3 }, { f: p[2][0] - 2, ...mid(scr, 1.28, 0, 60), rx: 1, ry: 2 }, { f: p[2][0] + 16, ...mid(m.audio, 2.5, -40, 70), rx: 1, ry: -3 }, { f: call + 20, ...mid(m.audio, 2.6, -40, 70), rx: 1, ry: -4 }]}>
          <Shot n="monitor" />
          <Spot b={scr} a={p[1][0]} out={p[2][0] - 4} dim={0.4} pad={3} /><Spot b={m.audio} a={p[2][0] + 4} out={call + 60} dim={0.4} pad={6} />
        </Stage></AbsoluteFill>}
      {k > 0 && <AbsoluteFill style={{ transform: `translateX(${(1 - k) * 1700}px)` }}>
        <Stage keys={[{ f: call, x: 960, y: 540, z: 0.92, rx: 3, ry: -14 }, { f: call + 26, x: 960, y: 590, z: 1.12, rx: 3, ry: 4 }, { f: s.dur, ...mid(cs, 1.24, 0, 80), rx: 2, ry: 1 }]}><Shot n="call" /></Stage></AbsoluteFill>}
      {(() => { const a = ramp(f, p[1][0] - 8, p[1][0] + 8) * (1 - ramp(f, s.dur - 14, s.dur - 2)); const words: [string, string, number][] = [['See.', 'انظر', p[1][0]], ['Hear.', 'استمع', p[2][0]], ['Call.', 'اتصل', p[3][0]]];
        return <AbsoluteFill><div style={{ position: 'absolute', inset: 0, opacity: a, background: 'linear-gradient(0deg, rgba(3,8,6,.95) 0%, rgba(3,8,6,.7) 19%, rgba(3,8,6,0) 42%)' }} />
          <div style={{ position: 'absolute', left: 104, bottom: 84, display: 'flex', gap: 86 }}>{words.map(([en, ar, at], i) => { const next = words[i + 1]?.[2] ?? 1e9, on = 1 - ramp(f, next, next + 10) * 0.62; return (
            <div key={en} style={{ opacity: on }}><Rise text={ar} at={at} out={s.dur - 14} size={54} dir="rtl" align="left" color={C.gold} style={{ lineHeight: 1.45 }} /><Rise text={en} at={at + 3} out={s.dur - 14} size={118} style={{ lineHeight: 1 }} /></div>); })}</div></AbsoluteFill>; })()}
    </AbsoluteFill>
  );
};

/* 7. PRACTICE STUDIO */
export const Studio: React.FC = () => {
  const f = useCurrentFrame(), s = scene('studio'), p = s.p; useFonts();
  const st = B.studio as { ref: Box; takes: Box[]; waves: Box }, w = st.waves;
  const all: Box = [st.takes[0][0], st.takes[0][1], st.takes[0][2], st.takes[st.takes.length - 1][1] + st.takes[st.takes.length - 1][3] - st.takes[0][1]];
  const head = interpolate(f, [p[1][0] - 6, s.dur], [0.02, 0.86], clamp), lv = level(s.from + f);
  return (
    <AbsoluteFill><Backdrop hue="#0f3a3a" />
      <Stage opacity={ramp(f, 0, 12)} keys={[{ f: 0, x: 960, y: 620, z: 0.84, rx: 14, ry: -14 }, { f: p[1][0] - 12, x: 960, y: 560, z: 0.94, rx: 5, ry: -6 }, { f: p[1][0] + 10, ...mid(st.ref, 1.42, 40, 90), rx: 2, ry: 3 }, { f: p[2][0] - 6, ...mid(st.ref, 1.46, 60, 90), rx: 2, ry: 3 },
        { f: p[2][0] + 16, ...mid(all, 1.4, 40, 90), rx: 2, ry: -4 }, { f: p[3][0] - 4, ...mid(all, 1.44, 60, 90), rx: 2, ry: -4 }, { f: p[3][0] + 24, ...mid(w, 1.12, 0, 90), rx: 7, ry: 5 }, { f: s.dur, ...mid(w, 1.16, 0, 90), rx: 6, ry: 2 }]}>
        <Shot n="studio" />
        <div style={{ position: 'absolute', left: 0, right: 0, top: 1039, bottom: 0, background: '#05080a' }} />
        <Spot b={st.ref} a={p[1][0]} out={p[2][0] - 6} color={C.gold} pad={3} /><Spot b={all} a={p[2][0] + 2} out={p[3][0] - 4} pad={3} />
        <div style={{ position: 'absolute', left: w[0] + w[2] * head, top: w[1], width: 3, height: w[3], background: C.goldHi, boxShadow: `0 0 ${16 + lv * 30}px 3px ${C.gold}`, opacity: ramp(f, p[1][0] - 10, p[1][0]) }} />
      </Stage>
      <SceneTitle ar="استمع، سجّل، قارن" en="Listen. Record. Compare." at={p[1][0] - 4} out={s.dur - 14} />
    </AbsoluteFill>
  );
};

/* 8. GRADING */
export const Grading: React.FC = () => {
  const f = useCurrentFrame(), s = scene('grading'), p = s.p; useFonts();
  const g = B.grading as { row: Box; panel: Box; marks: Box; remark: Box }, m = p[1][0] + 18, pop = ramp(f, m, m + 14, ease);
  return (
    <AbsoluteFill><Backdrop />
      <Stage opacity={ramp(f, 0, 12)} keys={[{ f: 0, x: 900, y: 540, z: 0.88, rx: 4, ry: 12 }, { f: p[1][0] - 6, x: 920, y: 560, z: 1.0, rx: 3, ry: 5 }, { f: p[1][0] + 18, ...mid(g.panel, 1.38, -190, 60), rx: 1, ry: -4 }, { f: s.dur, ...mid(g.panel, 1.45, -190, 60), rx: 1, ry: -2 }]}>
        <Shot n="submissions" /><Spot b={g.row} a={p[0][0] + 6} out={p[1][0] - 4} pad={2} dim={0.42} /><Spot b={g.panel} a={p[1][0] + 8} out={s.dur + 9} pad={8} color={C.gold} dim={0.55} />
      </Stage>
      <AbsoluteFill style={{ opacity: pop * (1 - ramp(f, s.dur - 14, s.dur - 2)), background: 'radial-gradient(ellipse 34% 40% at 12% 62%, rgba(3,8,6,.94) 0%, rgba(3,8,6,.85) 50%, rgba(3,8,6,0) 100%)' }} />
      <SceneTitle ar="درجات وملاحظات" en="Marks and guidance" at={p[1][0] + 2} out={s.dur - 14} />
      <div style={{ position: 'absolute', left: 104, bottom: 330, transformOrigin: '0 100%', transform: `scale(${1.5 - 0.5 * pop})`, opacity: pop * (1 - ramp(f, s.dur - 14, s.dur - 2)), fontFamily: serif, fontWeight: 700, color: C.goldHi, fontSize: 230, lineHeight: 0.9, textShadow: '0 0 70px rgba(242,179,61,.45)' }}>9<span style={{ fontSize: 120, color: C.ivory, fontWeight: 400 }}> / 10</span></div>
    </AbsoluteFill>
  );
};

/* 9. LANGUAGES: the same screen turns, right to left */
export const Languages: React.FC = () => {
  const f = useCurrentFrame(), s = scene('languages'), p = s.p; useFonts();
  const w1 = ramp(f, p[2][0] - 6, p[2][0] + 20), w2 = ramp(f, p[3][0] - 6, p[3][0] + 20);
  const line = (k: number) => k > 0 && k < 1 ? <div style={{ position: 'absolute', top: 0, bottom: 0, left: W * (1 - k) - 2, width: 4, background: C.goldHi, boxShadow: `0 0 50px 10px ${C.gold}` }} /> : null;
  const words: [string, number, string, string][] = [['English', p[1][0], serif, 'ltr'], ['العربية', p[2][0], serif, 'rtl'], ['اردو', p[3][0], serif, 'rtl']];
  return (
    <AbsoluteFill><Backdrop hue="#3a2f12" />
      <Stage opacity={ramp(f, 0, 12)} keys={[{ f: 0, x: 960, y: 640, z: 0.82, rx: 10, ry: 0 }, { f: p[1][0], x: 960, y: 560, z: 0.92, rx: 6, ry: -7 }, { f: p[2][0] + 16, x: 960, y: 600, z: 0.95, rx: 5, ry: 7 }, { f: s.dur, x: 960, y: 620, z: 0.98, rx: 4, ry: 2 }]}>
        <Shot n="dash_en" />
        <div style={{ position: 'absolute', inset: 0, clipPath: `inset(0 0 0 ${(1 - w1) * 100}%)` }}><Shot n="dash_ar" /></div>
        <div style={{ position: 'absolute', inset: 0, clipPath: `inset(0 0 0 ${(1 - w2) * 100}%)` }}><Shot n="dash_ur" /></div>
        {line(w1)}{line(w2)}
      </Stage>
      <AbsoluteFill style={{ opacity: ramp(f, p[1][0] - 8, p[1][0] + 8), background: 'linear-gradient(0deg, rgba(3,8,6,.96) 0%, rgba(3,8,6,.78) 24%, rgba(3,8,6,0) 52%)' }} />
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 70, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 130 }}>
        {words.map(([t, at, font, dir], i) => { const nx = words[i + 1]?.[1] ?? 1e9; const now = 1 - ramp(f, nx, nx + 10); return <Rise key={t} text={t} at={at - 2} out={s.dur - 14} size={i ? 160 : 140} font={font} dir={dir as any} weight={700} color={now > 0.5 ? C.goldHi : C.ivory} style={{ lineHeight: 1.45 }} />; })}
      </div>
    </AbsoluteFill>
  );
};

/* 10. TRUST: own server, told in advance */
export const Trust: React.FC = () => {
  const f = useCurrentFrame(), s = scene('trust'), p = s.p; useFonts();
  const t = p[1][0] - 8, k = ramp(f, t, t + 22), c = B.login.consent as Box, card = B.login.card as Box;
  const node = (x: number, y: number, i: number) => { const a = ramp(f, 4 + i * 1.2, 20 + i * 1.2); const pulse = ((f * 0.022 + i * 0.13) % 1);
    return <g key={i} opacity={a}><line x1={x} y1={y} x2={960} y2={470} stroke={C.em} strokeOpacity=".34" strokeWidth="2" /><circle cx={x + (960 - x) * pulse} cy={y + (470 - y) * pulse} r="5" fill={C.goldHi} /><rect x={x - 38} y={y - 25} width="76" height="48" rx="6" fill="#0d1f19" stroke={C.mint} strokeWidth="2" /><path d={`M${x - 16} ${y + 34}h32`} stroke={C.mint} strokeWidth="3" /></g>; };
  const pts = Array.from({ length: 14 }, (_, i) => { const a = Math.PI * (0.06 + 0.88 * (i / 13)); const r = i % 2 ? 560 : 690; return [960 + Math.cos(a) * r * 0.98, 470 + Math.sin(a) * r * 0.44 - 60] as const; });
  return (
    <AbsoluteFill><Backdrop />
      <AbsoluteFill style={{ opacity: 1 - k, transform: `scale(${1 + f * 0.0007 + k * 0.35})`, filter: k > 0.02 ? `blur(${k * 14}px)` : undefined }}>
        <svg width={W} height={H} style={{ position: 'absolute' }}>
          {/* the campus: an arch that holds everything inside */}
          <path d="M210 1080V560C210 250 640 190 960 60C1280 190 1710 250 1710 560V1080" fill="rgba(16,185,129,.045)" stroke={C.gold} strokeWidth="3" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - ramp(f, 0, 34)} />
          {pts.map(([x, y], i) => node(x, y, i))}
          <g opacity={ramp(f, 0, 14)}>{[0, 1, 2].map((q) => <g key={q}><rect x="850" y={376 + q * 64} width="220" height="54" rx="9" fill="#0f2a21" stroke={C.mint} strokeWidth="2.5" /><circle cx="878" cy={403 + q * 64} r="6" fill={(Math.floor(f / 6) + q) % 3 ? C.em : C.goldHi} /><path d={`M904 ${403 + q * 64}h136`} stroke={C.mint} strokeOpacity=".4" strokeWidth="4" /></g>)}</g>
        </svg>
        <Rise text="Recordings stay on your server" at={p[0][0] + 6} out={t} size={104} align="center" style={{ position: 'absolute', left: 0, right: 0, top: 850 }} />
        <Rise text="تسجيلاتكم على خادمكم" at={p[0][0] + 2} out={t} size={60} dir="rtl" align="center" color={C.gold} style={{ position: 'absolute', left: 0, right: 0, top: 760, lineHeight: 1.4 }} />
      </AbsoluteFill>
      {k > 0 && <AbsoluteFill style={{ opacity: k }}>
        <Stage keys={[{ f: t, x: 960, y: 560, z: 0.8, rx: 4, ry: 12 }, { f: t + 30, ...mid(card, 1.05, -330, 40), rx: 2, ry: 5 }, { f: p[2][0] + 14, ...mid(c, 1.95, -170, 10), rx: 2, ry: 5 }, { f: s.dur, ...mid(c, 2.4, -120, 24), rx: 1, ry: -4 }]}><Shot n="login" /><Spot b={c} a={p[1][0] + 14} out={s.dur + 9} color={C.gold} pad={10} dim={0.26} /></Stage>
        <SceneTitle ar="الطالب يعلم مسبقاً" en="Students are told first" at={p[1][0]} out={s.dur - 12} />
      </AbsoluteFill>}
    </AbsoluteFill>
  );
};
export { sans };
