// Tracks that are open in a student's Voice Recorder, before they are saved: the professor
// sees which ones there are, can open them, and hears them alone or together with the student.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { PracticeTrack } from './practiceApi';
import { request, SERVER_URL } from './api';
import { socket } from './socket';
import { holdRefresh } from './autoRefresh';

/** What one player does, for another one to do the same. */
export interface TrackCommand { action: 'play' | 'pause'; at: number; only: string | null; loop: boolean }

export interface LiveTrackInfo extends Pick<PracticeTrack, 'id' | 'name' | 'offsetSec' | 'durationSec' | 'volume' | 'muted'> {
  fromProfessor: boolean;
  /** Its sound has reached the server. */
  ready: boolean;
}

// ---------------- Professor ----------------
let lists = new Map<number, LiveTrackInfo[]>();
let openCabin: number | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((fn) => fn());
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const NONE: LiveTrackInfo[] = [];

socket.on('tracks:all', (all: Array<{ cabin: number; tracks: LiveTrackInfo[] }>) => {
  lists = new Map(all.map((x) => [x.cabin, x.tracks]));
  changed();
  if (openCabin !== null) socket.emit('tracks:watch', { cabin: openCabin }); // connected again
});
socket.on('tracks:list', ({ cabin, tracks }: { cabin: number; tracks: LiveTrackInfo[] }) => {
  lists.set(cabin, tracks);
  changed();
});

export const useCabinTracks = (cabin: number | null | undefined) =>
  useSyncExternalStore(subscribe, () => (cabin ? lists.get(cabin) || NONE : NONE));
export const useOpenCabin = () => useSyncExternalStore(subscribe, () => openCabin);

export function openCabinTracks(cabin: number) {
  openCabin = cabin;
  socket.emit('tracks:watch', { cabin });
  changed();
}
export function closeCabinTracks() {
  openCabin = null;
  socket.emit('tracks:unwatch', {});
  changed();
}

/** The sound of one track, as soon as the student's computer has sent it. */
export async function fetchLiveTrack(cabin: number, id: string, signal: AbortSignal): Promise<Blob> {
  await new Promise<void>((resolve, reject) => {
    let off = () => {};
    const look = () => {
      const track = lists.get(cabin)?.find((x) => x.id === id);
      if (track && !track.ready && !signal.aborted) return;
      off();
      signal.removeEventListener('abort', look);
      if (track?.ready) resolve(); else reject(new Error('The track is no longer there'));
    };
    off = subscribe(look);
    signal.addEventListener('abort', look);
    look();
  });
  const token = localStorage.getItem('arabic_lab_token');
  const res = await fetch(`${SERVER_URL}/api/live-tracks/${cabin}/${id}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.blob();
}

export const playAtStudent = (cabin: number, command: TrackCommand) => socket.emit('tracks:control', { cabin, ...command });
/** Only the professor may delete what the professor recorded, also before it is saved. */
export const removeAtStudent = (cabin: number, id: string) => socket.emit('tracks:remove', { cabin, id });

// ---------------- Student ----------------
type OwnTrack = PracticeTrack & { blob: Blob };

/** Tells the professor's page which tracks are here, and sends their sound when it is asked for. */
export function useShareTracks(tracks: OwnTrack[], onRemove: (id: string) => void): { watched: boolean; command: TrackCommand | null } {
  const [watched, setWatched] = useState(false);
  const [command, setCommand] = useState<TrackCommand | null>(null);
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const removeRef = useRef(onRemove);
  removeRef.current = onRemove;

  const announce = () => socket.emit('tracks:list', {
    tracks: tracksRef.current.map(({ id, name, offsetSec, durationSec, volume, muted, fromProfessor }) => ({ id, name, offsetSec, durationSec, volume, muted, fromProfessor })),
  });
  // A little later: moving a volume slider changes the list many times a second.
  useEffect(() => {
    const timer = window.setTimeout(announce, 250);
    return () => clearTimeout(timer);
  }, [tracks]);

  useEffect(() => {
    const sending = new Set<string>();
    const onSend = async ({ watched: on, need }: { watched: boolean; need: string[] }) => {
      setWatched(on);
      holdRefresh('tracks-watched', on);
      for (const id of need) {
        const track = tracksRef.current.find((x) => x.id === id);
        if (!track || sending.has(id)) continue;
        sending.add(id);
        const fd = new FormData();
        fd.append('audio', track.blob, 'track');
        await request(`/live-tracks/${id}`, { method: 'POST', body: fd }).catch((e) => console.warn('Track not sent to the professor:', e));
        sending.delete(id);
      }
    };
    const onControl = (c: TrackCommand) => setCommand({ ...c }); // a new object every time: the same command may come twice
    const onDelete = ({ id }: { id: string }) => removeRef.current(id); // the professor deleted it
    const offline = () => { setWatched(false); holdRefresh('tracks-watched', false); };
    socket.on('connect', announce);
    socket.on('disconnect', offline);
    socket.on('tracks:send', onSend);
    socket.on('tracks:control', onControl);
    socket.on('tracks:remove', onDelete);
    return () => {
      socket.off('connect', announce);
      socket.off('disconnect', offline);
      socket.off('tracks:send', onSend);
      socket.off('tracks:control', onControl);
      socket.off('tracks:remove', onDelete);
      holdRefresh('tracks-watched', false);
      socket.emit('tracks:list', { tracks: [] });
    };
  }, []);

  return { watched, command };
}
