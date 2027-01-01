import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Layers, X } from 'lucide-react';
import { Language } from '../../types';
import { t, tf } from '../../i18n';
import type { PracticeTrack } from '../../services/practiceApi';
import { closeCabinTracks, fetchLiveTrack, playAtStudent, removeAtStudent, TrackCommand, useCabinTracks, useOpenCabin } from '../../services/liveTracks';
import { MultitrackView } from '../common/MultitrackView';

interface LiveTracksProps {
  language: Language;
  /** Cabin the professor is talking to: there the student hears it too, unless switched off. */
  callCabin?: number | null;
  nameOf: (cabin: number) => string;
}

/** The tracks on a student's screen, for the professor: nothing has to be saved first. */
export const LiveTracksModal: React.FC<LiveTracksProps> = (props) => {
  const cabin = useOpenCabin();
  return cabin === null ? null : <Opened key={cabin} cabin={cabin} {...props} />;
};

const Opened: React.FC<LiveTracksProps & { cabin: number }> = ({ cabin, language, callCabin, nameOf }) => {
  const live = useCabinTracks(cabin);
  const [both, setBoth] = useState(callCabin === cabin);
  const [urls] = useState<string[]>(() => []);
  const abort = useRef<AbortController | null>(null);
  const playing = useRef(false); // at the student, because of this window

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeCabinTracks(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const silence = () => {
    if (playing.current) playAtStudent(cabin, { action: 'pause', at: 0, only: null, loop: false });
    playing.current = false;
  };
  const silenceRef = useRef(silence);
  silenceRef.current = silence;
  useEffect(() => () => {
    silenceRef.current();
    abort.current?.abort();
    abort.current = null;
    urls.forEach((u) => URL.revokeObjectURL(u));
    urls.length = 0;
  }, [urls]);

  const tracks = useMemo<PracticeTrack[]>(() => live.map((x, order) => ({
    ...x, sessionId: '', mimeType: '', sizeBytes: 0, order, createdAt: '', locked: true,
  })), [live]);

  const load = async (id: string) => {
    const { signal } = (abort.current ??= new AbortController());
    const url = URL.createObjectURL(await fetchLiveTrack(cabin, id, signal));
    urls.push(url);
    return url;
  };
  const transport = (c: TrackCommand) => {
    if (!both) return;
    playAtStudent(cabin, c);
    playing.current = c.action === 'play';
  };

  return (
    <div className="modal-backdrop z-[1060]">
      <div role="dialog" aria-modal="true" aria-label={t(language, 'media.liveTracks')} className="glass-panel-elevated w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-5 py-3 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Layers className="w-5 h-5 text-slate-400 shrink-0" aria-hidden />
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-white truncate">{t(language, 'media.liveTracks')}</h2>
              <p className="text-xs text-slate-400 truncate">{tf(language, 'core.cabinN', { n: String(cabin).padStart(2, '0') })} · {nameOf(cabin)}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <label title={t(language, 'media.liveBothTip')} className="flex items-center gap-1.5 text-sm text-slate-200 cursor-pointer">
              <input type="checkbox" checked={both} onChange={(e) => { if (!e.target.checked) silence(); setBoth(e.target.checked); }} className="w-4 h-4 accent-emerald-500" />
              {t(language, 'media.liveBoth')}
            </label>
            <button onClick={closeCabinTracks} className="btn-icon" title={t(language, 'close')} aria-label={t(language, 'close')}><X className="w-4 h-4" /></button>
          </div>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-3">
          <p className="text-xs text-slate-400">{t(language, 'media.liveHint')}</p>
          {tracks.length === 0
            ? <p className="py-12 text-center text-sm text-slate-400" role="status">{t(language, 'media.liveNone')}</p>
            : <MultitrackView language={language} tracks={tracks} readOnly onTransport={transport}
                onDelete={(id) => { removeAtStudent(cabin, id); }} deleteText={t(language, 'media.confirmDeleteLiveTrack')}
                resolveReferenceUrl={() => Promise.reject(new Error('no shared file here'))} resolveTrackUrl={load} />}
        </div>
      </div>
    </div>
  );
};
