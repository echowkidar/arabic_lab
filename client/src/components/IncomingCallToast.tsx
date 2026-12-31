import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Phone, PhoneOff, PhoneIncoming, Video } from 'lucide-react';
import { Language } from '../types';
import { t, tf } from '../i18n';
import {
  incomingPopupSupported, popupSupported, showMainWindow, useMainWindowState, usePopupWindow,
} from '../services/callPopup';
import { notificationsAvailable, onCallNotificationAction, showCallNotification } from '../services/callNotify';

interface IncomingCallToastProps {
  fromName: string;
  fromCabin?: number;
  callType: 'VIDEO' | 'AUDIO';
  roomId?: string;
  onAccept: () => void;
  onReject: () => void;
  language: Language;
  /** A call is already running (its own floating popup may be open). */
  hasActiveCall?: boolean;
  /** Answering puts the running call on hold. */
  holdsCurrent?: boolean;
}

// Above every in-app layer (modals 999, confirm 1100, document viewer 1000, call 80).
const TOP_Z = 2147483000;
// Fullscreen elements that cannot hold the toast as a child.
const LEAF_TAGS = new Set(['VIDEO', 'AUDIO', 'IFRAME', 'IMG', 'CANVAS', 'EMBED', 'OBJECT']);

function useFullscreenElement(): Element | null {
  const [el, setEl] = useState<Element | null>(() => document.fullscreenElement);
  useEffect(() => {
    const h = () => setEl(document.fullscreenElement);
    document.addEventListener('fullscreenchange', h);
    return () => document.removeEventListener('fullscreenchange', h);
  }, []);
  return el;
}

/** Soft periodic ring using WebAudio (no asset dependency). Played once, whatever is on screen. */
function useRing() {
  useEffect(() => {
    const Ctx = (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) as typeof AudioContext;
    const ring = () => {
      try {
        const ctx = new Ctx();
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = 460;
        gain.gain.setValueAtTime(0.12, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.9);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(now); osc.stop(now + 0.9);
        setTimeout(() => ctx.close().catch(() => {}), 1100);
      } catch { /* noop */ }
    };
    ring();
    const id = setInterval(ring, 2500);
    return () => clearInterval(id);
  }, []);
}

/**
 * Incoming call alert that the professor can always answer:
 * - inside the app it sits above every modal / student popup, and inside a fullscreen view;
 * - when the app window is minimised, hidden to the tray, or behind another window or
 *   program, the desktop app also shows an always-on-top floating popup with the buttons;
 * - in a plain browser tab that is in the background, a system notification is shown.
 */
export const IncomingCallToast: React.FC<IncomingCallToastProps> = ({
  fromName, fromCabin, callType, roomId, onAccept, onReject, language, hasActiveCall, holdsCurrent,
}) => {
  useRing();
  const isRtl = language === 'ar' || language === 'ur';
  const dir = isRtl ? 'rtl' : 'ltr';
  const fsEl = useFullscreenElement();
  const fsIsLeaf = Boolean(fsEl && LEAF_TAGS.has(fsEl.tagName));

  const winState = useMainWindowState();
  const appInFront = winState.visible && !winState.minimized && winState.focused;
  const desktop = popupSupported();
  // New desktop builds have a dedicated incoming-call popup window; older ones share the
  // call popup window, which must not be taken over while a call is running.
  const popupName = incomingPopupSupported() ? 'arabiclab-incoming' : 'arabiclab-call';
  const canPopup = desktop && (incomingPopupSupported() || !hasActiveCall);
  const showPopup = canPopup && (!appInFront || fsIsLeaf);
  const popupRoot = usePopupWindow(showPopup, {
    width: 420,
    height: 104,
    title: `${fromName} — ${t(language, callType === 'VIDEO' ? 'core.incomingVideo' : 'core.incomingVoice')}`,
    lang: language,
    dir,
    name: popupName,
  });

  // A fullscreen <video>/<iframe> cannot show the toast; without the desktop popup, leave fullscreen.
  useEffect(() => {
    if (fsIsLeaf && !canPopup) document.exitFullscreen?.().catch(() => {});
  }, [fsIsLeaf, canPopup]);

  // Plain browser (no desktop app): while the tab is minimised / in the background, a Windows
  // notification with Accept / Decline buttons. Shown again if the professor leaves the tab
  // while it is still ringing; closed once the page is back in front.
  const actionsRef = useRef({ accept: () => {}, reject: () => {} });
  useEffect(() => {
    if (desktop || !notificationsAvailable()) return;
    const room = roomId || 'call';
    let close: (() => void) | null = null;
    let showing = false;
    let alive = true;
    const inFront = () => document.visibilityState === 'visible' && document.hasFocus();
    const sync = async () => {
      if (!alive) return;
      if (inFront()) { close?.(); close = null; showing = false; return; }
      if (showing) return;
      showing = true;
      const c = await showCallNotification({
        title: fromCabin ? `${fromName} · ${tf(language, 'core.cabinN', { n: String(fromCabin).padStart(2, '0') })}` : fromName,
        body: t(language, callType === 'VIDEO' ? 'core.incomingVideo' : 'core.incomingVoice'),
        roomId: room,
        acceptLabel: t(language, 'core.accept'),
        declineLabel: t(language, 'core.decline'),
      });
      if (alive) close = c; else c();
    };
    void sync();
    const onChange = () => { void sync(); };
    window.addEventListener('blur', onChange);
    window.addEventListener('focus', onChange);
    document.addEventListener('visibilitychange', onChange);
    const offAction = onCallNotificationAction((action, r) => {
      if (r !== room) return;
      showing = false;
      if (action === 'accept') actionsRef.current.accept();
      else if (action === 'decline') actionsRef.current.reject();
    });
    return () => {
      alive = false;
      close?.();
      offAction();
      window.removeEventListener('blur', onChange);
      window.removeEventListener('focus', onChange);
      document.removeEventListener('visibilitychange', onChange);
    };
  }, [desktop, fromName, fromCabin, callType, roomId, language]);

  const accept = () => {
    // The call window opens in the normal page, which a fullscreen view would hide.
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    onAccept();
    // Answered from the floating popup / another program: bring the app forward for the call.
    if (desktop && !appInFront) showMainWindow();
    else window.focus();
  };
  actionsRef.current = { accept, reject: onReject };

  const subtitle = (
    <>
      {t(language, callType === 'VIDEO' ? 'core.incomingVideo' : 'core.incomingVoice')}
      {fromCabin ? ` • ${tf(language, 'core.cabinN', { n: String(fromCabin).padStart(2, '0') })}` : ''}
    </>
  );
  const icon = callType === 'VIDEO' ? <Video className="w-5 h-5" strokeWidth={2.75} aria-hidden /> : <PhoneIncoming className="w-5 h-5" strokeWidth={2.75} aria-hidden />;
  // Fixed strong colours: a card in the theme's own surface colour is lost on a white page.
  // Phone-style round buttons: red decline, then white accept (pulsing while it rings).
  const roundBtn = 'relative w-13 h-13 rounded-full shrink-0 flex items-center justify-center shadow-lg transition-transform duration-150 hover:scale-110 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-black/40';
  const acceptLabel = t(language, 'core.accept');
  const declineLabel = t(language, 'core.decline');
  const body = (
    <div className="flex items-center gap-3 text-[#fff]">
      <div className="w-12 h-12 rounded-full bg-[#fff]/20 ring-2 ring-[#fff]/70 flex items-center justify-center shrink-0">
        {icon}
      </div>
      <div className="min-w-0 flex-1 leading-tight">
        <div className="text-lg font-bold truncate">{fromName}</div>
        <div className="text-sm font-semibold truncate mt-0.5">{subtitle}</div>
        {holdsCurrent && <div className="text-xs font-medium text-[#fde68a] mt-0.5">{t(language, 'core.holdsCurrent')}</div>}
      </div>
      <button onClick={onReject} className={`${roundBtn} bg-[#dc2626] hover:bg-[#b91c1c] ring-2 ring-[#fff]/80`} title={declineLabel} aria-label={declineLabel}>
        <PhoneOff className="w-5 h-5" aria-hidden />
      </button>
      <button onClick={accept} className={`${roundBtn} bg-[#fff] text-[#047857] hover:bg-[#d1fae5]`} title={acceptLabel} aria-label={acceptLabel}>
        <span className="absolute inset-0 rounded-full bg-[#fff]/60 animate-ping motion-reduce:hidden" aria-hidden />
        <Phone className="relative w-5 h-5 animate-[ring-wiggle_1.2s_ease-in-out_infinite] motion-reduce:animate-none" aria-hidden />
      </button>
    </div>
  );

  // In-app toast: portal into the fullscreen element when there is one (only it is painted
  // in fullscreen), otherwise into <body> so no stacking context can hide it.
  const host = fsEl && !fsIsLeaf && fsEl !== document.documentElement ? fsEl : document.body;
  const toast = createPortal(
    <div
      dir={dir}
      role="alertdialog"
      aria-live="assertive"
      aria-label={fromName}
      className="fixed bottom-5 right-5 w-[27rem] max-w-[calc(100vw-2.5rem)] rounded-2xl px-4 py-4 incoming-call"
      style={{ zIndex: TOP_Z }}
    >
      {body}
    </div>,
    host,
  );

  const popup = popupRoot && createPortal(
    <div dir={dir} className="h-screen w-screen px-4 flex flex-col justify-center overflow-hidden select-none incoming-call">
      {body}
    </div>,
    popupRoot,
  );

  return <>{toast}{popup}</>;
};
