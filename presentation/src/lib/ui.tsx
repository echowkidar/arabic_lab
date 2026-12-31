import React from 'react';
import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame } from 'remotion';
import { C, H, W, clamp, easeIO, ramp, rnd, serif } from './core';

export type Key = { f: number; x: number; y: number; z: number; rx?: number; ry?: number };
/** Virtual camera over a 1920x1080 app screen. x,y = point of the screen in the middle of frame, z = zoom. */
export const camAt = (f: number, keys: Key[]) => {
  const v = (k: 'x' | 'y' | 'z' | 'rx' | 'ry') => {
    if (keys.length === 1) return keys[0][k] ?? 0;
    return interpolate(f, keys.map((q) => q.f), keys.map((q) => q[k] ?? 0), { ...clamp, easing: easeIO });
  };
  return { x: v('x'), y: v('y'), z: v('z'), rx: v('rx') + Math.sin(f / 47) * 0.5, ry: v('ry') + Math.sin(f / 61 + 1) * 0.8 };
};

export const Backdrop: React.FC<{ hue?: string }> = ({ hue = '#0d3b2c' }) => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: `radial-gradient(ellipse 70% 60% at ${50 + Math.sin(f / 90) * 6}% 38%, ${hue} 0%, ${C.deep} 48%, ${C.ink} 100%)` }}>
      <svg width={W} height={H} viewBox="0 0 1920 1080" style={{ position: 'absolute', transform: `scale(${1.05 + f * 0.0003})` }}>
        {[0, 1, 2, 3].map((k) => (
          <path key={k} transform={`translate(960 1080) scale(${1 + k * 0.17})`} d="M-620 0V-520C-620 -800 -250 -850 0 -980C250 -850 620 -800 620 -520V0" fill="none" stroke={k % 2 ? C.gold : C.em} strokeOpacity={0.16 - k * 0.03} strokeWidth={1.6} />
        ))}
      </svg>
      {Array.from({ length: 44 }, (_, i) => {
        const s = 1.5 + rnd(i) * 4, y = (rnd(i + 50) * 1200 - f * (0.25 + rnd(i + 9) * 0.6)) % 1200;
        return <div key={i} style={{ position: 'absolute', left: rnd(i + 20) * W + Math.sin(f / 50 + i) * 14, top: y < -40 ? y + 1200 : y, width: s, height: s, borderRadius: 9, background: i % 4 ? C.mint : C.goldHi, opacity: 0.1 + 0.3 * rnd(i + 5) }} />;
      })}
    </AbsoluteFill>
  );
};

export const Stage: React.FC<{ keys: Key[]; children: React.ReactNode; opacity?: number; panel?: boolean; blur?: number }> = ({ keys, children, opacity = 1, panel = true, blur = 0 }) => {
  const c = camAt(useCurrentFrame(), keys);
  return (
    <AbsoluteFill style={{ perspective: 2400, opacity, filter: blur > 0.2 ? `blur(${blur}px)` : undefined }}>
      <div style={{ position: 'absolute', width: W, height: H, transformOrigin: '0 0', transformStyle: 'preserve-3d',
        transform: `translate(${W / 2}px,${H / 2}px) rotateX(${c.rx}deg) rotateY(${c.ry}deg) scale(${c.z}) translate(${-c.x}px,${-c.y}px)` }}>
        <div style={{ position: 'absolute', inset: 0, borderRadius: panel ? 14 : 0, overflow: 'hidden', background: '#0b0e11',
          boxShadow: panel ? '0 0 0 1.5px rgba(160,240,210,.28), 0 60px 160px rgba(0,0,0,.75), 0 0 180px rgba(16,185,129,.18)' : undefined }}>{children}</div>
      </div>
    </AbsoluteFill>
  );
};
export const Shot: React.FC<{ n: string; opacity?: number; style?: React.CSSProperties }> = ({ n, opacity = 1, style }) =>
  <Img src={staticFile(`ui/${n}.jpg`)} style={{ position: 'absolute', inset: 0, width: W, height: H, opacity, ...style }} />;

export type Box = [number, number, number, number];
/** Focus: the box stays lit, everything else sinks into the dark. Drawn in app-screen coordinates. */
export const Spot: React.FC<{ b: Box; a: number; out: number; color?: string; dim?: number; pad?: number; r?: number }> = ({ b, a, out, color = C.mint, dim = 0.5, pad = 8, r = 14 }) => {
  const f = useCurrentFrame(), p = ramp(f, a, a + 14) * (1 - ramp(f, out, out + 12)), g = (1 - ramp(f, a, a + 18)) * 40;
  if (p <= 0) return null;
  const q = pad + g;
  return <div style={{ position: 'absolute', left: b[0] - q, top: b[1] - q, width: b[2] + q * 2, height: b[3] + q * 2, borderRadius: r, opacity: p,
    boxShadow: `0 0 0 2.5px ${color}, 0 0 34px ${color}88, 0 0 0 3000px rgba(2,6,5,${dim})` }} />;
};

/** Big soft Arabic letters drifting in depth. */
export const Letters: React.FC<{ a: number; out: number; amount?: number }> = ({ a, out, amount = 1 }) => {
  const f = useCurrentFrame(), p = ramp(f, a, a + 50) * (1 - ramp(f, out, out + 36));
  const L = 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي'.split('');
  return (
    <AbsoluteFill style={{ opacity: p * amount }}>
      {L.map((ch, i) => {
        const z = 0.35 + rnd(i * 2.2) * 1.5, x = ((rnd(i + 2) * 1.3 - 0.15) * W + (f - a) * (0.5 - rnd(i + 70)) * 1.3 * z), y = (0.04 + rnd(i * 3.3 + 1) * 0.92) * H - (f - a) * 0.22 * z;
        const blur = Math.abs(z - 0.95) * 11;
        return <div key={i} style={{ position: 'absolute', left: x, top: y, transform: `translate(-50%,-50%) scale(${z * (1 + (f - a) * 0.0009)}) rotate(${(rnd(i + 8) - 0.5) * 16}deg)`, fontFamily: serif, fontSize: 150, color: i % 5 === 0 ? C.gold : C.mint, opacity: 0.1 + 0.24 * (1 - Math.min(1, blur / 11)), filter: `blur(${blur}px)` }}>{ch}</div>;
      })}
    </AbsoluteFill>
  );
};
