import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Loader2, TriangleAlert } from 'lucide-react';
import { Language } from '../../types';
import { t } from '../../i18n';
import { getPlaybackUrl } from '../../services/api';
import { DOC_START, docFormat, DocMedia, DocView, LiveMarks } from '../../services/docSync';
import { DocMarks, formatText, InkMark, LivePointer, Mark, markId, NO_MARKS, NoteMark, Picked, pickedQuads, pickedText, selectText, Shape } from '../../services/docMarks';
import { MarkLayer } from '../../services/markLayer';
import { renderDocument, RenderedDocument } from '../../services/renderDocument';
import { useHeight, useWidth } from '../../services/useWidth';

export type DocTool = 'select' | 'highlight' | 'pen' | Shape | 'note' | 'erase' | 'point' | 'area';

/** What the professor works with. */
export interface DocEditing {
  tool: DocTool;
  color: string;
  highlight: string;
  /** Thickness 1..3; also the size of a note. */
  weight: number;
  onAdd: (m: Mark) => void;
  onReplace: (id: string, m: Mark | null) => void;
  onHighlight: (p: Picked) => void;
  onPickedChange: (some: boolean) => void;
  onZoom: (zoom: number) => void;
  onPage: (page: number, pages: number) => void;
  /** Known once the file is open: can the size of its text be changed? */
  onFlows: (flows: boolean) => void;
  onLive: (live: LiveMarks) => void;
}

export interface DocumentPagesHandle { picked: () => Picked | null; goPage: (page: number) => void }

interface DocumentPagesProps {
  language: Language;
  media: DocMedia;
  zoom: number;
  /** Position to keep to (the professor's). The reader cannot scroll then. */
  follow?: DocView;
  /** Where the reader has scrolled to. */
  onView?: (v: DocView) => void;
  marks?: DocMarks;
  live?: LiveMarks;
  editing?: DocEditing;
  handle?: React.Ref<DocumentPagesHandle>;
}

export const MAX_ZOOM = 5;
const PEN = [2, 3.5, 7], MARKER = [12, 18, 28], NOTE = [14, 19, 28];
const LIVE_MS = 50;
const CURSOR: Partial<Record<DocTool, string>> = { select: 'auto', highlight: 'text', erase: 'cell', point: 'none', area: 'zoom-in', note: 'copy' };
const SHAPES: DocTool[] = ['line', 'arrow', 'rect', 'ellipse'];

type NoteDraft = { id: string | null; a: number; x: number; y: number; text: string; color: string; size: number; left: number; top: number };

/** A document filling the width of its box, so every screen shows the same lines. */
export const DocumentPages: React.FC<DocumentPagesProps> = ({ language, media, zoom, follow, onView, marks = NO_MARKS, live, editing, handle }) => {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const docRef = useRef<RenderedDocument | null>(null);
  const layerRef = useRef<MarkLayer | null>(null);
  const scaleRef = useRef(1);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const boxW = useWidth(scrollerRef), boxH = useHeight(scrollerRef);
  const followRef = useRef(follow);
  followRef.current = follow;
  const placeRef = useRef<DocView>(DOC_START); // the reader's place, kept when the size changes
  const chosenRef = useRef(false); // the next size goes with a place that was chosen for it (zoomTo)
  const marksRef = useRef(marks);
  marksRef.current = marks;
  const shownMarks = useRef(NO_MARKS); // what the text on screen is formatted with
  const editRef = useRef(editing);
  editRef.current = editing;
  const selectable = Boolean(editing);

  const read = useCallback((): DocView | null => {
    const sc = scrollerRef.current, doc = docRef.current;
    if (!sc || !doc) return null;
    const top = sc.getBoundingClientRect().top;
    // Paragraphs come in reading order: find the last one that starts above the top edge.
    let lo = 0, hi = doc.anchors.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (doc.anchors[mid].getBoundingClientRect().top <= top + 1) lo = mid; else hi = mid - 1;
    }
    const room = sc.scrollWidth - sc.clientWidth;
    return {
      anchor: lo, offset: (top - doc.anchors[lo].getBoundingClientRect().top) / scaleRef.current,
      left: room > 0 ? sc.scrollLeft / room : 0, zoom: 1,
    };
  }, []);

  const goTo = useCallback((v: DocView) => {
    const sc = scrollerRef.current, doc = docRef.current;
    if (!sc || !doc) return;
    const el = doc.anchors[Math.min(v.anchor, doc.anchors.length - 1)];
    sc.scrollTop += el.getBoundingClientRect().top - sc.getBoundingClientRect().top + v.offset * scaleRef.current;
    sc.scrollLeft = v.left * (sc.scrollWidth - sc.clientWidth);
  }, []);

  const tellPage = useCallback(() => {
    const sc = scrollerRef.current, doc = docRef.current;
    if (!sc || !doc || !editRef.current) return;
    const line = sc.getBoundingClientRect().top + sc.clientHeight / 3;
    let page = 1;
    doc.pages.forEach((p, i) => { if (p.getBoundingClientRect().top <= line) page = i + 1; });
    editRef.current.onPage(page, doc.pages.length);
  }, []);

  useEffect(() => {
    const host = hostRef.current, scroller = scrollerRef.current, format = docFormat(media);
    if (!host || !scroller) return;
    if (!format) { setState('failed'); return; }
    setState('loading');
    placeRef.current = DOC_START;
    shownMarks.current = NO_MARKS;
    const abort = new AbortController();
    const box = document.createElement('div'); // own box: a slow earlier file cannot write into this one
    box.style.isolation = 'isolate'; // Word pages have layers of their own; the marks stay above them
    host.replaceChildren(box);
    getPlaybackUrl('media', media.id)
      .then((url) => renderDocument(format, url, box, scroller, abort.signal, selectable))
      .then((doc) => {
        if (abort.signal.aborted) { doc.dispose(); return; }
        docRef.current = doc;
        layerRef.current = new MarkLayer(host, doc.anchors);
        editRef.current?.onFlows(doc.flows);
        setState('ready');
      })
      .catch((e) => { if (!abort.signal.aborted) { console.warn('Document could not be shown:', e); setState('failed'); } });
    return () => {
      abort.abort();
      layerRef.current?.dispose(); layerRef.current = null;
      docRef.current?.dispose(); docRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media.id]);

  // Size: fit the width, then the zoom on top. The place in the text stays the same. A follower whose
  // screen is lower than the professor's gets a smaller page, so nothing is missing at the bottom.
  const most = follow?.tall ? boxH / follow.tall : Infinity;
  useEffect(() => {
    const doc = docRef.current, host = hostRef.current, frame = frameRef.current;
    if (state !== 'ready' || !doc || !host || !frame || boxW === 0) return;
    // Look where the reader is now: on a busy page the last scroll may not have been reported yet.
    if (frame.style.width && !chosenRef.current) placeRef.current = read() || placeRef.current;
    chosenRef.current = false;
    const wide = (Math.max(200, boxW - 24) / doc.width) * zoom;
    const scale = Math.max(wide / 2, Math.min(wide, most)); // never too small to read
    scaleRef.current = scale;
    host.style.width = `${doc.width}px`;
    host.style.transform = `scale(${scale})`;
    const fit = () => {
      frame.style.width = `${doc.width * scale}px`;
      frame.style.height = `${host.offsetHeight * scale}px`;
    };
    fit();
    doc.setScale(scale);
    goTo(followRef.current || placeRef.current);
    tellPage();
    // Pictures, fonts and text size may still change the height: every screen keeps its place in the text.
    const ro = new ResizeObserver(() => { fit(); layerRef.current?.draw(marksRef.current.marks); goTo(followRef.current || placeRef.current); });
    ro.observe(host);
    return () => ro.disconnect();
  }, [state, boxW, most, zoom, read, goTo, tellPage]);

  // Marks: formatting goes into the text itself, the rest is drawn over the page.
  useEffect(() => {
    const doc = docRef.current, host = hostRef.current, layer = layerRef.current;
    if (state !== 'ready' || !doc || !host || !layer) return;
    if (doc.flows) {
      const before = shownMarks.current;
      const picked = editRef.current && pickedText(host, doc.anchors);
      const place = followRef.current || (before.scale !== marks.scale ? read() : null);
      formatText(host, doc.anchors, before, marks);
      shownMarks.current = marks;
      if (picked?.k === 'text') selectText(doc.anchors, picked.range);
      if (place) goTo(place);
    }
    layer.draw(marks.marks);
  }, [state, marks, read, goTo]);

  useEffect(() => { if (follow && state === 'ready') goTo(follow); }, [follow, state, goTo]);

  useEffect(() => {
    if (state !== 'ready' || !live) return;
    layerRef.current?.point(live.pointer);
    layerRef.current?.drawDraft(live.draft);
  }, [live, state]);

  const onScroll = () => {
    if (follow) return;
    const v = read();
    if (!v) return;
    placeRef.current = v;
    tellView();
    tellPage();
  };
  const onViewRef = useRef(onView);
  onViewRef.current = onView;
  const tellView = useCallback(() => onViewRef.current?.({ ...placeRef.current, zoom, tall: boxH / scaleRef.current }), [zoom, boxH]);
  useEffect(() => { if (state === 'ready') tellView(); }, [state, boxW, tellView]);

  // ---- The professor's tools ----
  const picked = useCallback((): Picked | null => {
    const doc = docRef.current, host = hostRef.current;
    if (!doc || !host) return null;
    return doc.flows ? pickedText(host, doc.anchors) : pickedQuads(host, doc.pages);
  }, []);

  useImperativeHandle(handle, () => ({
    picked,
    goPage: (page) => {
      const sc = scrollerRef.current, el = docRef.current?.pages[page - 1];
      if (sc && el) sc.scrollTop += el.getBoundingClientRect().top - sc.getBoundingClientRect().top - 8;
    },
  }), [picked]);

  useEffect(() => {
    if (!selectable) return;
    let some = false;
    const onChange = () => {
      const sel = window.getSelection(), host = hostRef.current;
      const now = Boolean(sel && !sel.isCollapsed && host?.contains(sel.anchorNode));
      if (now !== some) { some = now; editRef.current?.onPickedChange(now); }
    };
    document.addEventListener('selectionchange', onChange);
    return () => document.removeEventListener('selectionchange', onChange);
  }, [selectable]);

  const [note, setNote] = useState<NoteDraft | null>(null);
  const saveNote = () => {
    if (!note) return;
    setNote(null);
    const text = note.text.trim();
    const m: NoteMark | null = text ? { id: markId(), k: 'note', a: note.a, x: note.x, y: note.y, text, color: note.color, size: note.size } : null;
    if (note.id) editing?.onReplace(note.id, m); else if (m) editing?.onAdd(m);
  };

  /** The stroke, shape or rectangle in progress. */
  const drawing = useRef<{ mark: Mark; area: boolean; sent: number; from: [number, number] } | null>(null);
  const erasing = useRef(false);
  const lastLive = useRef(0);
  const liveNow = () => {
    if (performance.now() - lastLive.current < LIVE_MS) return false;
    lastLive.current = performance.now();
    return true;
  };
  const pointerTimer = useRef(0);
  /** Not with every move of the mouse, but the place where it stops always arrives. */
  const sendPointer = (pointer: LivePointer) => {
    clearTimeout(pointerTimer.current);
    if (liveNow()) { editing?.onLive({ pointer, draft: null }); return; }
    pointerTimer.current = window.setTimeout(() => {
      lastLive.current = performance.now();
      editRef.current?.onLive({ pointer, draft: null });
    }, LIVE_MS);
  };
  const hidePointer = useCallback(() => {
    clearTimeout(pointerTimer.current);
    layerRef.current?.point(null);
    editRef.current?.onLive({ pointer: null, draft: null });
  }, []);
  const tool = editing?.tool;
  useEffect(() => (tool === 'point' ? hidePointer : undefined), [tool, hidePointer]); // another tool: the pointer goes away

  const eraseAt = (x: number, y: number) => {
    const m = layerRef.current?.hit(marksRef.current.marks, x, y);
    if (m) editing?.onReplace(m.id, null);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const layer = layerRef.current;
    if (!editing || !layer || !tool || e.button !== 0 || (e.target as Element).closest('textarea')) return;
    if (tool === 'select' || tool === 'point') return;
    const target = e.target as Element;
    if (tool === 'highlight' && e.pointerType !== 'touch' && target.tagName !== 'IMG' // a finger cannot select words: it draws
      && (docRef.current?.flows ? docRef.current.anchors.some((p) => p.contains(target)) : target.closest('.doc-text span'))) {
      window.addEventListener('pointerup', () => window.setTimeout(() => {
        const p = picked();
        if (p) { editRef.current?.onHighlight(p); window.getSelection()?.removeAllRanges(); }
      }), { once: true });
      return; // the browser selects the words
    }
    e.preventDefault();
    if (note) { saveNote(); return; }
    if (tool === 'erase') {
      e.currentTarget.setPointerCapture(e.pointerId); // let go outside the page: that ends it too
      erasing.current = true;
      eraseAt(e.clientX, e.clientY);
      return;
    }
    const { a, x, y } = layer.locate(e.clientX, e.clientY);
    if (tool === 'note') {
      const old = layer.hit(marksRef.current.marks, e.clientX, e.clientY);
      const frame = frameRef.current!.getBoundingClientRect();
      const at = { left: Math.max(4, Math.min(e.clientX - frame.left, frame.width - 260)), top: e.clientY - frame.top };
      setNote(old?.k === 'note' ? { ...at, ...old } : { ...at, id: null, a, x, y, text: '', color: editing.color, size: NOTE[editing.weight - 1] });
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const id = markId(), k = editing.weight - 1;
    const mark: Mark = tool === 'pen' || tool === 'highlight'
      ? { id, k: 'ink', a, pts: [x, y], color: tool === 'pen' ? editing.color : editing.highlight, w: (tool === 'pen' ? PEN : MARKER)[k], ...(tool === 'highlight' ? { marker: true } : {}) }
      : tool === 'area' ? { id, k: 'shape', shape: 'rect', a, pts: [x, y, x, y], color: '#2563eb', w: 1.5 }
        : { id, k: 'shape', shape: tool, a, pts: [x, y, x, y], color: editing.color, w: PEN[k] };
    drawing.current = { mark, area: tool === 'area', sent: 0, from: [e.clientX, e.clientY] };
    layer.drawDraft(mark);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const layer = layerRef.current;
    if (!editing || !layer) return;
    if (tool === 'point') {
      const p = layer.locate(e.clientX, e.clientY);
      layer.point(p);
      sendPointer(p);
      return;
    }
    if (erasing.current) { eraseAt(e.clientX, e.clientY); return; }
    const d = drawing.current;
    if (!d) return;
    const m = d.mark;
    if (m.k === 'ink') {
      const steps = e.nativeEvent.getCoalescedEvents?.() || [];
      for (const s of steps.length ? steps : [e.nativeEvent]) {
        const { x, y } = layer.locate(s.clientX, s.clientY, m.a);
        if (Math.hypot(x - m.pts[m.pts.length - 2], y - m.pts[m.pts.length - 1]) * scaleRef.current >= 2 && m.pts.length < 5990) m.pts.push(x, y);
      }
      if (m.pts.length > d.sent && liveNow()) {
        editing.onLive({ pointer: null, draft: { ...m, pts: m.pts.slice(d.sent) } as InkMark, more: d.sent > 0 });
        d.sent = m.pts.length;
      }
    } else if (m.k === 'shape') {
      const { x, y } = layer.locate(e.clientX, e.clientY, m.a);
      m.pts = [m.pts[0], m.pts[1], x, y];
      if (!d.area && liveNow()) editing.onLive({ pointer: null, draft: m });
    }
    layer.drawDraft(m);
  };

  /** Zoom so that the chosen part fills the screen. */
  const zoomTo = (x1: number, y1: number, x2: number, y2: number) => {
    const sc = scrollerRef.current, layer = layerRef.current, doc = docRef.current, host = hostRef.current;
    if (!sc || !layer || !doc || !host) return;
    const w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
    const next = Math.min(MAX_ZOOM, Math.max(0.5, zoom * Math.min(sc.clientWidth / w, sc.clientHeight / h) * 0.94));
    const grow = next / zoom, scale = scaleRef.current * grow;
    const at = layer.locate(Math.min(x1, x2), Math.min(y1, y2));
    const left = (Math.min(x1, x2) - host.getBoundingClientRect().left) * grow - (sc.clientWidth - w * grow) / 2;
    const room = doc.width * scale - sc.clientWidth;
    placeRef.current = {
      anchor: at.a, offset: at.y - (sc.clientHeight - h * grow) / 2 / scale,
      left: room > 0 ? Math.max(0, Math.min(1, left / room)) : 0, zoom: 1,
    };
    const rounded = Math.round(next * 100) / 100;
    chosenRef.current = rounded !== zoom;
    editing?.onZoom(rounded);
    if (rounded === zoom) goTo(placeRef.current);
  };

  const onPointerUp = (e: React.PointerEvent) => {
    erasing.current = false;
    const d = drawing.current;
    drawing.current = null;
    if (!d || !editing) return;
    layerRef.current?.drawDraft(null);
    const small = Math.hypot(e.clientX - d.from[0], e.clientY - d.from[1]) < 6;
    if (d.area) { if (!small && e.type === 'pointerup') zoomTo(...d.from, e.clientX, e.clientY); return; }
    if (d.mark.k === 'shape' && small) { editing.onLive({ pointer: null, draft: null }); return; } // a click, not a shape
    editing.onAdd({ ...d.mark });
  };

  const drawTool = Boolean(tool && (SHAPES.includes(tool) || ['pen', 'highlight', 'erase', 'area', 'point'].includes(tool)));

  return (
    <div className="relative flex-1 min-h-0 rounded-lg overflow-hidden bg-[#50565d]">
      {/* Always left to right, so the sideways position means the same in every language. */}
      <div ref={scrollerRef} dir="ltr" onScroll={onScroll} tabIndex={follow ? -1 : 0} style={{ overflowAnchor: 'none' }}
        className={`absolute inset-0 outline-none ${follow ? 'overflow-hidden' : 'overflow-auto'}`}>
        <div ref={frameRef} className="relative mx-auto my-3 overflow-hidden" data-doc-frame
          style={editing && { cursor: CURSOR[editing.tool] || 'crosshair', touchAction: drawTool ? 'none' : undefined, userSelect: tool === 'select' || tool === 'highlight' ? 'text' : 'none' }}
          onPointerDown={editing && onPointerDown} onPointerMove={editing && onPointerMove}
          onPointerUp={editing && onPointerUp} onPointerCancel={editing && onPointerUp}
          onPointerLeave={editing && (() => { if (tool === 'point') hidePointer(); })}>
          <div ref={hostRef} style={{ transformOrigin: '0 0' }} />
          {note && (
            <textarea autoFocus dir="auto" value={note.text} maxLength={1000} rows={2} aria-label={t(language, 'mark.note')} placeholder={t(language, 'mark.notePlaceholder')}
              onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)}
              onChange={(e) => setNote({ ...note, text: e.target.value })} onBlur={saveNote}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') setNote(null);
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveNote(); }
              }}
              className="absolute w-64 rounded-md border-2 bg-[#fffbe6] p-2 font-semibold shadow-xl outline-none resize"
              style={{ left: note.left, top: note.top, color: note.color, borderColor: note.color, fontSize: Math.min(note.size, 20), cursor: 'text' }} />
          )}
        </div>
      </div>
      {state !== 'ready' && (
        <div className="absolute inset-0 flex items-center justify-center gap-2 p-6 text-center text-sm text-white" role="status">
          {state === 'loading' ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden /> : <TriangleAlert className="w-5 h-5 shrink-0" aria-hidden />}
          {t(language, state === 'loading' ? 'doc.loading' : 'doc.failed')}
        </div>
      )}
    </div>
  );
};
