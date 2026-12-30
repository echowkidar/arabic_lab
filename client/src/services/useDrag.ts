import React, { useCallback, useEffect, useRef, useState } from 'react';

const MARGIN = 8;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, Math.max(min, max)));

/**
 * Lets a floating picture be dragged out of the way with the mouse or a finger. It moves
 * from the place its classes give it and never leaves the page (or, with `inParent`, the
 * box around it). Give `key` a new value when the element is another one than before.
 */
export function useDrag(target: React.RefObject<HTMLElement | null>, key: string, inParent = false) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const offsetRef = useRef(offset);
  const startRef = useRef<{ id: number; x: number; y: number; from: { x: number; y: number } } | null>(null);

  const moveTo = useCallback((x: number, y: number) => {
    const el = target.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (!r.width) return; // not on screen
    const now = offsetRef.current;
    const box = inParent ? el.parentElement?.getBoundingClientRect() : undefined;
    const area = box ?? { left: 0, top: 0, right: document.documentElement.clientWidth, bottom: window.innerHeight };
    const homeX = r.left - now.x;
    const homeY = r.top - now.y;
    const next = {
      x: clamp(homeX + x, area.left + MARGIN, area.right - r.width - MARGIN) - homeX,
      y: clamp(homeY + y, area.top + MARGIN, area.bottom - r.height - MARGIN) - homeY,
    };
    if (Math.abs(next.x - now.x) < 0.5 && Math.abs(next.y - now.y) < 0.5) return;
    offsetRef.current = next;
    setOffset(next);
  }, [target, inParent]);

  // Dragged before: stay inside when the page, the box or the picture itself changes size.
  useEffect(() => {
    const el = target.current;
    if (!el) return;
    const keepInside = () => {
      const { x, y } = offsetRef.current;
      if (x || y) moveTo(x, y);
    };
    keepInside();
    const seen = new ResizeObserver(keepInside);
    seen.observe(el);
    if (inParent && el.parentElement) seen.observe(el.parentElement);
    window.addEventListener('resize', keepInside);
    return () => { seen.disconnect(); window.removeEventListener('resize', keepInside); };
  }, [target, key, inParent, moveTo]);

  const handlers = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || (e.target as Element).closest('button, a, input, select')) return;
      startRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: offsetRef.current };
      e.currentTarget.setPointerCapture(e.pointerId);
      e.preventDefault(); // no text selection while dragging
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const s = startRef.current;
      if (s?.id === e.pointerId) moveTo(s.from.x + e.clientX - s.x, s.from.y + e.clientY - s.y);
    },
    onPointerUp: () => { startRef.current = null; },
    onPointerCancel: () => { startRef.current = null; },
  };
  const style: React.CSSProperties = { transform: `translate(${offset.x}px, ${offset.y}px)` };
  return { handlers, style };
}
