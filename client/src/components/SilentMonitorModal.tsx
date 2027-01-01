import React, { useState, useEffect, useRef } from 'react';
import { withDuration } from '../services/mediaDuration';
import { Cabin, User, Language } from '../types';
import { X, Camera, CameraOff, Headphones, HeadphoneOff, CircleDot, Square, CircleCheck, ChevronLeft, ChevronRight, Video, Maximize2, Minimize2, FileUp, Monitor } from 'lucide-react';
import { t, tf } from '../i18n';
import { uploadRecording, logAudit } from '../services/api';
import { socket } from '../services/socket';
import { createPeer, closePeer, RtcMeta } from '../services/rtcEngine';
import { cabinScreen } from '../services/cabinLive';

interface SilentMonitorModalProps {
  cabin: Cabin;
  /** Active cabins of the lab. */
  cabinTotal: number;
  onClose: () => void;
  onNextCabin?: () => void;
  onPrevCabin?: () => void;
  onStartCall: (cabin: Cabin, type: 'VIDEO' | 'AUDIO') => void;
  onShareFiles?: (cabin: Cabin) => void;
  onRecordingSaved?: () => void;
  currentUser: User;
  language: Language;
}

export const SilentMonitorModal: React.FC<SilentMonitorModalProps> = ({
  cabin, cabinTotal, onClose, onNextCabin, onPrevCabin, onStartCall, onShareFiles, onRecordingSaved, currentUser, language,
}) => {
  const mainVideoRef = useRef<HTMLVideoElement | null>(null);
  const pipVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenStreamInRef = useRef<MediaStream | null>(null);

  const [isWebcamActive, setIsWebcamActive] = useState(true);
  const [isAudioListening, setIsAudioListening] = useState(true);
  const [hasLiveVideo, setHasLiveVideo] = useState(false);
  const [hasWebcam, setHasWebcam] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [liveScreenData, setLiveScreenData] = useState<string | null>(() => cabinScreen(cabin.cabinNumber));
  const [isCabinOnline, setIsCabinOnline] = useState<boolean>(cabin.online ?? false);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [uploadStatus, setUploadStatus] = useState<'idle' | 'uploading' | 'saved'>('idle');
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const modalRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(true);
  const onRecordingSavedRef = useRef(onRecordingSaved);
  onRecordingSavedRef.current = onRecordingSaved;

  // On unmount: stop an in-progress recording (so it still gets saved) and clear the timer.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (recordTimerRef.current) { clearInterval(recordTimerRef.current); recordTimerRef.current = null; }
      const mr = mediaRecorderRef.current;
      if (mr && mr.state !== 'inactive') { try { mr.stop(); } catch { /* noop */ } }
    };
  }, []);

  const isAudioListeningRef = useRef(isAudioListening);
  isAudioListeningRef.current = isAudioListening;

  // Audit once per viewed cabin (reconnects re-subscribe but must not re-log).
  useEffect(() => {
    logAudit(cabin.cabinNumber, 'SCREEN_VIEW').catch(() => {});
  }, [cabin.cabinNumber]);

  // This page lost the server and is back: the cabin was told to stop sending, so ask again.
  const [returns, setReturns] = useState(0);
  useEffect(() => {
    const onReturn = () => setReturns((n) => n + 1);
    socket.on('connect', onReturn);
    return () => { socket.off('connect', onReturn); };
  }, []);

  // Subscribe to the cabin's live A/V over WebRTC
  useEffect(() => {
    setHasLiveVideo(false);
    setHasWebcam(false);
    // Unique per open, so late signals from a previous session can't leak in.
    const sessionId = `monitor:${cabin.cabinNumber}:${socket.id}:${Date.now()}`;
    let meta: RtcMeta = {};
    const inbound = new Map<string, MediaStream>();

    const showMain = (stream: MediaStream) => {
      screenStreamInRef.current = stream;
      if (mainVideoRef.current && mainVideoRef.current.srcObject !== stream) {
        mainVideoRef.current.srcObject = stream;
        mainVideoRef.current.muted = !isAudioListeningRef.current;
      }
      mainVideoRef.current?.play().catch(() => {});
      if (stream.getVideoTracks().length > 0) setHasLiveVideo(true);
    };
    const showCam = (stream: MediaStream) => {
      if (pipVideoRef.current && pipVideoRef.current.srcObject !== stream) pipVideoRef.current.srcObject = stream;
      pipVideoRef.current?.play().catch(() => {});
      setHasWebcam(true);
    };
    // The student tells us which stream id is the webcam; without that hint,
    // fall back to "the stream carrying audio is the main one".
    const route = (stream: MediaStream) => {
      const isCam = meta.cam ? stream.id === meta.cam
        : meta.main ? stream.id !== meta.main
        : stream.getAudioTracks().length === 0;
      if (isCam) showCam(stream); else showMain(stream);
    };

    createPeer({
      sessionId,
      remoteSocketId: cabin.socketId || '',
      purpose: 'monitor',
      polite: true,
      onMeta: (m) => { meta = m; inbound.forEach(route); },
      onTrack: (stream) => { inbound.set(stream.id, stream); route(stream); },
    });
    socket.emit('monitor:request', { cabinNumber: cabin.cabinNumber, sessionId });

    return () => {
      // A running recording holds the picture of this session, which only freezes from here on: save it now.
      if (mediaRecorderRef.current?.state === 'recording') stopRecording();
      socket.emit('monitor:stop', { cabinNumber: cabin.cabinNumber, sessionId });
      closePeer(sessionId);
      screenStreamInRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cabin.cabinNumber, cabin.socketId, returns]);

  // Keep thumbnail/presence fresh as fallback before live video connects
  useEffect(() => {
    const onScreen = (d: { cabinNumber: number; screenData: string }) => { if (d.cabinNumber === cabin.cabinNumber) { setLiveScreenData(d.screenData); setIsCabinOnline(true); } };
    const onUpdated = (u: any) => { if (u.cabinNumber === cabin.cabinNumber) setIsCabinOnline(Boolean(u.online)); };
    socket.on('cabin-screen-update', onScreen);
    socket.on('cabin-updated', onUpdated);
    return () => { socket.off('cabin-screen-update', onScreen); socket.off('cabin-updated', onUpdated); };
  }, [cabin.cabinNumber]);

  // Audio listen toggle
  useEffect(() => { if (mainVideoRef.current) mainVideoRef.current.muted = !isAudioListening; }, [isAudioListening]);

  // Fullscreen
  const toggleFullscreen = () => {
    if (!document.fullscreenElement) modalRef.current?.requestFullscreen?.().catch(() => setIsFullscreen(true));
    else document.exitFullscreen?.().catch(() => setIsFullscreen(false));
  };
  useEffect(() => {
    const h = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', h);
    return () => document.removeEventListener('fullscreenchange', h);
  }, []);

  const toggleWebcam = () => {
    const next = !isWebcamActive;
    setIsWebcamActive(next);
    if (next) logAudit(cabin.cabinNumber, 'WEBCAM_VIEW').catch(() => {});
  };

  // Recording: capture the REAL inbound live stream (video + audio)
  const startRecording = () => {
    const stream = screenStreamInRef.current;
    if (!stream || stream.getTracks().length === 0) { console.warn('No live stream to record yet'); return; }
    try {
      const mr = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus') ? 'video/webm;codecs=vp9,opus' : 'video/webm' });
      recordedChunksRef.current = [];
      mr.ondataavailable = (e) => { if (e.data?.size > 0) recordedChunksRef.current.push(e.data); };
      const startedAt = performance.now();
      // Measure here: the recordingSeconds state captured by this closure would always be 0.
      mr.onstop = async () => {
        const ms = performance.now() - startedAt;
        const blob = await withDuration(new Blob(recordedChunksRef.current, { type: 'video/webm' }), ms);
        await saveRecording(blob, Math.max(1, Math.round(ms / 1000)));
      };
      mr.start(1000);
      mediaRecorderRef.current = mr;
      setIsRecording(true); setRecordingSeconds(0);
      recordTimerRef.current = window.setInterval(() => setRecordingSeconds((p) => p + 1), 1000);
    } catch (e) { console.error('Recording failed:', e); }
  };
  const stopRecording = () => {
    if (mediaRecorderRef.current?.state !== 'inactive') mediaRecorderRef.current?.stop();
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    recordTimerRef.current = null;
    if (mountedRef.current) setIsRecording(false);
  };
  const saveRecording = async (blob: Blob, seconds: number) => {
    try {
      if (mountedRef.current) setUploadStatus('uploading');
      const fd = new FormData();
      const pad = String(cabin.cabinNumber).padStart(2, '0');
      fd.append('video', blob, `cabin_${pad}_rec_${Date.now()}.webm`);
      fd.append('title', `Cabin ${pad} (${cabin.student?.name || 'Student'}) - Monitor Recording`);
      fd.append('durationSec', String(seconds));
      fd.append('cabinNumber', String(cabin.cabinNumber));
      if (cabin.student?.id) fd.append('studentId', cabin.student.id);
      await uploadRecording(fd);
      onRecordingSavedRef.current?.();
      if (mountedRef.current) { setUploadStatus('saved'); setTimeout(() => { if (mountedRef.current) setUploadStatus('idle'); }, 4000); }
    } catch (e) { console.error('Upload failed:', e); if (mountedRef.current) setUploadStatus('idle'); }
  };

  const fmt = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  const pad = String(cabin.cabinNumber).padStart(2, '0');

  return (
    <div className="modal-backdrop">
      <div ref={modalRef} className={`glass-panel-elevated w-full flex flex-col overflow-hidden relative ${isFullscreen ? 'fixed inset-0 z-50 w-screen h-screen max-w-none rounded-none' : 'max-w-6xl max-h-[92vh]'}`}>
        <div className="px-5 py-3 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-white truncate">{tf(language, 'staff.cabinN', { n: pad })}{cabin.student?.name ? ` · ${cabin.student.name}` : ''}</h2>
              <div className="flex items-center gap-2 text-xs text-slate-400 mt-0.5">
                <span className={`pulse-dot ${hasLiveVideo ? 'text-emerald-400' : 'text-amber-400'}`} />
                <span>{hasLiveVideo ? t(language, 'staff.monLive') : t(language, 'staff.monConnecting')}</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button onClick={onPrevCabin} disabled={!onPrevCabin} className="btn-icon btn-sm" title={t(language, 'staff.monPrev')} aria-label={t(language, 'staff.monPrev')}><ChevronLeft className="w-3.5 h-3.5 rtl:-scale-x-100" aria-hidden="true" /></button>
            <span className="text-xs text-slate-400 px-2"><bdi dir="ltr">{cabin.cabinNumber} / {cabinTotal}</bdi></span>
            <button onClick={onNextCabin} disabled={!onNextCabin} className="btn-icon btn-sm" title={t(language, 'staff.monNext')} aria-label={t(language, 'staff.monNext')}><ChevronRight className="w-3.5 h-3.5 rtl:-scale-x-100" aria-hidden="true" /></button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => (isRecording ? stopRecording() : startRecording())}
              className={isRecording ? 'btn-danger btn-sm' : 'btn-outline btn-sm'}>
              {isRecording ? <Square className="w-3.5 h-3.5" aria-hidden="true" /> : <CircleDot className="w-3.5 h-3.5 text-red-400" aria-hidden="true" />}<span>{isRecording ? tf(language, 'staff.monStop', { time: fmt(recordingSeconds) }) : t(language, 'staff.monRecord')}</span>
            </button>
            {uploadStatus === 'uploading' && <span className="text-xs text-slate-400">{t(language, 'staff.monSaving')}</span>}
            {uploadStatus === 'saved' && <span className="text-xs text-emerald-400 flex items-center gap-1"><CircleCheck className="w-3.5 h-3.5" aria-hidden="true" />{t(language, 'staff.monSaved')}</span>}
            <button onClick={toggleWebcam} className="btn-outline btn-sm" aria-pressed={isWebcamActive}>
              {isWebcamActive ? <Camera className="w-3.5 h-3.5" aria-hidden="true" /> : <CameraOff className="w-3.5 h-3.5" aria-hidden="true" />}<span>{isWebcamActive ? t(language, 'staff.monHideCam') : t(language, 'staff.monShowCam')}</span>
            </button>
            <button onClick={() => setIsAudioListening(!isAudioListening)} className="btn-outline btn-sm" aria-pressed={isAudioListening}>
              {isAudioListening ? <Headphones className="w-3.5 h-3.5" aria-hidden="true" /> : <HeadphoneOff className="w-3.5 h-3.5" aria-hidden="true" />}<span>{isAudioListening ? t(language, 'staff.monListening') : t(language, 'staff.monMuted')}</span>
            </button>
            <button onClick={() => onStartCall(cabin, 'VIDEO')} className="btn-call btn-sm"><Video className="w-3.5 h-3.5" aria-hidden="true" /><span>{t(language, 'staff.monCall')}</span></button>
            {onShareFiles && <button onClick={() => onShareFiles(cabin)} className="btn-outline btn-sm" title={t(language, 'shareFileWithCabin')}><FileUp className="w-3.5 h-3.5" aria-hidden="true" /><span>{t(language, 'shareFileBtn')}</span></button>}
            <button onClick={toggleFullscreen} className="btn-icon btn-sm" title={isFullscreen ? t(language, 'staff.monExitFull') : t(language, 'staff.monFull')} aria-label={isFullscreen ? t(language, 'staff.monExitFull') : t(language, 'staff.monFull')}>{isFullscreen ? <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" /> : <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />}</button>
            <button onClick={onClose} className="btn-icon btn-sm" title={t(language, 'close')} aria-label={t(language, 'close')}><X className="w-4 h-4" aria-hidden="true" /></button>
          </div>
        </div>

        <div className={`relative flex-1 overflow-hidden flex items-center justify-center min-h-[500px] ${hasLiveVideo || (liveScreenData && isCabinOnline) ? 'media-stage' : 'media-empty'}`}>
          {/* Live WebRTC video */}
          <video ref={mainVideoRef} autoPlay playsInline className={`w-full h-full object-contain ${hasLiveVideo ? 'block' : 'hidden'} ${isFullscreen ? 'max-h-screen' : 'max-h-[75vh]'}`} />
          {/* Fallback: last thumbnail or offline canvas */}
          {!hasLiveVideo && (liveScreenData && isCabinOnline ? (
            <img src={liveScreenData} alt={tf(language, 'staff.cabinN', { n: pad })} className={`w-full h-full object-contain ${isFullscreen ? 'max-h-screen' : 'max-h-[75vh]'}`} />
          ) : (
            <div className="text-center px-8 py-16 max-w-md">
              <span className={`media-empty-icon mb-4 ${isCabinOnline ? '' : 'is-muted'}`}><Monitor className="w-6 h-6" aria-hidden="true" /></span>
              <h3 className="media-empty-title text-base">{t(language, isCabinOnline ? 'staff.monConnectingTitle' : 'staff.monNotSignedTitle')}</h3>
              <p className="media-empty-sub text-sm mt-1.5">{t(language, isCabinOnline ? 'staff.monConnectingSub' : 'staff.monNotSignedSub')}</p>
            </div>
          ))}

          {/* Webcam PiP */}
          {/* Always mounted (hidden when toggled off) so the stream stays attached */}
          <div className={`absolute top-6 left-6 w-36 h-36 rounded-full overflow-hidden ring-2 ring-white/20 shadow-lg media-empty z-10 ${isWebcamActive ? 'block' : 'hidden'}`}>
            <video ref={pipVideoRef} autoPlay playsInline muted className={`w-full h-full object-cover ${hasWebcam ? 'block' : 'hidden'}`} />
            {!hasWebcam && (
              <div className="w-full h-full flex flex-col items-center justify-center text-center p-2">
                <span className="media-empty-icon is-sm is-muted mb-1"><Camera className="w-4 h-4" aria-hidden="true" /></span>
                <div className="media-empty-sub text-[11px]">{t(language, 'staff.monNoCam')}</div>
              </div>
            )}
          </div>

          <div className={`absolute bottom-4 start-6 end-6 flex flex-wrap items-center justify-between gap-2 px-4 py-2 rounded-xl text-xs pointer-events-none ${hasLiveVideo || (liveScreenData && isCabinOnline) ? 'bg-black/60 border border-white/10 text-slate-300' : 'glass-panel text-slate-400 shadow-sm'}`}>
            <span className="flex items-center gap-1.5 text-slate-200 font-medium"><span className={`w-2 h-2 rounded-full ${hasLiveVideo ? 'bg-emerald-400' : 'bg-amber-400'}`} />{hasLiveVideo ? t(language, 'staff.monLiveBar') : t(language, 'staff.monConnecting')}</span>
            <span className="text-slate-400">{t(language, 'staff.monSound')}: {isAudioListening ? t(language, 'staff.monOn') : t(language, 'staff.monMuted')} • {t(language, 'staff.monCamera')}: {isWebcamActive ? (hasWebcam ? t(language, 'staff.monCamLive') : t(language, 'staff.monCamWaiting')) : t(language, 'staff.monCamHidden')}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
