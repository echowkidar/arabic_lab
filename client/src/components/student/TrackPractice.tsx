import React, { useEffect, useRef, useState } from 'react';
import { CircleCheck, Headphones, Loader2, Save, Trash2 } from 'lucide-react';
import { Language } from '../../types';
import { t } from '../../i18n';
import { createMyPracticeSession, deleteMyPracticeTrack, PracticeTrack, updateMyPracticeTrack, uploadPracticeTrack } from '../../services/practiceApi';
import { useShareTracks } from '../../services/liveTracks';
import { getLearnerSession, touchLearner, useLearnerSession } from '../../services/learnerSession';
import { Activity, MultitrackView } from '../common/MultitrackView';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { LearnerGate } from './LearnerGate';
import { openPracticeStudio } from './PracticeStudio';

/** A track that exists only on this screen until it is saved. */
export interface LocalTrack extends PracticeTrack {
  blob: Blob;
  url: string;
  inDownloads: boolean;
}

let made = 0;
export function makeLocalTrack(blob: Blob, meta: Pick<PracticeTrack, 'name' | 'offsetSec' | 'durationSec'> & { fromProfessor?: boolean }): LocalTrack {
  return {
    id: `mine-${Date.now().toString(36)}-${++made}`, sessionId: '', mimeType: blob.type, volume: 1, muted: false, sizeBytes: blob.size, order: made,
    createdAt: new Date().toISOString(), locked: false, blob, url: URL.createObjectURL(blob), inDownloads: false, ...meta,
  };
}

interface TrackPracticeProps {
  language: Language;
  tracks: LocalTrack[];
  setTracks: React.Dispatch<React.SetStateAction<LocalTrack[]>>;
  /** Everything is saved, or thrown away. */
  onDone: () => void;
  onActivity: (activity: Activity) => void;
  onSaving: (saving: boolean) => void;
}

/**
 * What the professor recorded in a call stays on screen as a track, and the student records
 * their own voice on tracks under it. Nothing has to be saved first; saving puts all tracks
 * together into one session of the Practice Studio.
 */
export const TrackPractice: React.FC<TrackPracticeProps> = ({ language, tracks, setTracks, onDone, onActivity, onSaving }) => {
  const learner = useLearnerSession();
  const remove = (id: string) => setTracks((l) => l.filter((x) => {
    if (x.id === id) URL.revokeObjectURL(x.url);
    return x.id !== id;
  }));
  const { watched, command } = useShareTracks(tracks, remove); // the professor may listen before anything is saved, and delete
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const [title, setTitle] = useState(() => `${t(language, 'core.callWithProfessor')} ${new Date().toLocaleString()}`);
  const [saving, setSaving] = useState(false);
  const [needPin, setNeedPin] = useState(false);
  const [activity, setActivity] = useState<Activity>('idle');
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What already reached the server: after a failure only the rest is sent again.
  const sent = useRef<{ learnerId: string; sessionId: string; ids: Map<string, string> } | null>(null); // here -> on the server
  const savingRef = useRef(false);

  const report = useRef({ onActivity, onSaving });
  report.current = { onActivity, onSaving };
  useEffect(() => { report.current.onActivity(activity); }, [activity]);
  useEffect(() => { report.current.onSaving(saving); }, [saving]);
  // Gone with its last track: nothing plays here any more.
  useEffect(() => () => report.current.onActivity('idle'), []);

  const patch = (id: string, p: Partial<LocalTrack>) => setTracks((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)));

  const save = async () => {
    const who = getLearnerSession();
    if (!who) { setNeedPin(true); return; }
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      if (sent.current?.learnerId !== who.learner.id) {
        const s = await createMyPracticeSession(title.trim() || t(language, 'core.callWithProfessor'));
        sent.current = { learnerId: who.learner.id, sessionId: s.id, ids: new Map() };
      }
      const { sessionId, ids } = sent.current;
      // Deleted here since the attempt that failed: not to stay on the server either.
      for (const [local, remote] of ids) {
        if (tracksRef.current.some((x) => x.id === local)) continue;
        await deleteMyPracticeTrack(remote).catch(() => {}); // the professor's stays
        ids.delete(local);
      }
      for (const tr of tracks) {
        if (ids.has(tr.id) || !tracksRef.current.some((x) => x.id === tr.id)) continue;
        touchLearner();
        const saved = await uploadPracticeTrack(sessionId, tr.blob, tr);
        ids.set(tr.id, saved.id);
        if (tr.muted || tr.volume !== 1) await updateMyPracticeTrack(saved.id, { muted: tr.muted, volume: tr.volume }).catch(() => {});
      }
      touchLearner();
      onDone();
      openPracticeStudio(sessionId);
    } catch (err) {
      const e = err as Error & { status?: number; code?: string };
      setError(e.message);
      if (e.status === 404) sent.current = null; // the half-saved session was deleted meanwhile
      if (e.code === 'PIN_EXPIRED' || e.code === 'PIN_REQUIRED') setNeedPin(true);
      setSaving(false);
    } finally {
      savingRef.current = false;
    }
  };

  const busy = saving || activity === 'recording';
  const hasOwn = tracks.some((x) => !x.fromProfessor);
  // The student's own takes only: what the professor recorded, only the professor deletes.
  const discardOwn = () => {
    setConfirm(false);
    if (!tracks.some((x) => x.fromProfessor)) { onDone(); return; }
    tracks.forEach((x) => { if (!x.fromProfessor) remove(x.id); });
  };
  return (
    <div className="space-y-3">
      {watched && <p className="text-xs text-sky-300 flex items-center gap-1.5" role="status"><Headphones className="w-4 h-4 shrink-0" aria-hidden />{t(language, 'core.trkWatched')}</p>}
      <MultitrackView
        command={command}
        language={language}
        tracks={tracks}
        hearWhileRecording={false}
        onActivity={setActivity}
        resolveReferenceUrl={() => Promise.reject(new Error('no shared file here'))}
        resolveTrackUrl={(id) => { const tr = tracks.find((x) => x.id === id); return tr ? Promise.resolve(tr.url) : Promise.reject(new Error('gone')); }}
        uploadTake={async (take) => makeLocalTrack(take.blob, take)}
        onTrackAdded={(tr) => setTracks((l) => [...l, tr as LocalTrack])}
        onRename={(id, name) => patch(id, { name })}
        onVolume={(id, volume) => patch(id, { volume })}
        onMute={(id, muted) => patch(id, { muted })}
        onDelete={(id) => {
          if (tracks.some((x) => x.id === id && x.fromProfessor)) throw new Error(t(language, 'psProfOnlyDelete'));
          remove(id);
        }}
      />

      <div className="border-t border-white/10 pt-3 space-y-3">
        {tracks.some((x) => x.inDownloads) && (
          <p className="text-xs text-emerald-300 flex items-start gap-1.5"><CircleCheck className="w-4 h-4 shrink-0" aria-hidden />{t(language, 'core.recInDownloads')}</p>
        )}
        <label className="block">
          <span className="field-label">{t(language, 'title')}</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} className="input" />
        </label>
        {needPin && !learner && <LearnerGate language={language} onUnlocked={() => { setNeedPin(false); void save(); }} />}
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => void save()} disabled={busy} title={activity === 'recording' ? t(language, 'core.trkFinishFirst') : undefined} className="btn-primary">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Save className="w-4 h-4" aria-hidden />}
            <span>{t(language, saving ? 'saving' : 'core.trkSaveAll')}</span>
          </button>
          {hasOwn && <button onClick={() => setConfirm(true)} disabled={busy} className="btn-ghost"><Trash2 className="w-4 h-4" aria-hidden /><span>{t(language, 'core.trkDiscardAll')}</span></button>}
        </div>
        {error && <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2" role="alert">{error}</div>}
      </div>

      {confirm && (
        <ConfirmDialog language={language} danger message={t(language, 'core.trkConfirmDiscard')} confirmLabel={t(language, 'core.trkDiscardAll')}
          onCancel={() => setConfirm(false)} onConfirm={discardOwn} />
      )}
    </div>
  );
};
