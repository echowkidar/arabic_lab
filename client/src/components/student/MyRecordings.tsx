import React, { useCallback, useEffect, useState } from 'react';
import { FolderLock, Lock, Play, X, Layers, Trash2, Loader2, RefreshCw, ClipboardCheck, Search } from 'lucide-react';
import { Language, StudentRecording } from '../../types';
import { t } from '../../i18n';
import { listMyRecordings, deleteMyRecording } from '../../services/api';
import { useLearnerSession, lockLearner, touchLearner } from '../../services/learnerSession';
import { formatDuration, formatDateTime } from '../../services/recorder';
import { socket } from '../../services/socket';
import { createPracticeFromRecording } from '../../services/practiceApi';
import { openPracticeStudio } from './PracticeStudio';
import { LearnerGate } from './LearnerGate';
import { SignedAudio } from '../common/SignedAudio';
import { ConfirmDialog } from '../common/ConfirmDialog';

interface MyRecordingsProps {
  language: Language;
  refreshKey: number;
}

export const StatusChip: React.FC<{ rec: StudentRecording; language: Language }> = ({ rec, language }) => {
  if (rec.status === 'GRADED') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
        <ClipboardCheck className="w-3 h-3" aria-hidden />{t(language, 'graded')} · {rec.marks}/{rec.maxMarks}
      </span>
    );
  }
  return <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30">{t(language, 'sharedWithProf')}</span>;
};

export const MyRecordings: React.FC<MyRecordingsProps> = ({ language, refreshKey }) => {
  const session = useLearnerSession();
  const [items, setItems] = useState<StudentRecording[]>([]);
  const [loading, setLoading] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<StudentRecording | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    if (!session) { setItems([]); return; }
    setLoading(true);
    try {
      setItems(await listMyRecordings());
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => { void load(); }, [load, refreshKey]);

  // Professor graded / locked / deleted one of the files from this cabin.
  useEffect(() => {
    const refresh = () => { if (session) void load(); };
    socket.on('recording:updated', refresh);
    socket.on('recording:removed', refresh);
    return () => { socket.off('recording:updated', refresh); socket.off('recording:removed', refresh); };
  }, [session, load]);

  const q = query.trim().toLowerCase();
  const visible = q ? items.filter((r) => (r.title || '').toLowerCase().includes(q)) : items;

  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusyId(id);
    setError(null);
    touchLearner();
    try { await fn(); await load(); } catch (e: any) { setError(e.message); } finally { setBusyId(null); }
  };

  return (
    <div className="glass-panel p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FolderLock className="w-5 h-5 text-slate-400" aria-hidden />
          <h3 className="text-base font-semibold text-white">{t(language, 'myRecordings')}</h3>
        </div>
        {session && (
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-400 hidden sm:inline">{t(language, 'signedInAs')} <strong className="text-slate-200">{session.learner.name}</strong> · {session.learner.rollNo}</span>
            <button onClick={() => void load()} className="btn-icon" title={t(language, 'student.refreshList')} aria-label={t(language, 'student.refreshList')}><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
            <button onClick={lockLearner} className="btn-outline btn-sm" title={t(language, 'student.lockTip')}><Lock className="w-3.5 h-3.5" aria-hidden /><span>{t(language, 'lock')}</span></button>
          </div>
        )}
      </div>

      {!session ? (
        <div id="learner-gate"><LearnerGate language={language} compact /></div>
      ) : (
        <>
          {error && <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">{error}</div>}
          {items.length === 0 && !loading && <p className="text-sm text-slate-500 py-6 text-center">{t(language, 'noRecordings')}</p>}
          {items.length > 5 && (
            <label className="relative block">
              <Search className="w-4 h-4 text-slate-500 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" aria-hidden />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t(language, 'student.searchRecordings')} aria-label={t(language, 'student.searchRecordings')} className="input ps-9" />
            </label>
          )}
          <ul className="space-y-1.5 max-h-[420px] overflow-y-auto pe-1">
            {visible.map((r) => {
              const { date } = formatDateTime(r.recordedAt);
              const open = playingId === r.id;
              return (
                <li key={r.id} className={`rounded-lg border px-2.5 py-2 space-y-2 ${open ? 'bg-white/[0.05] border-emerald-500/30' : 'bg-white/[0.03] border-white/10'}`}>
                  <div className="flex items-center gap-2">
                    <button onClick={() => { touchLearner(); setPlayingId(open ? null : r.id); }} className="btn-icon shrink-0"
                      title={open ? t(language, 'close') : t(language, 'play')} aria-label={open ? t(language, 'close') : t(language, 'play')} aria-expanded={open}>
                      {open ? <X className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-white truncate">{r.title}</div>
                      <div className="text-[11px] text-slate-400 font-mono truncate">{date} · {formatDuration(r.durationSec)}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <StatusChip rec={r} language={language} />
                      {r.locked && <span className="inline-flex items-center gap-1 text-[11px] text-amber-300" title={t(language, 'lockedReason')}><Lock className="w-3 h-3" aria-hidden /><span className="hidden sm:inline">{t(language, 'locked')}</span></span>}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button onClick={() => act(r.id, async () => { openPracticeStudio((await createPracticeFromRecording(r.id)).id); })} disabled={busyId === r.id}
                        className="btn-icon" title={t(language, 'addAnotherTrack')} aria-label={t(language, 'addAnotherTrack')}>
                        {busyId === r.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Layers className="w-4 h-4" />}
                      </button>
                      <button onClick={() => setConfirmDelete(r)} disabled={r.locked || busyId === r.id}
                        title={r.locked ? t(language, 'lockedReason') : t(language, 'delete')} aria-label={t(language, 'delete')}
                        className="btn-danger-soft btn-icon">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {r.status === 'GRADED' && r.remark && (
                    <div className="text-xs text-amber-100 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1.5">
                      <strong className="text-amber-300">{t(language, 'remark')}:</strong> {r.remark}
                    </div>
                  )}

                  {open && <SignedAudio type="student" id={r.id} autoPlay />}
                </li>
              );
            })}
            {visible.length === 0 && items.length > 0 && <li className="text-sm text-slate-500 py-4 text-center">{t(language, 'noRecordings')}</li>}
          </ul>
        </>
      )}

      {confirmDelete && (
        <ConfirmDialog
          language={language}
          danger
          message={t(language, 'confirmDeleteRec')}
          confirmLabel={t(language, 'delete')}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => { const r = confirmDelete; setConfirmDelete(null); if (playingId === r.id) setPlayingId(null); void act(r.id, () => deleteMyRecording(r.id)); }}
        />
      )}
    </div>
  );
};
