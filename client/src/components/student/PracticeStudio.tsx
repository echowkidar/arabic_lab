import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AudioWaveform, X, Plus, ArrowLeft, Trash2, Loader2, ClipboardCheck, FolderOpen, Lock, RefreshCw } from 'lucide-react';
import { Language } from '../../types';
import { t } from '../../i18n';
import { getPlaybackUrl, listMySharedMedia } from '../../services/api';
import {
  PracticeSession, PracticeTrack, createMyPracticeSession, listMyPracticeSessions, getMyPracticeSession, updateMyPracticeSession,
  deleteMyPracticeSession, uploadPracticeTrack, updateMyPracticeTrack, deleteMyPracticeTrack, getTrackUrl,
} from '../../services/practiceApi';
import { useLearnerSession, touchLearner } from '../../services/learnerSession';
import { formatDateTime } from '../../services/recorder';
import { socket } from '../../services/socket';
import { MultitrackView, RecordedTake } from '../common/MultitrackView';
import { ConfirmDialog } from '../common/ConfirmDialog';

interface RefOption { id: string; title: string; kind: 'AUDIO' | 'VIDEO' }

export const PracticeStatusChip: React.FC<{ status: PracticeSession['status']; language: Language; marks?: number | null; maxMarks?: number }> = ({ status, language, marks, maxMarks }) => {
  if (status === 'REVIEWED') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
        <ClipboardCheck className="w-3 h-3" aria-hidden />{t(language, 'psReviewed')}{marks != null ? ` · ${marks}/${maxMarks}` : ''}
      </span>
    );
  }
  return <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30">{t(language, 'sharedWithProf')}</span>;
};

// Lets other components (e.g. "Add another track" on a recording) open the studio on a session.
const studioOpeners = new Set<(sessionId: string) => void>();
export function openPracticeStudio(sessionId: string) {
  studioOpeners.forEach((fn) => fn(sessionId));
}

const inputCls = 'input';

// The Roll No + PIN form lives once, in My Recordings; this brings the student to it.
export function focusLearnerGate() {
  const el = document.getElementById('learner-gate');
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  window.setTimeout(() => el.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true }), 350);
}

/** With a recording of the professor in it, a session is not the student's to delete. */
const hasProfTrack = (s: PracticeSession) => Boolean(s.tracks?.some((x) => x.fromProfessor));

const errCls = 'text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2';

// ---------------------------------------------------------------------------
// Compact card on the cabin page
// ---------------------------------------------------------------------------
export const PracticeStudio: React.FC<{ language: Language }> = ({ language }) => {
  const session = useLearnerSession();
  const [sessions, setSessions] = useState<PracticeSession[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<{ id: string | null; creating: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!session) { setSessions([]); return; }
    setLoading(true);
    try { setSessions(await listMyPracticeSessions()); setError(null); }
    catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }, [session]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const opener = (id: string) => { void load(); setOpen({ id, creating: false }); };
    studioOpeners.add(opener);
    return () => { studioOpeners.delete(opener); };
  }, [load]);

  useEffect(() => {
    const refresh = () => { void load(); };
    socket.on('practice:reviewed', refresh);
    socket.on('practice:removed', refresh);
    socket.on('practice:updated', refresh); // the professor deleted a track
    return () => { socket.off('practice:reviewed', refresh); socket.off('practice:removed', refresh); socket.off('practice:updated', refresh); };
  }, [load]);

  return (
    <div className="glass-panel p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AudioWaveform className="w-5 h-5 text-slate-400" aria-hidden />
          <h3 className="text-base font-semibold text-white">{t(language, 'psTitle')}</h3>
        </div>
        {session && (
          <div className="flex items-center gap-2">
            <button onClick={() => void load()} className="btn-icon" title={t(language, 'student.refreshList')} aria-label={t(language, 'student.refreshList')}><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
            <button onClick={() => setOpen({ id: null, creating: true })} className="btn-outline btn-sm"><Plus className="w-3.5 h-3.5" /><span>{t(language, 'psNewSession')}</span></button>
            <button onClick={() => setOpen({ id: null, creating: false })} className="btn-outline btn-sm"><FolderOpen className="w-3.5 h-3.5" /><span>{t(language, 'psOpenStudio')}</span></button>
          </div>
        )}
      </div>
      <p className="text-xs text-slate-400">{t(language, 'psIntro')}</p>

      {!session ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-500/10 border border-amber-500/25 px-3 py-2">
          <p className="text-xs text-amber-200 flex items-center gap-1.5"><Lock className="w-3.5 h-3.5 shrink-0" aria-hidden />{t(language, 'student.unlockInRecordings')}</p>
          <button onClick={focusLearnerGate} className="btn-outline btn-sm"><span>{t(language, 'student.goToUnlock')}</span></button>
        </div>
      ) : (
        <>
          {error && <div className={errCls}>{error}</div>}
          {sessions.length === 0 && !loading && <p className="text-sm text-slate-500 py-3 text-center">{t(language, 'psNoSessions')}</p>}
          <ul className="space-y-2">
            {sessions.slice(0, 3).map((s) => (
              <li key={s.id}>
                <button onClick={() => setOpen({ id: s.id, creating: false })} className="w-full text-start rounded-xl bg-white/[0.03] border border-white/10 hover:border-white/20 p-3 transition-colors">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-white truncate">{s.title}</span>
                    <PracticeStatusChip status={s.status} language={language} marks={s.marks} maxMarks={s.maxMarks} />
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 truncate">
                    {s.referenceTitle ? `${t(language, 'psProfessor')}: ${s.referenceTitle} · ` : ''}{s.tracks?.length ?? 0} {t(language, 'psTracks')}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {open && session && (
        // Portal: the card is a .glass-panel (backdrop-filter), which would trap position:fixed.
        createPortal(<StudioModal language={language} sessions={sessions} reload={load} initialId={open.id} initialCreating={open.creating} onClose={() => { setOpen(null); void load(); }} />, document.body)
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Full studio (modal): session list / create / open
// ---------------------------------------------------------------------------
interface StudioModalProps {
  language: Language;
  sessions: PracticeSession[];
  reload: () => Promise<void>;
  initialId: string | null;
  initialCreating: boolean;
  onClose: () => void;
}

const StudioModal: React.FC<StudioModalProps> = ({ language, sessions, reload, initialId, initialCreating, onClose }) => {
  const learner = useLearnerSession();
  const [openId, setOpenId] = useState<string | null>(initialId);
  const [creating, setCreating] = useState(initialCreating);
  const [refs, setRefs] = useState<RefOption[]>([]);
  const [newTitle, setNewTitle] = useState('');
  const [newRef, setNewRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<PracticeSession | null>(null);

  useEffect(() => {
    listMySharedMedia()
      .then((items) => setRefs(items.flatMap((i) => (i.mode === 'student' && (i.media.kind === 'AUDIO' || i.media.kind === 'VIDEO') ? [{ id: i.media.id, title: i.media.title, kind: i.media.kind }] : []))))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(e.target as HTMLElement)?.closest?.('input,textarea,select')) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    touchLearner();
    try {
      const s = await createMyPracticeSession(newTitle.trim() || `${t(language, 'psTitle')} ${new Date().toLocaleDateString()}`, newRef || null);
      await reload();
      setNewTitle(''); setNewRef(''); setCreating(false); setOpenId(s.id);
    } catch (err: any) { setError(err.message); }
    finally { setBusy(false); }
  };

  const removeSession = async () => {
    const s = confirmDelete;
    setConfirmDelete(null);
    if (!s) return;
    try { await deleteMyPracticeSession(s.id); if (openId === s.id) setOpenId(null); await reload(); }
    catch (err: any) {
      setError(err.message);
      // Reviewed in the meantime: the list shows the lock and the reason.
      if (err.status === 403) goList();
    }
  };

  const goList = () => { setOpenId(null); setCreating(false); void reload(); };

  return (
    <div className="modal-backdrop">
      <div className="glass-panel-elevated w-full max-w-6xl h-[92vh] flex flex-col overflow-hidden">
        <div className="px-5 py-3 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {(openId || creating) && <button onClick={goList} className="btn-icon" aria-label={t(language, 'psBack')} title={t(language, 'psBack')}><ArrowLeft className="w-4 h-4 rtl:-scale-x-100" /></button>}
            <AudioWaveform className="w-5 h-5 text-slate-400 shrink-0" aria-hidden />
            <h2 className="text-base font-semibold text-white truncate">{t(language, 'psTitle')}</h2>
          </div>
          <button onClick={onClose} className="btn-icon" title={t(language, 'close')} aria-label={t(language, 'close')}><X className="w-4 h-4" /></button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-5">
          {!learner ? (
            <div className="max-w-md mx-auto space-y-3 py-8">
              <p className="text-sm text-amber-300 flex items-center gap-2"><Lock className="w-4 h-4" />{t(language, 'psSessionLocked')}</p>
              <p className="text-xs text-slate-400">{t(language, 'student.unlockInRecordings')}</p>
              <button onClick={() => { onClose(); window.setTimeout(focusLearnerGate, 100); }} className="btn-outline btn-sm"><span>{t(language, 'student.goToUnlock')}</span></button>
            </div>
          ) : openId ? (
            <SessionEditor key={openId} language={language} sessionId={openId} refs={refs} onChanged={reload} onGone={goList} onDelete={(s) => setConfirmDelete(s)} />
          ) : creating ? (
            <form onSubmit={create} className="max-w-lg mx-auto space-y-4 py-4">
              <h3 className="text-base font-semibold text-white">{t(language, 'psNewSession')}</h3>
              <label className="block">
                <span className="field-label">{t(language, 'psSessionTitle')}</span>
                <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} maxLength={120} className={inputCls} autoFocus />
              </label>
              <label className="block">
                <span className="field-label">{t(language, 'psReferenceTrack')}</span>
                <select value={newRef} onChange={(e) => setNewRef(e.target.value)} className={inputCls}>
                  <option value="">{t(language, 'psNoReference')}</option>
                  {refs.map((r) => <option key={r.id} value={r.id}>{r.title} ({r.kind === 'VIDEO' ? t(language, 'student.kindVideoLower') : t(language, 'student.kindAudioLower')})</option>)}
                </select>
              </label>
              {error && <div className={errCls}>{error}</div>}
              <button type="submit" disabled={busy} className="btn-primary">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}<span>{t(language, 'psCreate')}</span>
              </button>
            </form>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-white">{t(language, 'psMySessions')}</h3>
                <button onClick={() => { setError(null); setCreating(true); }} className="btn-primary"><Plus className="w-4 h-4" /><span>{t(language, 'psNewSession')}</span></button>
              </div>
              {error && <div className={errCls}>{error}</div>}
              {sessions.length === 0 && <p className="text-sm text-slate-500 py-10 text-center">{t(language, 'psNoSessions')}</p>}
              <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {sessions.map((s) => {
                  const d = formatDateTime(s.updatedAt);
                  return (
                    <li key={s.id} className="rounded-xl bg-white/[0.03] border border-white/10 p-3 flex flex-col gap-2">
                      <button onClick={() => setOpenId(s.id)} className="text-start">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-white truncate">{s.title}</span>
                          <PracticeStatusChip status={s.status} language={language} marks={s.marks} maxMarks={s.maxMarks} />
                        </div>
                        <div className="text-[11px] text-slate-400 mt-1 truncate">{s.referenceTitle ? `${t(language, 'psProfessor')}: ${s.referenceTitle}` : t(language, 'psNoReference')}</div>
                        <div className="text-[11px] text-slate-500 font-mono mt-1">{s.tracks?.length ?? 0} {t(language, 'psTracks')} · {d.date} {d.time}</div>
                      </button>
                      <div className="flex flex-wrap items-center gap-2">
                        <button onClick={() => setOpenId(s.id)} className="btn-outline btn-sm"><FolderOpen className="w-3.5 h-3.5" /><span>{t(language, 'psOpenStudio')}</span></button>
                        {s.status === 'REVIEWED' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] text-amber-300"><Lock className="w-3 h-3 shrink-0" aria-hidden />{t(language, 'student.reviewedNoDelete')}</span>
                        ) : !hasProfTrack(s) && (
                          <button onClick={() => setConfirmDelete(s)} className="btn-danger-soft btn-sm"><Trash2 className="w-3.5 h-3.5" /><span>{t(language, 'delete')}</span></button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </div>

      {confirmDelete && (
        <ConfirmDialog language={language} danger message={t(language, 'psConfirmDeleteSession')} confirmLabel={t(language, 'delete')}
          onCancel={() => setConfirmDelete(null)} onConfirm={() => void removeSession()} />
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// One open session: header, multitrack view, submit, review
// ---------------------------------------------------------------------------
interface SessionEditorProps {
  language: Language;
  sessionId: string;
  refs: RefOption[];
  onChanged: () => Promise<void>;
  onGone: () => void;
  onDelete: (s: PracticeSession) => void;
}

const SessionEditor: React.FC<SessionEditorProps> = ({ language, sessionId, refs, onChanged, onGone, onDelete }) => {
  const [session, setSession] = useState<PracticeSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pendingSaves = useRef(new Map<string, { patch: { volume?: number; muted?: boolean }; timer: number }>());

  const flush = () => {
    pendingSaves.current.forEach((v, id) => { clearTimeout(v.timer); updateMyPracticeTrack(id, v.patch).catch(() => {}); });
    pendingSaves.current.clear();
  };

  useEffect(() => {
    let alive = true;
    getMyPracticeSession(sessionId).then((s) => { if (alive) setSession(s); }).catch((e) => { if (alive) setError(e.message); });
    return () => { alive = false; flush(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  const changes = useRef(0); // of the tracks, made here
  // Professor reviewed / removed something
  const refresh = useCallback(async () => {
    try {
      let n: number, s: PracticeSession;
      // A take uploaded while this was on its way would be missing from the answer: ask again.
      do { n = changes.current; s = await getMyPracticeSession(sessionId); } while (n !== changes.current);
      setSession(s);
    } catch (e: any) { if (e.status === 404) onGone(); }
  }, [sessionId, onGone]);
  useEffect(() => {
    const onUpdated = (p?: { sessionId?: string }) => { if (p?.sessionId === sessionId) void refresh(); };
    socket.on('practice:reviewed', refresh);
    socket.on('practice:removed', refresh);
    socket.on('practice:updated', onUpdated);
    return () => { socket.off('practice:reviewed', refresh); socket.off('practice:removed', refresh); socket.off('practice:updated', onUpdated); };
  }, [refresh, sessionId]);

  // Refused because of a review this screen was not told about (the student sits in another cabin now):
  // load the session again, so the page shows the lock and the reason.
  const refreshIfLocked = (e: any) => { if (e.status === 403) void refresh(); };
  const failed = (e: any) => { setError(e.message); refreshIfLocked(e); };

  const queueSave = (id: string, patch: { volume?: number; muted?: boolean }) => {
    touchLearner();
    const cur = pendingSaves.current.get(id);
    if (cur) clearTimeout(cur.timer);
    const merged = { ...(cur?.patch || {}), ...patch };
    const timer = window.setTimeout(() => { pendingSaves.current.delete(id); updateMyPracticeTrack(id, merged).catch(() => {}); }, 400);
    pendingSaves.current.set(id, { patch: merged, timer });
  };

  const setTracks = (fn: (tr: PracticeTrack[]) => PracticeTrack[]) => { changes.current += 1; setSession((s) => (s ? { ...s, tracks: fn(s.tracks || []) } : s)); };

  const rename = async (e: React.FocusEvent<HTMLInputElement>) => {
    if (!session) return;
    const v = e.target.value.trim();
    if (!v || v === session.title) { e.target.value = session.title; return; }
    try { setSession(await updateMyPracticeSession(session.id, { title: v })); void onChanged(); } catch (err: any) { failed(err); }
  };

  const changeRef = async (id: string) => {
    if (!session) return;
    setError(null);
    try { setSession(await updateMyPracticeSession(session.id, { referenceMediaId: id || null })); void onChanged(); } catch (err: any) { failed(err); }
  };

  if (!session) return error ? <div className={errCls}>{error}</div> : <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-emerald-400" /></div>;

  // After a review the session and its reviewed tracks (track.locked) stay as they are; new tracks can always be added.
  const editable = session.status !== 'REVIEWED';
  const reference = session.referenceMediaId && session.referenceKind
    ? { id: session.referenceMediaId, title: session.referenceTitle || t(language, 'psReference'), kind: session.referenceKind }
    : null;
  const tracks = session.tracks || [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {editable ? (
          <input defaultValue={session.title} onBlur={rename} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} maxLength={120}
            aria-label={t(language, 'psSessionTitle')} className="flex-1 min-w-[12rem] bg-transparent text-lg font-semibold text-white border-b border-white/15 focus:border-emerald-400 focus:outline-none" />
        ) : <h3 className="flex-1 min-w-[12rem] text-lg font-semibold text-white">{session.title}</h3>}
        <PracticeStatusChip status={session.status} language={language} marks={session.marks} maxMarks={session.maxMarks} />
        {editable && (
          <>
            <label className="flex items-center gap-2 text-[11px] text-slate-400">
              {t(language, 'psChangeReference')}
              <select value={session.referenceMediaId || ''} onChange={(e) => void changeRef(e.target.value)} className="input w-auto max-w-[14rem]">
                <option value="">{t(language, 'psNoReference')}</option>
                {session.referenceMediaId && !refs.some((r) => r.id === session.referenceMediaId) && <option value={session.referenceMediaId}>{session.referenceTitle}</option>}
                {refs.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
              </select>
            </label>
            {!hasProfTrack(session) && <button onClick={() => onDelete(session)} className="btn-danger-soft btn-sm"><Trash2 className="w-3.5 h-3.5" /><span>{t(language, 'delete')}</span></button>}
          </>
        )}
      </div>

      <p className="text-[11px] text-slate-400 flex items-center gap-1.5"><Lock className="w-3.5 h-3.5 shrink-0" />{t(language, editable ? 'psProfCanListen' : 'student.reviewedNote')}</p>

      {session.status === 'REVIEWED' && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-300"><ClipboardCheck className="w-4 h-4" aria-hidden />{t(language, 'psFeedback')}
            {session.marks != null && <span className="ms-auto font-mono">{session.marks}/{session.maxMarks}</span>}</div>
          {session.remark ? <p className="text-sm text-amber-100 whitespace-pre-wrap">{session.remark}</p> : <p className="text-xs text-slate-500">—</p>}
        </div>
      )}

      {error && <div className={errCls}>{error}</div>}

      <MultitrackView
        language={language}
        reference={reference}
        tracks={tracks}
        hearWhileRecording={!tracks.some((x) => x.fromProfessor)}
        resolveReferenceUrl={(id) => getPlaybackUrl('media', id)}
        resolveTrackUrl={(id) => getTrackUrl(id, true)}
        uploadTake={(take: RecordedTake) => uploadPracticeTrack(session.id, take.blob, { name: take.name, offsetSec: take.offsetSec, durationSec: take.durationSec })}
        onTrackAdded={(tr) => { touchLearner(); setTracks((list) => [...list, tr]); void onChanged(); }}
        onRename={(id, name) => { touchLearner(); updateMyPracticeTrack(id, { name }).catch(failed); setTracks((l) => l.map((x) => (x.id === id ? { ...x, name } : x))); }}
        onVolume={(id, volume) => queueSave(id, { volume })}
        onMute={(id, muted) => queueSave(id, { muted })}
        onDelete={async (id) => {
          touchLearner();
          try { await deleteMyPracticeTrack(id); } catch (e) { refreshIfLocked(e); throw e; }
          setTracks((l) => l.filter((x) => x.id !== id)); void onChanged();
        }}
      />

    </div>
  );
};
