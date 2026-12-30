import fixWebmDuration from 'fix-webm-duration';

/** Ids of the WebM parts at the start of a file. */
const EBML = 0x1a45dfa3, SEGMENT = 0x18538067, INFO = 0x1549a966, TIME_SCALE = 0x2ad7b1, DURATION = 0x4489;

/** One part of a WebM file: id, where its content starts and ends (Infinity: length left open). */
function partAt(b: Uint8Array, at: number) {
  const idLen = Math.clz32(b[at]) - 23, lenLen = Math.clz32(b[at + idLen]) - 23;
  let id = 0;
  for (let i = 0; i < idLen; i++) id = id * 256 + b[at + i];
  let size = b[at + idLen] & (0xff >> lenLen), open = size === 0xff >> lenLen;
  for (let i = 1; i < lenLen; i++) {
    size = size * 256 + b[at + idLen + i];
    open = open && b[at + idLen + i] === 0xff;
  }
  const body = at + idLen + lenLen;
  return { id, body, end: open ? Infinity : body + size };
}

/** Replaces only the first bytes of the file. Null: they are not as Chrome writes them. */
async function lengthInHead(blob: Blob, durationMs: number): Promise<Blob | null> {
  const head = new Uint8Array(await blob.slice(0, 4096).arrayBuffer());
  const ebml = partAt(head, 0), segment = partAt(head, ebml.end);
  if (ebml.id !== EBML || segment.id !== SEGMENT || segment.end !== Infinity) return null;
  const at = segment.body, info = partAt(head, at);
  if (info.id !== INFO || info.end > head.length) return null;
  const keep: Uint8Array[] = [];
  let unit = 1_000_000; // nanoseconds
  for (let p = info.body; p < info.end;) {
    const part = partAt(head, p);
    if (part.id === TIME_SCALE) unit = head.slice(part.body, part.end).reduce((n, x) => n * 256 + x, 0);
    if (part.id !== DURATION) keep.push(head.slice(p, part.end));
    p = part.end;
  }
  const length = new DataView(new ArrayBuffer(11));
  length.setUint16(0, DURATION);
  length.setUint8(2, 0x88); // 8 bytes follow
  length.setFloat64(3, (durationMs * 1_000_000) / unit);
  const start = new DataView(new ArrayBuffer(8));
  start.setUint32(0, INFO);
  start.setUint32(4, 0x10000000 + keep.reduce((n, x) => n + x.length, 0) + length.byteLength);
  return new Blob([head.slice(0, at), start.buffer, ...keep, length.buffer, blob.slice(info.end)], { type: blob.type });
}

/**
 * Writes the real length into a freshly recorded WebM blob (MediaRecorder leaves it
 * out), so every player shows a proper progress bar. Non-WebM blobs pass through.
 */
export async function withDuration(blob: Blob, durationMs: number): Promise<Blob> {
  if (!/webm/i.test(blob.type) || !(durationMs > 0)) return blob;
  try {
    // The package takes the whole file into memory, five times over: too much for a recorded lesson.
    return await lengthInHead(blob, durationMs) || await fixWebmDuration(blob, durationMs, { logger: false });
  } catch {
    return blob;
  }
}

/**
 * Browser-recorded WebM files (MediaRecorder: professor/monitor recordings, screen
 * captures) have no duration in their header, so <video>.duration is Infinity and
 * progress bars break. Seeking far past the end makes Chrome scan the file and
 * report the real duration; we then jump back to where we were.
 */
export function ensureFiniteDuration(el: HTMLMediaElement): Promise<number> {
  return new Promise((resolve) => {
    if (Number.isFinite(el.duration) && el.duration > 0) return resolve(el.duration);
    const restore = el.currentTime || 0;
    let done = false;
    const finish = () => {
      if (done) return;
      if (!Number.isFinite(el.duration)) return;
      done = true;
      el.removeEventListener('durationchange', finish);
      el.removeEventListener('timeupdate', finish);
      try { el.currentTime = restore; } catch { /* noop */ }
      resolve(el.duration);
    };
    el.addEventListener('durationchange', finish);
    el.addEventListener('timeupdate', finish);
    try { el.currentTime = 1e101; } catch { /* noop */ }
    // Give up quietly after a few seconds (very large file / slow network).
    window.setTimeout(() => {
      if (done) return;
      done = true;
      el.removeEventListener('durationchange', finish);
      el.removeEventListener('timeupdate', finish);
      try { el.currentTime = restore; } catch { /* noop */ }
      resolve(Number.isFinite(el.duration) ? el.duration : 0);
    }, 4000);
  });
}

/** A duration we can show and use for a progress bar (0 when unknown). */
export const safeDuration = (...candidates: Array<number | null | undefined>) =>
  candidates.find((d) => typeof d === 'number' && Number.isFinite(d) && d > 0) ?? 0;
