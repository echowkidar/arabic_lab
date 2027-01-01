// The small picture of each cabin's screen and its microphone level. They change several times a second,
// so they are kept outside the state of the page: only the card that shows them is drawn again, not the
// whole page with every window that is open on it.
import { useSyncExternalStore } from 'react';

const screens = new Map<number, string>();
const levels = new Map<number, number>();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

// What arrives within a moment, from all cabins, is shown in one go.
const SHOW_MS = 250;
let timer: number | null = null;
const changed = () => {
  timer ??= window.setTimeout(() => { timer = null; listeners.forEach((fn) => fn()); }, SHOW_MS);
};

export const cabinScreen = (cabin: number) => screens.get(cabin) ?? null;
/** `null`: the cabin is gone. */
export function setCabinScreen(cabin: number, picture: string | null) {
  if (picture === cabinScreen(cabin)) return;
  if (picture) screens.set(cabin, picture); else screens.delete(cabin);
  changed();
}
export function setCabinLevel(cabin: number, level: number) {
  if (levels.get(cabin) === level) return;
  levels.set(cabin, level);
  changed();
}
export function clearCabins() {
  screens.clear(); levels.clear();
  changed();
}

const SPEAKING = 20;
export const useCabinScreen = (cabin: number) => useSyncExternalStore(subscribe, () => cabinScreen(cabin));
export const useCabinLevel = (cabin: number) => useSyncExternalStore(subscribe, () => levels.get(cabin) ?? 0);
export const isSpeaking = (level: number) => level > SPEAKING;
/** The cabins where somebody speaks, as "3,7": a text, so that nothing is drawn again while it stays the same. */
export const useSpeakingCabins = (wanted = true) =>
  useSyncExternalStore(subscribe, () => (wanted ? [...levels].filter(([, l]) => isSpeaking(l)).map(([n]) => n).sort((a, b) => a - b).join() : ''));
