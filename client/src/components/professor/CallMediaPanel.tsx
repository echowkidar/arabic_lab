import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, Library } from 'lucide-react';
import type { Language, MediaShare } from '../../types';
import { t, tf } from '../../i18n';
import { listMediaShares } from '../../services/api';
import { fetchLedStates, LedState } from '../../services/teacherLed';
import { TeacherLedPlayer } from './TeacherLedPlayer';

interface CallMediaPanelProps {
  /** Cabin the professor is talking to. */
  cabin: number;
  language: Language;
  onPlayingChange: (playing: boolean) => void;
}

/** In a call: hear and control the teacher-led file of this cabin, in step with the
 *  student, so the professor can give instructions about what is playing. */
export const CallMediaPanel: React.FC<CallMediaPanelProps> = ({ cabin, language, onPlayingChange }) => {
  const [shares, setShares] = useState<MediaShare[]>([]);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<{ id: string; state?: LedState } | null>(null);
  const latestPick = useRef(0);

  // On entering the call: join the file that is already playing in this cabin.
  useEffect(() => {
    let alive = true;
    (async () => {
      const all = await listMediaShares().catch(() => [] as MediaShare[]);
      const mine = all.filter((s) => s.mode === 'synced' && s.media.kind !== 'DOCUMENT'
        && (s.targetType === 'ALL' || (s.cabins || []).map(Number).includes(cabin)));
      if (!alive || mine.length === 0) return;
      const states = await fetchLedStates();
      if (!alive) return;
      setShares(mine);
      const active = mine.find((s) => states[s.mediaId]?.action === 'play') || mine.find((s) => states[s.mediaId]);
      if (!active || latestPick.current > 0) return;
      setPicked({ id: active.id, state: states[active.mediaId] });
      setOpen(true);
    })();
    return () => { alive = false; };
  }, [cabin]);

  const pick = useCallback(async (s: MediaShare) => {
    const mine = ++latestPick.current;
    const states = await fetchLedStates();
    if (mine === latestPick.current) setPicked({ id: s.id, state: states[s.mediaId] });
  }, []);

  if (shares.length === 0) return null;
  const share = shares.find((s) => s.id === picked?.id);

  const toggle = () => {
    if (!open && !share) void pick(shares[0]);
    setOpen(!open);
  };

  return (
    <div className="relative">
      <button type="button" onClick={toggle} aria-expanded={open} className="btn-outline">
        <Library className="w-4 h-4" aria-hidden /><span>{t(language, 'labMaterials')}</span>
      </button>
      {/* Hidden, not removed, when closed: the professor keeps hearing the file. */}
      <div role="group" aria-label={t(language, 'labMaterials')}
        className={`absolute end-0 bottom-full mb-2 z-40 w-[340px] max-w-[calc(100vw-2rem)] glass-panel-elevated p-3 space-y-2.5 text-start ${open ? '' : 'hidden'}`}>
        <div className="flex items-center gap-2">
          {shares.length > 1 ? (
            <select className="input flex-1 min-w-0" aria-label={t(language, 'labMaterials')} value={picked?.id || ''}
              onChange={(e) => { const s = shares.find((x) => x.id === e.target.value); if (s) void pick(s); }}>
              {shares.map((s) => <option key={s.id} value={s.id}>{s.media.title}</option>)}
            </select>
          ) : <div className="flex-1 min-w-0 text-sm font-semibold text-slate-100 truncate" dir="auto">{shares[0].media.title}</div>}
          <button type="button" onClick={() => setOpen(false)} className="btn-icon btn-sm" title={t(language, 'close')} aria-label={t(language, 'close')}>
            <ChevronDown className="w-3.5 h-3.5" aria-hidden />
          </button>
        </div>
        {share && <TeacherLedPlayer key={share.id} language={language} share={share} initial={picked?.state} onPlayingChange={onPlayingChange} videoClass="max-h-44" />}
        <p className="text-[11px] text-slate-400">
          {t(language, 'media.callHint')}{' '}
          {share && <span className="text-emerald-300">{share.targetType === 'ALL' ? t(language, 'allCabins') : (share.cabins || []).map((n) => tf(language, 'core.cabinN', { n: String(n).padStart(2, '0') })).join(', ')}</span>}
        </p>
      </div>
    </div>
  );
};
