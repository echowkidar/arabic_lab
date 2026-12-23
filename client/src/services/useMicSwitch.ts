import { useEffect, useRef } from 'react';
import { getMicStream, stopStream } from './mediaCapture';
import { onMicChange } from './micDevices';

/** Calls `apply` with a stream from the new microphone whenever the user picks
 *  another one, so a running call / broadcast / monitor switches live. */
export function useMicSwitch(apply: (mic: MediaStream) => void): void {
  const applyRef = useRef(apply);
  applyRef.current = apply;
  useEffect(() => {
    let alive = true;
    let latest = 0;
    const off = onMicChange(async () => {
      const mine = ++latest;
      const mic = await getMicStream().catch(() => null);
      if (!mic) return; // keep the microphone that is working now
      if (!alive || mine !== latest) { stopStream(mic); return; }
      applyRef.current(mic);
    });
    return () => { alive = false; off(); };
  }, []);
}
