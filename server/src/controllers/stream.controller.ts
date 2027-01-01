import { Response } from 'express';
import fs from 'fs';
import path from 'path';
import jwt from 'jsonwebtoken';
import { prisma } from '../prisma.js';
import { AuthRequest, labOf } from '../middleware/auth.js';
import { JWT_SECRET } from '../config.js';
import { isSharedWithCabin } from './media.controller.js';
import { isOpenInCabin } from '../socket.js';

// <audio>/<video> elements can't send an Authorization header, so after a
// normal authenticated permission check we hand out a short-lived signed URL.
type FileType = 'student' | 'media' | 'track' | 'recording';

function isStaff(role?: string) {
  return role === 'PROFESSOR' || role === 'ADMIN';
}

function learnerIdFromHeader(req: AuthRequest): string | null {
  const token = String(req.headers['x-learner-token'] || '');
  if (!token) return null;
  try {
    const d = jwt.verify(token, JWT_SECRET) as any;
    return d?.kind === 'learner' ? String(d.learnerId) : null;
  } catch {
    return null;
  }
}

export async function signFile(req: AuthRequest, res: Response) {
  try {
    const type = String(req.query.type) as FileType;
    const id = String(req.query.id || '');
    if (!id || (type !== 'student' && type !== 'media' && type !== 'track' && type !== 'recording')) return res.status(400).json({ error: 'Bad request' });

    const labId = labOf(req); // a file of another lab does not exist for this one
    if (type === 'student') {
      const rec = await prisma.studentRecording.findUnique({ where: { id, learner: { labId } }, select: { learnerId: true } });
      if (!rec) return res.status(404).json({ error: 'Not found' });
      if (!isStaff(req.user?.role) && learnerIdFromHeader(req) !== rec.learnerId) {
        return res.status(403).json({ error: 'PIN_REQUIRED', message: 'Only the owner (with PIN) or the professor can play this.' });
      }
    } else if (type === 'recording') {
      const r = await prisma.recording.findUnique({ where: { id, professor: { labId } }, select: { id: true } });
      if (!r) return res.status(404).json({ error: 'Not found' });
      if (!isStaff(req.user?.role)) return res.status(403).json({ error: 'Staff only.' });
    } else if (type === 'track') {
      const tr = await prisma.practiceTrack.findUnique({ where: { id, session: { learner: { labId } } }, select: { session: { select: { learnerId: true } } } });
      if (!tr) return res.status(404).json({ error: 'Not found' });
      if (!isStaff(req.user?.role) && learnerIdFromHeader(req) !== tr.session.learnerId) {
        return res.status(403).json({ error: 'PIN_REQUIRED', message: 'Only the owner (with PIN) or the professor can play this.' });
      }
    } else {
      const item = await prisma.mediaItem.findUnique({ where: { id, labId }, select: { id: true } });
      if (!item) return res.status(404).json({ error: 'Not found' });
      const cabin = Number(req.user?.cabinNumber || 0);
      if (!isStaff(req.user?.role) && !isOpenInCabin(labId, id, cabin) && !(await isSharedWithCabin(labId, id, cabin))) {
        return res.status(403).json({ error: 'This file is not shared with your cabin.' });
      }
    }

    const t = jwt.sign({ kind: 'file', type, id }, JWT_SECRET, { expiresIn: '2h' });
    return res.json({ url: `/api/files/stream/${type}/${encodeURIComponent(id)}?t=${encodeURIComponent(t)}` });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function streamFile(req: AuthRequest, res: Response) {
  try {
    const type = String(req.params.type) as FileType;
    const id = String(req.params.id);
    let decoded: any;
    try {
      decoded = jwt.verify(String(req.query.t || ''), JWT_SECRET);
    } catch {
      return res.status(403).json({ error: 'Link expired' });
    }
    if (decoded?.kind !== 'file' || decoded.type !== type || decoded.id !== id) {
      return res.status(403).json({ error: 'Invalid link' });
    }

    let row: { filePath: string; mimeType: string; title?: string; originalName?: string | null; kind?: string } | null;
    if (type === 'student') row = await prisma.studentRecording.findUnique({ where: { id }, select: { filePath: true, mimeType: true } });
    else if (type === 'recording') {
      const r = await prisma.recording.findUnique({ where: { id }, select: { filePath: true, mimeType: true, title: true } });
      row = r && { filePath: path.resolve(process.cwd(), `.${r.filePath}`), mimeType: r.mimeType, title: r.title };
    } else if (type === 'track') row = await prisma.practiceTrack.findUnique({ where: { id }, select: { filePath: true, mimeType: true } });
    else row = await prisma.mediaItem.findUnique({ where: { id }, select: { filePath: true, mimeType: true, title: true, originalName: true, kind: true } });
    if (!row || !fs.existsSync(row.filePath)) return res.status(404).json({ error: 'File missing' });

    const wantDownload = String(req.query.download || '') === '1';
    if (type === 'recording' && wantDownload) {
      const ext = path.extname(row.filePath) || '.webm';
      let name = `${row.title || 'recording'}`.replace(/[\\/:*?"<>|\r\n]/g, '_').slice(0, 120) || 'recording';
      if (!path.extname(name)) name += ext;
      const ascii = name.replace(/[^\x20-\x7e]/g, '_');
      res.setHeader('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`);
    }
    if (type === 'media' && (wantDownload || row.kind === 'DOCUMENT')) {
      const ext = path.extname(row.filePath);
      let name = row.originalName || `${row.title || 'file'}${ext}`;
      if (!path.extname(name) && ext) name += ext;
      name = name.replace(/[\\/:*?"<>|\r\n]/g, '_').slice(0, 150) || `file${ext}`;
      const ascii = name.replace(/[^\x20-\x7e]/g, '_');
      res.setHeader('Content-Disposition',
        `${wantDownload ? 'attachment' : 'inline'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`);
    }

    res.setHeader('Cache-Control', 'private, max-age=600');
    res.type(row.mimeType);
    // sendFile handles HTTP Range requests, so seeking works in the players.
    return res.sendFile(row.filePath);
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}
