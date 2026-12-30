import React, { useEffect, useRef, useState } from 'react';
import { X, ZoomIn, ZoomOut } from 'lucide-react';
import { Language } from '../../types';
import { t, tf } from '../../i18n';
import { closeTeacherDoc, editMarks, followTeacherConnection, redoMarks, sendDocView, sendLive, undoMarks, useTeacherDoc, useTeacherMarks } from '../../services/docSync';
import { Mark, markId, NO_MARKS, Picked, styleAt, TextMark } from '../../services/docMarks';
import { holdRefresh } from '../../services/autoRefresh';
import { DocTool, DocumentPages, DocumentPagesHandle, MAX_ZOOM } from '../common/DocumentPages';
import { FileKindIcon } from '../common/FileKindIcon';
import { DocToolbar, HIGHLIGHT_COLORS, PEN_COLORS, TextAction } from './DocToolbar';

const ZOOMS = [0.6, 0.8, 1, 1.25, 1.5, 2, 2.5, 3, 4, MAX_ZOOM];
const SIZES = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const nextStep = (steps: number[], now: number, d: number) =>
  (d > 0 ? steps.find((s) => s > now + 0.01) : [...steps].reverse().find((s) => s < now - 0.01)) ?? now;

type Look = Partial<Pick<TextMark, 'hl' | 'color' | 'bold' | 'line' | 'size' | 'clear'>>;

/** Formatting the selected words. */
function withLook(marks: Mark[], picked: Picked, look: Look): Mark[] {
  if (picked.k === 'text') {
    const { a, o, b, p } = picked.range;
    // The same words again: change that mark instead of piling up new ones.
    const same = marks[marks.length - 1];
    const again = same?.k === 'text' && same.a === a && same.o === o && same.b === b && same.p === p && !same.clear && !look.clear ? same : null;
    return [...(again ? marks.slice(0, -1) : marks), { ...(again || {}), ...look, id: markId(), k: 'text', a, o, b, p }];
  }
  if (look.clear) {
    const over = (m: Mark) => m.k === 'quads' && picked.pages.some(({ a, rects }) => {
      if (a !== m.a) return false;
      for (let i = 0; i < rects.length; i += 4) for (let j = 0; j < m.rects.length; j += 4) {
        if (rects[i] < m.rects[j] + m.rects[j + 2] && rects[i] + rects[i + 2] > m.rects[j]
          && rects[i + 1] + rects[i + 3] / 2 > m.rects[j + 1] && rects[i + 1] + rects[i + 3] / 2 < m.rects[j + 1] + m.rects[j + 3]) return true;
      }
      return false;
    });
    return marks.some(over) ? marks.filter((m) => !over(m)) : marks;
  }
  const { hl, color, line } = look;
  return [...marks, ...picked.pages.map(({ a, rects }): Mark => ({ id: markId(), k: 'quads', a, rects, hl, color, line }))];
}

/** The document the professor has open on student screens. A running call stays in front, small. */
export const TeacherDocViewer: React.FC<{ language: Language }> = ({ language }) => {
  const doc = useTeacherDoc();
  const marks = useTeacherMarks();
  const [zoom, setZoom] = useState(1);
  const [tool, setTool] = useState<DocTool>('select');
  const [color, setColor] = useState(PEN_COLORS[0]);
  const [highlight, setHighlight] = useState(HIGHLIGHT_COLORS[0]);
  const [weight, setWeight] = useState(2);
  const [somePicked, setSomePicked] = useState(false);
  const [flows, setFlows] = useState(false);
  const [page, setPage] = useState({ at: 1, all: 1 });
  const pagesRef = useRef<DocumentPagesHandle>(null);
  const open = Boolean(doc);

  useEffect(() => followTeacherConnection(), []);
  useEffect(() => () => closeTeacherDoc(), []); // signed out
  useEffect(() => { setZoom(1); setTool('select'); setSomePicked(false); setPage({ at: 1, all: 1 }); }, [doc?.media.id]);
  useEffect(() => {
    holdRefresh('doc', open);
    return () => holdRefresh('doc', false);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as Element)?.closest?.('input:not([type=color]), textarea')) return;
      const key = e.key.toLowerCase();
      if (e.key === 'Escape') setTool('select');
      else if ((e.ctrlKey || e.metaKey) && key === 'z') { e.preventDefault(); if (e.shiftKey) redoMarks(); else undoMarks(); }
      else if ((e.ctrlKey || e.metaKey) && key === 'y') { e.preventDefault(); redoMarks(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  if (!doc) return null;

  const who = doc.targets === 'ALL' ? t(language, 'allCabins')
    : doc.targets.map((n) => tf(language, 'core.cabinN', { n: String(n).padStart(2, '0') })).join(', ');

  const format = (look: Look, picked = pagesRef.current?.picked()) => {
    if (picked) editMarks((now) => ({ ...now, marks: withLook(now.marks, picked, look) }));
  };
  const lookNow = () => {
    const picked = pagesRef.current?.picked();
    return picked?.k === 'text' ? styleAt(marks.marks, picked.range.a, picked.range.o) : null;
  };
  const onText = (a: TextAction) => {
    if (a === 'color') format({ color });
    else if (a === 'bold') format({ bold: !lookNow()?.bold });
    else if (a === 'line') format({ line: !lookNow()?.line });
    else if (a === 'clear') format({ clear: true });
    else {
      const d = a === 'bigger' ? 1 : -1, now = lookNow();
      if (now) format({ size: nextStep(SIZES, now.size ?? 1, d) });
      else editMarks((m) => ({ ...m, scale: nextStep(SIZES, m.scale, d) }));
    }
  };
  const pickTool = (next: DocTool) => {
    // Words already selected are highlighted at once.
    if (next === 'highlight' && somePicked) { format({ hl: highlight }); window.getSelection()?.removeAllRanges(); }
    setTool(next);
  };
  const pickColor = (c: string) => {
    if (tool === 'highlight') { setHighlight(c); return; }
    setColor(c);
    if (tool === 'select' && somePicked) format({ color: c });
  };

  return (
    <div className="fixed inset-0 z-[1040] bg-[var(--bg-primary)] flex flex-col p-3 gap-2" role="dialog" aria-label={doc.media.title}>
      <div className="flex flex-wrap items-center gap-2">
        <FileKindIcon kind="DOCUMENT" mimeType={doc.media.mimeType} name={doc.media.originalName || doc.media.title} variant="tile" size="md" />
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-white truncate" dir="auto">{doc.media.title}</div>
          <div className="text-[11px] text-emerald-300 truncate">{tf(language, 'doc.shownTo', { who })}</div>
        </div>
        <button onClick={() => setZoom((z) => nextStep(ZOOMS, z, -1))} disabled={zoom <= ZOOMS[0]} className="btn-icon" title={t(language, 'doc.zoomOut')} aria-label={t(language, 'doc.zoomOut')}><ZoomOut className="w-4 h-4" /></button>
        <button onClick={() => setZoom(1)} disabled={zoom === 1} className="btn-ghost btn-sm tabular-nums w-14 !px-0 justify-center" title={t(language, 'mark.zoomReset')}>{Math.round(zoom * 100)}%</button>
        <button onClick={() => setZoom((z) => nextStep(ZOOMS, z, 1))} disabled={zoom >= MAX_ZOOM} className="btn-icon" title={t(language, 'doc.zoomIn')} aria-label={t(language, 'doc.zoomIn')}><ZoomIn className="w-4 h-4" /></button>
        <button onClick={closeTeacherDoc} className="btn-danger btn-sm"><X className="w-4 h-4" aria-hidden /><span>{t(language, 'doc.stop')}</span></button>
      </div>
      <DocToolbar language={language} tool={tool} onTool={pickTool} color={color} highlight={highlight} onColor={pickColor} weight={weight} onWeight={setWeight}
        picked={somePicked} flows={flows} onText={onText} ready={marks.ready}
        canUndo={marks.canUndo} canRedo={marks.canRedo} onUndo={undoMarks} onRedo={redoMarks}
        canClear={marks.marks.length > 0 || marks.scale !== 1} onClear={() => editMarks(() => NO_MARKS)}
        page={page.at} pages={page.all} onPage={(n) => pagesRef.current?.goPage(n)} />
      {marks.full && <p role="alert" className="px-1 text-sm text-amber-300">{t(language, 'mark.full')}</p>}
      <DocumentPages key={doc.media.id} language={language} media={doc.media} zoom={zoom} onView={sendDocView} marks={marks} handle={pagesRef}
        editing={{
          tool: marks.ready ? tool : 'select', color, highlight, weight,
          onAdd: (m) => editMarks((now) => ({ ...now, marks: [...now.marks, m] })),
          onReplace: (id, m) => editMarks((now) => ({ ...now, marks: [...now.marks.filter((x) => x.id !== id), ...(m ? [m] : [])] })),
          onHighlight: (p) => format({ hl: highlight }, p),
          onPickedChange: setSomePicked, onZoom: (z) => { setZoom(z); setTool('select'); }, onFlows: setFlows, onLive: sendLive,
          onPage: (at, all) => setPage((was) => (was.at === at && was.all === all ? was : { at, all })),
        }} />
    </div>
  );
};
