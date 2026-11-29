import fixWebmDuration from 'fix-webm-duration';

/**
 * Writes the real length into a freshly recorded WebM blob (MediaRecorder leaves it
 * out), so every player shows a proper progress bar. Non-WebM blobs pass through.
 */
export async function withDuration(blob: Blob, durationMs: number): Promise<Blob> {
  if (!/webm/i.test(blob.type) || !(durationMs > 0)) return blob;
  try {
    return await fixWebmDuration(blob, durationMs, { logger: false });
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
