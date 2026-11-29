import React, { useEffect, useRef } from 'react';
import { Cabin, Language } from '../types';
import { Eye, Video, Phone, Mic, Hand, Monitor, Camera, FileUp } from 'lucide-react';
import { t, tf } from '../i18n';
import { renderMockWorkstation, renderOfflineWorkstation } from '../services/screenSimulators';

interface CabinCardProps {
  cabin: Cabin;
  onMonitor: (cabin: Cabin) => void;
  onCall: (cabin: Cabin, type: 'VIDEO' | 'AUDIO') => void;
  onShareFiles?: (cabin: Cabin) => void;
  language: Language;
}

export const CabinCard: React.FC<CabinCardProps> = ({ cabin, onMonitor, onCall, onShareFiles, language }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animFrameRef = useRef<number | null>(null);

  const isSpeaking = cabin.online && cabin.audioLevel > 20;

  const hasLiveScreen = Boolean(cabin.online && cabin.screenData);

  // Preview canvas. Offline: drawn once. Online without a real screen image: a light
  // animation capped at ~12 fps (25 cards at 60 fps made open dialogs flicker on lab PCs).
  useEffect(() => {
    if (hasLiveScreen) return; // real screen shown with <img>
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const name = cabin.student?.name || tf(language, 'core.studentN', { n: cabin.cabinNumber });

    if (!cabin.online) {
      renderOfflineWorkstation(ctx, canvas.width, canvas.height, cabin.cabinNumber, name, language);
      return;
    }

    const startTime = Date.now();
    let active = true;
    let last = 0;
    const render = (now: number) => {
      if (!active) return;
      if (now - last >= 80 && document.visibilityState === 'visible') {
        last = now;
        renderMockWorkstation(ctx, canvas.width, canvas.height, cabin.cabinNumber, name, (Date.now() - startTime) / 1000, isSpeaking, language);
      }
      animFrameRef.current = requestAnimationFrame(render);
    };
    animFrameRef.current = requestAnimationFrame(render);
    return () => {
      active = false;
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [cabin.cabinNumber, cabin.student?.name, isSpeaking, cabin.online, hasLiveScreen, language]);

  const cabinPad = String(cabin.cabinNumber).padStart(2, '0');

  const statusKey = cabin.status === 'DISABLED' ? 'DISABLED' : cabin.inCall || cabin.status === 'IN_CALL' ? 'IN_CALL' : cabin.online || cabin.status === 'ONLINE' ? 'ONLINE' : 'OFFLINE';
  const statusClass = { ONLINE: 'status-online', IN_CALL: 'status-in-call', DISABLED: 'status-disabled', OFFLINE: 'status-offline' }[statusKey];
  const statusLabel = {
    ONLINE: t(language, 'core.statusOnline'),
    IN_CALL: t(language, 'core.statusInCall'),
    DISABLED: t(language, 'core.statusDisabled'),
    OFFLINE: t(language, 'core.statusOffline'),
  }[statusKey];
  const displayName = (cabin.student?.name || '').replace(/\s*\(cabin\s*\d+\)\s*$/i, '');
  const level = cabin.online ? Math.max(0, Math.min(100, cabin.audioLevel || 0)) : 0;

  return (
    <article
      className={`glass-card relative flex flex-col overflow-hidden ${
        cabin.handRaised ? 'hand-raised' : cabin.inCall ? 'in-call' : cabin.online ? 'active-card' : ''
      }`}
      aria-label={tf(language, 'core.cabinN', { n: cabinPad })}
    >
      {cabin.handRaised && (
        <div className="bg-orange-500 text-white text-[11px] font-semibold py-1 px-3 flex items-center gap-1.5">
          <Hand className="w-3.5 h-3.5" aria-hidden />
          <span>{t(language, 'core.handRaised')}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex items-start justify-between gap-2 px-3 pt-3 pb-2">
        <div className="min-w-0">
          <div className="text-[11px] font-medium text-slate-500 tracking-wide">{tf(language, 'core.cabinN', { n: cabinPad })}</div>
          <h3 className="text-sm font-semibold text-slate-100 truncate" title={displayName || t(language, 'core.unassigned')}>
            {displayName || t(language, 'core.unassigned')}
          </h3>
        </div>
        <span className={`status-badge mt-0.5 ${statusClass}`}>
          <span className="pulse-dot" />
          <span>{statusLabel}</span>
        </span>
      </div>

      {/* Screen preview */}
      <button
        type="button"
        className="relative mx-3 rounded-lg overflow-hidden ring-1 ring-white/5 bg-black/60 aspect-video group cursor-pointer text-left"
        onClick={() => onMonitor(cabin)}
        title={t(language, 'core.openLiveViewTip')}
      >
        {cabin.online && cabin.screenData ? (
          <img src={cabin.screenData} alt={tf(language, 'core.cabinScreenAlt', { n: cabinPad })} className="w-full h-full object-cover" />
        ) : (
          <canvas ref={canvasRef} width={280} height={158} className="w-full h-full object-cover" />
        )}

        <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-white/10 ring-1 ring-white/20 rounded-md px-2.5 py-1.5">
            <Eye className="w-4 h-4" aria-hidden />{t(language, 'core.openLiveView')}
          </span>
        </div>

        {cabin.online && (
          <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1">
            {cabin.isWebcamActive && (
              <span className="bg-black/70 text-slate-200 text-[10px] font-medium px-1.5 py-0.5 rounded flex items-center gap-1">
                <Camera className="w-3 h-3" aria-hidden />{t(language, 'core.camera')}
              </span>
            )}
            <span className="bg-black/70 text-slate-200 text-[10px] font-medium px-1.5 py-0.5 rounded flex items-center gap-1">
              <Monitor className="w-3 h-3" aria-hidden />{t(language, cabin.screenData ? 'core.screen' : 'core.live')}
            </span>
          </div>
        )}
      </button>

      {/* Mic level */}
      <div className="flex items-center gap-2 px-3 pt-2.5" title={t(language, 'core.micLevel')}>
        <Mic aria-hidden className={`w-3.5 h-3.5 shrink-0 ${isSpeaking ? 'text-emerald-400' : 'text-slate-600'}`} />
        <div className="grid grid-cols-10 gap-[3px] h-1.5 flex-1">
          {Array.from({ length: 10 }).map((_, idx) => {
            const active = level >= (idx + 1) * 10;
            const color = idx >= 9 ? 'bg-red-500' : idx >= 7 ? 'bg-amber-400' : 'bg-emerald-500';
            return <div key={idx} className={`h-full rounded-[2px] transition-colors duration-100 ${active ? color : 'bg-white/[0.06]'}`} />;
          })}
        </div>
        <span className={`font-mono text-[10px] w-7 text-right tabular-nums ${isSpeaking ? 'text-emerald-300' : 'text-slate-600'}`}>{level}%</span>
      </div>

      {/* Actions */}
      <div className="grid grid-cols-2 gap-1.5 p-3 mt-auto">
        <button onClick={() => onMonitor(cabin)} className="btn-outline btn-sm" title={t(language, 'core.monitorTip')}>
          <Eye className="w-3.5 h-3.5 text-slate-400" aria-hidden /><span>{t(language, 'core.monitor')}</span>
        </button>
        {onShareFiles ? (
          <button onClick={() => onShareFiles(cabin)} className="btn-outline btn-sm" title={t(language, 'core.sendFileTip')}>
            <FileUp className="w-3.5 h-3.5 text-slate-400" aria-hidden /><span>{t(language, 'core.sendFile')}</span>
          </button>
        ) : <span />}
        <button onClick={() => onCall(cabin, 'VIDEO')} className="btn-outline btn-sm" title={t(language, 'core.videoCallTip')}>
          <Video className="w-3.5 h-3.5 text-slate-400" aria-hidden /><span>{t(language, 'core.videoCall')}</span>
        </button>
        <button onClick={() => onCall(cabin, 'AUDIO')} className="btn-outline btn-sm" title={t(language, 'core.voiceCallTip')}>
          <Phone className="w-3.5 h-3.5 text-slate-400" aria-hidden /><span>{t(language, 'core.voiceCall')}</span>
        </button>
      </div>
    </article>
  );
};
