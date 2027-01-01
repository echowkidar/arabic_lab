import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import cors from 'cors';
import { Server as SocketIOServer } from 'socket.io';

import './config.js'; // first: loads .env and the login key
import { setupSocketServer } from './socket.js';
import { authenticateAccount, authenticateToken, requireRole } from './middleware/auth.js';
import * as authController from './controllers/auth.controller.js';
import * as handoverController from './controllers/handover.controller.js';
import * as cabinController from './controllers/cabin.controller.js';
import * as userController from './controllers/user.controller.js';
import * as recordingController from './controllers/recording.controller.js';
import * as auditController from './controllers/audit.controller.js';
import * as mediaController from './controllers/media.controller.js';
import * as learnerController from './controllers/learner.controller.js';
import * as studentRecController from './controllers/studentRecording.controller.js';
import * as practiceController from './controllers/practice.controller.js';
import * as streamController from './controllers/stream.controller.js';
import * as licenseController from './controllers/license.controller.js';
import * as ownerController from './controllers/owner.controller.js';
import { setRealtime } from './realtime.js';
import { receiveTrack, sendTrack, uploadLiveTrack } from './liveTracks.js';

const app = express();
const server = http.createServer(app);

const PORT = process.env.PORT || 5000;
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173';

// Setup Socket.IO
const io = new SocketIOServer(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
  // Generous heartbeat so busy/older lab PCs aren't dropped mid-call
  // (a reconnect changes the socket id and breaks the WebRTC session).
  pingTimeout: 20000,
  pingInterval: 25000,
  maxHttpBufferSize: 5e6, // grid thumbnails are base64 JPEGs
});

setupSocketServer(io);
setRealtime(io);

// Express Middleware
app.use(cors({ origin: '*' }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Static file serving for recordings
// Static file serving for recordings and downloads
const uploadDir = path.resolve(process.cwd(), process.env.RECORDINGS_DIR || './uploads/recordings');
// Monitor recordings are NOT served statically: signed playback type 'recording'.
void uploadDir;

const downloadsDir = path.resolve(process.cwd(), './downloads');
app.use('/downloads', express.static(downloadsDir));

// Practice media and student voice recordings are NOT served statically:
// they go through the signed /api/files/stream route (see stream.controller).

// Health Check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', lab: 'Arabic Language Laboratory', timestamp: new Date() });
});

// --- ELECTRON DESKTOP INSTALLER (.exe - Single Standalone Installer) ---
app.get('/api/download/electron-installer', (_req, res) => {
  const candidateDirs = [
    path.resolve(process.cwd(), './downloads'),
    path.resolve('/app/downloads'),
    path.resolve(__dirname, '../../downloads'),
    path.resolve(__dirname, '../downloads')
  ];

  console.log('📥 [Download] Electron installer requested. Scanning directories...');
  for (const dir of candidateDirs) {
    if (fs.existsSync(dir)) {
      try {
        const files = fs.readdirSync(dir);
        console.log(`📁 Scanning dir [${dir}], files found:`, files);
        // Look for ArabicLab-Setup.exe or any .exe
        const setupExe = files.find(f => f.toLowerCase() === 'arabiclab-setup.exe') ||
                         files.find(f => f.toLowerCase().endsWith('.exe'));
        if (setupExe) {
          const fullPath = path.join(dir, setupExe);
          try {
            const stats = fs.statSync(fullPath);
            if (stats.size < 1024 * 1024) {
              console.warn(`⚠️ [Download] Candidate installer ${fullPath} is only ${stats.size} bytes (Git LFS pointer?), skipping.`);
              continue;
            }
          } catch {
            continue;
          }
          console.log(`✅ Serving installer binary: ${fullPath}`);
          return res.download(fullPath, 'ArabicLab-Setup.exe');
        }
      } catch (e) {
        console.warn(`Error reading dir [${dir}]:`, e);
      }
    }
  }

  // Fallback to zip if exe not found
  for (const dir of candidateDirs) {
    if (fs.existsSync(dir)) {
      const zipPath = path.join(dir, 'ArabicLab-Windows-Desktop.zip');
      if (fs.existsSync(zipPath)) {
        console.log(`✅ Serving zip fallback: ${zipPath}`);
        return res.download(zipPath, 'ArabicLab-Windows-Desktop.zip');
      }
    }
  }

  console.error('❌ [Download] No installer (.exe or .zip) found in candidate directories!');
  res.status(404).json({ error: 'Installer file is not available on server.' });
});

// --- DESKTOP APP AUTO-UPDATE MANIFEST ---
// Version info is read from server/downloads/version.json
// To release a new update: (1) build new .exe, (2) copy to server/downloads/, (3) bump version in version.json
app.get('/api/app/version', (_req, res) => {
  const candidateVersionFiles = [
    path.resolve(process.cwd(), './downloads/version.json'),
    path.resolve('/app/downloads/version.json'),
  ];

  for (const vFile of candidateVersionFiles) {
    if (fs.existsSync(vFile)) {
      try {
        const raw = fs.readFileSync(vFile, 'utf-8');
        const info = JSON.parse(raw);
        console.log(`📋 [AutoUpdate] Serving version manifest: v${info.version} from ${vFile}`);
        return res.json(info);
      } catch (e) {
        console.warn('[AutoUpdate] Failed to parse version.json:', e);
      }
    }
  }

  // Fallback: hardcoded version if version.json is missing
  console.warn('[AutoUpdate] version.json not found, serving hardcoded fallback.');
  res.json({
    version: '1.7.6',
    downloadUrl: '/api/download/setup',
    releaseDate: '2026-11-08',
    name: 'Arabic Language Lab Suite',
    mandatory: false,
  });
});

// --- DESKTOP APP AUTO-UPDATE INSTALLER DOWNLOAD ---
// This is the endpoint the Electron app calls when it detects a newer version.
// Place the latest ArabicLab-Setup.exe in server/downloads/ and bump version.json.
app.get('/api/download/setup', (_req, res) => {
  const candidateDirs = [
    path.resolve(process.cwd(), './downloads'),
    path.resolve('/app/downloads'),
  ];

  console.log('🔄 [AutoUpdate] Setup installer requested for auto-update...');

  for (const dir of candidateDirs) {
    if (fs.existsSync(dir)) {
      try {
        const files = fs.readdirSync(dir);
        // Prefer exact name, fallback to any .exe
        const setupExe =
          files.find(f => f.toLowerCase() === 'arabiclab-setup.exe') ||
          files.find(f => f.toLowerCase().endsWith('.exe'));
        if (setupExe) {
          const fullPath = path.join(dir, setupExe);
          try {
            const stats = fs.statSync(fullPath);
            if (stats.size < 1024 * 1024) {
              console.warn(`⚠️ [AutoUpdate] Candidate installer ${fullPath} is only ${stats.size} bytes (Git LFS pointer?), skipping.`);
              continue;
            }
          } catch {
            continue;
          }
          console.log(`✅ [AutoUpdate] Serving update installer: ${fullPath}`);
          res.setHeader('Content-Disposition', 'attachment; filename="ArabicLab-Setup.exe"');
          res.setHeader('Content-Type', 'application/octet-stream');
          return res.download(fullPath, 'ArabicLab-Setup.exe');
        }
      } catch (e) {
        console.warn(`[AutoUpdate] Error reading dir [${dir}]:`, e);
      }
    }
  }

  console.error('❌ [AutoUpdate] No installer found for auto-update!');
  res.status(404).json({ error: 'Update installer not available on server.' });
});

// --- ELECTRON DESKTOP APPLICATION DOWNLOAD (.zip with ArabicLab.exe) ---
app.get('/api/download/electron-desktop', (req, res) => {
  // Delegate directly to the main installer endpoint
  const candidateDirs = [
    path.resolve(process.cwd(), './downloads'),
    path.resolve('/app/downloads'),
    path.resolve(__dirname, '../../downloads'),
    path.resolve(__dirname, '../downloads')
  ];

  for (const dir of candidateDirs) {
    if (fs.existsSync(dir)) {
      try {
        const files = fs.readdirSync(dir);
        const setupExe = files.find(f => f.toLowerCase() === 'arabiclab-setup.exe') ||
                         files.find(f => f.toLowerCase().endsWith('.exe'));
        if (setupExe) {
          return res.download(path.join(dir, setupExe), 'ArabicLab-Setup.exe');
        }
      } catch (e) {
        // ignore
      }
    }
  }

  res.status(404).json({ error: 'Desktop application package is not available on server.' });
});

// --- CABIN CLIENT DOWNLOAD (No pen drive needed) ---
/** Scheme, host name and port only - nothing that could be a command in a .bat file. */
function plainOrigin(value: string): URL | null {
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) && /^[a-z0-9._-]+$/i.test(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

app.get('/api/download/cabin-setup', (req, res) => {
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
  const protocol = String(req.headers['x-forwarded-proto'] || req.protocol).split(',')[0].trim();
  const own = plainOrigin(`${protocol}://${host}`);
  if (!own) return res.status(400).send('Open the lab address in the browser and download this file from there.');

  // The page sends the address it was opened with. Only an address of this same server
  // counts: otherwise a prepared link could point a lab PC at somebody else's website.
  const asked = plainOrigin(String(req.query.clientUrl || ''));
  const useAsked = asked?.hostname === own.hostname;
  // If host has no port, Docker host runs Arabic Lab on port 8080 (port 80 has Nginx Proxy Manager)
  if (!useAsked && !own.port && own.protocol === 'http:') own.port = '8080';
  const clientUrl = (useAsked ? asked! : own).origin;

  const batScript = `@echo off
title AMU Arabic Language Lab - Cabin Workstation Setup
color 0A
echo ===================================================================
echo   ALIGARH MUSLIM UNIVERSITY (AMU) - DEPARTMENT OF ARABIC
echo   ARABIC LANGUAGE LAB CLIENT SETUP (CABIN WORKSTATION)
echo ===================================================================
echo.
echo Connecting Cabin to Lab Server at: ${clientUrl}
echo.

:: 1. Launch in Fullscreen App Mode
start msedge --app="${clientUrl}" --kiosk --start-fullscreen --unsafely-treat-insecure-origin-as-secure="${clientUrl}" 2>nul
if errorlevel 1 (
    start chrome --app="${clientUrl}" --kiosk --start-fullscreen --unsafely-treat-insecure-origin-as-secure="${clientUrl}" 2>nul
)

:: 2. Create Windows Startup Shortcut for Auto-Launch on Boot
set "STARTUP_FOLDER=%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup"
set "SHORTCUT_PATH=%STARTUP_FOLDER%\\ArabicLabCabin.bat"

echo Configuring auto-start in Windows Startup...
(
  echo @echo off
  echo start msedge --app="${clientUrl}" --kiosk --start-fullscreen --unsafely-treat-insecure-origin-as-secure="${clientUrl}" 2^^^>nul
  echo if errorlevel 1 start chrome --app="${clientUrl}" --kiosk --start-fullscreen --unsafely-treat-insecure-origin-as-secure="${clientUrl}" 2^^^>nul
) > "%SHORTCUT_PATH%"

echo.
echo [SUCCESS] Cabin Workstation configured successfully!
echo This computer will now automatically open the Arabic Language Lab
echo in Fullscreen Mode whenever Windows boots up.
echo.
timeout /t 5
`;

  res.setHeader('Content-Type', 'application/x-bat');
  res.setHeader('Content-Disposition', 'attachment; filename="Setup-ArabicLab-Cabin.bat"');
  res.send(batScript);
});

// --- AUTH ROUTES ---
app.post('/api/auth/login', authController.login);
app.get('/api/auth/me', authenticateAccount, authController.me);
app.post('/api/auth/refresh', authenticateAccount, authController.refresh);
// The desktop app changes to the other address of this server and stays signed in.
app.post('/api/auth/handover', authenticateAccount, handoverController.give);
app.post('/api/auth/handover/take', handoverController.take);
app.post('/api/auth/consent', authenticateAccount, authController.giveConsent);
app.post('/api/auth/change-password', authenticateAccount, authController.changePassword);

// --- APP OWNER: labs and licence keys ---
const owner = [authenticateToken, requireRole('OWNER')];
app.get('/api/owner/overview', ...owner, ownerController.overview);
app.post('/api/owner/labs', ...owner, ownerController.createLab);
app.patch('/api/owner/labs/:id', ...owner, ownerController.updateLab);
app.delete('/api/owner/labs/:id', ...owner, ownerController.deleteLab);
app.post('/api/owner/labs/:id/professors', ...owner, ownerController.addProfessor);
app.post('/api/owner/users/:id/password', ...owner, ownerController.setPassword);
app.patch('/api/owner/users/:id/active', ...owner, ownerController.setActive);
app.post('/api/owner/licenses', ...owner, ownerController.issueLicense);
app.patch('/api/owner/licenses/:id', ...owner, ownerController.blockLicense);
app.patch('/api/owner/licenses/:id/hidden', ...owner, ownerController.hideLicense);

// --- LICENCE OF A LAB (Professor / Admin) ---
app.get('/api/license', authenticateToken, requireRole('PROFESSOR', 'ADMIN'), licenseController.show);
app.post('/api/license/check', authenticateToken, requireRole('PROFESSOR', 'ADMIN'), licenseController.check);
app.post('/api/license/activate', authenticateToken, requireRole('PROFESSOR', 'ADMIN'), licenseController.activate);
app.post('/api/license/register', licenseController.register); // a new lab, with its first key

// --- CABIN ROUTES ---
// The app owner belongs to no lab: every route below is for the people of a lab.
const labMember = [authenticateToken, requireRole('PROFESSOR', 'ADMIN', 'STUDENT')];
app.get('/api/cabins', ...labMember, cabinController.listCabins);

// --- USER MANAGEMENT ROUTES (Professor / Admin) ---
app.get('/api/users', authenticateToken, requireRole('PROFESSOR', 'ADMIN'), userController.listUsers);
app.post('/api/users/reset-password', authenticateToken, requireRole('PROFESSOR', 'ADMIN'), userController.resetPassword);
app.post('/api/users/cabin-password', authenticateToken, requireRole('PROFESSOR', 'ADMIN'), userController.setCabinPassword);
app.patch('/api/users/:userId/toggle-active', authenticateToken, requireRole('PROFESSOR', 'ADMIN'), userController.toggleActive);
app.patch('/api/users/update-cabin', authenticateToken, requireRole('PROFESSOR', 'ADMIN'), userController.updateCabin);

// --- RECORDINGS ROUTES ---
app.post(
  '/api/recordings/upload',
  authenticateToken,
  requireRole('PROFESSOR', 'ADMIN'),
  recordingController.uploadRecordingMiddleware,
  recordingController.uploadRecording
);
app.get('/api/recordings', authenticateToken, requireRole('PROFESSOR', 'ADMIN'), recordingController.listRecordings);
app.patch('/api/recordings/:id', authenticateToken, requireRole('PROFESSOR', 'ADMIN'), recordingController.updateRecording);
app.delete('/api/recordings/:id', authenticateToken, requireRole('PROFESSOR', 'ADMIN'), recordingController.deleteRecording);

// --- AUDIT LOG ROUTES ---
app.get('/api/audit', authenticateToken, requireRole('PROFESSOR', 'ADMIN'), auditController.listAuditLogs);
app.post('/api/audit/log', authenticateToken, requireRole('PROFESSOR', 'ADMIN'), auditController.createAuditLog);

const staff = [authenticateToken, requireRole('PROFESSOR', 'ADMIN')];
const student = [authenticateToken, requireRole('STUDENT')];
app.patch('/api/cabins/permissions', ...staff, cabinController.updatePermissions);

// --- LEARNER PROFILES (Roll No + PIN; independent of the shared cabin login) ---
app.post('/api/learners/register', ...student, learnerController.register);
app.post('/api/learners/unlock', ...student, learnerController.unlock);
app.get('/api/learners', ...staff, learnerController.listLearners);
app.post('/api/learners/:id/reset-pin', ...staff, learnerController.resetPin);

// --- STUDENT VOICE RECORDINGS ---
app.post('/api/student-recordings', ...student, learnerController.requireLearner, studentRecController.uploadStudentAudio, studentRecController.create);
app.get('/api/student-recordings/mine', ...student, learnerController.requireLearner, studentRecController.listMine);
app.post('/api/student-recordings/:id/submit', ...student, learnerController.requireLearner, studentRecController.submit);
app.delete('/api/student-recordings/mine/:id', ...student, learnerController.requireLearner, studentRecController.removeMine);
app.get('/api/student-recordings', ...staff, studentRecController.listAll);
app.patch('/api/student-recordings/:id/grade', ...staff, studentRecController.grade);
app.patch('/api/student-recordings/:id/lock', ...staff, studentRecController.setLock);
app.delete('/api/student-recordings/:id', ...staff, studentRecController.removeAny);

// Multitrack practice sessions ('/mine' routes must stay before ':id' routes)
const learnerStudent = [...student, learnerController.requireLearner];
app.post('/api/practice/sessions/mine', ...learnerStudent, practiceController.createSession);
app.post('/api/practice/sessions/mine/from-recording/:recordingId', ...learnerStudent, practiceController.createFromRecording);
app.get('/api/practice/sessions/mine', ...learnerStudent, practiceController.listMine);
app.get('/api/practice/sessions/mine/:id', ...learnerStudent, practiceController.getMine);
app.patch('/api/practice/sessions/mine/:id', ...learnerStudent, practiceController.updateMine);
app.delete('/api/practice/sessions/mine/:id', ...learnerStudent, practiceController.removeMine);
app.post('/api/practice/sessions/mine/:id/tracks', ...learnerStudent, practiceController.uploadPracticeAudio, practiceController.addTrack);
app.post('/api/practice/sessions/mine/:id/submit', ...learnerStudent, practiceController.submit);
app.patch('/api/practice/tracks/mine/:trackId', ...learnerStudent, practiceController.updateTrack);
app.delete('/api/practice/tracks/mine/:trackId', ...learnerStudent, practiceController.removeTrack);
// Tracks still open on a student's screen, for the professor to listen to
app.post('/api/live-tracks/:id', ...student, uploadLiveTrack, receiveTrack);
app.get('/api/live-tracks/:cabin/:id', ...staff, sendTrack);
app.get('/api/submissions/pending', ...staff, practiceController.countPending);
app.get('/api/practice/sessions', ...staff, practiceController.listAll);
app.get('/api/practice/sessions/:id', ...staff, practiceController.getAny);
app.patch('/api/practice/sessions/:id/review', ...staff, practiceController.review);
app.delete('/api/practice/sessions/:id', ...staff, practiceController.removeAny);
app.delete('/api/practice/tracks/:trackId', ...staff, practiceController.removeAnyTrack);

// --- MEDIA LIBRARY & SHARING (professor -> all / selected cabins) ---
app.post('/api/media', ...staff, mediaController.uploadMediaMiddleware, mediaController.uploadMedia);
app.get('/api/media', ...staff, mediaController.listMedia);
app.patch('/api/media/:id', ...staff, mediaController.renameMedia);
app.delete('/api/media/:id', ...staff, mediaController.deleteMedia);
app.post('/api/media-shares', ...staff, mediaController.shareMedia);
app.get('/api/media-shares', ...staff, mediaController.listShares);
app.delete('/api/media-shares/:id', ...staff, mediaController.revokeShare);
app.get('/api/media-shares/mine', ...student, mediaController.mySharedMedia);

// --- SIGNED FILE STREAMING (audio/video players) ---
app.get('/api/files/sign', ...labMember, streamController.signFile);
app.get('/api/files/stream/:type/:id', streamController.streamFile);

// Last stop for errors: a short answer, never a stack trace with server paths.
app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) return next(err);
  const status = err?.code === 'LIMIT_FILE_SIZE' ? 413 : Number(err?.status) || 500;
  if (status >= 500) console.error('Request error:', err);
  res.status(status).json({
    error: status === 413 ? 'The file is too large.' : status >= 500 ? 'Internal server error' : 'Bad request',
  });
});

// One forgotten promise must not stop the server for the whole class.
process.on('unhandledRejection', (reason) => console.error('Unhandled rejection:', reason));

server.listen(Number(PORT), '0.0.0.0', () => {
  console.log(`
  ══════════════════════════════════════════════════════════════════
  🏛️  ARABIC LANGUAGE LAB MANAGEMENT SOFTWARE — BACKEND RUNNING
  📡  API & WebRTC Server listening on: 0.0.0.0:${PORT} (LAN & Localhost)
  🔗  Health Endpoint: http://localhost:${PORT}/api/health
  ══════════════════════════════════════════════════════════════════
  `);
});
