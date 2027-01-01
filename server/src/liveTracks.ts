import type { Response } from 'express';
import type { Server as SocketIOServer, Socket } from 'socket.io';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { AuthRequest, labOf } from './middleware/auth.js';
import { staffRoom } from './realtime.js';
import { isCabinNumber } from './labs.js';
import { studentRecDir } from './controllers/studentRecording.controller.js';

// The tracks open in a student's Voice Recorder, not saved anywhere yet. The cabin only tells
// which ones there are. Their sound is asked for when a professor opens them, is kept while they
// are on the student's screen, and is gone with them.

interface LiveTrack {
  id: string; name: string; offsetSec: number; durationSec: number; volume: number; muted: boolean; fromProfessor: boolean;
  file?: string; mimeType?: string;
}
interface CabinTracks { labId: string; cabin: number; socketId: string; tracks: LiveTrack[]; dropTimer?: NodeJS.Timeout }

const MAX_TRACKS = 12;
const GRACE_MS = 20000; // a short network drop must not lose the files
const TRACK_ID = /^[\w-]{1,60}$/;

const liveDir = path.join(studentRecDir, 'live');
fs.rmSync(liveDir, { recursive: true, force: true }); // left over from before a restart
fs.mkdirSync(liveDir, { recursive: true });

// By lab and cabin: every lab has its own cabin 1.
const placeOf = (labId: string, cabin: number) => `${labId}:${cabin}`;
const cabins = new Map<string, CabinTracks>();
const watchers = new Map<string, string>(); // professor's connection -> place
let io: SocketIOServer | null = null;

const removeFile = (p?: string) => { if (p) fs.promises.unlink(p).catch(() => {}); };
const num = (v: unknown, max: number, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : fallback);
const view = (place: string) => (cabins.get(place)?.tracks || []).map(({ file, mimeType, ...t }) => ({ ...t, ready: Boolean(file) }));
const isWatched = (place: string) => [...watchers.values()].includes(place);

const tellStaff = (labId: string, cabin: number) => io?.to(staffRoom(labId)).emit('tracks:list', { cabin, tracks: view(placeOf(labId, cabin)) });

/** The cabin sends the sound of what is listed in `need`, and shows that the professor has the tracks open. */
function tellCabin(place: string) {
  const c = cabins.get(place);
  if (!c) return;
  const watched = isWatched(place);
  io?.to(c.socketId).emit('tracks:send', { watched, need: watched ? c.tracks.filter((t) => !t.file).map((t) => t.id) : [] });
}

function drop(place: string) {
  const c = cabins.get(place);
  if (!c) return;
  clearTimeout(c.dropTimer);
  c.tracks.forEach((t) => removeFile(t.file));
  cabins.delete(place);
  tellStaff(c.labId, c.cabin);
}

/** A professor's page has (re)connected: what is on the students' screens now. */
export function sendAllTracks(socket: Socket, labId: string) {
  socket.emit('tracks:all', [...cabins].filter(([, c]) => c.labId === labId).map(([place, c]) => ({ cabin: c.cabin, tracks: view(place) })));
}

export function setupLiveTracks(server: SocketIOServer, socket: Socket, who: { labId: string; cabin: () => number | null; isStaff: boolean }) {
  io = server;

  socket.on('tracks:list', (data: { tracks?: unknown }) => {
    const cabin = who.cabin();
    if (!cabin) return;
    const place = placeOf(who.labId, cabin);
    const before = cabins.get(place);
    const seen = new Set<string>();
    const tracks: LiveTrack[] = [];
    for (const x of (Array.isArray(data.tracks) ? data.tracks : []).slice(0, MAX_TRACKS) as any[]) {
      if (typeof x?.id !== 'string' || !TRACK_ID.test(x.id) || seen.has(x.id)) continue;
      seen.add(x.id);
      const old = before?.tracks.find((t) => t.id === x.id);
      tracks.push({
        id: x.id, name: String(x.name || '').slice(0, 60), offsetSec: num(x.offsetSec, 36000), durationSec: num(x.durationSec, 36000),
        volume: num(x.volume, 1.5, 1), muted: Boolean(x.muted), fromProfessor: Boolean(x.fromProfessor), file: old?.file, mimeType: old?.mimeType,
      });
    }
    if (tracks.length === 0) { drop(place); return; }
    clearTimeout(before?.dropTimer);
    before?.tracks.forEach((t) => { if (!seen.has(t.id)) removeFile(t.file); });
    cabins.set(place, { labId: who.labId, cabin, socketId: socket.id, tracks });
    tellStaff(who.labId, cabin);
    tellCabin(place);
  });

  socket.on('tracks:watch', (data: { cabin?: unknown }) => {
    const cabin = Number(data.cabin);
    if (!who.isStaff || !isCabinNumber(cabin)) return;
    unwatch(socket.id);
    const place = placeOf(who.labId, cabin);
    watchers.set(socket.id, place);
    tellCabin(place);
  });
  socket.on('tracks:unwatch', () => unwatch(socket.id));

  // The professor plays or stops something: the student's own player does the same.
  socket.on('tracks:control', (data: { cabin?: unknown; action?: unknown; at?: unknown; only?: unknown; loop?: unknown }) => {
    const c = cabins.get(placeOf(who.labId, Number(data.cabin)));
    if (!who.isStaff || !c || (data.action !== 'play' && data.action !== 'pause')) return;
    server.to(c.socketId).emit('tracks:control', {
      action: data.action, at: num(data.at, 36000), only: typeof data.only === 'string' ? data.only : null, loop: Boolean(data.loop),
    });
  });

  // The professor deletes a track, their own or the student's: the student's page takes it off its screen.
  socket.on('tracks:remove', (data: { cabin?: unknown; id?: unknown }) => {
    const c = cabins.get(placeOf(who.labId, Number(data.cabin)));
    if (!who.isStaff || !c?.tracks.some((t) => t.id === data.id)) return;
    server.to(c.socketId).emit('tracks:remove', { id: data.id });
  });

  socket.on('disconnect', () => {
    unwatch(socket.id);
    cabins.forEach((c, place) => {
      if (c.socketId === socket.id) c.dropTimer = setTimeout(() => { if (cabins.get(place) === c) drop(place); }, GRACE_MS);
    });
  });
}

function unwatch(socketId: string) {
  const place = watchers.get(socketId);
  if (place === undefined) return;
  watchers.delete(socketId);
  tellCabin(place);
}

export const uploadLiveTrack = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, liveDir),
    filename: (_req, _file, cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`),
  }),
  limits: { fileSize: 60 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^audio\//.test(file.mimetype) || file.mimetype === 'video/webm'),
}).single('audio');

export function receiveTrack(req: AuthRequest, res: Response) {
  const cabin = Number(req.user?.cabinNumber || 0);
  const track = cabins.get(placeOf(labOf(req), cabin))?.tracks.find((t) => t.id === req.params.id);
  if (!req.file) return res.status(400).json({ error: 'No audio received.' });
  if (!track) { removeFile(req.file.path); return res.status(404).json({ error: 'Track not found.' }); }
  removeFile(track.file);
  track.file = req.file.path;
  track.mimeType = req.file.mimetype;
  tellStaff(labOf(req), cabin);
  return res.json({ success: true });
}

export function sendTrack(req: AuthRequest, res: Response) {
  const track = cabins.get(placeOf(labOf(req), Number(req.params.cabin)))?.tracks.find((t) => t.id === req.params.id);
  if (!track?.file) return res.status(404).json({ error: 'Track not found.' });
  res.setHeader('Content-Type', track.mimeType || 'audio/webm');
  res.setHeader('Cache-Control', 'no-store');
  return res.sendFile(track.file, (err) => { if (err && !res.headersSent) res.status(404).json({ error: 'Track not found.' }); });
}
