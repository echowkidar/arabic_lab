import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Layers, Search, Save, Loader2, Award, CheckCircle2, RefreshCw } from 'lucide-react';
import { Language } from '../../types';
import { t } from '../../i18n';
import { getPlaybackUrl } from '../../services/api';
import { PracticeSession, listPracticeSessions, getPracticeSession, reviewPracticeSession, getTrackUrl } from '../../services/practiceApi';
import { formatDateTime } from '../../services/recorder';
import { socket } from '../../services/socket';
import { MultitrackView } from '../common/MultitrackView';
import { PracticeStatusChip } from '../student/PracticeStudio';

type Filter = 'PENDING' | 'REVIEWED' | 'ALL';

// Professor side of the Practice Studio: list of submitted sessions + read-only
// multitrack view (volume/mute/solo are local only) + review form.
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

  const load = useCallback(async () => {
    setLoading(true);
    try { setItems(await listPracticeSessions(filter)); setError(null); }
    catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }, [filter]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const refresh = () => { void load(); };
    socket.on('practice:submitted', refresh);
    socket.on('practice:removed', refresh);
    socket.on('practice:updated', refresh);
    return () => { socket.off('practice:submitted', refresh); socket.off('practice:removed', refresh); socket.off('practice:updated', refresh); };
  }, [load]);

  // A student added/removed a track in the session that is currently open: reload it.
  useEffect(() => {
    const onUpdated = (p?: { sessionId?: string }) => {
      if (!selectedId || p?.sessionId !== selectedId) return;
      getPracticeSession(selectedId).then((s) => setDetail((d) => (d && d.id === s.id ? s : d))).catch(() => {});
    };
    socket.on('practice:updated', onUpdated);
    return () => { socket.off('practice:updated', onUpdated); };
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
      r.learner?.name.toLowerCase().includes(q) || r.learner?.rollNo.toLowerCase().includes(q) || r.title.toLowerCase().includes(q)
      || (r.cabinNumber != null && [String(r.cabinNumber), String(r.cabinNumber).padStart(2, '0'), `cabin ${r.cabinNumber}`].includes(q)));
  }, [items, query]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setSaving(true);
    setError(null);
    try {
      const s = await reviewPracticeSession(detail.id, { remark, marks: marks === '' ? null : Number(marks), maxMarks: Number(maxMarks) || 10 });
      setDetail((d) => (d ? { ...d, ...s, tracks: d.tracks } : d));
      setFlash(t(language, 'psReviewSaved'));
      setTimeout(() => setFlash(null), 3500);
      void load();
    } catch (err: any) { setError(err.message); }
    finally { setSaving(false); }
  };

  const tab = (f: Filter, label: string) => (
    <button onClick={() => { setFilter(f); setSelectedId(null); }}
      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${filter === f ? 'bg-emerald-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}>{label}</button>
  );

  const reference = detail?.referenceMediaId && detail.referenceKind
    ? { id: detail.referenceMediaId, title: detail.referenceTitle || t(language, 'psReference'), kind: detail.referenceKind }
    : null;

  return (
    <>
      <div className="px-6 py-2.5 bg-emerald-950/40 border-b border-emerald-900/40 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 bg-black/40 p-1 rounded-lg border border-emerald-900/50">
          {tab('PENDING', t(language, 'pending'))}
          {tab('REVIEWED', t(language, 'psReviewed'))}
          {tab('ALL', t(language, 'all'))}
        </div>
        <div className="flex items-center gap-2">
          {flash && <span className="text-xs text-emerald-300 flex items-center gap-1 mr-2" role="status"><CheckCircle2 className="w-4 h-4" />{flash}</span>}
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t(language, 'searchStudent')}
              className="pl-8 pr-3 py-1.5 bg-slate-900/90 border border-emerald-900/50 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400 w-64" />
          </div>
          <button onClick={() => void load()} className="btn-icon" title="Refresh"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
        </div>
      </div>

      <div className="flex-1 grid grid-cols-1 md:grid-cols-[18rem_1fr] min-h-0">
        <ul className="overflow-y-auto border-r border-emerald-900/40 divide-y divide-emerald-900/30">
          {visible.length === 0 && !loading && <li className="p-8 text-center text-xs text-slate-500">{t(language, 'psNoPractice')}</li>}
          {visible.map((r) => {
            const d = formatDateTime(r.submittedAt);
            const active = r.id === selectedId;
            return (
              <li key={r.id}>
                <button onClick={() => setSelectedId(r.id)} className={`w-full text-left px-4 py-3 transition-all ${active ? 'bg-emerald-900/40 border-l-4 border-emerald-400' : 'hover:bg-emerald-950/40 border-l-4 border-transparent'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-white truncate">{r.learner?.name}</span>
                    <PracticeStatusChip status={r.status} language={language} marks={r.marks} maxMarks={r.maxMarks} />
                  </div>
                  <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-400">
                    <span className="font-mono text-emerald-300">{r.learner?.rollNo}</span>
                    {r.cabinNumber && <span className="font-mono">· C-{String(r.cabinNumber).padStart(2, '0')}</span>}
                  </div>
                  <div className="text-xs text-slate-300 truncate mt-1">{r.title}</div>
                  {r.referenceTitle && <div className="text-[11px] text-amber-300/80 truncate">{t(language, 'psProfessor')}: {r.referenceTitle}</div>}
                  <div className="flex gap-3 mt-1 text-[10px] text-slate-500 font-mono">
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
              <Layers className="w-12 h-12 text-emerald-900" />
              <p className="text-sm">{t(language, 'psSelectSession')}</p>
            </div>
          ) : !detail ? (
            error ? <div className="text-xs text-red-300 bg-red-950/50 border border-red-500/40 rounded-lg px-3 py-2">{error}</div>
              : <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-emerald-400" /></div>
          ) : (
            <div className="space-y-5">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-xl font-bold text-white">{detail.learner?.name}</h3>
                  <span className="text-xs font-mono px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-500/30">{t(language, 'rollNo')} {detail.learner?.rollNo}</span>
                  {detail.cabinNumber && <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-900 text-slate-300 border border-slate-600/50">{t(language, 'cabin')} {String(detail.cabinNumber).padStart(2, '0')}</span>}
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
                resolveReferenceUrl={(id) => getPlaybackUrl('media', id)}
                resolveTrackUrl={(id) => getTrackUrl(id, false)}
              />

              <form onSubmit={save} className="rounded-xl bg-emerald-950/30 border border-emerald-900/50 p-4 space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold text-amber-300"><Award className="w-4 h-4" />{t(language, 'marks')}</div>
                <div className="flex items-center gap-2">
                  <input type="number" min={0} max={Number(maxMarks) || 10} step={0.5} value={marks} onChange={(e) => setMarks(e.target.value)}
                    className="w-24 bg-slate-900 border border-emerald-900/60 rounded-lg px-3 py-2 text-lg font-bold text-white text-center focus:outline-none focus:border-emerald-400" aria-label={t(language, 'marks')} />
                  <span className="text-sm text-slate-400">{t(language, 'outOf')}</span>
                  <input type="number" min={1} max={100} value={maxMarks} onChange={(e) => setMaxMarks(e.target.value)}
                    className="w-20 bg-slate-900 border border-emerald-900/60 rounded-lg px-3 py-2 text-sm text-white text-center focus:outline-none focus:border-emerald-400" aria-label="Max marks" />
                </div>
                <textarea value={remark} onChange={(e) => setRemark(e.target.value)} maxLength={1000} rows={3} placeholder={t(language, 'remarkPlaceholder')}
                  className="w-full bg-slate-900 border border-emerald-900/60 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400" />
                <button type="submit" disabled={saving} className="btn-gold text-xs py-2 px-4 disabled:opacity-50">
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4 text-black" />}<span>{t(language, 'psSaveReview')}</span>
                </button>
                {error && <div className="text-xs text-red-300 bg-red-950/50 border border-red-500/40 rounded-lg px-3 py-2">{error}</div>}
              </form>
            </div>
          )}
        </div>
      </div>
    </>
  );
};
