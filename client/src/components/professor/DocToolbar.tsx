import React from 'react';
import {
  AArrowDown, AArrowUp, Baseline, Bold, ChevronDown, ChevronUp, Circle, Eraser, Highlighter, Minus, MousePointer2, MoveUpRight,
  Pencil, Pointer, Redo2, RemoveFormatting, ScanSearch, Square, StickyNote, Trash2, Underline, Undo2, type LucideIcon,
} from 'lucide-react';
import { Language } from '../../types';
import { t, tf, I18nKey } from '../../i18n';
import type { DocTool } from '../common/DocumentPages';

export const PEN_COLORS = ['#dc2626', '#2563eb', '#16a34a', '#ea580c', '#9333ea', '#111827'];
export const HIGHLIGHT_COLORS = ['#fde047', '#86efac', '#93c5fd', '#f9a8d4', '#fdba74'];

export type TextAction = 'color' | 'bold' | 'line' | 'bigger' | 'smaller' | 'clear';

interface DocToolbarProps {
  language: Language;
  tool: DocTool;
  onTool: (tool: DocTool) => void;
  color: string;
  highlight: string;
  onColor: (color: string) => void;
  weight: number;
  onWeight: (w: number) => void;
  /** Some text is selected. */
  picked: boolean;
  /** Word or text file: the size of its text can change. */
  flows: boolean;
  onText: (a: TextAction) => void;
  ready: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  canClear: boolean;
  onClear: () => void;
  page: number;
  pages: number;
  onPage: (page: number) => void;
}

const TOOLS: Array<[DocTool, LucideIcon, I18nKey]> = [
  ['select', MousePointer2, 'mark.select'], ['highlight', Highlighter, 'mark.highlight'], ['pen', Pencil, 'mark.pen'],
  ['arrow', MoveUpRight, 'mark.arrow'], ['line', Minus, 'mark.line'], ['rect', Square, 'mark.rect'], ['ellipse', Circle, 'mark.ellipse'],
  ['note', StickyNote, 'mark.note'], ['erase', Eraser, 'mark.erase'], ['point', Pointer, 'mark.point'], ['area', ScanSearch, 'mark.area'],
];
const WEIGHT_TOOLS: DocTool[] = ['highlight', 'pen', 'arrow', 'line', 'rect', 'ellipse', 'note'];

/** Teaching tools above the document the professor has open. */
export const DocToolbar: React.FC<DocToolbarProps> = (p) => {
  const { language, tool, picked, flows, ready } = p;
  const marker = tool === 'highlight';
  const colors = marker ? HIGHLIGHT_COLORS : PEN_COLORS;
  const color = marker ? p.highlight : p.color;
  const divider = <span className="w-px h-6 bg-white/15 mx-0.5 shrink-0" aria-hidden />;
  const button = (key: string, Icon: LucideIcon, label: string, onClick: () => void, disabled = false, pressed?: boolean) => (
    <button key={key} type="button" onClick={onClick} disabled={disabled || !ready} aria-pressed={pressed} title={label} aria-label={label}
      className={`btn-icon btn-sm ${pressed ? '!bg-emerald-500/20 !border-emerald-500/60 !text-emerald-300' : ''}`}>
      <Icon className="w-4 h-4" aria-hidden />
    </button>
  );
  const text = (a: TextAction, Icon: LucideIcon, key: I18nKey) => {
    const resizes = a === 'bigger' || a === 'smaller';
    const why = !flows && (resizes || a === 'bold') ? 'mark.pdfText' : !picked && !resizes ? 'mark.selectFirst' : null;
    return button(a, Icon, why ? `${t(language, key)} · ${t(language, why)}` : t(language, key), () => p.onText(a), Boolean(why));
  };

  return (
    <div role="toolbar" aria-label={t(language, 'mark.tools')} className="glass-panel px-2 py-1.5 flex flex-wrap items-center gap-1.5"
      // Pressing a button must not lose the selected text. An open note is saved by losing the focus.
      onMouseDown={(e) => { if (document.activeElement?.tagName !== 'TEXTAREA' && (e.target as Element).tagName !== 'INPUT') e.preventDefault(); }}>
      {TOOLS.map(([id, Icon, key]) => button(id, Icon, t(language, key), () => p.onTool(id), false, tool === id))}
      {divider}
      <div role="group" aria-label={t(language, 'mark.color')} className="flex items-center gap-1">
        {colors.map((c) => (
          <button key={c} type="button" onClick={() => p.onColor(c)} disabled={!ready} aria-pressed={c === color} title={t(language, 'mark.color')} aria-label={`${t(language, 'mark.color')} ${c}`}
            className={`w-6 h-6 rounded-full border border-black/20 ring-offset-1 ring-offset-transparent transition ${c === color ? 'ring-2 ring-emerald-400 scale-110' : 'ring-1 ring-white/25 hover:scale-110'}`} style={{ background: c }} />
        ))}
        <input type="color" value={color} onChange={(e) => p.onColor(e.target.value)} disabled={!ready} title={t(language, 'mark.moreColors')} aria-label={t(language, 'mark.moreColors')}
          className="w-7 h-7 rounded cursor-pointer bg-transparent" />
      </div>
      {WEIGHT_TOOLS.includes(tool) && (
        <div role="group" aria-label={t(language, 'mark.weight')} className="flex items-center gap-1">
          {[1, 2, 3].map((w) => (
            <button key={w} type="button" onClick={() => p.onWeight(w)} aria-pressed={p.weight === w} title={t(language, 'mark.weight')} aria-label={`${t(language, 'mark.weight')} ${w}`}
              className={`btn-icon btn-sm ${p.weight === w ? '!bg-emerald-500/20 !border-emerald-500/60' : ''}`}>
              <span className="rounded-full block" style={{ width: 3 + w * 4, height: 3 + w * 4, background: color }} aria-hidden />
            </button>
          ))}
        </div>
      )}
      {divider}
      {text('smaller', AArrowDown, 'mark.smaller')}
      {text('bigger', AArrowUp, 'mark.bigger')}
      {text('color', Baseline, 'mark.textColor')}
      {text('bold', Bold, 'mark.bold')}
      {text('line', Underline, 'mark.underline')}
      {text('clear', RemoveFormatting, 'mark.clearFormat')}
      {divider}
      {button('undo', Undo2, t(language, 'mark.undo'), p.onUndo, !p.canUndo)}
      {button('redo', Redo2, t(language, 'mark.redo'), p.onRedo, !p.canRedo)}
      {button('all', Trash2, t(language, 'mark.clearAll'), p.onClear, !p.canClear)}
      {p.pages > 1 && (
        <div className="flex items-center gap-1 ms-auto">
          {button('prev', ChevronUp, t(language, 'mark.prevPage'), () => p.onPage(p.page - 1), p.page <= 1)}
          <span className="text-xs text-slate-300 tabular-nums whitespace-nowrap">{tf(language, 'mark.page', { n: p.page, all: p.pages })}</span>
          {button('next', ChevronDown, t(language, 'mark.nextPage'), () => p.onPage(p.page + 1), p.page >= p.pages)}
        </div>
      )}
    </div>
  );
};
