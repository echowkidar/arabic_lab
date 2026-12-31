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

/** 'ask': Windows asks the student where to save the file. */
export type CallRecordingEnd = 'saved' | 'ask' | 'failed';

/** The Voice Recorder on the student's screen, started by the professor from a call. */
export interface RecorderCard {
  /** 'busy': the student is recording, or has a recording that is not saved yet. */
  start: (getVoices: () => Array<MediaStreamTrack | null | undefined>, onRunning: () => void, onEnd: (how: CallRecordingEnd) => void) => 'started' | 'busy';
  /** The professor stops it, or the call is over. The student can stop it too: `onEnd` is called either way. */
  stop: () => void;
}

let card: RecorderCard | null = null;
export const getRecorderCard = () => card;
export function setRecorderCard(next: RecorderCard): () => void {
  card = next;
  return () => { if (card === next) card = null; };
}
