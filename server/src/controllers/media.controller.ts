import { Response } from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { prisma } from '../prisma.js';
import { AuthRequest, labOf } from '../middleware/auth.js';
import { emitTo, cabinRoom, studentsRoom } from '../realtime.js';
import { isCabinNumber } from '../labs.js';
import { clearMediaState, closeDocSessions } from '../socket.js';
import { deleteMarks } from '../docMarks.js';

// Class material (audio/video) the professor uploads or records.
// Served only through the signed /api/files/stream endpoint.
export const mediaDir = path.resolve(process.cwd(), process.env.MEDIA_DIR || './uploads/media');
if (!fs.existsSync(mediaDir)) fs.mkdirSync(mediaDir, { recursive: true });

const DOC_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.pps': 'application/vnd.ms-powerpoint',
  '.ppsx': 'application/vnd.openxmlformats-officedocument.presentationml.slideshow',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.rtf': 'application/rtf',
  '.odt': 'application/vnd.oasis.opendocument.text',
  '.odp': 'application/vnd.oasis.opendocument.presentation',
  '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
};

function mediaKindOf(file: { mimetype: string; originalname: string }): 'AUDIO' | 'VIDEO' | 'DOCUMENT' | null {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (DOC_MIME[ext]) return 'DOCUMENT';
  if (/^audio\//.test(file.mimetype)) return 'AUDIO';
  if (/^video\//.test(file.mimetype)) return 'VIDEO';
  return null;
}

export const uploadMediaMiddleware = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, mediaDir),
    filename: (_req, file, cb) => {
      const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80);
      cb(null, `${Date.now()}-${safe || 'media.webm'}`);
    },
  }),
  limits: { fileSize: 240 * 1024 * 1024 }, // nginx allows 250m
  fileFilter: (_req, file, cb) => cb(null, mediaKindOf(file) !== null),
}).single('media');

function view(m: any) {
  const { filePath, ...rest } = m;
  return rest;
}

function parseCabins(s: string): number[] {
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v.map(Number).filter(isCabinNumber) : [];
  } catch {
    return [];
  }
}

type ShareReach = { mediaId: string; targetType: string; cabins: string };

/** Every cabin that has `older` also has `newer`: the older share no longer decides anything. */
function covers(newer: ShareReach, older: ShareReach): boolean {
  if (newer.mediaId !== older.mediaId) return false;
  if (newer.targetType === 'ALL') return true;
  if (older.targetType === 'ALL') return false;
  const reach = parseCabins(newer.cabins);
  return parseCabins(older.cabins).every((n) => reach.includes(n));
}

function shareRooms(labId: string, share: { targetType: string; cabins: string }): string[] {
  return share.targetType === 'ALL' ? [studentsRoom(labId)] : parseCabins(share.cabins).map((n) => cabinRoom(labId, n));
}

export async function uploadMedia(req: AuthRequest, res: Response) {
  try {
    if (!req.file) return res.status(400).json({ error: 'Only audio, video or document files (PDF, Word, PowerPoint, Excel, text) are allowed.' });
    const title = String(req.body?.title || '').trim().slice(0, 120)
      || req.file.originalname.replace(/\.[^.]+$/, '') || 'Untitled';
    const kind = mediaKindOf(req.file)!;
    const ext = path.extname(req.file.originalname || '').toLowerCase();
    const item = await prisma.mediaItem.create({
      data: {
        labId: labOf(req),
        title,
        filePath: req.file.path,
        mimeType: kind === 'DOCUMENT' ? DOC_MIME[ext] : req.file.mimetype,
        kind,
        originalName: req.file.originalname ? req.file.originalname.slice(0, 200) : null,
        source: req.body?.source === 'PROF_RECORDING' ? 'PROF_RECORDING' : 'UPLOAD',
        durationSec: Math.max(0, Math.round(Number(req.body?.durationSec) || 0)),
        sizeBytes: req.file.size,
        createdById: req.user!.id,
      },
    });
    return res.status(201).json({ media: view(item) });
  } catch (error: any) {
    if (req.file) { try { fs.unlinkSync(req.file.path); } catch { /* noop */ } }
    return res.status(500).json({ error: error.message });
  }
}

export async function listMedia(req: AuthRequest, res: Response) {
  try {
    const items = await prisma.mediaItem.findMany({
      where: { labId: labOf(req) },
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { shares: { where: { active: true } } } } },
    });
    return res.json({ media: items.map(view) });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function renameMedia(req: AuthRequest, res: Response) {
  try {
    const title = String(req.body?.title || '').trim().slice(0, 120);
    if (!title) return res.status(400).json({ error: 'Title is required.' });
    const item = await prisma.mediaItem.update({ where: { id: String(req.params.id), labId: labOf(req) }, data: { title } });
    return res.json({ media: view(item) });
  } catch {
    return res.status(404).json({ error: 'Not found' });
  }
}

export async function deleteMedia(req: AuthRequest, res: Response) {
  try {
    const item = await prisma.mediaItem.findUnique({ where: { id: String(req.params.id), labId: labOf(req) }, include: { shares: true } });
    if (!item) return res.status(404).json({ error: 'Not found' });
    await prisma.mediaItem.delete({ where: { id: item.id } }); // cascades shares
    try { if (fs.existsSync(item.filePath)) fs.unlinkSync(item.filePath); } catch { /* noop */ }
    closeDocSessions(item.id);
    deleteMarks(item.id);
    const rooms = new Set<string>();
    item.shares.filter((s) => s.active).forEach((s) => shareRooms(item.labId, s).forEach((r) => rooms.add(r)));
    if (rooms.size) emitTo([...rooms], 'media:shares-updated', {});
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function shareMedia(req: AuthRequest, res: Response) {
  try {
    const mediaIds: string[] = Array.isArray(req.body?.mediaIds) ? req.body.mediaIds.map(String) : [];
    const targetType = req.body?.targetType === 'CABINS' ? 'CABINS' : 'ALL';
    const cabins = targetType === 'CABINS'
      ? [...new Set((Array.isArray(req.body?.cabins) ? req.body.cabins : []).map(Number).filter(isCabinNumber))] as number[]
      : [];
    const wantSynced = req.body?.mode === 'synced';
    if (!mediaIds.length) return res.status(400).json({ error: 'Select at least one file.' });
    if (targetType === 'CABINS' && !cabins.length) return res.status(400).json({ error: 'Select at least one cabin.' });

    const labId = labOf(req);
    const existing = await prisma.mediaItem.findMany({ where: { labId, id: { in: mediaIds } }, select: { id: true, kind: true } });
    const created = await prisma.$transaction(existing.map((m) => prisma.mediaShare.create({
      data: { mediaId: m.id, targetType, cabins: JSON.stringify(cabins), mode: wantSynced && m.kind !== 'DOCUMENT' ? 'synced' : 'student', createdById: req.user!.id },
    })));
    // Sending a file again (e.g. now teacher-led) replaces the earlier share, so one file
    // never has two modes in the same cabin.
    const earlier = await prisma.mediaShare.findMany({
      where: { active: true, mediaId: { in: existing.map((m) => m.id) }, id: { notIn: created.map((c) => c.id) } },
    });
    const replaced = earlier.filter((old) => created.some((c) => covers(c, old)));
    if (replaced.length) {
      await prisma.mediaShare.updateMany({ where: { id: { in: replaced.map((s) => s.id) } }, data: { active: false } });
      replaced.forEach((s) => clearMediaState(s.mediaId));
    }
    emitTo(shareRooms(labId, { targetType, cabins: JSON.stringify(cabins) }), 'media:shares-updated', { added: created.length });
    return res.status(201).json({ shares: created });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function listShares(req: AuthRequest, res: Response) {
  try {
    const shares = await prisma.mediaShare.findMany({
      where: { active: true, media: { labId: labOf(req) } },
      orderBy: { createdAt: 'desc' },
      include: { media: true },
    });
    // Shares replaced by a newer one (made before replacing was automatic) are not listed.
    const current = shares.filter((s, i) => !shares.slice(0, i).some((newer) => covers(newer, s)));
    return res.json({
      shares: current.map((s) => ({ ...s, cabins: parseCabins(s.cabins), media: view(s.media) })),
    });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function revokeShare(req: AuthRequest, res: Response) {
  try {
    const share = await prisma.mediaShare.update({ where: { id: String(req.params.id), media: { labId: labOf(req) } }, data: { active: false } });
    clearMediaState(share.mediaId);
    closeDocSessions(share.mediaId);
    emitTo(shareRooms(labOf(req), share), 'media:shares-updated', {});
    return res.json({ success: true });
  } catch {
    return res.status(404).json({ error: 'Not found' });
  }
}

// Student: everything currently shared with this cabin (persists across logins).
export async function mySharedMedia(req: AuthRequest, res: Response) {
  try {
    const cabin = Number(req.user?.cabinNumber || 0);
    const shares = await prisma.mediaShare.findMany({
      where: { active: true, media: { labId: labOf(req) } },
      orderBy: { createdAt: 'asc' },
      include: { media: true },
    });
    // A file shared more than once keeps its first place in the list, but the
    // NEWEST share decides the mode (e.g. re-shared as teacher-led).
    const mine = shares.filter((s) => s.targetType === 'ALL' || parseCabins(s.cabins).includes(cabin));
    const latest = new Map<string, (typeof mine)[number]>();
    mine.forEach((s) => latest.set(s.mediaId, s));
    const seen = new Set<string>();
    const items = mine
      .filter((s) => (seen.has(s.mediaId) ? false : (seen.add(s.mediaId), true)))
      .map((first) => {
        const s = latest.get(first.mediaId) || first;
        return { shareId: s.id, mode: s.mode, sharedAt: s.createdAt, media: view(s.media) };
      });
    return res.json({ items });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

// Used by the stream controller to decide if a student may play an item.
export async function isSharedWithCabin(labId: string, mediaId: string, cabin: number): Promise<boolean> {
  const shares = await prisma.mediaShare.findMany({ where: { mediaId, active: true, media: { labId } } });
  return shares.some((s) => s.targetType === 'ALL' || parseCabins(s.cabins).includes(cabin));
}

// Who controls a file in a cabin: the newest share that reaches it decides.
export async function shareModeForCabin(labId: string, mediaId: string, cabin: number): Promise<string | null> {
  const shares = await prisma.mediaShare.findMany({ where: { mediaId, active: true, media: { labId } }, orderBy: { createdAt: 'desc' } });
  return shares.find((s) => s.targetType === 'ALL' || parseCabins(s.cabins).includes(cabin))?.mode ?? null;
}
