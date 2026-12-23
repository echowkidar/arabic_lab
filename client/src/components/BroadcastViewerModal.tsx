import React, { useState, useEffect, useRef } from 'react';
import { Language } from '../types';
import { t } from '../i18n';
import { X, Maximize2, Minimize2, Radio, Volume2, VolumeX, Headphones } from 'lucide-react';
import { socket } from '../services/socket';
import { createPeer, closePeer, RtcMeta } from '../services/rtcEngine';

interface BroadcastViewerModalProps {
  professorSocketId: string;
  cabinNumber: number;
  title: string;
  onClose: () => void;
  language: Language;
  /** In a call with the professor: their voice already comes through the call. */
  professorInCall?: boolean;
}

// Student-side live broadcast viewer. Subscribes to the professor's WebRTC
// stream (screen + voice + desktop audio, with webcam as a PiP track).
export const BroadcastViewerModal: React.FC<BroadcastViewerModalProps> = ({
  professorSocketId, cabinNumber, title, onClose, language, professorInCall = false,
}) => {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [hasVideo, setHasVideo] = useState(false);
  const [hasWebcam, setHasWebcam] = useState(false);
  const [hasAudio, setHasAudio] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mainVideoRef = useRef<HTMLVideoElement | null>(null);
  const pipVideoRef = useRef<HTMLVideoElement | null>(null);

  const sessionId = `bcast:${professorSocketId}:${cabinNumber}`;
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

    const join = () => {
      createPeer({
        sessionId,
        remoteSocketId: professorSocketId,
        purpose: 'broadcast',
        polite: true,
        onMeta: (m) => { meta = m; inbound.forEach(route); refresh(); },
        onTrack: (stream) => { inbound.set(stream.id, stream); route(stream); },
      });
      // Tell the professor we're ready so it offers us the stream
      socket.emit('broadcast:viewer-ready', { professorSocketId, cabinNumber });
    };
    join();
    // After a socket reconnect the professor lost us: rebuild the peer and announce again.
    const onReconnect = () => join();
    socket.on('connect', onReconnect);

    return () => { socket.off('connect', onReconnect); closePeer(sessionId); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  return (
    <div className="modal-backdrop z-50">
      <div ref={containerRef} className={`glass-panel-elevated w-full max-w-6xl flex flex-col overflow-hidden relative ${isFullscreen ? 'w-screen h-screen max-w-none rounded-none' : 'max-h-[90vh]'}`}>
        <div className="px-5 py-3 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="status-badge status-disabled"><Radio className="w-3.5 h-3.5" aria-hidden="true" /> {t(language, 'staff.bvLive')}</span>
            <div>
              <h3 className="text-base font-semibold text-white font-arabic truncate max-w-md">{title}</h3>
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
        <div className={`relative flex-1 overflow-hidden flex items-center justify-center min-h-[480px] ${hasVideo ? 'media-stage' : 'media-empty'}`}>
          <video ref={mainVideoRef} autoPlay playsInline className={`w-full h-full object-contain ${hasVideo ? 'block' : 'hidden'}`} />
          {!hasVideo && (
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
          <div className={`absolute bottom-4 right-4 w-48 h-36 rounded-xl overflow-hidden ring-1 ring-white/20 shadow-lg media-empty z-10 ${hasWebcam ? 'block' : 'hidden'}`}>
            <video ref={pipVideoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
            <div className="absolute bottom-1 left-2 right-2 bg-black/70 px-1.5 py-0.5 rounded text-[11px] text-slate-200 font-medium text-center">{t(language, 'staff.bvProfCam')}</div>
          </div>
        </div>
      </div>
    </div>
  );
};
