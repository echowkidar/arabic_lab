import React, { useEffect, useState } from 'react';
import { AbsoluteFill, Easing, continueRender, delayRender, interpolate, staticFile, useCurrentFrame } from 'remotion';
import timeline from '../data/timeline.json';

export const W = 1920, H = 1080;
export const C = {
  ink: '#050b09', deep: '#0a1512', em: '#10b981', mint: '#6ee7b7', gold: '#f2b33d', goldHi: '#ffe08a',
  ivory: '#f4efe3', mute: '#93a59c', amber: '#d98a3d', red: '#ef4444',
};
export const TL = timeline;
export type SceneId = string;
export const scene = (id: SceneId) => TL.scenes.find((s) => s.id === id)!;

export const ease = Easing.bezier(0.22, 0.8, 0.24, 1);
export const easeIO = Easing.bezier(0.65, 0, 0.25, 1);
export const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
/** eased 0..1 ramp between two frames */
export const ramp = (f: number, a: number, b: number, e: (t: number) => number = easeIO) =>
  interpolate(f, [a, b], [0, 1], { ...clamp, easing: e });
/** in at a..b, out at c..d */
export const window4 = (f: number, a: number, b: number, c: number, d: number) => ramp(f, a, b) * (1 - ramp(f, c, d));
/** deterministic pseudo-random */
export const rnd = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/* ---------- fonts ---------- */
const faces: [string, string, string, string?][] = [
  ['Amiri', 'amiri-arabic-400-normal.woff2', '400', 'U+0600-06FF,U+0750-077F,U+FB50-FDFF,U+FE70-FEFF'],
  ['Amiri', 'amiri-arabic-700-normal.woff2', '700', 'U+0600-06FF,U+0750-077F,U+FB50-FDFF,U+FE70-FEFF'],
  ['Amiri', 'amiri-latin-400-normal.woff2', '400', 'U+0000-024F,U+02B0-02FF,U+1E00-1EFF,U+2000-206F'],
  ['Amiri', 'amiri-latin-700-normal.woff2', '700', 'U+0000-024F,U+02B0-02FF,U+1E00-1EFF,U+2000-206F'],
  ['Plex', 'ibm-plex-sans-arabic-arabic-500-normal.woff2', '500'],
  ['Plex', 'ibm-plex-sans-arabic-arabic-700-normal.woff2', '700'],
  ['InterV', 'inter-latin-wght-normal.woff2', '100 900'],
];
let fontsReady: Promise<unknown> | null = null;
export const loadFonts = () => (fontsReady ??= Promise.all(faces.map(async ([fam, file, weight, range]) => {
  const ff = new FontFace(fam, `url(${staticFile('fonts/' + file)})`, { weight, ...(range ? { unicodeRange: range } : {}) });
  await ff.load(); document.fonts.add(ff);
})));
export const useFonts = () => {
  const [ok, set] = useState(false);
  const [h] = useState(() => delayRender('fonts'));
  useEffect(() => { loadFonts().then(() => { set(true); continueRender(h); }); }, [h]);
  return ok;
};
export const serif = 'Amiri, serif';
export const sans = 'InterV, Plex, sans-serif';

/* ---------- type ---------- */
/** Words rise out of a soft blur, one after another. `at` may be one frame or one per word. */
export const Rise: React.FC<{
  text: string; at: number | number[]; out?: number; size: number; color?: string; font?: string; weight?: number;
  step?: number; align?: 'left' | 'center' | 'right'; dir?: 'ltr' | 'rtl'; style?: React.CSSProperties; hi?: Record<string, string>; track?: string;
}> = ({ text, at, out = 1e9, size, color = C.ivory, font = serif, weight = 400, step = 4, align = 'left', dir = 'ltr', style, hi = {}, track }) => {
  const f = useCurrentFrame();
  const o = ramp(f, out, out + 12);
  const words = text.split(' ');
  return (
    <div dir={dir} style={{ fontFamily: font, fontSize: size, fontWeight: weight, color, textAlign: align, lineHeight: 1.12, letterSpacing: track,
      opacity: 1 - o, transform: `translateY(${-o * 26}px)`, filter: o > 0 ? `blur(${o * 10}px)` : undefined, ...style }}>
      {words.map((w, i) => {
        const s = Array.isArray(at) ? at[Math.min(i, at.length - 1)] : at + i * step;
        const p = interpolate(f, [s, s + 20], [0, 1], { ...clamp, easing: ease });
        return (
          <React.Fragment key={i}>
            <span style={{ display: 'inline-block', opacity: p, color: hi[w], transform: `translateY(${(1 - p) * size * 0.38}px)`, filter: p < 1 ? `blur(${(1 - p) * 12}px)` : undefined }}>{w}</span>
            {i < words.length - 1 ? ' ' : ''}
          </React.Fragment>
        );
      })}
    </div>
  );
};

/** Lower-left scene title used on every app scene: Arabic term above, English line below. */
export const SceneTitle: React.FC<{ ar: string; en: string; at: number; out: number; side?: 'left' | 'right' }> = ({ ar, en, at, out, side = 'left' }) => {
  const f = useCurrentFrame();
  const a = ramp(f, at - 6, at + 14) * (1 - ramp(f, out, out + 12));
  const left = side === 'left';
  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', inset: 0, opacity: a, background: `radial-gradient(ellipse 68% 58% at ${left ? 14 : 86}% 96%, rgba(3,8,6,.96) 0%, rgba(3,8,6,.86) 42%, rgba(3,8,6,0) 100%)` }} />
      <div style={{ position: 'absolute', bottom: 92, [left ? 'left' : 'right']: 104, width: 1100, textAlign: left ? 'left' : 'right' }}>
        <Rise text={ar} at={at} out={out} size={58} color={C.gold} dir="rtl" align={left ? 'left' : 'right'} step={3} style={{ marginBottom: 6, lineHeight: 1.5 }} />
        <Rise text={en} at={at + 5} out={out} size={92} align={left ? 'left' : 'right'} step={3} style={{ lineHeight: 1.02 }} />
      </div>
    </AbsoluteFill>
  );
};

/* ---------- finishing ---------- */
export const Grade: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse 78% 78% at 50% 48%, rgba(0,0,0,0) 55%, rgba(0,0,0,.55) 100%)' }} />
      <svg width={W} height={H} style={{ position: 'absolute', opacity: 0.075, mixBlendMode: 'overlay' }}>
        <filter id="gr"><feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" seed={f % 24} /><feColorMatrix type="saturate" values="0" /></filter>
        <rect width={W} height={H} filter="url(#gr)" />
      </svg>
    </AbsoluteFill>
  );
};

/** The app's own logo (same shapes as BrandMark.tsx in the client). */
export const AIN = 'M-0.24 7Q-2.39 7 -3.58 6Q-4.77 4.99 -4.77 3.16Q-4.77 1.99 -4.1 1.06Q-3.43 0.13 -1.95 -0.58V-0.65Q-2.86 -1.21 -3.29 -1.9Q-3.71 -2.58 -3.71 -3.46Q-3.71 -4.14 -3.47 -4.78Q-3.23 -5.42 -2.78 -5.91Q-2.33 -6.41 -1.69 -6.7Q-1.05 -7 -0.24 -7Q0.86 -7 1.62 -6.5Q2.39 -6 2.86 -5.18L1.28 -3.78Q0.96 -4.3 0.53 -4.54Q0.1 -4.78 -0.53 -4.78Q-1.33 -4.78 -1.78 -4.45Q-2.23 -4.11 -2.23 -3.44Q-2.23 -2.08 -0.03 -2.08Q0.38 -2.08 0.86 -2.13Q1.33 -2.17 1.91 -2.27L3.09 -2.48L3.43 -0.44L1.49 -0.12Q-0.92 0.28 -2.02 0.97Q-3.13 1.67 -3.13 2.79V2.97Q-3.13 3.9 -2.36 4.34Q-1.59 4.78 -0.24 4.78Q0.83 4.78 1.87 4.41Q2.91 4.03 3.66 3.34L4.77 5.08Q3.84 5.98 2.53 6.49Q1.21 7 -0.24 7Z';
export const Logo: React.FC<{ size: number; p?: number }> = ({ size, p = 1 }) => {
  const draw = Math.min(1, p * 1.4), late = Math.max(0, Math.min(1, (p - 0.35) / 0.65));
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" style={{ overflow: 'visible' }}>
      <defs>
        <linearGradient id="lbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#0fa977" /><stop offset="1" stopColor="#065f46" /></linearGradient>
        <linearGradient id="lgl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".22" /><stop offset=".55" stopColor="#fff" stopOpacity="0" /></linearGradient>
        <linearGradient id="lgo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffe08a" /><stop offset="1" stopColor="#f2b33d" /></linearGradient>
      </defs>
      <g opacity={late}>
        <rect width="48" height="48" rx="12" fill="url(#lbg)" /><rect width="48" height="48" rx="12" fill="url(#lgl)" />
        <rect x=".5" y=".5" width="47" height="47" rx="11.5" fill="none" stroke="#fff" strokeOpacity=".14" />
      </g>
      <path d="M12 28v-4.5a12 12 0 0 1 24 0V28" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" pathLength={1} strokeDasharray="1 1.2" strokeDashoffset={1 - draw} opacity={draw > 0.01 ? 1 : 0} />
      <g opacity={late}><rect x="9" y="25.5" width="7.2" height="11" rx="3.2" fill="#fff" /><rect x="31.8" y="25.5" width="7.2" height="11" rx="3.2" fill="#fff" /></g>
      <path transform="translate(24 27.3) scale(1.14)" fill="url(#lgo)" d={AIN} opacity={Math.min(1, p * 3)} />
    </svg>
  );
};
