import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Layers, X, Plus, ArrowLeft, Send, Trash2, Loader2, Award, FolderOpen, Lock, RefreshCw } from 'lucide-react';
import { Language } from '../../types';
import { t } from '../../i18n';
import { getPlaybackUrl, listMySharedMedia } from '../../services/api';
import {
  PracticeSession, PracticeTrack, createMyPracticeSession, listMyPracticeSessions, getMyPracticeSession, updateMyPracticeSession,
  deleteMyPracticeSession, uploadPracticeTrack, updateMyPracticeTrack, deleteMyPracticeTrack, submitMyPracticeSession, getTrackUrl,
} from '../../services/practiceApi';
import { useLearnerSession, touchLearner } from '../../services/learnerSession';
import { formatDateTime } from '../../services/recorder';
import { socket } from '../../services/socket';
import { LearnerGate } from './LearnerGate';
import { MultitrackView, RecordedTake } from '../common/MultitrackView';
import { ConfirmDialog } from '../common/ConfirmDialog';

interface RefOption { id: string; title: string; kind: 'AUDIO' | 'VIDEO' }

export const PracticeStatusChip: React.FC<{ status: PracticeSession['status']; language: Language; marks?: number | null; maxMarks?: number }> = ({ status, language, marks, maxMarks }) => {
  if (status === 'REVIEWED') {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/50">
        <Award className="w-3 h-3" />{t(language, 'psReviewed')}{marks != null ? ` · ${marks}/${maxMarks}` : ''}
      </span>
    );
  }
  if (status === 'SUBMITTED') return <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/50">{t(language, 'submitted')}</span>;
  return <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-700/50 text-slate-300 border border-slate-500/40">{t(language, 'draft')}</span>;
};

const inputCls = 'w-full bg-slate-900/90 border border-emerald-900/60 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400';
const errCls = 'text-xs text-red-300 bg-red-950/50 border border-red-500/40 rounded-lg px-3 py-2';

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
    const refresh = () => { void load(); };
    socket.on('practice:reviewed', refresh);
    socket.on('practice:removed', refresh);
    return () => { socket.off('practice:reviewed', refresh); socket.off('practice:removed', refresh); };
  }, [load]);

  return (
    <div className="glass-panel p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers className="w-5 h-5 text-amber-400" />
          <h3 className="text-base font-bold text-white">{t(language, 'psTitle')}</h3>
        </div>
        {session && (
          <div className="flex items-center gap-2">
            <button onClick={() => void load()} className="btn-icon" title="Refresh"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
            <button onClick={() => setOpen({ id: null, creating: true })} className="btn-outline text-[11px] py-1 px-2.5"><Plus className="w-3.5 h-3.5" /><span>{t(language, 'psNewSession')}</span></button>
            <button onClick={() => setOpen({ id: null, creating: false })} className="btn-gold text-[11px] py-1 px-2.5"><FolderOpen className="w-3.5 h-3.5 text-black" /><span>{t(language, 'psOpenStudio')}</span></button>
          </div>
        )}
      </div>
      <p className="text-xs text-slate-400">{t(language, 'psIntro')}</p>

      {!session ? (
        <div className="space-y-2">
          <p className="text-[11px] text-amber-300 flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" />{t(language, 'psSignIn')}</p>
          <LearnerGate language={language} compact />
        </div>
      ) : (
        <>
          {error && <div className={errCls}>{error}</div>}
          {sessions.length === 0 && !loading && <p className="text-xs text-slate-500 py-2 text-center">{t(language, 'psNoSessions')}</p>}
          <ul className="space-y-2">
            {sessions.slice(0, 3).map((s) => (
              <li key={s.id}>
                <button onClick={() => setOpen({ id: s.id, creating: false })} className="w-full text-left rounded-xl bg-slate-900/70 border border-emerald-900/40 hover:border-emerald-500/60 p-3 transition-colors">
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
      .then((items) => setRefs(items.flatMap((i) => (i.media.kind === 'AUDIO' || i.media.kind === 'VIDEO' ? [{ id: i.media.id, title: i.media.title, kind: i.media.kind }] : []))))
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
    catch (err: any) { setError(err.message); }
  };

  const goList = () => { setOpenId(null); setCreating(false); void reload(); };

  return (
    <div className="modal-backdrop">
      <div className="glass-panel-elevated w-full max-w-6xl h-[92vh] flex flex-col overflow-hidden border border-amber-500/30 shadow-2xl">
        <div className="px-5 py-3 bg-slate-950/80 border-b border-emerald-900/50 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {(openId || creating) && <button onClick={goList} className="btn-icon" aria-label={t(language, 'psBack')} title={t(language, 'psBack')}><ArrowLeft className="w-4 h-4" /></button>}
            <Layers className="w-5 h-5 text-amber-400 shrink-0" />
            <h2 className="text-base font-bold text-white truncate">{t(language, 'psTitle')}</h2>
          </div>
          <button onClick={onClose} className="btn-icon" aria-label={t(language, 'close')}><X className="w-5 h-5 text-slate-400" /></button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-5">
          {!learner ? (
            <div className="max-w-md mx-auto space-y-3 py-8">
              <p className="text-sm text-amber-300 flex items-center gap-2"><Lock className="w-4 h-4" />{t(language, 'psSessionLocked')}</p>
              <LearnerGate language={language} />
            </div>
          ) : openId ? (
            <SessionEditor key={openId} language={language} sessionId={openId} refs={refs} onChanged={reload} onGone={goList} onDelete={(s) => setConfirmDelete(s)} />
          ) : creating ? (
            <form onSubmit={create} className="max-w-lg mx-auto space-y-4 py-4">
              <h3 className="text-lg font-bold text-white">{t(language, 'psNewSession')}</h3>
              <label className="block">
                <span className="text-[11px] font-semibold text-slate-400">{t(language, 'psSessionTitle')}</span>
                <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} maxLength={120} className={inputCls} autoFocus />
              </label>
              <label className="block">
                <span className="text-[11px] font-semibold text-slate-400">{t(language, 'psReferenceTrack')}</span>
                <select value={newRef} onChange={(e) => setNewRef(e.target.value)} className={inputCls}>
                  <option value="">{t(language, 'psNoReference')}</option>
                  {refs.map((r) => <option key={r.id} value={r.id}>{r.title} ({r.kind === 'VIDEO' ? 'video' : 'audio'})</option>)}
                </select>
              </label>
              {error && <div className={errCls}>{error}</div>}
              <button type="submit" disabled={busy} className="btn-primary text-sm py-2 px-5 disabled:opacity-50">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}<span>{t(language, 'psCreate')}</span>
              </button>
            </form>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-white">{t(language, 'psMySessions')}</h3>
                <button onClick={() => setCreating(true)} className="btn-primary text-xs py-2 px-3"><Plus className="w-4 h-4" /><span>{t(language, 'psNewSession')}</span></button>
              </div>
              {error && <div className={errCls}>{error}</div>}
              {sessions.length === 0 && <p className="text-sm text-slate-500 py-10 text-center">{t(language, 'psNoSessions')}</p>}
              <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {sessions.map((s) => {
                  const d = formatDateTime(s.updatedAt);
                  return (
                    <li key={s.id} className="rounded-xl bg-slate-900/70 border border-emerald-900/40 p-3 flex flex-col gap-2">
                      <button onClick={() => setOpenId(s.id)} className="text-left">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-white truncate">{s.title}</span>
                          <PracticeStatusChip status={s.status} language={language} marks={s.marks} maxMarks={s.maxMarks} />
                        </div>
                        <div className="text-[11px] text-slate-400 mt-1 truncate">{s.referenceTitle ? `${t(language, 'psProfessor')}: ${s.referenceTitle}` : t(language, 'psNoReference')}</div>
                        <div className="text-[10px] text-slate-500 font-mono mt-1">{s.tracks?.length ?? 0} {t(language, 'psTracks')} · {d.date} {d.time}</div>
                      </button>
                      <div className="flex gap-2">
                        <button onClick={() => setOpenId(s.id)} className="btn-outline text-[11px] py-1 px-2.5"><FolderOpen className="w-3.5 h-3.5" /><span>{t(language, 'psOpenStudio')}</span></button>
                        {s.status === 'DRAFT' && (
                          <button onClick={() => setConfirmDelete(s)} className="btn-outline text-[11px] py-1 px-2.5 text-red-300 border-red-500/40"><Trash2 className="w-3.5 h-3.5" /><span>{t(language, 'delete')}</span></button>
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
  const [busy, setBusy] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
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

  // Professor reviewed / removed something
  useEffect(() => {
    const refresh = async () => {
      try { setSession(await getMyPracticeSession(sessionId)); } catch (e: any) { if (e.status === 404) onGone(); }
    };
    socket.on('practice:reviewed', refresh);
    socket.on('practice:removed', refresh);
    return () => { socket.off('practice:reviewed', refresh); socket.off('practice:removed', refresh); };
  }, [sessionId, onGone]);

  const queueSave = (id: string, patch: { volume?: number; muted?: boolean }) => {
    touchLearner();
    const cur = pendingSaves.current.get(id);
    if (cur) clearTimeout(cur.timer);
    const merged = { ...(cur?.patch || {}), ...patch };
    const timer = window.setTimeout(() => { pendingSaves.current.delete(id); updateMyPracticeTrack(id, merged).catch(() => {}); }, 400);
    pendingSaves.current.set(id, { patch: merged, timer });
  };

  const setTracks = (fn: (tr: PracticeTrack[]) => PracticeTrack[]) => setSession((s) => (s ? { ...s, tracks: fn(s.tracks || []) } : s));

  const rename = async (e: React.FocusEvent<HTMLInputElement>) => {
    if (!session) return;
    const v = e.target.value.trim();
    if (!v || v === session.title) { e.target.value = session.title; return; }
    try { setSession(await updateMyPracticeSession(session.id, { title: v })); void onChanged(); } catch (err: any) { setError(err.message); }
  };

  const changeRef = async (id: string) => {
    if (!session) return;
    setError(null);
    try { setSession(await updateMyPracticeSession(session.id, { referenceMediaId: id || null })); void onChanged(); } catch (err: any) { setError(err.message); }
  };

  const submit = async () => {
    if (!session) return;
    setConfirmSend(false);
    setBusy(true);
    flush();
    try { setSession(await submitMyPracticeSession(session.id)); void onChanged(); } catch (err: any) { setError(err.message); }
    finally { setBusy(false); }
  };

  if (!session) return error ? <div className={errCls}>{error}</div> : <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-emerald-400" /></div>;

  const editable = session.status === 'DRAFT';
  const reference = session.referenceMediaId && session.referenceKind
    ? { id: session.referenceMediaId, title: session.referenceTitle || t(language, 'psReference'), kind: session.referenceKind }
    : null;
  const tracks = session.tracks || [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {editable ? (
          <input defaultValue={session.title} onBlur={rename} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} maxLength={120}
            aria-label={t(language, 'psSessionTitle')} className="flex-1 min-w-[12rem] bg-transparent text-lg font-bold text-white border-b border-emerald-900/60 focus:border-emerald-400 focus:outline-none" />
        ) : <h3 className="flex-1 min-w-[12rem] text-lg font-bold text-white">{session.title}</h3>}
        <PracticeStatusChip status={session.status} language={language} marks={session.marks} maxMarks={session.maxMarks} />
        {editable && (
          <>
            <label className="flex items-center gap-2 text-[11px] text-slate-400">
              {t(language, 'psChangeReference')}
              <select value={session.referenceMediaId || ''} onChange={(e) => void changeRef(e.target.value)} className="bg-slate-900/90 border border-emerald-900/60 rounded-lg px-2 py-1.5 text-xs text-white max-w-[14rem]">
                <option value="">{t(language, 'psNoReference')}</option>
                {session.referenceMediaId && !refs.some((r) => r.id === session.referenceMediaId) && <option value={session.referenceMediaId}>{session.referenceTitle}</option>}
                {refs.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
              </select>
            </label>
            <button onClick={() => setConfirmSend(true)} disabled={busy || tracks.length === 0} className="btn-gold text-xs py-2 px-3 disabled:opacity-40">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4 text-black" />}<span>{t(language, 'psSendToProf')}</span>
            </button>
            <button onClick={() => onDelete(session)} className="btn-outline text-xs py-2 px-3 text-red-300 border-red-500/40"><Trash2 className="w-4 h-4" /><span>{t(language, 'delete')}</span></button>
          </>
        )}
      </div>

      {!editable && <p className="text-[11px] text-slate-400 flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" />{t(language, 'psReadOnlyNote')}</p>}

      {session.status === 'REVIEWED' && (
        <div className="rounded-xl bg-amber-950/30 border border-amber-500/40 p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-300"><Award className="w-4 h-4" />{t(language, 'psFeedback')}
            {session.marks != null && <span className="ml-auto font-mono">{session.marks}/{session.maxMarks}</span>}</div>
          {session.remark ? <p className="text-sm text-amber-100 whitespace-pre-wrap">{session.remark}</p> : <p className="text-xs text-slate-500">—</p>}
        </div>
      )}

      {error && <div className={errCls}>{error}</div>}

      <MultitrackView
        language={language}
        reference={reference}
        tracks={tracks}
        readOnly={!editable}
        resolveReferenceUrl={(id) => getPlaybackUrl('media', id)}
        resolveTrackUrl={(id) => getTrackUrl(id, true)}
        uploadTake={(take: RecordedTake) => uploadPracticeTrack(session.id, take.blob, { name: take.name, offsetSec: take.offsetSec, durationSec: take.durationSec })}
        onTrackAdded={(tr) => { touchLearner(); setTracks((list) => [...list, tr]); void onChanged(); }}
        onRename={(id, name) => { touchLearner(); updateMyPracticeTrack(id, { name }).catch((e) => setError(e.message)); setTracks((l) => l.map((x) => (x.id === id ? { ...x, name } : x))); }}
        onVolume={(id, volume) => queueSave(id, { volume })}
        onMute={(id, muted) => queueSave(id, { muted })}
        onDelete={async (id) => { touchLearner(); await deleteMyPracticeTrack(id); setTracks((l) => l.filter((x) => x.id !== id)); void onChanged(); }}
      />

      {confirmSend && (
        <ConfirmDialog language={language} message={t(language, 'psConfirmSend')} confirmLabel={t(language, 'psSendToProf')}
          onCancel={() => setConfirmSend(false)} onConfirm={() => void submit()} />
      )}
    </div>
  );
};
