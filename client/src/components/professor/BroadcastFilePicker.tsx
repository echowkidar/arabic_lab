import React, { useEffect, useState } from 'react';
import { Loader2, MonitorUp, Search, Upload, X } from 'lucide-react';
import type { Language, MediaItem } from '../../types';
import { t } from '../../i18n';
import { getPlaybackUrl, listMediaItems, uploadMediaItem } from '../../services/api';
import { canOpenTogether } from '../../services/docSync';
import { formatDuration } from '../../services/recorder';
import { FileKindIcon, FILE_TYPE_LABEL, fileTypeOf } from '../common/FileKindIcon';

/** A film or sound that plays in the broadcast itself. `own`: the address belongs to a file of this computer. */
export interface Film { url: string; title: string; video: boolean; own: boolean }

interface BroadcastFilePickerProps {
  language: Language;
  onAir: boolean;
  /** No cabin is chosen yet: a document has nowhere to open. */
  nobody: boolean;
  onDocument: (media: MediaItem) => void;
  onFilm: (film: Film) => void;
  onClose: () => void;
}

const nameOf = (m: MediaItem) => m.originalName || m.title;
const canShow = (m: MediaItem) => m.kind !== 'DOCUMENT' || canOpenTogether(m);

/** In the broadcast studio: what to teach from. Documents open on the students' screens, films and sound
 *  play in the broadcast. A film from this computer starts at once, without being uploaded first. */
export const BroadcastFilePicker: React.FC<BroadcastFilePickerProps> = ({ language, onAir, nobody, onDocument, onFilm, onClose }) => {
  const [items, setItems] = useState<MediaItem[] | null>(null);
  const [query, setQuery] = useState('');
  const [uploading, setUploading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    listMediaItems().then((list) => { if (alive) setItems(list); }).catch((e) => { if (alive) { setItems([]); setError(e?.message || null); } });
    return () => { alive = false; };
  }, []);

  const pick = async (m: MediaItem) => {
    setError(null);
    if (m.kind === 'DOCUMENT') { onDocument(m); return; }
    try {
      onFilm({ url: await getPlaybackUrl('media', m.id), title: m.title, video: m.kind === 'VIDEO', own: false });
    } catch (e) { setError((e as Error).message || t(language, 'cannotPlayFile')); }
  };

  const fromComputer = async (f: File) => {
    setError(null);
    const title = f.name.replace(/\.[^.]+$/, '');
    if (/^(audio|video)\//.test(f.type)) {
      onFilm({ url: URL.createObjectURL(f), title, video: f.type.startsWith('video/'), own: true });
      return;
    }
    if (!canOpenTogether({ title: f.name, originalName: f.name, mimeType: f.type })) { setError(t(language, 'staff.bfCannot')); return; }
    if (nobody) { setError(t(language, 'staff.bsPickOne')); return; }
    // The students' computers load the document from the server.
    setUploading(f.name);
    try {
      onDocument(await uploadMediaItem(f, { title, source: 'UPLOAD' }));
    } catch (e) { setError((e as Error).message || t(language, 'staff.bfCannot')); } finally { setUploading(null); }
  };

  const shown = (items || []).filter((m) => `${m.title} ${nameOf(m)}`.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div className="absolute inset-0 z-20 bg-[var(--bg-surface-elevated)] flex flex-col" role="dialog" aria-label={t(language, 'staff.bfTitle')}>
      <div className="px-5 py-3 border-b border-white/10 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-white">{t(language, 'staff.bfTitle')}</h3>
          <p className="text-xs text-slate-400 mt-0.5">{t(language, 'staff.bfSub')}{!onAir && ` ${t(language, 'staff.bfGoesLive')}`}</p>
        </div>
        <button onClick={onClose} className="btn-icon btn-sm" title={t(language, 'close')} aria-label={t(language, 'close')}><X className="w-4 h-4" aria-hidden /></button>
      </div>
      <div className="px-5 py-3 flex flex-wrap items-center gap-2">
        <label className={`btn-primary btn-sm cursor-pointer ${uploading ? 'opacity-60 pointer-events-none' : ''}`}>
          {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : <Upload className="w-3.5 h-3.5" aria-hidden />}
          <span className="truncate max-w-72">{uploading ? `${t(language, 'uploading')} ${uploading}` : t(language, 'staff.bfFromPc')}</span>
          <input type="file" className="hidden" disabled={Boolean(uploading)} accept="audio/*,video/*,.pdf,.docx,.txt,.csv"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void fromComputer(f); }} />
        </label>
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute start-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" aria-hidden />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} className="input !ps-9 w-56"
            placeholder={t(language, 'staff.bfSearch')} aria-label={t(language, 'staff.bfSearch')} />
        </div>
      </div>
      {error && <p className="mx-5 mb-2 text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2" role="alert">{error}</p>}
      <div className="flex-1 overflow-y-auto px-5 pb-3">
        {items === null ? (
          <div className="flex p-4"><Loader2 className="w-5 h-5 animate-spin text-slate-400" aria-hidden /></div>
        ) : shown.length === 0 ? (
          <p className="text-sm text-slate-400 py-6 text-center">{t(language, query ? 'staff.bfNone' : 'staff.bfEmpty')}</p>
        ) : (
          <ul className="space-y-1.5">
            {shown.map((m) => {
              const can = canShow(m);
              return (
                <li key={m.id}>
                  <button type="button" onClick={() => void pick(m)} disabled={!can || Boolean(uploading) || (nobody && m.kind === 'DOCUMENT')}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-start ring-1 ring-white/10 transition-colors ${can ? 'hover:bg-white/[0.06]' : 'opacity-60'}`}>
                    <FileKindIcon kind={m.kind} mimeType={m.mimeType} name={nameOf(m)} variant="tile" size="sm" />
                    <span className="flex-1 min-w-0">
                      <span className="block truncate text-sm text-slate-100"><bdi>{m.title}</bdi></span>
                      <span className="block text-[11px] text-slate-400">{can ? FILE_TYPE_LABEL[fileTypeOf(m.kind, m.mimeType, nameOf(m))] : t(language, 'staff.bfCannot')}</span>
                    </span>
                    {m.kind !== 'DOCUMENT' && m.durationSec > 0 && <span className="text-[11px] font-mono text-slate-400">{formatDuration(m.durationSec)}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <p className="px-5 py-2.5 border-t border-white/10 text-xs text-slate-400 flex items-center gap-2">
        <MonitorUp className="w-4 h-4 shrink-0" aria-hidden />{t(language, 'staff.bfUseScreen')}
      </p>
    </div>
  );
};
