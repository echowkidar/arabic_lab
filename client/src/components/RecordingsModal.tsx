import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Recording, Language } from '../types';
import { X, Clapperboard, Play, Trash2, Download, Clock, HardDrive, User, Pencil, Check, Search, CalendarDays, Loader2 } from 'lucide-react';
import { deleteRecording, updateRecording, getPlaybackUrl } from '../services/api';
import { formatDuration, formatDateTime } from '../services/recorder';
import { ensureFiniteDuration, safeDuration } from '../services/mediaDuration';
import { t, tf } from '../i18n';

interface RecordingsModalProps {
  recordings: Recording[];
  onClose: () => void;
  onRefresh: () => void;
  language: Language;
}

const formatSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

export const RecordingsModal: React.FC<RecordingsModalProps> = ({ recordings, onClose, onRefresh, language }) => {
  const [selectedId, setSelectedId] = useState<string | null>(recordings[0]?.id ?? null);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Lengths measured in the player for recordings saved without one (browser WebM).
  const [measured, setMeasured] = useState<Record<string, number>>({});
  const videoRef = useRef<HTMLVideoElement | null>(null);
  // Recordings are served through short-lived signed links (no public file URLs).
  const [playUrl, setPlayUrl] = useState<string | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);

  const selected = recordings.find((r) => r.id === selectedId) || null;
  const lengthOf = (r: Recording) => safeDuration(r.durationSec, measured[r.id]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return recordings;
    return recordings.filter((r) => (r.title || '').toLowerCase().includes(q) || (r.student?.name || '').toLowerCase().includes(q));
  }, [recordings, query]);

  // The list is refreshed when the modal opens: select the first recording once it arrives
  // (and again if the selected one was deleted).
  useEffect(() => {
    if (!recordings.some((r) => r.id === selectedId)) setSelectedId(recordings[0]?.id ?? null);
  }, [recordings, selectedId]);
  useEffect(() => { setEditing(false); setError(null); }, [selectedId]);
  useEffect(() => {
    let alive = true;
    setPlayUrl(null); setUrlError(null);
    if (!selectedId) return;
    getPlaybackUrl('recording', selectedId)
      .then((u) => { if (alive) setPlayUrl(u); })
      .catch((e: unknown) => { if (alive) setUrlError(e instanceof Error ? e.message : t(language, 'cannotPlayFile')); });
    return () => { alive = false; };
  }, [selectedId, language]);
  const downloadUrl = playUrl ? `${playUrl}${playUrl.includes('?') ? '&' : '?'}download=1` : null;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !editing) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, onClose]);

  const onLoaded = async () => {
    const el = videoRef.current;
    const rec = selected;
    if (!el || !rec || rec.durationSec > 0) return;
    const d = await ensureFiniteDuration(el);
    if (d > 0) {
      setMeasured((m) => ({ ...m, [rec.id]: d }));
      updateRecording(rec.id, { durationSec: d }).catch(() => { /* shown locally anyway */ });
    }
  };

  const startRename = () => { if (!selected) return; setDraft(selected.title); setEditing(true); setError(null); };
  const saveRename = async () => {
    if (!selected) return;
    const title = draft.trim();
    if (!title || title === selected.title) { setEditing(false); return; }
    setSaving(true);
    try {
      await updateRecording(selected.id, { title });
      setEditing(false);
      onRefresh();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t(language, 'staff.recRenameFailed'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm(t(language, 'staff.recConfirmDelete'))) return;
    try {
      await deleteRecording(id);
      if (selectedId === id) setSelectedId(recordings.find((r) => r.id !== id)?.id ?? null);
      onRefresh();
    } catch (e) {
      console.error('Delete error:', e);
    }
  };

  return (
    <div className="modal-backdrop">
      <div role="dialog" aria-modal="true" aria-labelledby="rec-title" className="glass-panel-elevated w-full max-w-6xl h-[min(88vh,820px)] flex flex-col overflow-hidden relative">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-4">
          <div>
            <h2 id="rec-title" className="text-base font-semibold text-white">{t(language, 'staff.recTitle')}</h2>
            <p className="text-sm text-slate-400">{tf(language, 'staff.recCount', { n: recordings.length })}</p>
          </div>
          <button onClick={onClose} className="btn-icon" title={t(language, 'close')} aria-label={t(language, 'close')}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 flex-1 min-h-0">
          {/* Player */}
          <div className="md:col-span-7 p-4 flex flex-col gap-3 min-h-0 overflow-y-auto border-b md:border-b-0 md:border-e border-white/10">
            {selected ? (
              <>
                <div className="aspect-video bg-black rounded-xl overflow-hidden ring-1 ring-white/10">
                  {playUrl ? (
                    <video key={selected.id} ref={videoRef} src={playUrl} controls
                      onLoadedMetadata={() => void onLoaded()} className="w-full h-full object-contain" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-sm text-slate-400 gap-2">
                      {urlError ? <span className="text-red-300" role="alert">{urlError}</span> : <><Loader2 className="w-4 h-4 animate-spin" aria-hidden />{t(language, 'psLoadingAudio')}</>}
                    </div>
                  )}
                </div>

                <div className="glass-panel p-4 space-y-3">
                  {editing ? (
                    <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void saveRename(); }}>
                      <input autoFocus value={draft} maxLength={160} onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setEditing(false); } }}
                        className="input" aria-label={t(language, 'staff.recNameLabel')} placeholder={t(language, 'staff.recNamePlaceholder')} />
                      <button type="submit" disabled={saving} className="btn-primary btn-sm"><Check className="w-3.5 h-3.5" aria-hidden />{t(language, 'save')}</button>
                      <button type="button" onClick={() => setEditing(false)} className="btn-ghost btn-sm">{t(language, 'cancel')}</button>
                    </form>
                  ) : (
                    <div className="flex items-start gap-2">
                      <h3 className="text-[15px] font-semibold text-slate-100 flex-1 min-w-0 break-words">{selected.title}</h3>
                      <button onClick={startRename} className="btn-outline btn-sm shrink-0" title={t(language, 'psRename')}>
                        <Pencil className="w-3.5 h-3.5 text-slate-400" aria-hidden />{t(language, 'psRename')}
                      </button>
                    </div>
                  )}
                  {error && <p className="text-xs text-red-300" role="alert">{error}</p>}

                  <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-slate-400">
                    <span className="flex items-center gap-1.5"><CalendarDays className="w-3.5 h-3.5 text-slate-500" aria-hidden />
                      {formatDateTime(selected.createdAt).date} · {formatDateTime(selected.createdAt).time}</span>
                    <span className="flex items-center gap-1.5 tabular-nums"><Clock className="w-3.5 h-3.5 text-slate-500" aria-hidden />{formatDuration(lengthOf(selected))}</span>
                    <span className="flex items-center gap-1.5"><HardDrive className="w-3.5 h-3.5 text-slate-500" aria-hidden />{formatSize(selected.sizeBytes)}</span>
                    <span className="flex items-center gap-1.5 min-w-0"><User className="w-3.5 h-3.5 text-slate-500" aria-hidden />
                      <span className="truncate">{selected.student?.name || t(language, 'staff.recGeneral')}</span></span>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
                    <a href={downloadUrl || undefined} aria-disabled={!downloadUrl} download className="btn-outline btn-sm">
                      <Download className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" /><span>{t(language, 'staff.recDownload')}</span>
                    </a>
                    <button onClick={() => handleDelete(selected.id)} className="btn-danger-soft btn-sm">
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /><span>{t(language, 'delete')}</span>
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-16 text-slate-500">
                <Clapperboard className="w-12 h-12 mb-2 opacity-40" aria-hidden="true" />
                <p className="text-sm">{t(language, recordings.length ? 'staff.recSelect' : 'staff.recEmpty')}</p>
              </div>
            )}
          </div>

          {/* List */}
          <div className="md:col-span-5 flex flex-col min-h-0">
            <div className="p-4 pb-2 space-y-2">
              <h4 className="text-[11px] font-medium text-slate-500 uppercase tracking-wide">{t(language, 'staff.recListHead')}</h4>
              {recordings.length > 4 && (
                <div className="relative">
                  <Search className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" aria-hidden />
                  <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} className="input !ps-9"
                    placeholder={t(language, 'staff.recSearch')} aria-label={t(language, 'staff.recSearch')} />
                </div>
              )}
            </div>
            <ul className="flex-1 overflow-y-auto px-4 pb-4 space-y-1.5">
              {recordings.length === 0 && <li className="text-center py-12 text-slate-500 text-sm">{t(language, 'staff.recEmpty')}</li>}
              {visible.map((rec) => {
                const isSelected = selectedId === rec.id;
                const { date, time } = formatDateTime(rec.createdAt);
                return (
                  <li key={rec.id}>
                    <div className={`group flex items-center gap-3 rounded-lg px-2.5 py-2 ring-1 transition-colors ${isSelected ? 'bg-emerald-500/10 ring-emerald-400/40' : 'ring-white/5 hover:bg-white/[0.04]'}`}>
                      <button type="button" onClick={() => setSelectedId(rec.id)} aria-current={isSelected ? 'true' : undefined}
                        className="flex items-center gap-3 flex-1 min-w-0 text-start">
                        <span className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${isSelected ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/5 text-slate-400'}`}>
                          <Play className="w-4 h-4" aria-hidden="true" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-slate-100 truncate" title={rec.title}>{rec.title}</span>
                          <span className="block text-xs text-slate-400 tabular-nums truncate">
                            {date} {time} · {formatDuration(lengthOf(rec))} · {formatSize(rec.sizeBytes)}
                          </span>
                        </span>
                      </button>
                      <button onClick={() => handleDelete(rec.id)} className="btn-icon btn-sm opacity-60 group-hover:opacity-100 hover:!text-red-300"
                        title={t(language, 'staff.recDelete')} aria-label={t(language, 'staff.recDelete')}>
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};
