import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Radio } from 'lucide-react';
import { Language } from '../../types';
import { t } from '../../i18n';
import { followProfessorDocs, useStudentDoc, useStudentLive } from '../../services/docSync';
import { useConnected } from '../../services/socket';
import { holdRefresh } from '../../services/autoRefresh';
import { showMainWindow } from '../../services/callPopup';
import { DocumentPages } from '../common/DocumentPages';
import { FileKindIcon } from '../common/FileKindIcon';
import { ConnectionBadge } from '../common/ConnectionBadge';

/** The document the professor opened here. It follows the professor and closes with them. */
export const ProfessorDocViewer: React.FC<{ language: Language }> = ({ language }) => {
  const doc = useStudentDoc();
  const live = useStudentLive();
  const connected = useConnected();
  useEffect(() => followProfessorDocs(() => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    showMainWindow(); // desktop app: come forward if the student had minimised it
  }), []);
  const open = Boolean(doc);
  useEffect(() => {
    holdRefresh('doc', open);
    return () => holdRefresh('doc', false);
  }, [open]);
  if (!doc) return null;
  return createPortal(
    // Below the small call window (z 1090), which stays in its corner.
    <div className="fixed inset-0 z-[1040] bg-[var(--bg-primary)] flex flex-col p-3 gap-3" role="dialog" aria-label={doc.media.title}>
      <div className="flex items-center gap-2">
        <FileKindIcon kind="DOCUMENT" mimeType={doc.media.mimeType} name={doc.media.originalName || doc.media.title} variant="tile" size="md" />
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-white truncate" dir="auto">{doc.media.title}</div>
          {connected
            ? <div className="text-[11px] text-amber-300 flex items-center gap-1.5"><Radio className="w-3 h-3" aria-hidden />{t(language, 'doc.byProfessor')}</div>
            : <ConnectionBadge language={language} />}
        </div>
      </div>
      <DocumentPages key={doc.media.id} language={language} media={doc.media} zoom={doc.view.zoom} follow={doc.view} marks={doc.marks} live={live} />
    </div>,
    document.body,
  );
};
