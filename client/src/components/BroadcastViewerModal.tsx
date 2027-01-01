import React, { useState, useEffect, useRef } from 'react';
import { Language } from '../types';
import { t } from '../i18n';
import { X, Maximize2, Minimize2, Radio, Volume2, VolumeX, Headphones, Hand, Phone } from 'lucide-react';
import { socket } from '../services/socket';
import { useStudentDoc } from '../services/docSync';
import { createPeer, closePeer, RtcMeta } from '../services/rtcEngine';

interface BroadcastViewerModalProps {
  professorSocketId: string;
  cabinNumber: number;
  title: string;
  onClose: () => void;
  language: Language;
  /** In a call with the professor: their voice already comes through the call. */
  professorInCall?: boolean;
  /** In any call, or one is ringing. */
  inCall?: boolean;
  /** A student with a question during the lecture. */
  handRaised: boolean;
  onToggleHand: () => void;
  onCallProfessor: () => void;
}

// Student-side live broadcast viewer. Subscribes to the professor's WebRTC
// stream (screen + voice + desktop audio, with webcam as a PiP track).
// The camera is the big picture until a screen, a film or a document is shown.
export const BroadcastViewerModal: React.FC<BroadcastViewerModalProps> = ({
  professorSocketId, cabinNumber, title, onClose, language, professorInCall = false, inCall = false, handRaised, onToggleHand, onCallProfessor,
}) => {
  // A document the professor opens covers the screen (z 1040): the lecture goes on in a small window on top of it.
  const small = Boolean(useStudentDoc());
  const [file, setFile] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [hasVideo, setHasVideo] = useState(false);
  const [hasWebcam, setHasWebcam] = useState(false);
  const [hasAudio, setHasAudio] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mainVideoRef = useRef<HTMLVideoElement | null>(null);
  const pipVideoRef = useRef<HTMLVideoElement | null>(null);

  // Playing both the broadcast and the call would double the professor's voice.
  const silent = isMuted || professorInCall;
  const isMutedRef = useRef(silent);
  isMutedRef.current = silent;

  useEffect(() => {
    let meta: RtcMeta = {};
    const inbound = new Map<string, MediaStream>();
    let mainStream: MediaStream | null = null;
    let camStream: MediaStream | null = null;

    const refresh = () => {
      setHasVideo(Boolean(mainStream?.getVideoTracks().length) && meta.screen !== 'off');
      setHasWebcam(Boolean(camStream?.getVideoTracks().length) && meta.camOn !== 'off');
      setHasAudio(Boolean(mainStream?.getAudioTracks().length));
      setFile(meta.file || '');
    };
    const route = (stream: MediaStream) => {
      const isCam = meta.cam ? stream.id === meta.cam
        : meta.main ? stream.id !== meta.main
        : stream.getAudioTracks().length === 0;
      if (isCam) {
        camStream = stream;
        if (pipVideoRef.current && pipVideoRef.current.srcObject !== stream) pipVideoRef.current.srcObject = stream;
        pipVideoRef.current?.play().catch(() => {});
      } else {
        mainStream = stream;
        if (mainVideoRef.current && mainVideoRef.current.srcObject !== stream) {
          mainVideoRef.current.srcObject = stream;
          mainVideoRef.current.muted = isMutedRef.current;
        }
        mainVideoRef.current?.play().catch(() => {});
      }
      refresh();
    };

    // Every time a connection of its own: right after signing in the page connects twice, and what was
    // said for the first one would spoil the second (a picture was missing then).
    let sessionId = '';
    const join = () => {
      if (sessionId) closePeer(sessionId);
      const joinId = Math.random().toString(36).slice(2, 12);
      sessionId = `bcast:${professorSocketId}:${cabinNumber}:${joinId}`;
      inbound.clear();
      meta = {};
      createPeer({
        sessionId,
        remoteSocketId: professorSocketId,
        purpose: 'broadcast',
        polite: true,
        onMeta: (m) => { meta = m; inbound.forEach(route); refresh(); },
        onTrack: (stream) => { inbound.set(stream.id, stream); route(stream); },
      });
      // Tell the professor we're ready so it offers us the stream
      socket.emit('broadcast:viewer-ready', { professorSocketId, cabinNumber, join: joinId });
    };
    join();
    // After a socket reconnect the professor lost us: rebuild the peer and announce again.
    const onReconnect = () => join();
    socket.on('connect', onReconnect);

    return () => { socket.off('connect', onReconnect); closePeer(sessionId); };
  }, [professorSocketId, cabinNumber]);

  useEffect(() => { if (mainVideoRef.current) mainVideoRef.current.muted = silent; }, [silent]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) containerRef.current?.requestFullscreen?.().catch(() => setIsFullscreen(true));
    else document.exitFullscreen?.().catch(() => setIsFullscreen(false));
  };
  useEffect(() => {
    const h = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', h);
    return () => document.removeEventListener('fullscreenchange', h);
  }, []);

  const actions = (
    <div className={`flex flex-wrap items-center justify-center gap-2 ${small ? 'p-2' : 'px-5 py-3 border-t border-white/10'}`}>
      <button onClick={onToggleHand} aria-pressed={handRaised} title={t(language, handRaised ? 'student.lowerHandTip' : 'student.raiseHandTip')}
        className={`${handRaised ? 'btn-gold' : 'btn-outline'} ${small ? 'btn-sm' : ''}`}>
        <Hand className="w-4 h-4" aria-hidden="true" /><span>{t(language, handRaised ? 'student.handRaised' : 'student.raiseHand')}</span>
      </button>
      <button onClick={onCallProfessor} disabled={inCall} title={t(language, 'student.callProfessorVoice')} className={`btn-call ${small ? 'btn-sm' : ''}`}>
        <Phone className="w-4 h-4" strokeWidth={2.75} aria-hidden="true" /><span>{t(language, 'student.callProfessor')}</span>
      </button>
    </div>
  );
  // Only class names change between the big and the small window: an element that moves in the page stops its sound.
  // In a call with the professor the call shows them, and the small window would be in its way.
  return (
    <div className={small ? `fixed bottom-4 end-4 z-[1045] w-64 ${professorInCall ? 'hidden' : ''}` : 'modal-backdrop z-50'}>
      <div ref={containerRef} className={`glass-panel-elevated w-full flex flex-col overflow-hidden relative ${small ? '' : isFullscreen ? 'w-screen h-screen max-w-none rounded-none' : 'max-w-6xl max-h-[90vh]'}`}>
        {!small && (
          <div className="px-5 py-3 border-b border-white/10 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="status-badge status-disabled"><Radio className="w-3.5 h-3.5" aria-hidden="true" /> {t(language, 'staff.bvLive')}</span>
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-white font-arabic truncate max-w-md">{title}</h3>
                {file && <p className="text-xs text-amber-200 truncate max-w-md" dir="auto">{file}</p>}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => setIsMuted(!isMuted)} className="btn-outline btn-sm" aria-pressed={isMuted}>
                {isMuted ? <VolumeX className="w-3.5 h-3.5" aria-hidden="true" /> : <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />}<span>{isMuted ? t(language, 'staff.bvUnmute') : t(language, 'staff.bvMute')}</span>
              </button>
              <button onClick={toggleFullscreen} className="btn-outline btn-sm">
                {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" /> : <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />}<span>{isFullscreen ? t(language, 'staff.bvExitFull') : t(language, 'staff.bvFull')}</span>
              </button>
              <button onClick={onClose} className="btn-icon" title={t(language, 'close')} aria-label={t(language, 'close')}><X className="w-4 h-4" aria-hidden="true" /></button>
            </div>
          </div>
        )}
        <div className={`relative overflow-hidden flex items-center justify-center ${small ? '' : 'flex-1 min-h-[480px]'} ${hasVideo || hasWebcam ? 'media-stage' : 'media-empty'}`}>
          <video ref={mainVideoRef} autoPlay playsInline className={`w-full h-full object-contain ${hasVideo && !small ? 'block' : 'hidden'}`} />
          {!hasVideo && !hasWebcam && !small && (
            <div className="flex flex-col items-center justify-center text-center p-8">
              <span className="media-empty-icon mb-4"><Headphones className="w-6 h-6" aria-hidden="true" /></span>
              <h4 className="media-empty-title text-base">
                {hasAudio
                  ? t(language, 'staff.bvListening')
                  : t(language, 'staff.bvConnecting')}
              </h4>
              <p className="media-empty-sub text-sm mt-1">{t(language, 'staff.bvWait')}</p>
            </div>
          )}
          {/* Always mounted so the stream can attach before it's shown */}
          <div className={`${!hasWebcam ? 'hidden' : small ? 'w-full aspect-video' : hasVideo ? 'absolute bottom-4 right-4 w-48 h-36 rounded-xl overflow-hidden ring-1 ring-white/20 shadow-lg z-10' : 'absolute inset-0'}`}>
            <video ref={pipVideoRef} autoPlay playsInline muted className={`w-full h-full ${hasVideo || small ? 'object-cover' : 'object-contain'}`} />
            {hasVideo && !small && <div className="absolute bottom-1 left-2 right-2 bg-black/70 px-1.5 py-0.5 rounded text-[11px] text-slate-200 font-medium text-center">{t(language, 'staff.bvProfCam')}</div>}
          </div>
        </div>
        {actions}
      </div>
    </div>
  );
};
