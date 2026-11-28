import React, { useState } from 'react';
import { Recording, Language } from '../types';
import { X, Clapperboard, Play, Trash2, Download, Clock, HardDrive, User } from 'lucide-react';
import { deleteRecording, SERVER_URL } from '../services/api';
import { t, tf } from '../i18n';

interface RecordingsModalProps {
  recordings: Recording[];
  onClose: () => void;
  onRefresh: () => void;
  language: Language;
}

export const RecordingsModal: React.FC<RecordingsModalProps> = ({
  recordings,
  onClose,
  onRefresh,
  language,
}) => {
  const [selectedRecording, setSelectedRecording] = useState<Recording | null>(
    recordings.length > 0 ? recordings[0] : null
  );

  const handleDelete = async (id: string) => {
    if (confirm(t(language, 'staff.recConfirmDelete'))) {
      try {
        await deleteRecording(id);
        if (selectedRecording?.id === id) {
          setSelectedRecording(null);
        }
        onRefresh();
      } catch (e) {
        console.error('Delete error:', e);
      }
    }
  };

  const formatSecs = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024 * 1024) {
      return `${(bytes / 1024).toFixed(1)} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div className="modal-backdrop">
      <div className="glass-panel-elevated w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden relative">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div>
              <h2 className="text-base font-semibold text-white font-arabic">
                {t(language, 'staff.recTitle')}
              </h2>
              <p className="text-sm text-slate-400">
                {tf(language, 'staff.recCount', { n: recordings.length })}
              </p>
            </div>
          </div>

          <button onClick={onClose} className="btn-icon" title={t(language, 'close')} aria-label={t(language, 'close')}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body: Split View (Player + List) */}
        <div className="grid grid-cols-1 md:grid-cols-12 flex-1 overflow-hidden">
          {/* Video Player Area */}
          <div className="md:col-span-7 bg-black p-4 flex flex-col justify-center border-b md:border-b-0 md:border-r border-white/10">
            {selectedRecording ? (
              <div className="flex flex-col gap-3">
                <div className="aspect-video bg-slate-950 rounded-xl overflow-hidden border border-white/10 relative flex items-center justify-center">
                  <video
                    src={`${SERVER_URL}${selectedRecording.filePath}`}
                    controls
                    autoPlay
                    className="w-full h-full object-contain"
                  />
                </div>

                <div className="glass-panel p-4">
                  <h3 className="text-sm font-semibold text-slate-100 truncate">
                    {selectedRecording.title}
                  </h3>
                  <div className="grid grid-cols-3 gap-2 mt-2 text-xs text-slate-400">
                    <div className="flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                      <span>{formatSecs(selectedRecording.durationSec)}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <HardDrive className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                      <span>{formatSize(selectedRecording.sizeBytes)}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <User className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                      <span className="truncate">
                        {selectedRecording.student?.name || t(language, 'staff.recGeneral')}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 mt-3 pt-3 border-t border-white/10">
                    <a
                      href={`${SERVER_URL}${selectedRecording.filePath}`}
                      download
                      className="btn-outline btn-sm"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t(language, 'staff.recDownload')}</span>
                    </a>
                    <button
                      onClick={() => handleDelete(selectedRecording.id)}
                      className="btn-danger-soft btn-sm"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t(language, 'delete')}</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-center py-16 text-slate-500">
                <Clapperboard className="w-12 h-12 mx-auto mb-2 opacity-40" aria-hidden="true" />
                <p className="text-sm">
                  {t(language, 'staff.recSelect')}
                </p>
              </div>
            )}
          </div>

          {/* Recordings List */}
          <div className="md:col-span-5 p-4 overflow-y-auto max-h-[65vh] flex flex-col gap-2">
            <h4 className="text-[11px] font-medium text-slate-500 uppercase tracking-wide mb-2">
              {t(language, 'staff.recListHead')}
            </h4>

            {recordings.length === 0 ? (
              <div className="text-center py-12 text-slate-500 text-sm">
                {t(language, 'staff.recEmpty')}
              </div>
            ) : (
              recordings.map((rec) => {
                const isSelected = selectedRecording?.id === rec.id;
                return (
                  <div
                    key={rec.id}
                    onClick={() => setSelectedRecording(rec)}
                    className={`glass-card p-2.5 cursor-pointer flex items-center justify-between gap-3 ${
                      isSelected ? 'active-card bg-emerald-500/10' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3 overflow-hidden">
                      <div className="w-9 h-9 rounded-lg bg-white/5 flex items-center justify-center text-slate-400 shrink-0">
                        <Play className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <div className="overflow-hidden">
                        <div className="text-sm font-medium text-slate-100 truncate">{rec.title}</div>
                        <div className="flex items-center gap-2 text-xs text-slate-400 mt-0.5">
                          <span>{formatSecs(rec.durationSec)}</span>
                          <span>•</span>
                          <span>{formatSize(rec.sizeBytes)}</span>
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(rec.id);
                      }}
                      className="btn-icon btn-sm"
                      title={t(language, 'staff.recDelete')}
                      aria-label={t(language, 'staff.recDelete')}
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
