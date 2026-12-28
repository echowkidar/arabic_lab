import React, { useEffect, useState } from 'react';
import { X, ZoomIn, ZoomOut } from 'lucide-react';
import { Language } from '../../types';
import { t, tf } from '../../i18n';
import { closeTeacherDoc, followTeacherConnection, sendDocView, useTeacherDoc } from '../../services/docSync';
import { holdRefresh } from '../../services/autoRefresh';
import { DocumentPages } from '../common/DocumentPages';
import { FileKindIcon } from '../common/FileKindIcon';

const ZOOMS = [0.6, 0.8, 1, 1.25, 1.5, 2, 2.5];

/** The document the professor has open on student screens. A running call stays in front, small. */
export const TeacherDocViewer: React.FC<{ language: Language }> = ({ language }) => {
  const doc = useTeacherDoc();
  const [zoom, setZoom] = useState(1);
  useEffect(() => followTeacherConnection(), []);
  useEffect(() => () => closeTeacherDoc(), []); // signed out
  useEffect(() => { setZoom(1); }, [doc?.media.id]);
  useEffect(() => {
    holdRefresh('doc', Boolean(doc));
    return () => holdRefresh('doc', false);
  }, [doc]);
  if (!doc) return null;

  const who = doc.targets === 'ALL' ? t(language, 'allCabins')
    : doc.targets.map((n) => tf(language, 'core.cabinN', { n: String(n).padStart(2, '0') })).join(', ');
  const step = (d: number) => setZoom((z) => ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + d))]);

  return (
    <div className="fixed inset-0 z-[1040] bg-[var(--bg-primary)] flex flex-col p-3 gap-3" role="dialog" aria-label={doc.media.title}>
      <div className="flex flex-wrap items-center gap-2">
        <FileKindIcon kind="DOCUMENT" mimeType={doc.media.mimeType} name={doc.media.originalName || doc.media.title} variant="tile" size="md" />
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-white truncate" dir="auto">{doc.media.title}</div>
          <div className="text-[11px] text-emerald-300 truncate">{tf(language, 'doc.shownTo', { who })}</div>
        </div>
        <button onClick={() => step(-1)} disabled={zoom === ZOOMS[0]} className="btn-icon" title={t(language, 'doc.zoomOut')} aria-label={t(language, 'doc.zoomOut')}><ZoomOut className="w-4 h-4" /></button>
        <span className="text-xs text-slate-300 tabular-nums w-10 text-center">{Math.round(zoom * 100)}%</span>
        <button onClick={() => step(1)} disabled={zoom === ZOOMS[ZOOMS.length - 1]} className="btn-icon" title={t(language, 'doc.zoomIn')} aria-label={t(language, 'doc.zoomIn')}><ZoomIn className="w-4 h-4" /></button>
        <button onClick={closeTeacherDoc} className="btn-danger btn-sm"><X className="w-4 h-4" aria-hidden /><span>{t(language, 'doc.stop')}</span></button>
      </div>
      <DocumentPages key={doc.media.id} language={language} media={doc.media} zoom={zoom} onView={sendDocView} />
    </div>
  );
};
