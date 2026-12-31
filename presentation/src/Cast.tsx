import React from 'react';
import { AbsoluteFill } from 'remotion';
import { C, sans, serif, useFonts } from './lib/core';
/** The slide on the professor's wall: the six throat letters and where each one is formed. */
export const Cast: React.FC = () => {
  const ok = useFonts(); if (!ok) return null;
  const rows: [string, string, string, boolean][] = [['أدنى الحلق', 'غ  خ', 'Top of the throat', false], ['وسط الحلق', 'ع  ح', 'Middle of the throat', true], ['أقصى الحلق', 'ء  ه', 'Deepest part of the throat', false]];
  return (
    <AbsoluteFill style={{ background: 'linear-gradient(135deg,#0c5a43,#07251c 70%)', color: C.ivory }}>
      <div dir="rtl" style={{ position: 'absolute', top: 34, right: 60, fontFamily: serif, fontWeight: 700, fontSize: 84, color: C.goldHi }}>مخارج الحروف</div>
      <div style={{ position: 'absolute', left: 40, top: 20, width: 480, height: 600, fontFamily: serif, fontWeight: 700, fontSize: 440, lineHeight: '480px', color: C.goldHi, textAlign: 'center' }}>ع</div>
      <div style={{ position: 'absolute', right: 60, top: 210, width: 660 }}>
        {rows.map(([ar, l, en, on]) => <div key={ar} dir="rtl" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 138, marginBottom: 14, padding: '0 34px', borderRadius: 18, background: on ? C.em : 'rgba(255,255,255,.09)' }}>
          <div><div style={{ fontFamily: serif, fontSize: 52, lineHeight: 1.3 }}>{ar}</div><div dir="ltr" style={{ fontFamily: sans, fontSize: 23, opacity: 0.85, textAlign: 'right' }}>{en}</div></div>
          <div style={{ fontFamily: serif, fontWeight: 700, fontSize: 88, whiteSpace: 'pre', lineHeight: 1 }}>{l}</div></div>)}
      </div>
    </AbsoluteFill>
  );
};
