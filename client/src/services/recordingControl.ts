// The student's running recording, so a call can see it and pause / continue it:
// the professor may interrupt without the recording being lost or spoilt.
export type RecState = 'off' | 'on' | 'paused';
export interface RunningRecorder { pause: () => void; resume: () => void }

let current: RunningRecorder | null = null;
let state: RecState = 'off';
const listeners = new Set<(s: RecState) => void>();

const set = (next: RecState) => {
  if (next === state) return;
  state = next;
  listeners.forEach((fn) => fn(next));
};

export const getRecState = () => state;

export function onRecState(fn: (s: RecState) => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** A recorder started. The returned function says it has stopped. */
export function recordingStarted(recorder: RunningRecorder): () => void {
  current = recorder;
  set('on');
  return () => {
    if (current !== recorder) return;
    current = null;
    set('off');
  };
}

export function pauseRecording(): void {
  if (!current || state !== 'on') return;
  current.pause();
  set('paused');
}

export function resumeRecording(): void {
  if (!current || state !== 'paused') return;
  current.resume();
  set('on');
}
