import { Response } from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { prisma } from '../prisma.js';
import { AuthRequest, labOf } from '../middleware/auth.js';
import { LearnerRequest } from './learner.controller.js';
import { emitTo, cabinRoom, staffRoom } from '../realtime.js';
import { studentRecDir, countWaitingRecordings } from './studentRecording.controller.js';
import { shareModeForCabin } from './media.controller.js';

const practiceDir = path.join(studentRecDir, 'practice');
if (!fs.existsSync(practiceDir)) fs.mkdirSync(practiceDir, { recursive: true });

const MAX_TRACKS = 12;
const MAX_SESSIONS = 100;
const MAX_LISTED = 300; // in the professor's list

export const uploadPracticeAudio = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, practiceDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname) || '.webm';
      cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 10)}${ext}`);
    },
  }),
  limits: { fileSize: 60 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^audio\//.test(file.mimetype) || file.mimetype === 'video/webm'),
}).single('audio');

const learnerSelect = { id: true, rollNo: true, name: true };
const tracksInclude = { orderBy: [{ order: 'asc' as const }, { createdAt: 'asc' as const }] };

function removeFile(p: string) {
  try { if (p && fs.existsSync(p)) fs.unlinkSync(p); } catch (e) { console.warn('file delete failed', e); }
}

// Saving a review locks the work it is about, like grading does for a recording: the session
// and the tracks it had by then stay as the professor heard them. A track recorded later is a
// new attempt and stays the student's own until the review is saved again.
type ReviewState = { status: string; reviewedAt: Date | null };
const SESSION_LOCKED = 'Reviewed sessions are locked by the professor.';
const TRACK_LOCKED = 'Reviewed tracks are locked by the professor.';
// What the professor recorded at the student's computer is the professor's own work.
const PROFESSOR_TRACK = 'Only the professor can delete a track the professor recorded.';

function isTrackLocked(t: { createdAt: Date }, s: ReviewState) {
  return s.status === 'REVIEWED' && (!s.reviewedAt || t.createdAt <= s.reviewedAt);
}

// The same rule over all sessions: reviewed ones with a track the professor has not heard yet.
// Plain SQL because a Prisma filter cannot compare a track with its session.
async function reviewedWithNewTrack(labId: string) {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT s."id" FROM "PracticeSession" s JOIN "PracticeTrack" t ON t."sessionId" = s."id"
      JOIN "Learner" l ON l."id" = s."learnerId"
    WHERE l."labId" = ${labId} AND s."status" = 'REVIEWED' AND t."createdAt" > s."reviewedAt"
    GROUP BY s."id" ORDER BY s."updatedAt" DESC LIMIT ${MAX_LISTED}`;
  return rows.map((r) => r.id);
}

function trackView(t: any, s: ReviewState) {
  const { filePath, ...rest } = t;
  return { ...rest, locked: isTrackLocked(t, s) };
}

function sessionView(s: any) {
  return { ...s, tracks: (s.tracks || []).map((t: any) => trackView(t, s)) };
}

/** `cabin`: also the student's page there, when somebody else changed the session. */
function notifyUpdated(labId: string, sessionId: string, cabin?: number | null) {
  emitTo(cabin ? [staffRoom(labId), cabinRoom(labId, cabin)] : staffRoom(labId), 'practice:updated', { sessionId });
}

function clamp(n: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, n));
}

// Validates a reference MediaItem for this student's cabin.
async function resolveReference(labId: string, id: string, cabin: number): Promise<{ ok: true; title: string; kind: string } | { ok: false; error: string }> {
  const m = await prisma.mediaItem.findUnique({ where: { id, labId }, select: { title: true, kind: true } });
  if (!m) return { ok: false, error: 'Reference track not found.' };
  if (m.kind !== 'AUDIO' && m.kind !== 'VIDEO') return { ok: false, error: 'The reference must be an audio or video file.' };
  const mode = await shareModeForCabin(labId, id, cabin);
  if (!mode) return { ok: false, error: 'That file is not shared with your cabin.' };
  if (mode !== 'student') return { ok: false, error: 'Your professor controls this file. Choose a self-paced one.' };
  return { ok: true, title: m.title, kind: m.kind };
}

async function ownSession(req: LearnerRequest) {
  const s = await prisma.practiceSession.findUnique({ where: { id: String(req.params.id) } });
  return s && s.learnerId === req.learnerId ? s : null;
}

/** With `labId`: for the staff of that lab, and with the student's name. */
async function fullSession(id: string, labId?: string) {
  return prisma.practiceSession.findUnique({
    where: { id, ...(labId ? { learner: { labId } } : {}) },
    include: { tracks: tracksInclude, ...(labId ? { learner: { select: learnerSelect } } : {}) },
  });
}

// Sessions the student cannot delete to make room (reviewed, or with a track of the professor)
// do not count towards MAX_SESSIONS.
function countTowardsLimit(learnerId: string) {
  return prisma.practiceSession.count({ where: { learnerId, status: { not: 'REVIEWED' }, tracks: { none: { fromProfessor: true } } } });
}

// ---------- Student ----------

export async function createSession(req: LearnerRequest, res: Response) {
  try {
    const count = await countTowardsLimit(req.learnerId!);
    if (count >= MAX_SESSIONS) return res.status(400).json({ error: `You can keep at most ${MAX_SESSIONS} practice sessions. Delete some old ones first.` });
    const title = String(req.body?.title || '').trim().slice(0, 120) || 'Practice session';
    const cabin = Number(req.user?.cabinNumber || 0);
    let ref: { referenceMediaId: string; referenceTitle: string; referenceKind: string } | null = null;
    if (req.body?.referenceMediaId) {
      const id = String(req.body.referenceMediaId);
      const r = await resolveReference(labOf(req), id, cabin);
      if (!r.ok) return res.status(400).json({ error: r.error });
      ref = { referenceMediaId: id, referenceTitle: r.title, referenceKind: r.kind };
    }
    const s = await prisma.practiceSession.create({
      data: { learnerId: req.learnerId!, cabinNumber: req.user?.cabinNumber ?? null, title, ...(ref || {}) },
      include: { tracks: tracksInclude },
    });
    return res.status(201).json({ session: sessionView(s) });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function createFromRecording(req: LearnerRequest, res: Response) {
  let copied = '';
  try {
    const rec = await prisma.studentRecording.findUnique({ where: { id: String(req.params.recordingId) } });
    if (!rec || rec.learnerId !== req.learnerId) return res.status(404).json({ error: 'Recording not found.' });
    if (!rec.filePath || !fs.existsSync(rec.filePath)) return res.status(404).json({ error: 'Recording file is missing.' });
    const count = await countTowardsLimit(req.learnerId!);
    if (count >= MAX_SESSIONS) return res.status(400).json({ error: `You can keep at most ${MAX_SESSIONS} practice sessions. Delete some old ones first.` });
    const ext = path.extname(rec.filePath) || '.webm';
    copied = path.join(practiceDir, `${Date.now()}-${Math.random().toString(36).slice(2, 10)}${ext}`);
    await fs.promises.copyFile(rec.filePath, copied);
    const s = await prisma.practiceSession.create({
      data: {
        learnerId: req.learnerId!,
        cabinNumber: req.user?.cabinNumber ?? null,
        title: (rec.title || 'Practice session').slice(0, 120),
        status: 'SUBMITTED',
        submittedAt: new Date(),
        tracks: {
          create: [{ name: 'Take 1', filePath: copied, mimeType: rec.mimeType, durationSec: rec.durationSec, offsetSec: 0, sizeBytes: rec.sizeBytes, order: 0 }],
        },
      },
      include: { tracks: tracksInclude },
    });
    notifyUpdated(labOf(req), s.id);
    return res.status(201).json({ session: sessionView(s) });
  } catch (error: any) {
    if (copied) removeFile(copied);
    console.error('practice from recording error:', error);
    return res.status(500).json({ error: 'Could not create the session.' });
  }
}

export async function listMine(req: LearnerRequest, res: Response) {
  try {
    const rows = await prisma.practiceSession.findMany({
      where: { learnerId: req.learnerId! },
      orderBy: { updatedAt: 'desc' },
      include: { tracks: tracksInclude },
    });
    return res.json({ sessions: rows.map(sessionView) });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function getMine(req: LearnerRequest, res: Response) {
  try {
    const own = await ownSession(req);
    if (!own) return res.status(404).json({ error: 'Session not found.' });
    return res.json({ session: sessionView(await fullSession(own.id)) });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function updateMine(req: LearnerRequest, res: Response) {
  try {
    const own = await ownSession(req);
    if (!own) return res.status(404).json({ error: 'Session not found.' });
    if (own.status === 'REVIEWED') return res.status(403).json({ error: SESSION_LOCKED });
    const data: any = {};
    if (typeof req.body?.title === 'string') {
      const t = req.body.title.trim().slice(0, 120);
      if (t) data.title = t;
    }
    if ('referenceMediaId' in (req.body || {})) {
      if (req.body.referenceMediaId === null || req.body.referenceMediaId === '') {
        Object.assign(data, { referenceMediaId: null, referenceTitle: null, referenceKind: null });
      } else {
        const id = String(req.body.referenceMediaId);
        const r = await resolveReference(labOf(req), id, Number(req.user?.cabinNumber || 0));
        if (!r.ok) return res.status(400).json({ error: r.error });
        Object.assign(data, { referenceMediaId: id, referenceTitle: r.title, referenceKind: r.kind });
      }
    }
    const s = await prisma.practiceSession.update({ where: { id: own.id }, data, include: { tracks: tracksInclude } });
    notifyUpdated(labOf(req), s.id);
    return res.json({ session: sessionView(s) });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function removeMine(req: LearnerRequest, res: Response) {
  try {
    const own = await ownSession(req);
    if (!own) return res.status(404).json({ error: 'Session not found.' });
    if (own.status === 'REVIEWED') return res.status(403).json({ error: SESSION_LOCKED });
    const tracks = await prisma.practiceTrack.findMany({ where: { sessionId: own.id }, select: { filePath: true, fromProfessor: true } });
    if (tracks.some((t) => t.fromProfessor)) return res.status(403).json({ error: PROFESSOR_TRACK });
    await prisma.practiceSession.delete({ where: { id: own.id } });
    tracks.forEach((t) => removeFile(t.filePath));
    emitTo(staffRoom(labOf(req)), 'practice:removed', { id: own.id });
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function addTrack(req: LearnerRequest, res: Response) {
  try {
    if (!req.file) return res.status(400).json({ error: 'No audio received.' });
    const own = await ownSession(req);
    if (!own) { removeFile(req.file.path); return res.status(404).json({ error: 'Session not found.' }); }
    const agg = await prisma.practiceTrack.aggregate({ where: { sessionId: own.id }, _max: { order: true }, _count: true });
    if (agg._count >= MAX_TRACKS) {
      removeFile(req.file.path);
      return res.status(400).json({ error: `A session can have at most ${MAX_TRACKS} tracks.` });
    }
    const n = agg._count + 1;
    const name = String(req.body?.name || '').trim().slice(0, 60) || `Take ${n}`;
    const offsetSec = clamp(Number(req.body?.offsetSec) || 0, 0, 36000);
    const durationSec = clamp(Number(req.body?.durationSec) || 0, 0, 36000);
    const track = await prisma.practiceTrack.create({
      data: {
        sessionId: own.id,
        name,
        filePath: req.file.path,
        mimeType: req.file.mimetype || 'audio/webm',
        durationSec,
        offsetSec,
        fromProfessor: req.body?.fromProfessor === 'true',
        sizeBytes: req.file.size,
        order: (agg._max.order ?? -1) + 1,
      },
    });
    await prisma.practiceSession.update({ where: { id: own.id }, data: { updatedAt: new Date() } });
    notifyUpdated(labOf(req), own.id);
    return res.status(201).json({ track: trackView(track, own) });
  } catch (error: any) {
    if (req.file) removeFile(req.file.path);
    console.error('practice track add error:', error);
    return res.status(500).json({ error: 'Could not save the track.' });
  }
}

async function ownTrack(req: LearnerRequest) {
  const t = await prisma.practiceTrack.findUnique({ where: { id: String(req.params.trackId) }, include: { session: { select: { learnerId: true, id: true, status: true, reviewedAt: true } } } });
  return t && t.session.learnerId === req.learnerId ? t : null;
}

export async function updateTrack(req: LearnerRequest, res: Response) {
  try {
    const t = await ownTrack(req);
    if (!t) return res.status(404).json({ error: 'Track not found.' });
    if (isTrackLocked(t, t.session)) return res.status(403).json({ error: TRACK_LOCKED });
    const b = req.body || {};
    const data: any = {};
    if (typeof b.name === 'string' && b.name.trim()) data.name = b.name.trim().slice(0, 60);
    if (b.volume !== undefined && Number.isFinite(Number(b.volume))) data.volume = clamp(Number(b.volume), 0, 1.5);
    if (b.muted !== undefined) data.muted = Boolean(b.muted);
    if (b.offsetSec !== undefined && Number.isFinite(Number(b.offsetSec))) data.offsetSec = clamp(Number(b.offsetSec), 0, 36000);
    const updated = await prisma.practiceTrack.update({ where: { id: t.id }, data });
    await prisma.practiceSession.update({ where: { id: t.session.id }, data: { updatedAt: new Date() } });
    notifyUpdated(labOf(req), t.session.id);
    return res.json({ track: trackView(updated, t.session) });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function removeTrack(req: LearnerRequest, res: Response) {
  try {
    const t = await ownTrack(req);
    if (!t) return res.status(404).json({ error: 'Track not found.' });
    if (t.fromProfessor) return res.status(403).json({ error: PROFESSOR_TRACK });
    if (isTrackLocked(t, t.session)) return res.status(403).json({ error: TRACK_LOCKED });
    await prisma.practiceTrack.delete({ where: { id: t.id } });
    removeFile(t.filePath);
    await prisma.practiceSession.update({ where: { id: t.session.id }, data: { updatedAt: new Date() } });
    notifyUpdated(labOf(req), t.session.id);
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function submit(req: LearnerRequest, res: Response) {
  try {
    const own = await ownSession(req);
    if (!own) return res.status(404).json({ error: 'Session not found.' });
    if (own.status === 'REVIEWED') return res.status(409).json({ error: 'Already reviewed.' });
    const n = await prisma.practiceTrack.count({ where: { sessionId: own.id } });
    if (n < 1) return res.status(400).json({ error: 'Record at least one track before submitting.' });
    const s = await prisma.practiceSession.update({
      where: { id: own.id },
      data: { status: 'SUBMITTED', submittedAt: new Date(), cabinNumber: req.user?.cabinNumber ?? own.cabinNumber },
      include: { tracks: tracksInclude, learner: { select: learnerSelect } },
    });
    const v = sessionView(s);
    emitTo(staffRoom(labOf(req)), 'practice:submitted', { session: v });
    return res.json({ session: v });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

// ---------- Professor / Admin ----------

async function staffWhere(labId: string, status: string) {
  const where: any = { learner: { labId } };
  // A reviewed session with a new track waits for the professor again, and stays reviewed.
  if (status === 'PENDING') where.OR = [{ status: { in: ['DRAFT', 'SUBMITTED'] } }, { id: { in: await reviewedWithNewTrack(labId) } }];
  else if (status === 'REVIEWED') where.status = 'REVIEWED';
  where.tracks = { some: {} }; // nothing to listen to otherwise
  return where;
}

/** For the number on the "Submissions" button: what the two lists show under "Pending". */
export async function countPending(req: AuthRequest, res: Response) {
  try {
    const recordings = await countWaitingRecordings(labOf(req));
    const practice = await prisma.practiceSession.count({ where: await staffWhere(labOf(req), 'PENDING') });
    return res.json({ recordings, practice });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function listAll(req: AuthRequest, res: Response) {
  try {
    const rows = await prisma.practiceSession.findMany({
      where: await staffWhere(labOf(req), String(req.query.status || '')),
      orderBy: [{ updatedAt: 'desc' }],
      include: { tracks: tracksInclude, learner: { select: learnerSelect } },
      take: MAX_LISTED,
    });
    return res.json({ sessions: rows.map(sessionView) });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function getAny(req: AuthRequest, res: Response) {
  try {
    const s = await fullSession(String(req.params.id), labOf(req));
    if (!s) return res.status(404).json({ error: 'Session not found.' });
    return res.json({ session: sessionView(s) });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function review(req: AuthRequest, res: Response) {
  try {
    const cur = await prisma.practiceSession.findUnique({ where: { id: String(req.params.id), learner: { labId: labOf(req) } } });
    if (!cur) return res.status(404).json({ error: 'Session not found.' });
    const b = req.body || {};
    const data: any = { status: 'REVIEWED', reviewedAt: new Date() };
    let maxMarks = cur.maxMarks;
    if (b.maxMarks !== undefined) {
      const m = Number(b.maxMarks);
      if (!Number.isInteger(m) || m < 1 || m > 100) return res.status(400).json({ error: 'Maximum marks must be a whole number from 1 to 100.' });
      maxMarks = m;
      data.maxMarks = m;
    }
    if (b.marks !== undefined) {
      if (b.marks === null || b.marks === '') data.marks = null;
      else {
        const marks = Number(b.marks);
        if (!Number.isFinite(marks) || marks < 0 || marks > maxMarks) {
          return res.status(400).json({ error: `Marks must be between 0 and ${maxMarks}.` });
        }
        data.marks = Math.round(marks * 10) / 10;
      }
    } else if (cur.marks !== null && cur.marks > maxMarks) {
      return res.status(400).json({ error: `Marks must be between 0 and ${maxMarks}.` });
    }
    if (b.remark !== undefined) {
      const r = b.remark === null ? '' : String(b.remark).trim();
      if (r.length > 1000) return res.status(400).json({ error: 'Remark is too long (max 1000 characters).' });
      data.remark = r || null;
    }
    const s = await prisma.practiceSession.update({
      where: { id: cur.id }, data,
      include: { tracks: tracksInclude, learner: { select: learnerSelect } },
    });
    const v = sessionView(s);
    if (s.cabinNumber) emitTo(cabinRoom(labOf(req), s.cabinNumber), 'practice:reviewed', { session: v, learnerId: s.learnerId });
    notifyUpdated(labOf(req), s.id); // the list may be open on another staff screen
    return res.json({ session: v });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function removeAny(req: AuthRequest, res: Response) {
  try {
    const s = await prisma.practiceSession.findUnique({ where: { id: String(req.params.id), learner: { labId: labOf(req) } }, include: { tracks: { select: { filePath: true } } } });
    if (!s) return res.status(404).json({ error: 'Session not found.' });
    await prisma.practiceSession.delete({ where: { id: s.id } });
    s.tracks.forEach((t) => removeFile(t.filePath));
    emitTo(staffRoom(labOf(req)), 'practice:removed', { id: s.id }); // the list may be open on another staff screen
    if (s.cabinNumber) emitTo(cabinRoom(labOf(req), s.cabinNumber), 'practice:removed', { id: s.id });
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

/** One track of a session: the professor may delete every one, their own and the student's, also after a review. */
export async function removeAnyTrack(req: AuthRequest, res: Response) {
  try {
    const t = await prisma.practiceTrack.findFirst({
      where: { id: String(req.params.trackId), session: { learner: { labId: labOf(req) } } },
      include: { session: { select: { id: true, cabinNumber: true } } },
    });
    if (!t) return res.status(404).json({ error: 'Track not found.' });
    await prisma.practiceTrack.delete({ where: { id: t.id } });
    removeFile(t.filePath);
    await prisma.practiceSession.update({ where: { id: t.session.id }, data: { updatedAt: new Date() } });
    notifyUpdated(labOf(req), t.session.id, t.session.cabinNumber);
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}
