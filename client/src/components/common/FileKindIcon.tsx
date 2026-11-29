import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { FileAudio, FileVideo, FileText, FileSpreadsheet, Presentation, FileImage, FileArchive, File } from 'lucide-react';

export type FileKind = 'AUDIO' | 'VIDEO' | 'DOCUMENT' | string;

export type FileType = 'audio' | 'video' | 'pdf' | 'word' | 'slides' | 'sheet' | 'text' | 'image' | 'archive' | 'other';

/** Work out a file's type from its kind, MIME type and name. */
export function fileTypeOf(kind?: FileKind, mimeType?: string | null, name?: string | null): FileType {
  const mt = (mimeType || '').toLowerCase();
  const n = (name || '').toLowerCase();
  if (kind === 'AUDIO' || mt.startsWith('audio/')) return 'audio';
  if (kind === 'VIDEO' || mt.startsWith('video/')) return 'video';
  if (mt === 'application/pdf' || n.endsWith('.pdf')) return 'pdf';
  if (/\.(docx?|odt|rtf)$/.test(n) || mt.includes('word') || mt.includes('opendocument.text')) return 'word';
  if (/\.(pptx?|ppsx?|pps|odp|key)$/.test(n) || mt.includes('presentation') || mt.includes('powerpoint')) return 'slides';
  if (/\.(xlsx?|csv|ods)$/.test(n) || mt.includes('spreadsheet') || mt.includes('excel') || mt === 'text/csv') return 'sheet';
  if (/\.(txt|md)$/.test(n) || mt.startsWith('text/')) return 'text';
  if (mt.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)$/.test(n)) return 'image';
  if (/\.(zip|rar|7z)$/.test(n)) return 'archive';
  return 'other';
}

const STYLE: Record<FileType, { icon: LucideIcon; color: string; tile: string }> = {
  audio:   { icon: FileAudio,       color: 'text-emerald-300', tile: 'bg-emerald-500/12 ring-emerald-400/25' },
  video:   { icon: FileVideo,       color: 'text-sky-300',     tile: 'bg-sky-500/12 ring-sky-400/25' },
  pdf:     { icon: FileText,        color: 'text-red-300',     tile: 'bg-red-500/12 ring-red-400/25' },
  word:    { icon: FileText,        color: 'text-blue-300',    tile: 'bg-blue-500/12 ring-blue-400/25' },
  slides:  { icon: Presentation,    color: 'text-orange-300',  tile: 'bg-orange-500/12 ring-orange-400/25' },
  sheet:   { icon: FileSpreadsheet, color: 'text-green-300',   tile: 'bg-green-500/12 ring-green-400/25' },
  text:    { icon: FileText,        color: 'text-slate-300',   tile: 'bg-white/[0.06] ring-white/10' },
  image:   { icon: FileImage,       color: 'text-violet-300',  tile: 'bg-violet-500/12 ring-violet-400/25' },
  archive: { icon: FileArchive,     color: 'text-amber-300',   tile: 'bg-amber-500/12 ring-amber-400/25' },
  other:   { icon: File,            color: 'text-slate-300',   tile: 'bg-white/[0.06] ring-white/10' },
};

/** Short label for a file type, e.g. "PDF", shown next to file names. */
export const FILE_TYPE_LABEL: Record<FileType, string> = {
  audio: 'Audio', video: 'Video', pdf: 'PDF', word: 'Word', slides: 'Slides', sheet: 'Excel', text: 'Text', image: 'Image', archive: 'ZIP', other: 'File',
};

interface FileKindIconProps {
  kind?: FileKind;
  mimeType?: string | null;
  name?: string | null;
  /** 'icon' = bare coloured icon; 'tile' = icon on a soft coloured square (for list rows). */
  variant?: 'icon' | 'tile';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/** One consistent icon per file type (audio, video, PDF, Word, slides, Excel…) used everywhere. */
export const FileKindIcon: React.FC<FileKindIconProps> = ({ kind, mimeType, name, variant = 'icon', size = 'md', className = '' }) => {
  const s = STYLE[fileTypeOf(kind, mimeType, name)];
  const Icon = s.icon;
  const iconCls = size === 'sm' ? 'w-3.5 h-3.5' : size === 'lg' ? 'w-5 h-5' : 'w-4 h-4';
  if (variant === 'icon') return <Icon aria-hidden className={`${iconCls} shrink-0 ${s.color} ${className}`} />;
  const box = size === 'sm' ? 'w-7 h-7 rounded-md' : size === 'lg' ? 'w-10 h-10 rounded-lg' : 'w-9 h-9 rounded-lg';
  return (
    <span aria-hidden className={`${box} ring-1 flex items-center justify-center shrink-0 ${s.tile} ${className}`}>
      <Icon className={`${iconCls} ${s.color}`} />
    </span>
  );
};
