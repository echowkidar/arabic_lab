import React, { useEffect, useRef, useState } from 'react';
import { Check, Settings2 } from 'lucide-react';
import type { Language } from '../../types';
import { t, tf } from '../../i18n';
import { AudioAnalyzer } from '../../services/audioAnalyzer';
import { useEchoGuardSetting } from '../../services/echoGuard';
import { getMicStream, stopStream } from '../../services/mediaCapture';
import { findMic, getMicChoice, isWebcamMic, listMics, onMicChange, setMicChoice } from '../../services/micDevices';

interface MicSettingsProps {
  language: Language;
  className?: string;
  /** Tailwind classes that place the panel relative to the button. */
  panelClassName?: string;
  labelClassName?: string;
}

// "Headset Microphone (USB Audio) (0d8c:0014)" -> without the USB vendor id
const cleanLabel = (s: string) => s.replace(/^(Default|Communications) - /, '').replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '');

/** Button + panel to pick the microphone (headset, webcam...) and test it. */
export const MicSettings: React.FC<MicSettingsProps> = ({
  language, className = 'btn-ghost', panelClassName = 'end-0 top-full mt-2', labelClassName = '',
}) => {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState(getMicChoice);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [level, setLevel] = useState(0);
  const [inUse, setInUse] = useState<{ label: string; webcam: boolean } | null>(null);
  const [plugged, setPlugged] = useState(0); // bumped when a device is plugged in / out
  const [echoGuard, setEchoGuard] = useEchoGuardSetting();
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => onMicChange(() => setChoice(getMicChoice())), []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const onDevices = () => setPlugged((n) => n + 1);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    navigator.mediaDevices?.addEventListener?.('devicechange', onDevices);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDevices);
    };
  }, [open]);

  // While open: listen to the chosen microphone for the level bars. Opening it
  // first also unlocks the device names, which are hidden until access is allowed.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    const analyzer = new AudioAnalyzer();
    setLevel(0);
    (async () => {
      const mic = await getMicStream().catch(() => null);
      if (cancelled) { stopStream(mic); return; }
      stream = mic;
      if (mic) analyzer.start(mic, setLevel);
      const list = await listMics().catch(() => []);
      const all = await navigator.mediaDevices?.enumerateDevices().catch(() => []) ?? [];
      if (cancelled) return;
      setMics(list);
      const label = cleanLabel(mic?.getAudioTracks()[0]?.label || '');
      const used = list.find((d) => cleanLabel(d.label) === label);
      setInUse(label ? { label, webcam: Boolean(used && isWebcamMic(used, all)) } : null);
      setState(mic ? 'ready' : 'error');
    })();
    return () => { cancelled = true; analyzer.stop(); stopStream(stream); };
  }, [open, choice, plugged]);

  const current = findMic(choice, mics);
  const missing = state !== 'loading' && Boolean(choice) && !current;

  const option = (key: string, label: string, selected: boolean, pick: () => void) => (
    <button key={key} type="button" role="radio" aria-checked={selected} onClick={pick}
      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-start text-[13px] ring-1 transition-colors ${
        selected ? 'bg-emerald-500/15 ring-emerald-400/50 text-emerald-300' : 'ring-white/10 text-slate-200 hover:bg-white/[0.04]'}`}>
      <span className="w-4 shrink-0">{selected && <Check className="w-4 h-4" aria-hidden />}</span>
      <span className="min-w-0 break-words" dir="auto">{label}</span>
    </button>
  );

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="dialog"
        className={className} title={t(language, 'core.micSettings')} aria-label={t(language, 'core.micSettings')}>
        <Settings2 className="w-4 h-4" aria-hidden /><span className={labelClassName}>{t(language, 'core.mic')}</span>
      </button>

      {open && (
        <div role="dialog" aria-label={t(language, 'core.micSettings')}
          className={`absolute z-40 w-[320px] max-w-[calc(100vw-2rem)] glass-panel-elevated p-4 space-y-3 text-start ${panelClassName}`}>
          <div>
            <div className="text-sm font-semibold text-slate-100">{t(language, 'core.micSettings')}</div>
            <p className="text-xs text-slate-400 mt-0.5">{t(language, 'core.micHint')}</p>
          </div>

          <div role="radiogroup" aria-label={t(language, 'core.mic')} className="space-y-1.5 max-h-52 overflow-y-auto p-px">
            {option('auto', t(language, 'core.micAuto'), !choice || missing, () => setMicChoice(null))}
            {mics.map((d, i) => {
              const label = cleanLabel(d.label) || tf(language, 'core.micN', { n: i + 1 });
              return option(d.deviceId, label, d === current, () => setMicChoice({ id: d.deviceId, label: d.label }));
            })}
          </div>

          {missing && <p className="text-xs text-amber-200" role="status">{t(language, 'core.micMissing')}</p>}
          {state === 'error' ? (
            <p className="text-xs text-red-300" role="alert">{t(language, 'micUnavailable')}</p>
          ) : (
            <div>
              <div className="h-2 rounded-full bg-white/10 overflow-hidden" role="meter" aria-label={t(language, 'core.micLevel')}
                aria-valuemin={0} aria-valuemax={100} aria-valuenow={level}>
                <div className="h-full bg-emerald-400 transition-[width] duration-100" style={{ width: `${level}%` }} />
              </div>
              <p className="text-[11px] text-slate-400 mt-1.5">{t(language, 'core.micTest')}</p>
              {inUse && <p className="text-[11px] text-slate-400 mt-1">{t(language, 'core.micInUse')} <bdi className="text-slate-200">{inUse.label}</bdi></p>}
              {inUse?.webcam && mics.length > 1 && <p className="text-xs text-amber-200 mt-1.5" role="status">{t(language, 'core.micEcho')}</p>}
            </div>
          )}

          <label className="flex items-start gap-2.5 pt-3 border-t border-white/10 cursor-pointer">
            <input type="checkbox" checked={echoGuard} onChange={(e) => setEchoGuard(e.target.checked)} className="mt-0.5 accent-emerald-500" />
            <span>
              <span className="block text-[13px] text-slate-200">{t(language, 'core.echoGuard')}</span>
              <span className="block text-[11px] text-slate-400 mt-0.5">{t(language, 'core.echoGuardHint')}</span>
            </span>
          </label>
        </div>
      )}
    </div>
  );
};
