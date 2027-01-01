import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AudioWaveform, Search, Save, Loader2, ClipboardCheck, CheckCircle2, RefreshCw, Trash2 } from 'lucide-react';
import { Language } from '../../types';
import { t } from '../../i18n';
import { deletePracticeTrack, getPlaybackUrl } from '../../services/api';
import { PracticeSession, listPracticeSessions, getPracticeSession, reviewPracticeSession, deletePracticeSession, getTrackUrl, isNewTake } from '../../services/practiceApi';
import { formatDateTime } from '../../services/recorder';
import { socket } from '../../services/socket';
import { MultitrackView, NewTakeChip } from '../common/MultitrackView';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { PracticeStatusChip } from '../student/PracticeStudio';

type Filter = 'PENDING' | 'REVIEWED' | 'ALL';

// Professor side of the Practice Studio: list of submitted sessions + read-only
// multitrack view (volume/mute/solo are local only) + review form + delete.
export const PracticeReview: React.FC<{ language: Language }> = ({ language }) => {
  const [filter, setFilter] = useState<Filter>('PENDING');
  const [items, setItems] = useState<PracticeSession[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<PracticeSession | null>(null);
  const [marks, setMarks] = useState('');
  const [maxMarks, setMaxMarks] = useState('10');
  const [remark, setRemark] = useState('');
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<PracticeSession | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setItems(await listPracticeSessions(filter)); setError(null); }
    catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }, [filter]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const refresh = () => { void load(); };
    // 'connect': news during an outage never arrived.
    const news = ['practice:submitted', 'practice:removed', 'practice:updated', 'connect'];
    news.forEach((name) => socket.on(name, refresh));
    return () => { news.forEach((name) => socket.off(name, refresh)); };
  }, [load]);

  // The session that is currently open: reload it when the student added/removed a track, close it when it was deleted.
  useEffect(() => {
    const onUpdated = (p?: { sessionId?: string }) => {
      if (!selectedId || p?.sessionId !== selectedId) return;
      getPracticeSession(selectedId).then((s) => setDetail((d) => (d && d.id === s.id ? s : d))).catch(() => {});
    };
    const onRemoved = (p?: { id?: string }) => { if (p?.id === selectedId) setSelectedId(null); };
    socket.on('practice:updated', onUpdated);
    socket.on('practice:removed', onRemoved);
    return () => { socket.off('practice:updated', onUpdated); socket.off('practice:removed', onRemoved); };
  }, [selectedId]);

  // Fetch the full session (with tracks) whenever another one is picked
  useEffect(() => {
    if (!selectedId) { setDetail(null); return; }
    let alive = true;
    setDetail(null);
    getPracticeSession(selectedId)
      .then((s) => {
        if (!alive) return;
        setDetail(s);
        setMarks(s.marks != null ? String(s.marks) : '');
        setMaxMarks(String(s.maxMarks || 10));
        setRemark(s.remark || '');
        setError(null);
      })
      .catch((e) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [selectedId]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((r) =>
      (r.learner?.name || '').toLowerCase().includes(q) || (r.learner?.rollNo || '').toLowerCase().includes(q) || (r.title || '').toLowerCase().includes(q)
      || (r.cabinNumber != null && [String(r.cabinNumber), String(r.cabinNumber).padStart(2, '0'), `cabin ${r.cabinNumber}`].includes(q)));
  }, [items, query]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setSaving(true);
    setError(null);
    try {
      const s = await reviewPracticeSession(detail.id, { remark, marks: marks === '' ? null : Number(marks), maxMarks: Number(maxMarks) || 10 });
      setDetail((d) => (d && d.id === s.id ? s : d)); // its tracks too: none of them is new any more
      setFlash(t(language, 'psReviewSaved'));
      setTimeout(() => setFlash(null), 3500);
      void load();
    } catch (err: any) { setError(err.message); }
    finally { setSaving(false); }
  };

  const remove = async () => {
    const s = confirmDelete;
    setConfirmDelete(null);
    if (!s) return;
    try {
      await deletePracticeSession(s.id);
      setSelectedId((id) => (id === s.id ? null : id));
      void load();
    } catch (e: any) { setError(e.message); }
  };

  const removeTrack = async (sessionId: string, trackId: string) => {
    await deletePracticeTrack(trackId); // a failure is shown by the track view
    const s = await getPracticeSession(sessionId).catch(() => null);
    if (s) setDetail((d) => (d && d.id === s.id ? s : d));
    void load(); // without its last track the session leaves the list
  };

  const tab = (f: Filter, label: string) => (
    <button onClick={() => { setFilter(f); setSelectedId(null); }} aria-pressed={filter === f}>{label}</button>
  );

  const reference = detail?.referenceMediaId && detail.referenceKind
    ? { id: detail.referenceMediaId, title: detail.referenceTitle || t(language, 'psReference'), kind: detail.referenceKind }
    : null;

  return (
    <>
      <div className="px-5 py-3 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
        <div className="segmented">
          {tab('PENDING', t(language, 'pending'))}
          {tab('REVIEWED', t(language, 'psReviewed'))}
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

      <div className="flex-1 grid grid-cols-1 md:grid-cols-[18rem_1fr] min-h-0">
        <ul className="overflow-y-auto border-e border-white/10 divide-y divide-white/5">
          {visible.length === 0 && !loading && <li className="p-8 text-center text-sm text-slate-500">{t(language, 'psNoPractice')}</li>}
          {visible.map((r) => {
            const d = formatDateTime(r.submittedAt);
            const active = r.id === selectedId;
            return (
              <li key={r.id}>
                <button onClick={() => setSelectedId(r.id)} aria-current={active ? 'true' : undefined} className={`w-full text-start px-4 py-3 transition-colors border-s-2 ${active ? 'bg-white/5 border-emerald-400' : 'hover:bg-white/[0.03] border-transparent'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-white truncate">{r.learner?.name}</span>
                    <PracticeStatusChip status={r.status} language={language} marks={r.marks} maxMarks={r.maxMarks} />
                  </div>
                  <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-400">
                    <span className="font-mono text-emerald-300">{r.learner?.rollNo}</span>
                    {r.cabinNumber && <span className="font-mono">· C-{String(r.cabinNumber).padStart(2, '0')}</span>}
                    {r.tracks?.some((tr) => isNewTake(r, tr)) && <NewTakeChip language={language} />}
                  </div>
                  <div className="text-xs text-slate-300 truncate mt-1">{r.title}</div>
                  {r.referenceTitle && <div className="text-[11px] text-slate-400 truncate">{t(language, 'psProfessor')}: {r.referenceTitle}</div>}
                  <div className="flex gap-3 mt-1 text-[11px] text-slate-500 font-mono">
                    <span>{r.tracks?.length ?? 0} {t(language, 'psTracks')}</span><span>{d.date} {d.time}</span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>

        <div className="overflow-y-auto p-5 min-w-0">
          {!selectedId ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-slate-500 gap-3">
              <AudioWaveform className="w-10 h-10 text-slate-600" aria-hidden />
              <p className="text-sm">{t(language, 'psSelectSession')}</p>
            </div>
          ) : !detail ? (
            error ? <div className="text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2" role="alert">{error}</div>
              : <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-emerald-400" /></div>
          ) : (
            <div className="space-y-5">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-semibold text-white">{detail.learner?.name}</h3>
                  <span className="status-badge status-online">{t(language, 'rollNo')} {detail.learner?.rollNo}</span>
                  {detail.cabinNumber && <span className="status-badge status-offline">{t(language, 'cabin')} {String(detail.cabinNumber).padStart(2, '0')}</span>}
                  <PracticeStatusChip status={detail.status} language={language} marks={detail.marks} maxMarks={detail.maxMarks} />
                </div>
                <p className="text-sm text-slate-300 mt-1">{detail.title}</p>
              </div>

              <MultitrackView
                key={detail.id}
                language={language}
                reference={reference}
                tracks={detail.tracks || []}
                readOnly
                isNew={(tr) => isNewTake(detail, tr)}
                resolveReferenceUrl={(id) => getPlaybackUrl('media', id)}
                resolveTrackUrl={(id) => getTrackUrl(id, false)}
                onDelete={(id) => removeTrack(detail.id, id)}
                deleteText={t(language, 'media.confirmDeleteTrack')}
              />

              <form onSubmit={save} className="glass-panel p-4 space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-100"><ClipboardCheck className="w-4 h-4 text-slate-400" aria-hidden />{t(language, 'marks')}</div>
                <div className="flex items-center gap-2">
                  <input type="number" min={0} max={Number(maxMarks) || 10} step={0.5} value={marks} onChange={(e) => setMarks(e.target.value)}
                    className="input w-24 text-center text-lg font-semibold" aria-label={t(language, 'marks')} />
                  <span className="text-sm text-slate-400">{t(language, 'outOf')}</span>
                  <input type="number" min={1} max={100} value={maxMarks} onChange={(e) => setMaxMarks(e.target.value)}
                    className="input w-20 text-center" aria-label={t(language, 'media.maxMarks')} />
                </div>
                <textarea value={remark} onChange={(e) => setRemark(e.target.value)} maxLength={1000} rows={3} placeholder={t(language, 'remarkPlaceholder')}
                  className="input py-2 h-auto" aria-label={t(language, 'remarkPlaceholder')} />
                <button type="submit" disabled={saving} className="btn-primary">
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Save className="w-4 h-4" aria-hidden />}<span>{t(language, 'psSaveReview')}</span>
                </button>
                {error && <div className="text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2" role="alert">{error}</div>}
              </form>

              <button onClick={() => setConfirmDelete(detail)} className="btn-danger-soft btn-sm">
                <Trash2 className="w-3.5 h-3.5" aria-hidden /><span>{t(language, 'delete')}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {confirmDelete && (
        <ConfirmDialog language={language} danger message={t(language, 'media.confirmDeletePractice')} confirmLabel={t(language, 'delete')}
          onCancel={() => setConfirmDelete(null)} onConfirm={() => void remove()} />
      )}
    </>
  );
};
