import { useEffect, useState, type RefObject } from 'react';

/** Current width of an element in pixels (0 until it is on screen). */
export const useWidth = (ref: RefObject<HTMLElement | null>): number => useSize(ref, 'clientWidth');
export const useHeight = (ref: RefObject<HTMLElement | null>): number => useSize(ref, 'clientHeight');

function useSize(ref: RefObject<HTMLElement | null>, side: 'clientWidth' | 'clientHeight'): number {
  const [size, setSize] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setSize(el[side]);
    const ro = new ResizeObserver(() => setSize(el[side]));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, side]);
  return size;
}
