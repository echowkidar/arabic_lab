// Teacher-led playback: the professor's player drives the same file in the cabins.
import type { MediaShare } from '../types';
import { socket } from './socket';

export type LedAction = 'play' | 'pause' | 'seek' | 'stop';
export interface LedState { mediaId: string; action: 'play' | 'pause'; time: number; at: number; targets?: 'ALL' | number[]; since?: number }
/** The student's own control of a file, received during a call. */
export interface PeerControl { cabin: number; mediaId: string; action: LedAction; time: number; at: number }
export const ledTargets = (s: MediaShare): 'ALL' | number[] => (s.targetType === 'ALL' ? 'ALL' : (s.cabins || []));
export const emitLed = (s: MediaShare, action: LedAction, time: number) =>
  socket.emit('media:control', { targets: ledTargets(s), mediaId: s.mediaId, action, time });

/** What the cabins are hearing right now, by media id. */
export function fetchLedStates(): Promise<Record<string, LedState>> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve({}), 3000);
    socket.emit('media:state-request', {}, (list: Array<{ mediaId: string; action: string; time: number; targets?: 'ALL' | number[]; at?: number }> | undefined) => {
      clearTimeout(timer);
      const at = performance.now();
      const states: Record<string, LedState> = {};
      for (const st of Array.isArray(list) ? list : []) {
        if (st.action === 'play' || st.action === 'pause') states[st.mediaId] = { mediaId: st.mediaId, action: st.action, time: st.time, at, targets: st.targets, since: st.at };
      }
      resolve(states);
    });
  });
}

export const reaches = (targets: 'ALL' | number[] | undefined, cabin: number) =>
  targets === 'ALL' || Boolean(targets?.map(Number).includes(cabin));

/** Make the server forget a file that was led only during a call. Nobody's playback changes:
 *  a self-paced file simply goes back into the student's own hands. */
export const releaseLed = (mediaId: string) =>
  socket.emit('media:control', { targets: [], mediaId, action: 'stop', time: 0 });
