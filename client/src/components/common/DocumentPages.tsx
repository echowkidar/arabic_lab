import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, TriangleAlert } from 'lucide-react';
import { Language } from '../../types';
import { t } from '../../i18n';
import { getPlaybackUrl } from '../../services/api';
import { DOC_START, docFormat, DocMedia, DocView } from '../../services/docSync';
import { renderDocument, RenderedDocument } from '../../services/renderDocument';
import { useWidth } from '../../services/useWidth';

interface DocumentPagesProps {
  language: Language;
  media: DocMedia;
  zoom: number;
  /** Position to keep to (the professor's). The reader cannot scroll then. */
  follow?: DocView;
  /** Where the reader has scrolled to. */
  onView?: (v: DocView) => void;
}

/** A document filling the width of its box, so every screen shows the same lines. */
export const DocumentPages: React.FC<DocumentPagesProps> = ({ language, media, zoom, follow, onView }) => {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const docRef = useRef<RenderedDocument | null>(null);
  const scaleRef = useRef(1);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const boxW = useWidth(scrollerRef);
  const followRef = useRef(follow);
  followRef.current = follow;
  const placeRef = useRef<DocView>(DOC_START); // the reader's place, kept when the size changes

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

  useEffect(() => {
    const host = hostRef.current, scroller = scrollerRef.current, format = docFormat(media);
    if (!host || !scroller) return;
    if (!format) { setState('failed'); return; }
    setState('loading');
    placeRef.current = DOC_START;
    const abort = new AbortController();
    const box = document.createElement('div'); // own box: a slow earlier file cannot write into this one
    host.replaceChildren(box);
    getPlaybackUrl('media', media.id)
      .then((url) => renderDocument(format, url, box, scroller, abort.signal))
      .then((doc) => {
        if (abort.signal.aborted) { doc.dispose(); return; }
        docRef.current = doc;
        setState('ready');
      })
      .catch((e) => { if (!abort.signal.aborted) { console.warn('Document could not be shown:', e); setState('failed'); } });
    return () => { abort.abort(); docRef.current?.dispose(); docRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media.id]);

  // Size: fit the width, then the zoom on top. The place in the text stays the same.
  useEffect(() => {
    const doc = docRef.current, host = hostRef.current, frame = frameRef.current;
    if (state !== 'ready' || !doc || !host || !frame || boxW === 0) return;
    const scale = (Math.max(200, boxW - 24) / doc.width) * zoom;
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
    // Pictures and fonts may still change the height: every screen keeps its place in the text.
    const ro = new ResizeObserver(() => { fit(); goTo(followRef.current || placeRef.current); });
    ro.observe(host);
    return () => ro.disconnect();
  }, [state, boxW, zoom, goTo]);

  useEffect(() => { if (follow && state === 'ready') goTo(follow); }, [follow, state, goTo]);

  const onScroll = () => {
    if (follow) return;
    const v = read();
    if (!v) return;
    placeRef.current = v;
    onView?.({ ...v, zoom });
  };
  const onViewRef = useRef(onView);
  onViewRef.current = onView;
  useEffect(() => { if (state === 'ready') onViewRef.current?.({ ...placeRef.current, zoom }); }, [zoom, state]);

  return (
    <div className="relative flex-1 min-h-0 rounded-lg overflow-hidden bg-[#50565d]">
      {/* Always left to right, so the sideways position means the same in every language. */}
      <div ref={scrollerRef} dir="ltr" onScroll={onScroll} tabIndex={follow ? -1 : 0}
        className={`absolute inset-0 outline-none ${follow ? 'overflow-hidden' : 'overflow-auto'}`}>
        <div ref={frameRef} className="mx-auto my-3 overflow-hidden">
          <div ref={hostRef} style={{ transformOrigin: '0 0' }} />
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
