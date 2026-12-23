// Which microphone this computer uses. A cabin PC often has two (headset +
// webcam) and Windows may pick the wrong one, so the choice is saved per PC and
// applied by getMicStream() everywhere: calls, monitoring, broadcast, recordings.

export interface MicChoice { id: string; label: string }

const KEY = 'arabic_lab_mic_v1';
const listeners = new Set<() => void>();

/** Saved microphone, or null = automatic (see autoMic). */
export function getMicChoice(): MicChoice | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    return v && typeof v.id === 'string' && v.id ? { id: v.id, label: String(v.label || '') } : null;
  } catch {
    return null;
  }
}

/** Save the microphone and switch anything that is using one right now. */
export function setMicChoice(choice: MicChoice | null): void {
  try {
    if (choice) localStorage.setItem(KEY, JSON.stringify(choice));
    else localStorage.removeItem(KEY);
  } catch { /* storage blocked */ }
  listeners.forEach((fn) => fn());
}

export function onMicChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** Real microphones only: Chrome also lists "default" / "communications" aliases. */
export async function listMics(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const all = await navigator.mediaDevices.enumerateDevices();
  return all.filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications');
}

const WEBCAM = /web\s?cam|camera/i;
const NOT_A_VOICE_MIC = /stereo mix|what u hear|loopback|virtual|line[ -]?in/i;
const HEADSET = /head\s?(set|phone)|ear\s?phone/i;

/** A webcam's microphone: it is part of the same device as a camera, or named so. */
export function isWebcamMic(mic: MediaDeviceInfo, all: MediaDeviceInfo[]): boolean {
  return WEBCAM.test(mic.label)
    || Boolean(mic.groupId && all.some((d) => d.kind === 'videoinput' && d.groupId === mic.groupId));
}

/** Automatic choice: a webcam microphone hears the speakers and the whole room, so
 *  the other person gets their own voice back (echo). If Windows defaults to one
 *  and another microphone is connected, use that. null = keep the Windows default. */
export function autoMic(all: MediaDeviceInfo[]): MediaDeviceInfo | null {
  const inputs = all.filter((d) => d.kind === 'audioinput');
  const def = inputs.find((d) => d.deviceId === 'default') || inputs[0];
  if (!def || !isWebcamMic(def, all)) return null;
  const others = inputs.filter((d) => d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications'
    && !isWebcamMic(d, all) && !NOT_A_VOICE_MIC.test(d.label));
  return others.find((d) => HEADSET.test(d.label)) || others[0] || null;
}

/** The saved microphone among those connected. Falls back to its name, because
 *  the id can change when a USB headset moves to another port. */
export function findMic(choice: MicChoice | null, mics: MediaDeviceInfo[]): MediaDeviceInfo | null {
  if (!choice) return null;
  return mics.find((d) => d.deviceId === choice.id)
    || mics.find((d) => Boolean(choice.label) && d.label === choice.label)
    || null;
}
