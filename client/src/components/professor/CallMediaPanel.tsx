import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, Library, Play, Radio } from 'lucide-react';
import type { Language, MediaShare } from '../../types';
import { t, tf } from '../../i18n';
import { listMediaShares } from '../../services/api';
import { formatDuration } from '../../services/recorder';
import { fetchLedStates, LedState, reaches } from '../../services/teacherLed';
import { TeacherLedPlayer } from './TeacherLedPlayer';

interface CallMediaPanelProps {
  /** Cabin the professor is talking to. */
  cabin: number;
  language: Language;
  onPlayingChange: (playing: boolean) => void;
  /** The professor plays a self-paced file for the student. */
  onBorrow: (mediaId: string) => void;
}

interface Picked { id: string; share: MediaShare; state?: LedState; autoPlay: boolean }

/** A file the class is already hearing is controlled for the class; anything else
 *  that is played from the call reaches only the student in the call. */
function leadFrom(share: MediaShare, state: LedState | undefined, cabin: number): MediaShare {
  const forClass = share.mode === 'synced' && state && (state.targets === 'ALL' || (state.targets?.length ?? 0) > 1);
  return forClass ? share : { ...share, targetType: 'CABINS', cabins: [cabin] };
}

/** In a call: every audio / video file this student was given. The professor hears the
 *  playing one in step with the student, and can stop it and play another. */
export const CallMediaPanel: React.FC<CallMediaPanelProps> = ({ cabin, language, onPlayingChange, onBorrow }) => {
  const [shares, setShares] = useState<MediaShare[]>([]);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null);
  const latestPick = useRef(0);

  const load = useCallback(async () => {
    const all = await listMediaShares();
    const seen = new Set<string>();
    return all.filter((s) => {
      const mine = s.media.kind !== 'DOCUMENT' && (s.targetType === 'ALL' || (s.cabins || []).map(Number).includes(cabin));
      if (!mine || seen.has(s.mediaId)) return false; // sent twice: one line
      seen.add(s.mediaId);
      return true;
    });
  }, [cabin]);

  const statesHere = useCallback(async () => {
    const states = await fetchLedStates();
    return (s: MediaShare): LedState | undefined => {
      const st = states[s.mediaId];
      const over = st && s.media.durationSec && st.time > s.media.durationSec + 2; // finished long ago
      return st && !over && reaches(st.targets, cabin) ? st : undefined;
    };
  }, [cabin]);

  // On entering the call: join the file that is already playing in this cabin.
  useEffect(() => {
    let alive = true;
    (async () => {
      const mine = await load().catch(() => [] as MediaShare[]);
      if (!alive || mine.length === 0) return;
      setShares(mine);
      const stateOf = await statesHere();
      if (!alive || latestPick.current > 0) return;
      const led = mine.filter(stateOf).sort((a, b) => (stateOf(b)?.since ?? 0) - (stateOf(a)?.since ?? 0));
      const active = led.find((s) => stateOf(s)?.action === 'play') || led[0];
      if (!active) return;
      const state = stateOf(active);
      setPicked({ id: active.id, share: leadFrom(active, state, cabin), state, autoPlay: false });
      setOpen(true);
    })();
    return () => { alive = false; };
  }, [cabin, load, statesHere]);

  const pick = async (s: MediaShare) => {
    const mine = ++latestPick.current;
    const state = (await statesHere())(s);
    if (mine !== latestPick.current) return;
    if (s.mode === 'student') onBorrow(s.mediaId);
    setPicked({ id: s.id, share: leadFrom(s, state, cabin), state, autoPlay: true });
  };

  if (shares.length === 0) return null;

  const toggle = () => {
    if (!open) load().then((list) => { if (list.length) setShares(list); }).catch(() => {});
    setOpen(!open);
  };
  const cabinName = (n: number) => tf(language, 'core.cabinN', { n: String(n).padStart(2, '0') });

  return (
    <div className="relative">
      <button type="button" onClick={toggle} aria-expanded={open} className="btn-outline">
        <Library className="w-4 h-4" aria-hidden /><span>{t(language, 'labMaterials')} ({shares.length})</span>
      </button>
      {/* Hidden, not removed, when closed: the professor keeps hearing the file. */}
      <div role="group" aria-label={t(language, 'labMaterials')}
        className={`absolute end-0 bottom-full mb-2 z-40 w-[360px] max-w-[calc(100vw-2rem)] glass-panel-elevated p-3 space-y-2.5 text-start ${open ? '' : 'hidden'}`}>
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0 text-sm font-semibold text-slate-100 truncate" dir="auto">{picked ? picked.share.media.title : t(language, 'labMaterials')}</div>
          <button type="button" onClick={() => setOpen(false)} className="btn-icon btn-sm" title={t(language, 'close')} aria-label={t(language, 'close')}>
            <ChevronDown className="w-3.5 h-3.5" aria-hidden />
          </button>
        </div>
        {picked && (
          <>
            <TeacherLedPlayer key={picked.id} language={language} share={picked.share} initial={picked.state} autoPlay={picked.autoPlay} onPlayingChange={onPlayingChange} videoClass="max-h-40" />
            <p className="text-[11px] text-slate-400">
              {t(language, 'media.callHint')}{' '}
              <span className="text-emerald-300">{picked.share.targetType === 'ALL' ? t(language, 'allCabins') : (picked.share.cabins || []).map(cabinName).join(', ')}</span>
            </p>
          </>
        )}
        {(shares.length > 1 || !picked) && (
          <ul className="max-h-44 overflow-y-auto space-y-1 border-t border-white/10 pt-2" aria-label={t(language, 'media.sentFiles')}>
            {shares.map((s) => {
              const current = s.id === picked?.id;
              return (
                <li key={s.id}>
                  <button type="button" onClick={() => void pick(s)} disabled={current} aria-current={current}
                    title={current ? undefined : t(language, 'media.playForStudent')}
                    className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-start transition-colors ${current ? 'bg-emerald-500/15 text-emerald-200' : 'text-slate-200 hover:bg-white/10'}`}>
                    {current ? <Radio className="w-3.5 h-3.5 shrink-0" aria-hidden /> : <Play className="w-3.5 h-3.5 shrink-0" aria-hidden />}
                    <span className="flex-1 min-w-0 truncate text-sm" dir="auto">{s.media.title}</span>
                    {s.media.durationSec ? <span className="text-[11px] font-mono text-slate-400">{formatDuration(s.media.durationSec)}</span> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};
