import React from 'react';
import { Cabin, Language } from '../types';
import { Eye, Video, Phone, Mic, Hand, Monitor, Camera, FileUp, Layers, Lock, KeyRound } from 'lucide-react';
import { t, tf } from '../i18n';
import { openCabinTracks, useCabinTracks } from '../services/liveTracks';
import { isSpeaking, useCabinLevel, useCabinScreen } from '../services/cabinLive';

interface CabinCardProps {
  cabin: Cabin;
  onMonitor: (cabin: Cabin) => void;
  onCall: (cabin: Cabin, type: 'VIDEO' | 'AUDIO') => void;
  onShareFiles?: (cabin: Cabin) => void;
  /** Shown on a cabin that no licence key covers. */
  onActivate?: () => void;
  /** 'lg' when the professor shows few cards per row: bigger text and buttons. */
  size?: 'md' | 'lg' | 'xl';
  /** Stretch to the grid cell's height (fit-to-screen layout): the screen preview takes the free space. */
  fill?: boolean;
  language: Language;
}

/** On its own: the level changes several times a second, the rest of the card does not. */
const MicLevel: React.FC<{ cabin: number; online: boolean; className: string; language: Language }> = ({ cabin, online, className, language }) => {
  const now = useCabinLevel(cabin);
  const level = online ? Math.max(0, Math.min(100, now)) : 0;
  const speaking = isSpeaking(level);
  return (
    <div className={`flex items-center gap-2 ${className}`} title={t(language, 'core.micLevel')}>
      <Mic aria-hidden className={`w-3.5 h-3.5 shrink-0 ${speaking ? 'text-emerald-400' : 'text-slate-600'}`} />
      <div className="grid grid-cols-10 gap-[3px] h-1.5 flex-1">
        {Array.from({ length: 10 }).map((_, idx) => {
          const active = level >= (idx + 1) * 10;
          const color = idx >= 9 ? 'bg-red-500' : idx >= 7 ? 'bg-amber-400' : 'bg-emerald-500';
          return <div key={idx} className={`h-full rounded-[2px] ${active ? color : 'bg-white/[0.06]'}`} />;
        })}
      </div>
      <span className={`text-[11px] font-semibold w-8 text-right tabular-nums ${speaking ? 'text-emerald-300' : 'text-slate-500'}`}>{level}%</span>
    </div>
  );
};

export const CabinCard: React.FC<CabinCardProps> = ({ cabin, onMonitor, onCall, onShareFiles, onActivate, language, size = 'md', fill = false }) => {
  const tracks = useCabinTracks(cabin.cabinNumber);
  const screenNow = useCabinScreen(cabin.cabinNumber);
  const screenData = cabin.online ? screenNow : null;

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
  const lg = size !== 'md';
  const xl = size === 'xl';

  // Not covered by a licence key: the same shape as a live card (the grid stays even), but calm.
  if (cabin.licensed === false) {
    const btn = `${xl ? 'btn-lg' : lg ? '' : 'btn-sm'}`;
    return (
      <article className={`glass-card relative flex flex-col overflow-hidden ${fill ? 'h-full' : ''}`} aria-label={tf(language, 'core.cabinN', { n: cabinPad })}>
        <div className={`flex items-center gap-3 opacity-60 ${lg ? 'px-4 pt-4 pb-3' : 'px-3 pt-3 pb-2.5'}`}>
          <div className={`shrink-0 rounded-lg flex items-center justify-center ring-1 bg-white/[0.05] ring-white/10 text-slate-400 ${xl ? 'w-14 h-14' : lg ? 'w-12 h-12' : 'w-10 h-10'}`}>
            <Lock className="w-4 h-4" aria-hidden />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className={`font-semibold text-slate-100 truncate leading-snug ${xl ? 'text-xl' : lg ? 'text-base' : 'text-[14px]'}`}>{tf(language, 'core.cabinN', { n: cabinPad })}</h3>
            <span className="status-badge mt-1 status-offline">{t(language, 'core.notActive')}</span>
          </div>
        </div>
        <div className={`${lg ? 'mx-4' : 'mx-3'} rounded-lg ring-1 ring-white/10 media-empty opacity-60 ${fill ? 'flex-1 min-h-0' : 'aspect-video'} flex flex-col items-center justify-center gap-1.5 px-3 text-center`}>
          <span className={`media-empty-icon is-muted ${lg ? '' : 'is-sm'}`}><Lock className={lg ? 'w-6 h-6' : 'w-[18px] h-[18px]'} aria-hidden /></span>
          <span className={`media-empty-sub leading-snug ${xl ? 'text-base' : lg ? 'text-[13px]' : 'text-xs'}`}>{t(language, 'core.cabinNotCovered')}</span>
        </div>
        {/* Invisible: keeps the height of the mic level row */}
        <div className={`invisible ${lg ? 'px-4 pt-3' : 'px-3 pt-2.5'}`} aria-hidden><span className="text-[11px]">0%</span></div>
        <div className={`grid mt-auto ${lg ? 'gap-2 p-4' : 'gap-1.5 p-3'}`}>
          <button onClick={onActivate} className={`btn-outline ${btn}`}>
            <KeyRound className="w-3.5 h-3.5 text-slate-400" aria-hidden /><span>{t(language, 'core.activateWithKey')}</span>
          </button>
          {/* A live card has two rows of buttons here */}
          {!xl && <span className={`btn-outline invisible ${btn}`} aria-hidden>&nbsp;</span>}
        </div>
      </article>
    );
  }

  return (
    <article
      className={`glass-card relative flex flex-col overflow-hidden ${fill ? 'h-full' : ''} ${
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

      {/* Header: cabin number, student, status */}
      <div className={`flex items-center gap-3 ${lg ? 'px-4 pt-4 pb-3' : 'px-3 pt-3 pb-2.5'}`}>
        <div className={`shrink-0 rounded-lg flex flex-col items-center justify-center leading-none ring-1 ${cabin.online ? 'bg-emerald-500/12 ring-emerald-400/30 text-emerald-300' : 'bg-white/[0.05] ring-white/10 text-slate-300'} ${xl ? 'w-14 h-14' : lg ? 'w-12 h-12' : 'w-10 h-10'}`}>
          <span className={`font-medium uppercase tracking-wide opacity-80 ${lg ? 'text-[10px]' : 'text-[9px]'}`}>{t(language, 'cabin')}</span>
          <span className={`font-bold tabular-nums ${xl ? 'text-2xl' : lg ? 'text-lg' : 'text-[15px]'}`}>{cabinPad}</span>
        </div>
        <div className="min-w-0 flex-1">
          <h3 className={`font-semibold text-slate-100 truncate leading-snug ${xl ? 'text-xl' : lg ? 'text-base' : 'text-[14px]'}`} title={displayName || t(language, 'core.unassigned')}>
            {displayName || t(language, 'core.unassigned')}
          </h3>
          <span className={`status-badge mt-1 ${statusClass}`}>
            <span className="pulse-dot" />
            <span>{statusLabel}</span>
          </span>
        </div>
      </div>

      {/* Screen preview */}
      <button
        type="button"
        className={`relative ${lg ? 'mx-4' : 'mx-3'} rounded-lg overflow-hidden ring-1 ring-white/10 ${fill ? 'flex-1 min-h-0' : 'aspect-video'} group cursor-pointer text-left ${screenData ? 'media-stage' : 'media-empty'}`}
        onClick={() => onMonitor(cabin)}
        title={t(language, 'core.openLiveViewTip')}
      >
        {screenData ? (
          <img src={screenData} alt={tf(language, 'core.cabinScreenAlt', { n: cabinPad })} className={`w-full h-full ${fill ? 'object-contain' : 'object-cover'}`} />
        ) : (
          // Nothing to show yet: a calm placeholder instead of a black box.
          <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 px-3 text-center">
            <span className={`media-empty-icon ${lg ? '' : 'is-sm'} ${xl ? '!w-16 !h-16 !rounded-2xl' : ''} ${cabin.online ? '' : 'is-muted'}`}>
              <Monitor className={xl ? 'w-8 h-8' : lg ? 'w-6 h-6' : 'w-[18px] h-[18px]'} aria-hidden />
            </span>
            <span className={`media-empty-title leading-tight ${xl ? 'text-xl' : lg ? 'text-[15px]' : 'text-[13px]'}`}>
              {cabin.online ? t(language, 'core.screenStarting') : t(language, 'core.notSignedIn')}
            </span>
            <span className={`media-empty-sub leading-snug ${xl ? 'text-base' : lg ? 'text-[13px]' : 'text-xs'}`}>
              {cabin.online ? t(language, 'core.screenStartingSub') : tf(language, 'core.waitingForStudent', { n: cabinPad })}
            </span>
          </div>
        )}

        <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-white/10 ring-1 ring-white/20 rounded-md px-2.5 py-1.5">
            <Eye className="w-4 h-4" aria-hidden />{t(language, 'core.openLiveView')}
          </span>
        </div>

        {cabin.online && (
          <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1">
            {cabin.isWebcamActive && (
              <span className="bg-black/70 text-slate-100 text-[11px] font-semibold px-1.5 py-0.5 rounded flex items-center gap-1">
                <Camera className="w-3 h-3" aria-hidden />{t(language, 'core.camera')}
              </span>
            )}
            <span className="bg-black/70 text-slate-100 text-[11px] font-semibold px-1.5 py-0.5 rounded flex items-center gap-1">
              <Monitor className="w-3 h-3" aria-hidden />{t(language, screenData ? 'core.screen' : 'core.live')}
            </span>
          </div>
        )}
      </button>

      <MicLevel cabin={cabin.cabinNumber} online={cabin.online} className={lg ? 'px-4 pt-3' : 'px-3 pt-2.5'} language={language} />

      {/* Actions */}
      <div className={`grid mt-auto ${xl ? 'grid-cols-4 gap-2 p-4' : lg ? 'grid-cols-2 gap-2 p-4' : 'grid-cols-2 gap-1.5 p-3'}`}>
        {tracks.length > 0 && (
          <button onClick={() => openCabinTracks(cabin.cabinNumber)} className={`btn-outline col-span-full !border-amber-500/40 ${xl ? 'btn-lg' : lg ? '' : 'btn-sm'}`} title={t(language, 'media.liveTip')}>
            <Layers className="w-3.5 h-3.5 text-amber-400" aria-hidden /><span>{t(language, 'media.liveTracks')} ({tracks.length})</span>
          </button>
        )}
        <button onClick={() => onMonitor(cabin)} className={`btn-outline ${xl ? 'btn-lg' : lg ? '' : 'btn-sm'}`} title={t(language, 'core.monitorTip')}>
          <Eye className="w-3.5 h-3.5 text-slate-400" aria-hidden /><span>{t(language, 'core.monitor')}</span>
        </button>
        {onShareFiles ? (
          <button onClick={() => onShareFiles(cabin)} className={`btn-outline ${xl ? 'btn-lg' : lg ? '' : 'btn-sm'}`} title={t(language, 'core.sendFileTip')}>
            <FileUp className="w-3.5 h-3.5 text-slate-400" aria-hidden /><span>{t(language, 'core.sendFile')}</span>
          </button>
        ) : <span />}
        <button onClick={() => onCall(cabin, 'VIDEO')} className={`btn-call ${xl ? 'btn-lg' : lg ? '' : 'btn-sm'}`} title={t(language, 'core.videoCallTip')}>
          <Video className="w-4 h-4" strokeWidth={2.75} aria-hidden /><span>{t(language, 'core.videoCall')}</span>
        </button>
        <button onClick={() => onCall(cabin, 'AUDIO')} className={`btn-call ${xl ? 'btn-lg' : lg ? '' : 'btn-sm'}`} title={t(language, 'core.voiceCallTip')}>
          <Phone className="w-4 h-4" strokeWidth={2.75} aria-hidden /><span>{t(language, 'core.voiceCall')}</span>
        </button>
      </div>
    </article>
  );
};
