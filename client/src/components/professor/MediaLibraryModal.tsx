import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  X, Library, Upload, Mic, Square, Trash2, Loader2, CheckCircle2, Users, Radio, Play, Pause,
  RotateCcw, Save, Eye, Share2, ScreenShare, Download, Pencil, Check,
} from 'lucide-react';
import { Cabin, Language, MediaItem, MediaShare } from '../../types';
import { t, tf } from '../../i18n';
import {
  listMediaItems, uploadMediaItem, deleteMediaItem, shareMediaItems, listMediaShares, revokeMediaShare, downloadMediaItem, getPlaybackUrl, renameMediaItem,
} from '../../services/api';
import { getMicStream, getScreenStream, mixAudioTracks, stopStream, MixedAudio } from '../../services/mediaCapture';
import { AudioAnalyzer } from '../../services/audioAnalyzer';
import { startAudioRecording, ActiveRecording, formatDuration, formatDateTime, formatSize } from '../../services/recorder';
import { socket } from '../../services/socket';
import { FileKindIcon, FILE_TYPE_LABEL, fileTypeOf } from '../common/FileKindIcon';
import { ensureFiniteDuration, safeDuration } from '../../services/mediaDuration';
import { ConfirmDialog } from '../common/ConfirmDialog';

interface MediaLibraryModalProps {
  cabins: Cabin[];
  language: Language;
  onClose: () => void;
  initialCabins?: number[];
}

const DOC_EXT = /\.(pdf|docx?|pptx?|ppsx?|pps|xlsx?|csv|txt|rtf|odt|odp|ods)$/i;
const DOC_ACCEPT = '.pdf,.doc,.docx,.ppt,.pptx,.pps,.ppsx,.xls,.xlsx,.csv,.txt,.rtf,.odt,.odp,.ods';
const isAVFile = (f: File) => /^(audio|video)\//.test(f.type);
const isAllowedFile = (f: File) => isAVFile(f) || DOC_EXT.test(f.name);

const nameOf = (m: MediaItem) => m.originalName || m.title;
const typeLabel = (m: MediaItem) => FILE_TYPE_LABEL[fileTypeOf(m.kind, m.mimeType, nameOf(m))];

type Tab = 'library' | 'record' | 'share' | 'shared';

function fileDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const el = document.createElement(file.type.startsWith('video/') ? 'video' : 'audio');
    const url = URL.createObjectURL(file);
    const done = (v: number) => { URL.revokeObjectURL(url); resolve(Number.isFinite(v) ? Math.round(v) : 0); };
    el.preload = 'metadata';
    el.onloadedmetadata = () => done(el.duration);
    el.onerror = () => done(0);
    el.src = url;
    setTimeout(() => done(0), 8000);
  });
}

export const MediaLibraryModal: React.FC<MediaLibraryModalProps> = ({ cabins, language, onClose, initialCabins }) => {
  const [tab, setTab] = useState<Tab>('library');
  const [items, setItems] = useState<MediaItem[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [previewId, setPreviewId] = useState<string | null>(null); // document preview
  const [playingId, setPlayingId] = useState<string | null>(null); // inline audio/video player
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [uploading, setUploading] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [confirmDel, setConfirmDel] = useState<MediaItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<'ALL' | 'AUDIO' | 'VIDEO' | 'DOCUMENT'>('ALL');
  const visibleItems = kindFilter === 'ALL' ? items : items.filter((i) => i.kind === kindFilter);
  const targetCabinNum = initialCabins && initialCabins.length === 1 ? initialCabins[0] : null;
  const targetCabin = targetCabinNum != null ? cabins.find((c) => c.cabinNumber === targetCabinNum) : undefined;
  const cabinLabel = initialCabins?.map((n) => `C-${String(n).padStart(2, '0')}`).join(', ');

  const loadItems = useCallback(async () => {
    try { setItems(await listMediaItems()); } catch (e: any) { setError(e.message); }
  }, []);
  useEffect(() => { void loadItems(); }, [loadItems]);

  const showFlash = (m: string) => { setFlash(m); setTimeout(() => setFlash(null), 3000); };

  const uploadFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).filter(isAllowedFile);
    if (!list.length) { setError(t(language, 'uploadTypesError')); return; }
    setError(null);
    for (const f of list) {
      setUploading(f.name);
      try {
        const durationSec = isAVFile(f) ? await fileDuration(f) : 0;
        const m = await uploadMediaItem(f, { title: f.name.replace(/\.[^.]+$/, ''), durationSec, source: 'UPLOAD' });
        setSelected((s) => new Set(s).add(m.id));
      } catch (e: any) {
        setError(`${f.name}: ${e.message}`);
      }
    }
    setUploading(null);
    void loadItems();
  };

  const toggleSel = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const removeItem = async (m: MediaItem) => {
    setConfirmDel(null);
    try {
      await deleteMediaItem(m.id);
      setSelected((s) => { const n = new Set(s); n.delete(m.id); return n; });
      if (previewId === m.id) setPreviewId(null);
      if (playingId === m.id) setPlayingId(null);
      void loadItems();
    } catch (e: any) { setError(e.message); }
  };

  const startRename = (m: MediaItem) => { setRenamingId(m.id); setRenameText(m.title); };
  const saveRename = async (m: MediaItem) => {
    const title = renameText.trim();
    setRenamingId(null);
    if (!title || title === m.title) return;
    try {
      const u = await renameMediaItem(m.id, title);
      setItems((arr) => arr.map((i) => (i.id === m.id ? { ...i, title: u?.title ?? title } : i)));
    } catch (e: any) { setError(e?.message || t(language, 'media.renameFailed')); }
  };
  const shareOne = (m: MediaItem) => { setSelected(new Set([m.id])); setTab('share'); };

  const tabBtn = (id: Tab, icon: React.ReactNode, label: string, badge?: number) => (
    <button onClick={() => setTab(id)} aria-pressed={tab === id}>
      {icon}<span>{label}</span>
      {badge ? <span className="count-chip">{badge}</span> : null}
    </button>
  );

  return (
    <div className="modal-backdrop">
      <div className="glass-panel-elevated w-full max-w-5xl h-[90vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-white">{cabinLabel ? tf(language, 'media.shareHeader', { title: t(language, 'shareFilesTitle'), cabins: cabinLabel }) : t(language, 'mediaLibrary')}</h2>
          </div>
          <button onClick={onClose} className="btn-icon" title={t(language, 'close')} aria-label={t(language, 'close')}><X className="w-4 h-4" /></button>
        </div>

        {cabinLabel && (
          <div className="px-5 py-2.5 bg-emerald-500/10 border-b border-white/10 text-sm text-slate-200 flex flex-wrap items-center gap-x-3 gap-y-1">
            <Share2 className="w-4 h-4 text-emerald-300" aria-hidden />
            <strong className="font-semibold">{t(language, 'sharingTo')} {initialCabins!.length === 1 ? tf(language, 'media.cabinN', { n: String(initialCabins![0]).padStart(2, '0') }) : cabinLabel}{targetCabin?.student?.name ? ` · ${targetCabin.student.name}` : ''}</strong>
            <span className="text-slate-400">{t(language, 'sharingToHint')}</span>
          </div>
        )}

        <div className="px-5 py-3 border-b border-white/10 flex flex-wrap items-center gap-3">
          <div className="segmented">
            {tabBtn('library', <Library className="w-4 h-4" aria-hidden />, t(language, 'library'), items.length)}
            {tabBtn('record', <Mic className="w-4 h-4" aria-hidden />, t(language, 'recordAudio'))}
            {tabBtn('share', <Share2 className="w-4 h-4" aria-hidden />, t(language, 'share'), selected.size)}
            {tabBtn('shared', <Users className="w-4 h-4" aria-hidden />, t(language, 'activeShares'))}
          </div>
          {flash && <span className="ms-auto text-sm text-emerald-300 flex items-center gap-1.5" role="status"><CheckCircle2 className="w-4 h-4" />{flash}</span>}
        </div>

        {error && (
          <div className="mx-5 mt-3 text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2 flex items-center justify-between gap-2" role="alert">
            <span>{error}</span><button onClick={() => setError(null)} className="text-red-200 hover:text-white" title={t(language, 'media.dismiss')} aria-label={t(language, 'media.dismiss')}><X className="w-3.5 h-3.5" aria-hidden /></button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'library' && (
            <div className="space-y-4">
              <label
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => { e.preventDefault(); setDragOver(false); void uploadFiles(e.dataTransfer.files); }}
                className={`flex flex-col items-center justify-center gap-2 p-6 rounded-xl border-2 border-dashed cursor-pointer transition-colors ${dragOver ? 'border-emerald-400 bg-emerald-500/10' : 'border-white/15 hover:border-white/30 bg-white/[0.02]'}`}>
                {uploading ? <Loader2 className="w-6 h-6 text-emerald-400 animate-spin" aria-hidden /> : <Upload className="w-6 h-6 text-slate-400" aria-hidden />}
                <span className="text-sm font-semibold text-slate-100">{uploading ? `${t(language, 'uploading')} ${uploading}` : t(language, 'media.uploadTitle')}</span>
                <span className="text-xs text-slate-400">{t(language, 'media.uploadSub')}</span>
                <input type="file" accept={`audio/*,video/*,${DOC_ACCEPT}`} multiple className="hidden" disabled={!!uploading}
                  onChange={(e) => { if (e.target.files) void uploadFiles(e.target.files); e.target.value = ''; }} />
              </label>

              {items.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-6">{t(language, 'emptyLibrary')}</p>
              ) : (
                <>
                  <div className="segmented">
                    {([['ALL', 'kindAll'], ['AUDIO', 'kindAudio'], ['VIDEO', 'kindVideo'], ['DOCUMENT', 'documents']] as const).map(([k, key]) => (
                      <button key={k} onClick={() => setKindFilter(k)} aria-pressed={kindFilter === k}>{t(language, key)}</button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-400">
                    <span>{tf(language, 'media.nSelected', { n: selected.size })}</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button onClick={() => setSelected(new Set(visibleItems.map((i) => i.id)))} className="btn-ghost btn-sm">{t(language, 'selectAll')}</button>
                      <button onClick={() => setSelected(new Set())} className="btn-ghost btn-sm">{t(language, 'clear')}</button>
                      {selected.size > 0 && <button onClick={() => setTab('share')} className="btn-primary btn-sm"><Share2 className="w-3.5 h-3.5" aria-hidden />{t(language, 'share')} ({selected.size})</button>}
                    </div>
                  </div>
                  <ul className="space-y-2">
                    {visibleItems.map((m) => {
                      const { date, time } = formatDateTime(m.createdAt);
                      const isDoc = m.kind === 'DOCUMENT';
                      const isSel = selected.has(m.id);
                      return (
                        <li key={m.id} className={`rounded-xl border p-3 transition-colors ${isSel ? 'bg-emerald-500/10 border-emerald-500/40' : 'glass-panel'}`}>
                          <div className="flex items-center gap-3">
                            <input type="checkbox" checked={isSel} onChange={() => toggleSel(m.id)} className="w-4 h-4 accent-emerald-500" aria-label={m.title} />
                            <FileKindIcon kind={m.kind} mimeType={m.mimeType} name={nameOf(m)} variant="tile" />
                            <div className="min-w-0 flex-1">
                              {renamingId === m.id ? (
                                <div className="flex items-center gap-2">
                                  <input autoFocus value={renameText} onChange={(e) => setRenameText(e.target.value)} maxLength={120}
                                    onKeyDown={(e) => { if (e.key === 'Enter') void saveRename(m); else if (e.key === 'Escape') setRenamingId(null); }}
                                    className="input" aria-label={t(language, 'media.rename')} />
                                  <button onClick={() => void saveRename(m)} className="btn-primary btn-sm"><Check className="w-3.5 h-3.5" aria-hidden />{t(language, 'save')}</button>
                                  <button onClick={() => setRenamingId(null)} className="btn-ghost btn-sm">{t(language, 'cancel')}</button>
                                </div>
                              ) : (
                                <div className="text-sm text-slate-100 font-semibold truncate">{m.title}</div>
                              )}
                              <div className="flex flex-wrap gap-x-3 text-[11px] text-slate-400 font-mono">
                                <span>{date} {time}</span>
                                {!isDoc && m.durationSec > 0 && <span>{formatDuration(m.durationSec)}</span>}
                                <span>{formatSize(m.sizeBytes)} · {typeLabel(m)}</span>
                                {m.source === 'PROF_RECORDING' && <span className="text-slate-300">{t(language, 'media.yourRecording')}</span>}
                                {!!m._count?.shares && <span className="text-emerald-300">{t(language, 'activeShares')}: {m._count.shares}</span>}
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              {isDoc ? (
                                <button onClick={() => setPreviewId(previewId === m.id ? null : m.id)} aria-pressed={previewId === m.id} className="btn-outline btn-sm">
                                  <Eye className="w-3.5 h-3.5 text-slate-400" aria-hidden />{t(language, previewId === m.id ? 'media.close' : 'media.open')}
                                </button>
                              ) : (
                                <button onClick={() => setPlayingId(playingId === m.id ? null : m.id)} aria-pressed={playingId === m.id} className="btn-outline btn-sm">
                                  {playingId === m.id ? <Pause className="w-3.5 h-3.5 text-slate-400" aria-hidden /> : <Play className="w-3.5 h-3.5 text-slate-400" aria-hidden />}
                                  {t(language, playingId === m.id ? 'pause' : 'play')}
                                </button>
                              )}
                              <button onClick={() => shareOne(m)} className="btn-outline btn-sm"><Share2 className="w-3.5 h-3.5 text-slate-400" aria-hidden />{t(language, 'share')}</button>
                              <button onClick={() => startRename(m)} className="btn-icon btn-sm" title={t(language, 'media.rename')} aria-label={t(language, 'media.rename')}><Pencil className="w-3.5 h-3.5" aria-hidden /></button>
                              {isDoc && <button onClick={() => void downloadMediaItem(m.id).catch((e) => setError(e.message))} className="btn-icon btn-sm" title={t(language, 'download')} aria-label={t(language, 'download')}><Download className="w-3.5 h-3.5" aria-hidden /></button>}
                              <button onClick={() => setConfirmDel(m)} className="btn-icon btn-sm" title={t(language, 'delete')} aria-label={t(language, 'delete')}><Trash2 className="w-3.5 h-3.5" aria-hidden /></button>
                            </div>
                          </div>
                          {!isDoc && playingId === m.id && (
                            <div className="mt-3"><InlinePlayer id={m.id} video={m.kind === 'VIDEO'} language={language} /></div>
                          )}
                          {isDoc && previewId === m.id && (
                            <div className="mt-3">
                              {fileTypeOf(m.kind, m.mimeType, nameOf(m)) === 'pdf' ? <DocFrame id={m.id} language={language} /> : (
                                <div className="flex items-center gap-3 text-xs text-slate-300 bg-black/30 rounded-lg p-3">
                                  <span className="flex-1">{t(language, 'noPreviewDoc')}</span>
                                  <button onClick={() => void downloadMediaItem(m.id).catch((e) => setError(e.message))} className="btn-primary btn-sm"><Download className="w-3.5 h-3.5" aria-hidden />{t(language, 'download')}</button>
                                </div>
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </div>
          )}

          {tab === 'record' && (
            <ProfessorRecorder language={language} onSaved={(m) => { setSelected((s) => new Set(s).add(m.id)); void loadItems(); showFlash(t(language, 'saved')); setTab('library'); }} />
          )}

          {tab === 'share' && (
            <ShareTab language={language} cabins={cabins} initialCabins={initialCabins} items={items.filter((i) => selected.has(i.id))}
              onShared={() => { showFlash(t(language, 'sharedOk')); setSelected(new Set()); void loadItems(); setTab('shared'); }}
              onPickFiles={() => setTab('library')} />
          )}

          {tab === 'shared' && <SharedTab language={language} />}
        </div>
      </div>

      {confirmDel && (
        <ConfirmDialog language={language} danger message={t(language, 'confirmDeleteMedia')} confirmLabel={t(language, 'delete')}
          onCancel={() => setConfirmDel(null)} onConfirm={() => void removeItem(confirmDel)} />
      )}
    </div>
  );
};

// Inline row player (native controls). Recorded WebM reports an Infinite duration, so we probe it.
const InlinePlayer: React.FC<{ id: string; video: boolean; language: Language }> = ({ id, video, language }) => {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let a = true;
    getPlaybackUrl('media', id).then((u) => a && setUrl(u)).catch((e) => a && setErr(e?.message || t(language, 'cannotPlayFile')));
    return () => { a = false; };
  }, [id, language]);
  const onMeta = (e: React.SyntheticEvent<HTMLMediaElement>) => {
    const el = e.currentTarget;
    void ensureFiniteDuration(el).then((d) => { safeDuration(d, el.duration); });
  };
  if (err) return <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2" role="alert">{err}</div>;
  if (!url) return <div className="flex items-center gap-2 text-xs text-slate-400 p-2" role="status"><Loader2 className="w-4 h-4 animate-spin" aria-hidden />{t(language, 'psLoadingAudio')}</div>;
  return video
    ? <video src={url} controls autoPlay playsInline onLoadedMetadata={onMeta} className="w-full max-h-72 rounded-lg bg-black" />
    : <audio src={url} controls autoPlay onLoadedMetadata={onMeta} className="w-full" />;
};

const DocFrame: React.FC<{ id: string; language: Language }> = ({ id, language }) => {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { let a = true; getPlaybackUrl('media', id).then((u) => a && setUrl(u)).catch((e) => a && setErr(e.message)); return () => { a = false; }; }, [id]);
  if (err) return <div className="text-sm text-red-300" role="alert">{err}</div>;
  if (!url) return <div className="flex p-2"><Loader2 className="w-4 h-4 animate-spin text-slate-400" /></div>;
  return <iframe src={url} title={t(language, 'media.preview')} className="w-full h-[60vh] rounded bg-[#fff]" />;
};

// ---------------- Record tab ----------------
const ProfessorRecorder: React.FC<{ language: Language; onSaved: (m: MediaItem) => void }> = ({ language, onSaved }) => {
  const [withDesktop, setWithDesktop] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'recording' | 'review' | 'saving'>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [take, setTake] = useState<{ blob: Blob; url: string; durationSec: number } | null>(null);
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const streams = useRef<MediaStream[]>([]);
  const mixed = useRef<MixedAudio | null>(null);
  const rec = useRef<ActiveRecording | null>(null);
  const analyzer = useRef<AudioAnalyzer | null>(null);
  const timer = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const release = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    analyzer.current?.stop(); analyzer.current = null;
    mixed.current?.stop(); mixed.current = null;
    streams.current.forEach(stopStream); streams.current = [];
    setLevel(0);
  };
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; rec.current?.cancel(); release(); };
  }, []);

  const start = async () => {
    setError(null);
    try {
      const mic = await getMicStream();
      if (!mountedRef.current) { stopStream(mic); return; }
      streams.current.push(mic);
      const tracks = [...mic.getAudioTracks()];
      if (withDesktop) {
        try {
          const scr = await getScreenStream(true);
          if (!mountedRef.current) { stopStream(scr); stopStream(mic); return; }
          streams.current.push(scr);
          scr.getVideoTracks().forEach((v) => v.stop());
          tracks.push(...scr.getAudioTracks());
        } catch { /* desktop audio unavailable - continue with mic */ }
      }
      let source = mic;
      if (tracks.length > 1) {
        mixed.current = mixAudioTracks(tracks);
        if (mixed.current) source = new MediaStream([mixed.current.track]);
      }
      const a = new AudioAnalyzer(); a.start(source, setLevel); analyzer.current = a;
      rec.current = startAudioRecording(source);
      setPhase('recording');
      const t0 = Date.now();
      setElapsed(0);
      timer.current = window.setInterval(() => setElapsed(Math.floor((Date.now() - t0) / 1000)), 250);
    } catch {
      setError(t(language, 'micUnavailable'));
    }
  };

  const stop = async () => {
    const r = rec.current; rec.current = null;
    if (!r) return;
    const res = await r.stop();
    release();
    setTake({ ...res, url: URL.createObjectURL(res.blob) });
    setPhase('review');
  };

  const discard = () => { if (take) URL.revokeObjectURL(take.url); setTake(null); setTitle(''); setPhase('idle'); };

  const save = async () => {
    if (!take) return;
    setPhase('saving');
    try {
      const m = await uploadMediaItem(take.blob, {
        title: title.trim() || tf(language, 'media.profRecordingTitle', { date: new Date().toLocaleString() }),
        durationSec: take.durationSec, source: 'PROF_RECORDING', filename: `prof-${Date.now()}.webm`,
      });
      URL.revokeObjectURL(take.url);
      setTake(null); setTitle(''); setPhase('idle');
      onSaved(m);
    } catch (e: any) { setError(e.message); setPhase('review'); }
  };

  return (
    <div className="max-w-xl mx-auto space-y-5">
      {phase === 'idle' && (
        <div className="flex flex-col items-center gap-4 py-6">
          <div className="w-full">
            <label className="field-label" htmlFor="rec-title-idle">{t(language, 'media.titleLabel')}</label>
            <input id="rec-title-idle" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder={t(language, 'media.recTitlePlaceholder')} className="input" />
            <p className="text-xs text-slate-500 mt-1">{t(language, 'media.recTitleHint')}</p>
          </div>
          <button onClick={start} className="btn-danger btn-lg"><Mic className="w-4 h-4" aria-hidden />{t(language, 'startRecording')}</button>
          <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
            <input type="checkbox" checked={withDesktop} onChange={(e) => setWithDesktop(e.target.checked)} className="w-4 h-4 accent-emerald-500" />
            <ScreenShare className="w-4 h-4 text-slate-400" aria-hidden />{t(language, 'includeDesktopAudio')}
          </label>
        </div>
      )}
      {phase === 'recording' && (
        <div className="flex flex-col items-center gap-4 py-6">
          <div className="flex items-center gap-2 text-red-400 font-bold"><span className="rec-dot" />{t(language, 'recording')}</div>
          <div className="text-5xl font-mono font-semibold text-white tabular-nums">{formatDuration(elapsed)}</div>
          <div className="vu-meter-bar w-full max-w-sm"><div className="vu-meter-fill bg-emerald-400" style={{ width: `${level}%` }} /></div>
          <button onClick={() => void stop()} className="btn-danger btn-lg"><Square className="w-4 h-4" aria-hidden />{t(language, 'stopRecording')}</button>
        </div>
      )}
      {(phase === 'review' || phase === 'saving') && take && (
        <div className="space-y-3">
          <div>
            <label className="field-label" htmlFor="rec-title">{t(language, 'media.titleLabel')}</label>
            <input id="rec-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder={t(language, 'media.recTitlePlaceholder')} className="input" />
          </div>
          <div className="text-xs text-slate-400">{t(language, 'duration')}: <strong className="text-white font-mono">{formatDuration(take.durationSec)}</strong></div>
          <audio src={take.url} controls className="w-full" />
          <div className="flex flex-wrap gap-2">
            <button onClick={save} disabled={phase === 'saving'} className="btn-primary">
              {phase === 'saving' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" aria-hidden />}{t(language, 'saveToLibrary')}
            </button>
            <button onClick={() => { const keep = title; discard(); setTitle(keep); void start(); }} disabled={phase === 'saving'} className="btn-outline"><RotateCcw className="w-4 h-4 text-slate-400" aria-hidden />{t(language, 'reRecord')}</button>
            <button onClick={discard} disabled={phase === 'saving'} className="btn-ghost"><Trash2 className="w-4 h-4" aria-hidden />{t(language, 'discard')}</button>
          </div>
        </div>
      )}
      {error && <div className="text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2" role="alert">{error}</div>}
    </div>
  );
};

// ---------------- Share tab ----------------
const ShareTab: React.FC<{ language: Language; cabins: Cabin[]; initialCabins?: number[]; items: MediaItem[]; onShared: () => void; onPickFiles: () => void }> = ({ language, cabins, initialCabins, items, onShared, onPickFiles }) => {
  const [target, setTarget] = useState<'ALL' | 'CABINS'>(initialCabins?.length ? 'CABINS' : 'ALL');
  const [picked, setPicked] = useState<Set<number>>(new Set(initialCabins || []));
  const [mode, setMode] = useState<'student' | 'synced'>('student');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (items.length === 0) {
    return (
      <div className="text-center py-10 space-y-3">
        <p className="text-sm text-slate-400">{t(language, 'selectFilesFirst')}</p>
        <button onClick={onPickFiles} className="btn-outline"><Library className="w-4 h-4 text-slate-400" aria-hidden />{t(language, 'library')}</button>
      </div>
    );
  }

  const toggle = (n: number) => setPicked((p) => { const s = new Set(p); if (s.has(n)) s.delete(n); else s.add(n); return s; });
  const allDocs = items.every((i) => i.kind === 'DOCUMENT');
  const onlineNums = cabins.filter((c) => c.online).map((c) => c.cabinNumber);

  const share = async () => {
    setBusy(true); setError(null);
    try { await shareMediaItems(items.map((i) => i.id), target, [...picked], allDocs ? 'student' : mode); onShared(); }
    catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  };

  const card = (active: boolean) => `flex-1 min-w-[12rem] text-start p-3 rounded-xl border transition-colors ${active ? 'bg-emerald-500/10 border-emerald-500/50' : 'glass-panel hover:border-white/20'}`;

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      <section>
        <h4 className="field-label">{t(language, 'selectedFiles')} ({items.length})</h4>
        <div className="flex flex-wrap gap-2">
          {items.map((m) => (
            <span key={m.id} className="text-xs px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-slate-200 flex items-center gap-1.5">
              <FileKindIcon kind={m.kind} mimeType={m.mimeType} name={nameOf(m)} size="sm" />{m.title}<span className="text-slate-500">{typeLabel(m)}</span>
            </span>
          ))}
        </div>
      </section>

      <section>
        <h4 className="field-label">{t(language, 'sendTo')}</h4>
        <div className="flex flex-wrap gap-3">
          <button onClick={() => setTarget('ALL')} aria-pressed={target === 'ALL'} className={card(target === 'ALL')}>
            <div className="text-sm font-semibold text-slate-100 flex items-center gap-2"><Users className="w-4 h-4 text-slate-400" />{t(language, 'allCabins')}</div>
            <div className="text-xs text-slate-400 mt-0.5">25 · {onlineNums.length} {t(language, 'online')}</div>
          </button>
          <button onClick={() => setTarget('CABINS')} aria-pressed={target === 'CABINS'} className={card(target === 'CABINS')}>
            <div className="text-sm font-semibold text-slate-100 flex items-center gap-2"><Users className="w-4 h-4 text-slate-400" />{t(language, 'selectedCabins')}</div>
            <div className="text-xs text-slate-400 mt-0.5">{picked.size} / 25</div>
          </button>
        </div>
        {target === 'CABINS' && (
          <div className="mt-3 space-y-2">
            <div className="flex flex-wrap gap-2">
              <button onClick={() => setPicked(new Set(onlineNums))} className="btn-ghost btn-sm">{t(language, 'online')} ({onlineNums.length})</button>
              <button onClick={() => setPicked(new Set(Array.from({ length: 25 }, (_, i) => i + 1)))} className="btn-ghost btn-sm">{t(language, 'selectAll')}</button>
              <button onClick={() => setPicked(new Set())} className="btn-ghost btn-sm">{t(language, 'clear')}</button>
            </div>
            <div className="grid grid-cols-5 sm:grid-cols-7 md:grid-cols-9 gap-1.5">
              {Array.from({ length: 25 }, (_, i) => i + 1).map((n) => {
                const c = cabins.find((x) => x.cabinNumber === n);
                const on = picked.has(n);
                return (
                  <button key={n} onClick={() => toggle(n)} title={c?.student?.name || tf(language, 'media.cabinN', { n })} aria-pressed={on}
                    className={`relative py-2 rounded-lg border text-xs font-mono font-semibold transition-colors ${on ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-100' : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white hover:border-white/20'}`}>
                    C-{String(n).padStart(2, '0')}
                    <span className={`absolute top-1 end-1 w-1.5 h-1.5 rounded-full ${c?.online ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {!allDocs && <section>
        <h4 className="field-label">{t(language, 'playbackControl')}</h4>
        <div className="flex flex-wrap gap-3">
          <button onClick={() => setMode('student')} aria-pressed={mode === 'student'} className={card(mode === 'student')}>
            <div className="text-sm font-semibold text-slate-100">{t(language, 'selfPaced')}</div>
            <div className="text-xs text-slate-400 mt-0.5">{t(language, 'studentControls')}</div>
          </button>
          <button onClick={() => setMode('synced')} aria-pressed={mode === 'synced'} className={card(mode === 'synced')}>
            <div className="text-sm font-semibold text-slate-100 flex items-center gap-1.5"><Radio className="w-4 h-4 text-slate-400" />{t(language, 'teacherLed')}</div>
            <div className="text-xs text-slate-400 mt-0.5">{t(language, 'teacherControls')}</div>
          </button>
        </div>
      </section>}

      {error && <div className="text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2" role="alert">{error}</div>}

      <button onClick={share} disabled={busy || (target === 'CABINS' && picked.size === 0)} className="btn-primary btn-lg w-full">
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Share2 className="w-4 h-4" aria-hidden />}
        {tf(language, 'media.shareNowTo', { target: target === 'ALL' ? t(language, 'allCabins') : tf(language, 'media.nCabinsSelected', { n: picked.size }) })}
      </button>
    </div>
  );
};

// ---------------- Shared-now tab ----------------
type LedAction = 'play' | 'pause' | 'seek' | 'stop';
interface LedState { mediaId: string; action: 'play' | 'pause'; time: number; at: number }
const ledTargets = (s: MediaShare): 'ALL' | number[] => (s.targetType === 'ALL' ? 'ALL' : (s.cabins || []));
const emitLed = (s: MediaShare, action: LedAction, time: number) =>
  socket.emit('media:control', { targets: ledTargets(s), mediaId: s.mediaId, action, time });

// Teacher-led preview: the media element is the single source of truth. Every real play / pause /
// seek / end on it (native controls or our buttons) is relayed to the students exactly once.
const TeacherLedPlayer: React.FC<{
  language: Language; share: MediaShare; initial?: LedState; onAction: (a: LedAction) => void;
}> = ({ language, share, initial, onAction }) => {
  const elRef = useRef<HTMLMediaElement | null>(null);
  const muteRef = useRef(false);
  const probeRef = useRef(false); // duration probe seeks the element: never relay that
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const initialRef = useRef(initial);
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;
  const isVideo = share.media.kind === 'VIDEO';

  useEffect(() => {
    let alive = true;
    getPlaybackUrl('media', share.mediaId)
      .then((u) => { if (alive) setUrl(u); })
      .catch((e) => { if (alive) setError(e?.message || t(language, 'cannotPlayFile')); });
    return () => { alive = false; };
  }, [share.mediaId, language]);

  useEffect(() => {
    const el = elRef.current;
    if (!el || !url) return;
    let alive = true;
    const mute = (ms: number) => { muteRef.current = true; window.setTimeout(() => { muteRef.current = false; }, ms); };
    const send = (a: LedAction) => { if (alive && !muteRef.current && !probeRef.current) { emitLed(share, a, a === 'stop' ? 0 : el.currentTime || 0); onActionRef.current(a); } };
    const onPlay = () => { setPlaying(true); send('play'); };
    const onPause = () => { setPlaying(false); if (!el.ended) send('pause'); };
    const onSeeked = () => send('seek');
    const onEnded = () => { setPlaying(false); send('stop'); };
    const applyInitial = () => {
      // panel opened while students are already listening: join their position
      const st = initialRef.current;
      initialRef.current = undefined;
      if (!st) return;
      mute(800);
      const t0 = st.action === 'play' ? st.time + (performance.now() - st.at) / 1000 : st.time;
      if (Number.isFinite(t0)) el.currentTime = Math.min(t0, safeDuration(el.duration) || t0);
      if (st.action === 'play') el.play().catch(() => {});
    };
    const onMeta = () => {
      if (probeRef.current) return;
      probeRef.current = true;
      void ensureFiniteDuration(el).then(() => {
        // the restore-seek fires 'seeked' shortly after resolving; keep ignoring it briefly
        window.setTimeout(() => { probeRef.current = false; }, 600);
        if (alive) applyInitial();
      });
    };
    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    el.addEventListener('seeked', onSeeked);
    el.addEventListener('ended', onEnded);
    el.addEventListener('loadedmetadata', onMeta);
    if (el.readyState >= 1) onMeta();
    return () => {
      alive = false;
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('seeked', onSeeked);
      el.removeEventListener('ended', onEnded);
      el.removeEventListener('loadedmetadata', onMeta);
    };
  }, [url, share]);

  const play = () => { elRef.current?.play().catch(() => {}); };
  const pause = () => { elRef.current?.pause(); };
  const stop = () => {
    const el = elRef.current;
    if (el) {
      muteRef.current = true;
      el.pause();
      el.currentTime = 0;
      window.setTimeout(() => { muteRef.current = false; }, 400);
    }
    emitLed(share, 'stop', 0);
    onAction('stop');
    setPlaying(false);
  };

  if (error) return <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2" role="alert">{error}</div>;
  return (
    <div className="space-y-2">
      {!url
        ? <div className="flex items-center gap-2 text-xs text-slate-400 p-2" role="status"><Loader2 className="w-4 h-4 animate-spin" aria-hidden />{t(language, 'psLoadingAudio')}</div>
        : isVideo
          ? <video ref={elRef as React.Ref<HTMLVideoElement>} src={url} controls playsInline className="w-full max-h-72 rounded-lg bg-black" />
          : <audio ref={elRef as React.Ref<HTMLAudioElement>} src={url} controls className="w-full" />}
      <div className="flex flex-wrap gap-2">
        <button onClick={play} disabled={!url || playing} className="btn-primary btn-sm"><Play className="w-3.5 h-3.5" aria-hidden />{t(language, 'play')}</button>
        <button onClick={pause} disabled={!url || !playing} className="btn-outline btn-sm"><Pause className="w-3.5 h-3.5 text-slate-400" aria-hidden />{t(language, 'pause')}</button>
        <button onClick={stop} disabled={!url} className="btn-outline btn-sm"><Square className="w-3.5 h-3.5 text-slate-400" aria-hidden />{t(language, 'stop')}</button>
      </div>
    </div>
  );
};

const SharedTab: React.FC<{ language: Language }> = ({ language }) => {
  const [shares, setShares] = useState<MediaShare[]>([]);
  const [loading, setLoading] = useState(true);
  const [controlId, setControlId] = useState<string | null>(null);
  const [states, setStates] = useState<Record<string, LedState>>({});
  // state captured at the moment the panel opened (so the preview can join in)
  const openStateRef = useRef<LedState | undefined>(undefined);

  const load = useCallback(async () => {
    try { setShares(await listMediaShares()); } catch { /* noop */ } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // What are the students hearing right now? Asked on mount and every ~5 s.
  const refreshStates = useCallback(() => {
    if (!socket.connected) return;
    socket.emit('media:state-request', {}, (list: Array<{ mediaId: string; action: string; time: number }> | undefined) => {
      if (!Array.isArray(list)) return;
      const at = performance.now();
      const next: Record<string, LedState> = {};
      for (const st of list) if (st.action === 'play' || st.action === 'pause') next[st.mediaId] = { mediaId: st.mediaId, action: st.action, time: st.time, at };
      setStates(next);
    });
  }, []);
  useEffect(() => {
    refreshStates();
    const id = window.setInterval(refreshStates, 5000);
    socket.on('connect', refreshStates);
    return () => { window.clearInterval(id); socket.off('connect', refreshStates); };
  }, [refreshStates]);

  const openPanel = (s: MediaShare) => {
    if (controlId === s.id) { setControlId(null); return; }
    openStateRef.current = states[s.mediaId];
    setControlId(s.id);
  };

  // Optimistic badge update after our own action (the next poll confirms it).
  const noteAction = (s: MediaShare, a: LedAction) => {
    setStates((cur) => {
      const next = { ...cur };
      if (a === 'play' || a === 'pause') next[s.mediaId] = { mediaId: s.mediaId, action: a, time: cur[s.mediaId]?.time ?? 0, at: performance.now() };
      else if (a === 'stop') delete next[s.mediaId];
      return next;
    });
  };

  const stopForEveryone = (s: MediaShare) => { emitLed(s, 'stop', 0); noteAction(s, 'stop'); };

  const revoke = async (s: MediaShare) => {
    if (s.mode === 'synced' && s.media.kind !== 'DOCUMENT') { emitLed(s, 'stop', 0); noteAction(s, 'stop'); }
    await revokeMediaShare(s.id).catch(() => {});
    if (controlId === s.id) setControlId(null);
    void load();
  };

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-emerald-400" /></div>;
  if (shares.length === 0) return <p className="text-sm text-slate-500 text-center py-10">{t(language, 'noShares')}</p>;

  return (
    <ul className="space-y-2.5 max-w-3xl mx-auto">
      {shares.map((s) => {
        const { date, time } = formatDateTime(s.createdAt);
        const led = s.mode === 'synced' && s.media.kind !== 'DOCUMENT';
        const st = led ? states[s.mediaId] : undefined;
        return (
          <li key={s.id} className="glass-panel p-3 space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <FileKindIcon kind={s.media.kind} mimeType={s.media.mimeType} name={nameOf(s.media)} variant="tile" />
              <div className="min-w-0 flex-1">
                <div className="text-sm text-slate-100 font-semibold truncate">{s.media.title}</div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                  <span className="font-mono">{date} {time}</span>
                  <span>{typeLabel(s.media)}</span>
                  <span className="text-emerald-300">{s.targetType === 'ALL' ? t(language, 'allCabins') : (s.cabins || []).map((n) => `C-${String(n).padStart(2, '0')}`).join(', ')}</span>
                  {s.media.kind !== 'DOCUMENT' && <span>{s.mode === 'synced' ? t(language, 'teacherLed') : t(language, 'selfPaced')}</span>}
                  {st && (
                    <span className={`status-badge ${st.action === 'play' ? 'text-emerald-300' : 'text-amber-300'}`}>
                      {st.action === 'play' ? <Play className="w-3 h-3" aria-hidden /> : <Pause className="w-3 h-3" aria-hidden />}
                      {t(language, st.action === 'play' ? 'media.playingForStudents' : 'media.pausedForStudents')}
                    </span>
                  )}
                </div>
              </div>
              {st && controlId !== s.id && (
                <button onClick={() => stopForEveryone(s)} className="btn-danger-soft btn-sm"><Square className="w-3.5 h-3.5" aria-hidden />{t(language, 'media.stopForEveryone')}</button>
              )}
              {led && (
                <button onClick={() => openPanel(s)} aria-pressed={controlId === s.id} className="btn-outline btn-sm">
                  <Radio className="w-3.5 h-3.5 text-slate-400" aria-hidden />{t(language, 'playbackControl')}
                </button>
              )}
              <button onClick={() => void revoke(s)} className="btn-danger-soft btn-sm"><X className="w-3.5 h-3.5" aria-hidden />{t(language, 'revoke')}</button>
            </div>
            {controlId === s.id && (
              <div className="glass-panel bg-black/30 p-3">
                <TeacherLedPlayer language={language} share={s} initial={openStateRef.current} onAction={(a) => noteAction(s, a)} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
};
