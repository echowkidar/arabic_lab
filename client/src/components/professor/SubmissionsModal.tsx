import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X, Inbox, Search, Lock, LockOpen, Trash2, Save, Loader2, ClipboardCheck, CalendarDays, Clock, Timer, CheckCircle2, RefreshCw } from 'lucide-react';
import { Language, StudentRecording } from '../../types';
import { t } from '../../i18n';
import { listSubmissions, gradeRecording, setRecordingLock, deleteSubmission, PendingWork } from '../../services/api';
import { formatDuration, formatDateTime } from '../../services/recorder';
import { socket } from '../../services/socket';
import { SignedAudio } from '../common/SignedAudio';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { StatusChip } from '../student/MyRecordings';
import { PracticeReview } from './PracticeReview';

interface SubmissionsModalProps {
  language: Language;
  pending: PendingWork;
  onClose: () => void;
}

type Filter = 'PENDING' | 'GRADED' | 'ALL';

export const SubmissionsModal: React.FC<SubmissionsModalProps> = ({ language, pending, onClose }) => {
  // Opens where the work is.
  const [section, setSection] = useState<'recordings' | 'practice'>(pending.practice && !pending.recordings ? 'practice' : 'recordings');
  const [filter, setFilter] = useState<Filter>('PENDING');
  const [items, setItems] = useState<StudentRecording[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [marks, setMarks] = useState('');
  const [maxMarks, setMaxMarks] = useState('10');
  const [remark, setRemark] = useState('');
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const playerRef = useRef<HTMLMediaElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setItems(await listSubmissions(filter)); setError(null); }
    catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }, [filter]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const refresh = () => { void load(); };
    // 'connect': news during an outage never arrived.
    const news = ['submission:new', 'submission:removed', 'submissions:changed', 'connect'];
    news.forEach((name) => socket.on(name, refresh));
    return () => { news.forEach((name) => socket.off(name, refresh)); };
  }, [load]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((r) =>
      (r.learner?.name || '').toLowerCase().includes(q)
      || (r.learner?.rollNo || '').toLowerCase().includes(q)
      || (r.title || '').toLowerCase().includes(q)
      || (r.cabinNumber != null && [`cabin ${r.cabinNumber}`, `c-${String(r.cabinNumber).padStart(2, '0')}`, String(r.cabinNumber), String(r.cabinNumber).padStart(2, '0')].includes(q)));
  }, [items, query]);

  const selected = items.find((r) => r.id === selectedId) || null;

  // Load the grade form whenever another submission is picked
  useEffect(() => {
    if (!selected) return;
    setMarks(selected.marks != null ? String(selected.marks) : '');
    setMaxMarks(String(selected.maxMarks || 10));
    setRemark(selected.remark || '');
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  // Keyboard: ↑/↓ move between submissions, Space play/pause (outside inputs)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const i = visible.findIndex((r) => r.id === selectedId);
        const n = e.key === 'ArrowDown' ? Math.min(visible.length - 1, i + 1) : Math.max(0, i - 1);
        if (visible[n]) setSelectedId(visible[n].id);
      } else if (e.key === ' ' && playerRef.current) {
        e.preventDefault();
        const p = playerRef.current;
        if (p.paused) p.play().catch(() => {}); else p.pause();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, selectedId, onClose]);

  const replace = (r: StudentRecording) => setItems((prev) => prev.map((x) => (x.id === r.id ? r : x)));

  const saveGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setSaving(true);
    setError(null);
    try {
      const r = await gradeRecording(selected.id, Number(marks), Number(maxMarks) || 10, remark);
      replace(r);
      setFlash(`${r.learner?.name || ''} · ${r.marks}/${r.maxMarks} — ${t(language, 'gradeSaved')}`);
      setTimeout(() => setFlash(null), 4000);
      // jump to the next pending submission for fast grading
      if (filter === 'PENDING') {
        const i = visible.findIndex((x) => x.id === r.id);
        const nextPending = visible.slice(i + 1).find((x) => x.status !== 'GRADED');
        void load();
        setSelectedId(nextPending ? nextPending.id : r.id);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleLock = async () => {
    if (!selected) return;
    try { replace(await setRecordingLock(selected.id, !selected.locked)); }
    catch (e: any) { setError(e.message); }
  };

  const remove = async () => {
    if (!selected) return;
    setConfirmDelete(false);
    try { await deleteSubmission(selected.id); setSelectedId(null); void load(); }
    catch (e: any) { setError(e.message); }
  };

  const pendingCount = items.filter((r) => r.status !== 'GRADED').length;
  const tab = (f: Filter, label: string) => (
    <button onClick={() => { setFilter(f); setSelectedId(null); }} aria-pressed={filter === f}>{label}</button>
  );

  return (
    <div className="modal-backdrop">
      <div className="glass-panel-elevated w-full max-w-6xl h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-white">{t(language, 'submissions')}</h2>
            <p className="text-sm text-slate-400">{t(language, 'media.keyboardHint')}</p>
          </div>
          <button onClick={onClose} className="btn-icon" title={t(language, 'close')} aria-label={t(language, 'close')}><X className="w-4 h-4" /></button>
        </div>

        {/* Section switch: voice recordings / practice studio sessions */}
        <div className="px-5 py-3 border-b border-white/10">
          <div className="segmented">
            {(['recordings', 'practice'] as const).map((s) => (
              <button key={s} onClick={() => setSection(s)} aria-pressed={section === s}>
                {t(language, s === 'recordings' ? 'psVoiceRecordings' : 'psPracticeSessions')}
                {pending[s] > 0 && <span className="count-chip is-alert">{pending[s]}</span>}
              </button>
            ))}
          </div>
        </div>
        {section === 'practice' ? <PracticeReview language={language} /> : (<>
        {/* Toolbar */}
        <div className="px-5 py-3 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div className="segmented">
            {tab('PENDING', `${t(language, 'pending')}${filter === 'PENDING' && pendingCount ? ` (${pendingCount})` : ''}`)}
            {tab('GRADED', t(language, 'graded'))}
            {tab('ALL', t(language, 'all'))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {flash && <span className="text-sm text-emerald-300 flex items-center gap-1.5 me-2" role="status"><CheckCircle2 className="w-4 h-4" aria-hidden />{flash}</span>}
            <div className="relative">
              <Search aria-hidden className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t(language, 'searchStudent')}
                className="input ps-9 w-64" aria-label={t(language, 'searchStudent')} />
            </div>
            <button onClick={() => void load()} className="btn-icon" title={t(language, 'media.refreshList')} aria-label={t(language, 'media.refreshList')}><RefreshCw aria-hidden className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
          </div>
        </div>

        <div className="flex-1 grid grid-cols-1 md:grid-cols-5 min-h-0">
          {/* List */}
          <ul className="md:col-span-2 overflow-y-auto border-e border-white/10 divide-y divide-white/5">
            {visible.length === 0 && !loading && <li className="p-8 text-center text-sm text-slate-500">{t(language, 'noSubmissions')}</li>}
            {visible.map((r) => {
              const { date, time } = formatDateTime(r.submittedAt || r.recordedAt);
              const active = r.id === selectedId;
              return (
                <li key={r.id}>
                  <button onClick={() => setSelectedId(r.id)} aria-current={active ? 'true' : undefined} className={`w-full text-start px-4 py-3 transition-colors border-s-2 ${active ? 'bg-white/5 border-emerald-400' : 'hover:bg-white/[0.03] border-transparent'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-white truncate">{r.learner?.name}</span>
                      <StatusChip rec={r} language={language} />
                    </div>
                    <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-400">
                      <span className="font-mono text-emerald-300">{r.learner?.rollNo}</span>
                      {r.cabinNumber && <span className="font-mono">· C-{String(r.cabinNumber).padStart(2, '0')}</span>}
                      {r.locked && <Lock className="w-3 h-3 text-amber-300" aria-label={t(language, 'locked')} />}
                    </div>
                    <div className="text-xs text-slate-300 truncate mt-1">{r.title}</div>
                    <div className="flex gap-3 mt-1 text-[11px] text-slate-500 font-mono">
                      <span>{date} {time}</span><span>{formatDuration(r.durationSec)}</span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>

          {/* Detail */}
          <div className="md:col-span-3 overflow-y-auto p-5">
            {!selected ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-slate-500 gap-3">
                <Inbox className="w-10 h-10 text-slate-600" />
                <p className="text-sm">{t(language, 'selectSubmission')}</p>
              </div>
            ) : (
              <div className="space-y-5">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-semibold text-white">{selected.learner?.name}</h3>
                    <span className="status-badge status-online">{t(language, 'rollNo')} {selected.learner?.rollNo}</span>
                    {selected.cabinNumber && <span className="status-badge status-offline">{t(language, 'cabin')} {String(selected.cabinNumber).padStart(2, '0')}</span>}
                  </div>
                  <p className="text-sm text-slate-300 mt-1">{selected.title}</p>
                  <div className="flex flex-wrap gap-4 mt-2 text-xs text-slate-400 font-mono">
                    <span className="flex items-center gap-1"><CalendarDays className="w-3.5 h-3.5" />{formatDateTime(selected.recordedAt).date}</span>
                    <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" />{formatDateTime(selected.recordedAt).time}</span>
                    <span className="flex items-center gap-1"><Timer className="w-3.5 h-3.5" />{formatDuration(selected.durationSec)}</span>
                  </div>
                </div>

                <div className="glass-panel p-4">
                  <SignedAudio language={language} key={selected.id} type="student" id={selected.id} mediaRef={playerRef} />
                </div>

                <form onSubmit={saveGrade} className="glass-panel p-4 space-y-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-100"><ClipboardCheck className="w-4 h-4 text-slate-400" aria-hidden />{t(language, 'marks')}</div>
                  <div className="flex items-center gap-2">
                    <input type="number" min={0} max={Number(maxMarks) || 10} step={0.5} value={marks} onChange={(e) => setMarks(e.target.value)} required
                      className="input w-24 text-center text-lg font-semibold" aria-label={t(language, 'marks')} />
                    <span className="text-sm text-slate-400">{t(language, 'outOf')}</span>
                    <input type="number" min={1} max={100} value={maxMarks} onChange={(e) => setMaxMarks(e.target.value)}
                      className="input w-20 text-center" aria-label={t(language, 'media.maxMarks')} />
                  </div>
                  <textarea value={remark} onChange={(e) => setRemark(e.target.value)} maxLength={500} rows={2} placeholder={t(language, 'remarkPlaceholder')}
                    className="input py-2 h-auto" aria-label={t(language, 'remarkPlaceholder')} />
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="submit" disabled={saving} className="btn-primary">
                      {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Save className="w-4 h-4" aria-hidden />}
                      <span>{selected.status === 'GRADED' ? t(language, 'updateGrade') : t(language, 'saveGrade')}</span>
                    </button>
                  </div>
                </form>

                <div className="flex flex-wrap gap-2">
                  <button onClick={toggleLock} className="btn-outline btn-sm">
                    {selected.locked ? <LockOpen className="w-3.5 h-3.5 text-slate-400" aria-hidden /> : <Lock className="w-3.5 h-3.5 text-slate-400" aria-hidden />}
                    <span>{selected.locked ? t(language, 'unlockForStudent') : t(language, 'lockForStudent')}</span>
                  </button>
                  <button onClick={() => setConfirmDelete(true)} className="btn-danger-soft btn-sm">
                    <Trash2 className="w-3.5 h-3.5" aria-hidden /><span>{t(language, 'delete')}</span>
                  </button>
                </div>

                {error && <div className="text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2" role="alert">{error}</div>}
              </div>
            )}
          </div>
        </div>
        </>)}
      </div>

      {confirmDelete && (
        <ConfirmDialog language={language} danger message={t(language, 'confirmDeleteRec')} confirmLabel={t(language, 'delete')}
          onCancel={() => setConfirmDelete(false)} onConfirm={remove} />
      )}
    </div>
  );
};
