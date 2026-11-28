import React, { useEffect, useRef } from 'react';
import { Phone, PhoneOff, PhoneIncoming, Video } from 'lucide-react';
import { Language } from '../types';
import { t, tf } from '../i18n';

interface IncomingCallToastProps {
  fromName: string;
  fromCabin?: number;
  callType: 'VIDEO' | 'AUDIO';
  onAccept: () => void;
  onReject: () => void;
  language: Language;
}

// A compact corner pill so the professor's desktop/monitoring stays usable
// while a student is calling (does NOT block the screen like a modal).
export const IncomingCallToast: React.FC<IncomingCallToastProps> = ({
  fromName, fromCabin, callType, onAccept, onReject, language,
}) => {
  const ringRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    // Soft periodic ring using WebAudio (no asset dependency)
    const Ctx = (window.AudioContext || (window as any).webkitAudioContext) as typeof AudioContext;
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
    ringRef.current = setInterval(ring, 2500);
    return () => { if (ringRef.current) clearInterval(ringRef.current); };
  }, []);

  return (
    <div className="fixed bottom-5 right-5 z-[60] w-80 glass-panel-elevated p-4 animate-in slide-in-from-bottom-4">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-full bg-emerald-500/10 text-emerald-300 flex items-center justify-center shrink-0">
          {callType === 'VIDEO' ? <Video className="w-4 h-4" aria-hidden /> : <PhoneIncoming className="w-4 h-4" aria-hidden />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-white truncate">{fromName}</div>
          <div className="text-xs text-slate-400">
            {t(language, callType === 'VIDEO' ? 'core.incomingVideo' : 'core.incomingVoice')}
            {fromCabin ? ` • ${tf(language, 'core.cabinN', { n: String(fromCabin).padStart(2, '0') })}` : ''}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2 mt-3">
        <button
          onClick={onAccept}
          className="btn-primary btn-sm flex-1"
        >
          <Phone className="w-3.5 h-3.5" aria-hidden /> {t(language, 'core.accept')}
        </button>
        <button
          onClick={onReject}
          className="btn-danger btn-sm flex-1"
        >
          <PhoneOff className="w-3.5 h-3.5" aria-hidden /> {t(language, 'core.decline')}
        </button>
      </div>
    </div>
  );
};
