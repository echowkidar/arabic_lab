// Teacher-led playback: the professor's player drives the same file in the cabins.
import type { MediaShare } from '../types';
import { socket } from './socket';

export type LedAction = 'play' | 'pause' | 'seek' | 'stop';
export interface LedState { mediaId: string; action: 'play' | 'pause'; time: number; at: number }
export const ledTargets = (s: MediaShare): 'ALL' | number[] => (s.targetType === 'ALL' ? 'ALL' : (s.cabins || []));
export const emitLed = (s: MediaShare, action: LedAction, time: number) =>
  socket.emit('media:control', { targets: ledTargets(s), mediaId: s.mediaId, action, time });

/** What the cabins are hearing right now, by media id. */
export function fetchLedStates(): Promise<Record<string, LedState>> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve({}), 3000);
    socket.emit('media:state-request', {}, (list: Array<{ mediaId: string; action: string; time: number }> | undefined) => {
      clearTimeout(timer);
      const at = performance.now();
      const states: Record<string, LedState> = {};
      for (const st of Array.isArray(list) ? list : []) {
        if (st.action === 'play' || st.action === 'pause') states[st.mediaId] = { mediaId: st.mediaId, action: st.action, time: st.time, at };
      }
      resolve(states);
    });
  });
}
