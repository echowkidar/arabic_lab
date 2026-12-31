// A call runs directly between two computers. When one of them loses the server (no internet), the call can go on:
// it is over when the picture and voice are, not when the server is away. The server keeps it in mind meanwhile,
// and each side takes it up again when it is back ('call-resume' in server/src/socket.ts).
import { callSession, peerLine } from './rtcEngine';
import { socket } from './socket';

/** Without the server nobody tells us that the other side is gone. So long may the line be down then. */
const GIVE_UP_MS = 8 * 1000;

const downSince = new Map<string, number>();
const otherAway = new Set<string>();

/** Has the other side lost the server? */
export function noteOtherSide(roomId: string, away: boolean): void {
  if (away) otherAway.add(roomId);
  else otherAway.delete(roomId);
}

export type CallLine = 'runs' | 'hungUp' | 'lost';
export function callLine(roomId: string): CallLine {
  const line = peerLine(callSession(roomId));
  if (line === 'up') { downSince.delete(roomId); return 'runs'; }
  if (line === 'closed') return 'hungUp';
  const since = downSince.get(roomId) ?? Date.now();
  downSince.set(roomId, since);
  return Date.now() - since < GIVE_UP_MS ? 'runs' : 'lost';
}

/** Looks after the running calls (asked for every time). While the server knows both sides, it says when a call is over. */
export function watchCalls(running: () => string[], over: (roomId: string, how: Exclude<CallLine, 'runs'>) => void): () => void {
  const timer = window.setInterval(() => {
    const rooms = running();
    [...downSince.keys(), ...otherAway].forEach((r) => { if (!rooms.includes(r)) { downSince.delete(r); otherAway.delete(r); } });
    rooms.forEach((roomId) => {
      const line = callLine(roomId);
      if (line !== 'runs' && (!socket.connected || otherAway.has(roomId))) over(roomId, line);
    });
  }, 1000);
  return () => clearInterval(timer);
}
