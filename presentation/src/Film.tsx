import React from 'react';
import { AbsoluteFill, Audio, Sequence, interpolate, staticFile, useCurrentFrame } from 'remotion';
import { C, Grade, TL, clamp, ramp } from './lib/core';
import { Broadcast, Dashboard, Finale, Hook, Problem, Reveal } from './scenes/Lab3D';
import { Connect, Grading, Languages, Studio, Trust } from './scenes/Screens';

const map: Record<string, React.FC> = { hook: Hook, problem: Problem, reveal: Reveal, dashboard: Dashboard, connect: Connect, broadcast: Broadcast, studio: Studio, grading: Grading, languages: Languages, trust: Trust, finale: Finale };
/** quick light-dip between the app scenes; 3D scenes match-cut by themselves */
const soft = new Set(['connect', 'broadcast', 'studio', 'grading', 'languages', 'trust', 'finale']);
const Cut: React.FC<{ dur: number; id: string; next?: string; children: React.ReactNode }> = ({ dur, id, next, children }) => {
  const f = useCurrentFrame();
  const i = soft.has(id) ? 1 - ramp(f, 0, 9) : 0, o = next && soft.has(next) ? ramp(f, dur - 8, dur - 1) : 0;
  return <AbsoluteFill><AbsoluteFill style={{ transform: `scale(${1 + 0.07 * o + 0.05 * i})` }}>{children}</AbsoluteFill><AbsoluteFill style={{ background: '#020504', opacity: Math.max(i, o) }} /></AbsoluteFill>;
};
export const Film: React.FC<{ audio?: boolean }> = ({ audio = true }) => {
  return (
    <AbsoluteFill style={{ background: C.ink }}>
      {TL.scenes.map((s, i) => { const X = map[s.id]; return (
        <Sequence key={s.id} from={s.from} durationInFrames={s.dur} name={s.id}><Cut dur={s.dur} id={s.id} next={TL.scenes[i + 1]?.id}><X /></Cut></Sequence>); })}
      <Grade />
      {audio && <Audio src={staticFile('audio/mix.wav')} />}
    </AbsoluteFill>
  );
};
export { interpolate, clamp };
