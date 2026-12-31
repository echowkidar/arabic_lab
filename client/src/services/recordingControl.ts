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

/** The Voice Recorder on the student's screen: the professor starts and stops it from a call. */
export interface RecorderCard {
  /** 'busy': the student is recording, or has a recording that is not saved yet. */
  start: (getVoices: () => Array<MediaStreamTrack | null | undefined>, onRunning: () => void) => 'started' | 'busy';
  /** 'ask': Windows asks the student where to save the file. */
  stop: () => Promise<'saved' | 'ask' | 'failed'>;
}

let card: RecorderCard | null = null;
export const getRecorderCard = () => card;
export function setRecorderCard(next: RecorderCard): () => void {
  card = next;
  return () => { if (card === next) card = null; };
}
