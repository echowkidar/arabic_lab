import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, FileText, Library, Play, Radio } from 'lucide-react';
import type { Language, MediaShare } from '../../types';
import { t, tf } from '../../i18n';
import { listMediaShares } from '../../services/api';
import { formatDuration } from '../../services/recorder';
import { fetchLedStates, LedAction, LedState, PeerControl, reaches } from '../../services/teacherLed';
import { socket } from '../../services/socket';
import { canOpenTogether, openTeacherDoc, useTeacherDoc } from '../../services/docSync';
import { TeacherLedPlayer } from './TeacherLedPlayer';

interface CallMediaPanelProps {
  /** Cabin the professor is talking to. */
  cabin: number;
  language: Language;
  /** Open or closed, kept while the call window changes size. null = not touched yet. */
  openRef: React.MutableRefObject<boolean | null>;
  onPlayingChange: (playing: boolean) => void;
  /** This file is now played from the call, for the cabins in the given share.
   *  `running`: it was already on in the cabin. */
  onLead: (share: MediaShare, running: boolean) => void;
  /** In the small call window: the list opens inside it, so it is on screen wherever the window is dragged. */
  inline?: boolean;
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
export const CallMediaPanel: React.FC<CallMediaPanelProps> = ({ cabin, language, openRef, onPlayingChange, onLead, inline = false }) => {
  const [shares, setShares] = useState<MediaShare[]>([]);
  const [docs, setDocs] = useState<MediaShare[]>([]);
  const [peer, setPeer] = useState<PeerControl | null>(null);
  const teacherDoc = useTeacherDoc();
  const [open, setOpenState] = useState(openRef.current ?? false);
  const setOpen = (next: boolean) => { openRef.current = next; setOpenState(next); };
  const [picked, setPicked] = useState<Picked | null>(null);
  const pickedRef = useRef<Picked | null>(null);
  pickedRef.current = picked;
  const latestPick = useRef(0);

  const load = useCallback(async () => {
    const all = await listMediaShares();
    const seen = new Set<string>();
    const mineOnly = all.filter((s) => {
      const mine = (s.targetType === 'ALL' || (s.cabins || []).map(Number).includes(cabin));
      if (!mine || seen.has(s.mediaId)) return false; // sent twice: one line
      seen.add(s.mediaId);
      return true;
    });
    setDocs(mineOnly.filter((s) => s.media.kind === 'DOCUMENT'));
    return mineOnly.filter((s) => s.media.kind !== 'DOCUMENT');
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
      show(active, state, false);
      if (openRef.current === null) setOpen(true);
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cabin, load, statesHere]);

  const show = (s: MediaShare, state: LedState | undefined, autoPlay: boolean) => {
    const share = leadFrom(s, state, cabin);
    onLead(share, Boolean(state));
    setPeer(null);
    setPicked({ id: s.id, share, state, autoPlay });
  };

  // The student used the self-paced file themselves: stay in step with them.
  useEffect(() => {
    const onPeer = async (d: { cabin: number; mediaId: string; action: LedAction; time: number }) => {
      if (d.cabin !== cabin) return;
      const control: PeerControl = { ...d, at: performance.now() };
      if (pickedRef.current?.share.mediaId === d.mediaId) { setPeer(control); return; }
      if (d.action !== 'play') return;
      const mine = ++latestPick.current;
      const list = await load().catch(() => [] as MediaShare[]);
      const s = list.find((x) => x.mediaId === d.mediaId);
      if (!s || mine !== latestPick.current) return;
      setShares(list);
      show(s, { mediaId: d.mediaId, action: 'play', time: d.time, at: control.at, targets: [cabin] }, false);
      setOpen(true);
    };
    socket.on('media:peer-control', onPeer);
    return () => { socket.off('media:peer-control', onPeer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cabin, load]);

  const pick = async (s: MediaShare) => {
    const mine = ++latestPick.current;
    const state = (await statesHere())(s);
    if (mine !== latestPick.current) return;
    show(s, state, true);
  };

  if (shares.length === 0 && docs.length === 0) return null;

  const toggle = () => {
    if (!open) load().then(setShares).catch(() => {});
    setOpen(!open);
  };
  const cabinName = (n: number) => tf(language, 'core.cabinN', { n: String(n).padStart(2, '0') });

  return (
    <div className={inline ? 'w-full flex flex-col items-end' : 'relative'}>
      <button type="button" onClick={toggle} aria-expanded={open} className="btn-outline">
        <Library className="w-4 h-4" aria-hidden /><span>{t(language, 'labMaterials')} ({shares.length + docs.length})</span>
      </button>
      {/* Hidden, not removed, when closed: the professor keeps hearing the file. */}
      <div role="group" aria-label={t(language, 'labMaterials')}
        className={`${inline ? 'w-full mt-2 pt-2.5 border-t border-white/10 max-h-[calc(100vh-24rem)]' : 'absolute end-0 bottom-full mb-2 z-40 w-[360px] max-w-[calc(100vw-2rem)] glass-panel-elevated p-3 max-h-[calc(100vh-14rem)]'} space-y-2.5 text-start overflow-y-auto ${open ? '' : 'hidden'}`}>
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0 text-sm font-semibold text-slate-100 truncate" dir="auto">{picked ? picked.share.media.title : t(language, 'labMaterials')}</div>
          <button type="button" onClick={() => setOpen(false)} className="btn-icon btn-sm" title={t(language, 'close')} aria-label={t(language, 'close')}>
            <ChevronDown className="w-3.5 h-3.5" aria-hidden />
          </button>
        </div>
        {picked && (
          <>
            <TeacherLedPlayer key={picked.id} language={language} share={picked.share} initial={picked.state} autoPlay={picked.autoPlay} peer={peer} onPlayingChange={onPlayingChange} videoClass="max-h-40" />
            <p className="text-[11px] text-slate-400">
              {t(language, picked.share.mode === 'student' ? 'media.callHintBoth' : 'media.callHint')}{' '}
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
        {docs.length > 0 && (
          <div className="border-t border-white/10 pt-2 space-y-1">
            <div className="text-[11px] text-slate-400">{t(language, 'doc.sentDocs')}</div>
            <ul className="max-h-36 overflow-y-auto space-y-1">
              {docs.map((s) => {
                const can = canOpenTogether(s.media);
                const current = teacherDoc?.media.id === s.mediaId;
                return (
                  <li key={s.id}>
                    <button type="button" disabled={!can || current} aria-current={current} title={t(language, can ? 'doc.openForStudent' : 'doc.unsupported')}
                      onClick={() => { setOpen(false); openTeacherDoc(s.media, [cabin]); }}
                      className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-start transition-colors ${current ? 'bg-emerald-500/15 text-emerald-200' : can ? 'text-slate-200 hover:bg-white/10' : 'text-slate-500'}`}>
                      <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden />
                      <span className="flex-1 min-w-0">
                        <span className="block truncate text-sm" dir="auto">{s.media.title}</span>
                        {!can && <span className="block text-[11px]">{t(language, 'doc.unsupported')}</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
};
