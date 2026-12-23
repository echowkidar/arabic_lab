// Echo guard for calls. In a lab the other person's microphone can hear us
// directly through the room (or from their headphones) and send our own voice
// back a moment later. Echo cancellation cannot remove that, so while we speak
// the incoming voice is turned down on this computer. Off by default, saved per PC.
import { useEffect, useState, type RefObject } from 'react';
import { getMicStream, stopStream } from './mediaCapture';
import { onMicChange } from './micDevices';

const KEY = 'arabic_lab_echo_guard';
const SPEAKING = 0.015;   // level of our own voice at the mic; a voice across the room is far below
const HOLD_MS = 600;      // our voice comes back late: stay down this long after we stop
const DUCKED = 0.06;      // volume of the incoming voice while we speak
const RESTORE_STEP = 0.2; // back up gently, no click

const listeners = new Set<(on: boolean) => void>();

export function getEchoGuard(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function useEchoGuardSetting(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(getEchoGuard);
  useEffect(() => { listeners.add(setOn); return () => { listeners.delete(setOn); }; }, []);
  const save = (next: boolean) => {
    try {
      if (next) localStorage.setItem(KEY, '1');
      else localStorage.removeItem(KEY);
    } catch { /* storage blocked */ }
    listeners.forEach((fn) => fn(next));
  };
  return [on, save];
}

/** Turns `audio` (the other person's voice) down while the user is speaking. */
export function useEchoGuard(audio: RefObject<HTMLAudioElement | null>): void {
  const [on] = useEchoGuardSetting();
  const [micVersion, setMicVersion] = useState(0);
  useEffect(() => onMicChange(() => setMicVersion((v) => v + 1)), []);

  useEffect(() => {
    if (!on) return;
    let cancelled = false;
    let mic: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    (async () => {
      // Own stream without automatic gain, which would lift far voices to our level.
      const stream = await getMicStream({ autoGain: false }).catch(() => null);
      if (cancelled || !stream) { stopStream(stream); return; }
      mic = stream;
      ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(stream);
      // Runs on the audio clock: timers are throttled while the app is minimised.
      const proc = ctx.createScriptProcessor(1024, 1, 1);
      let lastSpoke = -Infinity;
      proc.onaudioprocess = (e) => {
        if (cancelled) return; // a last block can still arrive after switching off
        const buf = e.inputBuffer.getChannelData(0);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const now = performance.now();
        if (Math.sqrt(sum / buf.length) > SPEAKING) lastSpoke = now;
        const el = audio.current;
        if (!el) return;
        if (now - lastSpoke < HOLD_MS) el.volume = DUCKED;
        else if (el.volume < 1) el.volume = Math.min(1, el.volume + RESTORE_STEP);
      };
      src.connect(proc);
      proc.connect(ctx.destination); // must be connected to run; it outputs silence
    })();
    return () => {
      cancelled = true;
      stopStream(mic);
      ctx?.close().catch(() => {});
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the element on screen now, not the first one
      const el = audio.current;
      if (el) el.volume = 1;
    };
  }, [on, micVersion, audio]);
}
