import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { FileText, Download, ExternalLink, X, Loader2 } from 'lucide-react';
import { Language, SharedMaterial } from '../../types';
import { t } from '../../i18n';
import { getPlaybackUrl, downloadMediaItem } from '../../services/api';
import { formatDateTime } from '../../services/recorder';

interface SharedDocumentsProps {
  language: Language;
  items: SharedMaterial[];
}

const isPdf = (m: SharedMaterial['media']) =>
  (m.mimeType || '').toLowerCase() === 'application/pdf' || /\.pdf$/i.test(m.originalName || m.title || '');

const iconColor = (m: SharedMaterial['media']) => {
  const n = (m.originalName || m.title || '').toLowerCase();
  if (isPdf(m)) return 'text-red-400';
  if (/\.(pptx?|ppsx?|pps|odp)$/.test(n)) return 'text-orange-400';
  if (/\.(xlsx?|csv|ods)$/.test(n)) return 'text-emerald-400';
  return 'text-blue-400';
};

export const SharedDocuments: React.FC<SharedDocumentsProps> = ({ language, items }) => {
  const [viewer, setViewer] = useState<{ id: string; title: string; url: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (items.length === 0) return null;

  const download = (id: string) => { setError(null); downloadMediaItem(id).catch((e) => setError(e.message || t(language, 'cannotPlayFile'))); };

  const open = async (it: SharedMaterial) => {
    if (!isPdf(it.media)) { download(it.media.id); return; }
    setError(null);
    setViewer({ id: it.media.id, title: it.media.title, url: null });
    try {
      const url = await getPlaybackUrl('media', it.media.id);
      setViewer((v) => (v && v.id === it.media.id ? { ...v, url } : v));
    } catch (e: any) {
      setViewer(null);
      setError(e.message || t(language, 'cannotPlayFile'));
    }
  };

  return (
    <div className="space-y-2">
      <h4 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
        <FileText className="w-4 h-4 text-slate-400" aria-hidden />{t(language, 'documents')}
        <span className="text-[11px] font-medium px-1.5 rounded-full bg-white/10 text-slate-300">{items.length}</span>
      </h4>
      {error && <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg p-2">{error}</div>}
      <ul className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
        {items.map((it) => {
          const { date } = formatDateTime(it.sharedAt);
          return (
            <li key={it.shareId} className="flex items-center gap-2.5 px-3 py-2 rounded-lg border bg-white/[0.03] border-white/10">
              <FileText className={`w-4 h-4 shrink-0 ${iconColor(it.media)}`} />
              <div className="min-w-0 flex-1">
                <div className="text-sm text-slate-100 truncate">{it.media.title}</div>
                <div className="text-[11px] text-slate-500">{t(language, 'sharedOnDate')} {date}</div>
              </div>
              <button onClick={() => void open(it)} className="btn-outline btn-sm" title={t(language, 'openDoc')}>
                <ExternalLink className="w-3.5 h-3.5" aria-hidden /><span>{t(language, 'openDoc')}</span>
              </button>
              <button onClick={() => download(it.media.id)} className="btn-icon" title={t(language, 'download')} aria-label={t(language, 'download')}>
                <Download className="w-4 h-4" />
              </button>
            </li>
          );
        })}
      </ul>

      {viewer && createPortal(
        <div className="fixed inset-0 z-[1000] bg-black/90 flex flex-col p-3 gap-3">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-red-400 shrink-0" />
            <span className="flex-1 text-sm font-semibold text-white truncate">{viewer.title}</span>
            <button onClick={() => download(viewer.id)} className="btn-primary btn-sm"><Download className="w-3.5 h-3.5" aria-hidden />{t(language, 'download')}</button>
            <button onClick={() => setViewer(null)} className="btn-icon" title={t(language, 'close')} aria-label={t(language, 'close')}><X className="w-4 h-4" /></button>
          </div>
          <div className="flex-1 rounded-lg overflow-hidden bg-white">
            {viewer.url
              ? <iframe src={viewer.url} title={viewer.title} className="w-full h-full" />
              : <div className="h-full flex items-center justify-center"><Loader2 className="w-6 h-6 animate-spin text-slate-500" /></div>}
          </div>
        </div>
      , document.body)}
    </div>
  );
};
