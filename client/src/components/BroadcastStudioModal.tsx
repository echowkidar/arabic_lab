import React, { useState, useEffect, useRef } from 'react';
import { Language, MediaItem, User } from '../types';
import { X, RadioTower, ScreenShare, ScreenShareOff, Video, VideoOff, Mic, MicOff, Users, Square, CircleDot, FileText, Headphones } from 'lucide-react';
import { t, tf } from '../i18n';
import { socket } from '../services/socket';
import { createPeer, closePeer, closePeersByPurpose, addMediaTrack, getSender, limitVideo, setOutgoingTrack, sendMeta, CAMERA_LIMIT, SCREEN_LIMIT, SMALL_CAMERA_LIMIT, VideoLimit } from '../services/rtcEngine';
import { getMicStream, getWebcamStream, getScreenStream, mixAudioTracks, stopStream, MixedAudio } from '../services/mediaCapture';
import { useMicSwitch } from '../services/useMicSwitch';
import { startCallRecording, saveCallRecording, CallRecording } from '../services/callRecorder';
import { formatDuration } from '../services/recorder';
import { holdRefresh } from '../services/autoRefresh';
import { closeTeacherDoc, openTeacherDoc, useTeacherDoc } from '../services/docSync';
import { MicSettings } from './common/MicSettings';
import { BroadcastFilePicker, Film } from './professor/BroadcastFilePicker';

interface BroadcastStudioModalProps {
  onClose: () => void;
  language: Language;
  /** Cabins 1..cabinLimit are active: only they can be chosen. */
  cabinLimit: number;
  currentUser?: User;
  /** A call or monitor is open: a student's voice is playing on our speakers. */
  studentAudioPlaying?: boolean;
  /** The lecture recording: being saved, saved, or kept on this computer. */
  onRecording?: (state: 'saving' | 'saved' | 'failed') => void;
}

export const BroadcastStudioModal: React.FC<BroadcastStudioModalProps> = ({ onClose, language, cabinLimit, currentUser, studentAudioPlaying = false, onRecording }) => {
  const professorName = currentUser?.name || t(language, 'psProfessor');

  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [shareWebcam, setShareWebcam] = useState(true);
  const [shareMic, setShareMic] = useState(true);
  const [target, setTarget] = useState<'ALL' | 'SELECTED'>('ALL');
  const [selectedCabins, setSelectedCabins] = useState<number[]>([]);
  const [viewerCount, setViewerCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [hasCamera, setHasCamera] = useState(false);
  const [picking, setPicking] = useState(false);
  // A film or sound shown in place of the screen.
  const [film, setFilm] = useState<Film | null>(null);
  const filmRef = useRef<Film | null>(null);
  const filmElRef = useRef<HTMLVideoElement | null>(null);
  const filmSoundRef = useRef<MediaStreamTrack | null>(null); // of the file, as it goes into the mix
  const filmStreamRef = useRef<MediaStream | null>(null);
  // A document opened from here goes when the broadcast goes.
  const openDoc = useTeacherDoc();
  const openDocRef = useRef(openDoc);
  openDocRef.current = openDoc;
  const ownDocRef = useRef<string | null>(null);
  const closeOwnDoc = () => {
    if (ownDocRef.current && openDocRef.current?.media.id === ownDocRef.current) closeTeacherDoc();
    ownDocRef.current = null;
  };

  const micStreamRef = useRef<MediaStream | null>(null);
  const webcamStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const mixedRef = useRef<MixedAudio | null>(null);
  // Desktop audio records whatever our speakers play. While a student's voice plays
  // there, it is silenced, or the student hears their own voice in the broadcast.
  const sysIndexRef = useRef(-1);
  const muteSysAudioRef = useRef(studentAudioPlaying);
  useEffect(() => {
    muteSysAudioRef.current = studentAudioPlaying;
    if (sysIndexRef.current >= 0) mixedRef.current?.setGain(sysIndexRef.current, studentAudioPlaying ? 0 : 1);
  }, [studentAudioPlaying]);
  const outRef = useRef<MediaStream>(new MediaStream());         // main outgoing (screen video + voice/desktop audio)
  const camOutRef = useRef<MediaStream>(new MediaStream());      // webcam PiP (separate stream)
  // cabinNumber -> peer + its senders, so screen/audio swaps never touch the webcam sender
  const peersRef = useRef<Map<number, { sessionId: string; audio: RTCRtpSender | null; video: RTCRtpSender | null; cam: RTCRtpSender | null }>>(new Map());
  const isBroadcastingRef = useRef(false);
  const lastStartRef = useRef<any>(null);
  const isScreenSharingRef = useRef(false);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const webcamVideoRef = useRef<HTMLVideoElement | null>(null);

  const mySocketId = () => socket.id || '';

  const currentAudio = () => outRef.current.getAudioTracks()[0] || null;
  const currentScreen = () => outRef.current.getVideoTracks()[0] || null;
  const setOutTrack = (kind: 'audio' | 'video', track: MediaStreamTrack | null) => {
    const out = outRef.current;
    (kind === 'audio' ? out.getAudioTracks() : out.getVideoTracks()).forEach((t) => out.removeTrack(t));
    if (track) out.addTrack(track);
  };
  const camOnRef = useRef(true);
  const micOnRef = useRef(true);
  const metaFor = () => ({
    main: outRef.current.id,
    cam: camOutRef.current.id,
    screen: currentScreen() ? 'on' : 'off',
    camOn: camOnRef.current ? 'on' : 'off',
    file: filmRef.current?.title || '',
  });
  /** The more students watch, the less each picture may take: this computer makes one for every student. */
  const applyLimits = () => {
    const n = peersRef.current.size;
    const share = n > 12 ? 0.5 : n > 6 ? 0.7 : 1;
    const limit = (l: VideoLimit): VideoLimit => ({ ...l, bitrate: l.bitrate * share, fps: Math.round(l.fps * share) });
    const main = limit(filmRef.current ? { ...SCREEN_LIMIT, fps: 24, width: n > 12 ? 640 : n > 6 ? 854 : 1280 } : SCREEN_LIMIT);
    const cam = limit(currentScreen() ? SMALL_CAMERA_LIMIT : CAMERA_LIMIT);
    peersRef.current.forEach((p) => { limitVideo(p.video, main); limitVideo(p.cam, cam); });
  };

  // Lecture recording: what the class sees and hears, saved under Recordings (staff only).
  const lectureRef = useRef<{ rec: CallRecording; name: string; part: number } | null>(null);
  const [recStartedAt, setRecStartedAt] = useState<number | null>(null);
  const [recSeconds, setRecSeconds] = useState(0);
  const onRecordingRef = useRef(onRecording);
  onRecordingRef.current = onRecording;
  useEffect(() => {
    if (recStartedAt === null) return;
    const tick = () => setRecSeconds(Math.floor((performance.now() - recStartedAt) / 1000));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [recStartedAt]);

  const beginPart = (name: string, part: number) => {
    const rec = startCallRecording(() => ({
      audio: [currentAudio()],
      screen: screenStreamRef.current || (filmStreamRef.current?.getVideoTracks().length ? filmStreamRef.current : null),
      cams: camOnRef.current && webcamStreamRef.current ? [webcamStreamRef.current] : [],
      label: professorName,
    }), () => nextPart());
    lectureRef.current = { rec, name, part };
  };
  const savePart = ({ rec, name, part }: { rec: CallRecording; name: string; part: number }, split: boolean) => {
    const hold = `lecture:${name}:${part}`;
    holdRefresh(hold, true); // no automatic app refresh until the file is safe
    onRecordingRef.current?.('saving');
    void rec.stop()
      .then((file) => saveCallRecording(file, split ? `${name} - Part ${part}` : name))
      .then((ok) => onRecordingRef.current?.(ok ? 'saved' : 'failed'))
      .finally(() => holdRefresh(hold, false));
  };
  // A long lecture goes on in a new file when one is full. The new one starts first, so no word is lost.
  const nextPart = () => {
    const full = lectureRef.current;
    if (!full) return;
    try {
      beginPart(full.name, full.part + 1);
    } catch (e) {
      console.error('Lecture recording could not go on:', e);
      lectureRef.current = null;
      setRecStartedAt(null);
      setError(t(language, 'staff.bsRecFailed'));
    }
    savePart(full, true);
  };
  const startLecture = () => {
    if (lectureRef.current) return;
    setError(null);
    try {
      const when = new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      beginPart(`Lecture - ${when}`, 1);
      setRecSeconds(0);
      setRecStartedAt(performance.now());
    } catch (e) {
      console.error('Lecture recording failed:', e);
      setError(t(language, 'staff.bsRecFailed'));
    }
  };
  const stopLecture = () => {
    const last = lectureRef.current;
    if (!last) return;
    lectureRef.current = null;
    setRecStartedAt(null);
    savePart(last, last.part > 1);
  };

  // Acquire mic + webcam on mount. A slow camera can open after "Start broadcast" was pressed: what
  // opens late still goes to the students who are already watching, on or off as the buttons say.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const mic = await getMicStream().catch(() => null);
        if (cancelled) { stopStream(mic); return; }
        if (mic) {
          micStreamRef.current = mic;
          const at = mic.getAudioTracks()[0];
          if (at) {
            at.enabled = micOnRef.current;
            if (mixedRef.current) mixedRef.current.replaceInput(null, at);
            else { setOutTrack('audio', at); applyToPeers(); }
          }
        }
        const cam = await getWebcamStream().catch(() => null);
        if (cancelled) { stopStream(cam); return; }
        if (cam) {
          webcamStreamRef.current = cam;
          const vt = cam.getVideoTracks()[0];
          if (vt) {
            vt.enabled = camOnRef.current;
            camOutRef.current.addTrack(vt);
            peersRef.current.forEach((p) => { p.cam = addMediaTrack(p.sessionId, vt, camOutRef.current); });
            applyLimits();
          }
          setHasCamera(true);
        }
      } catch (e: any) { setError(e?.message || t(language, 'staff.bsErrDevice')); }
    })();
    return () => {
      cancelled = true;
      // Closing the studio while on air must also end the students' viewers.
      if (isBroadcastingRef.current) socket.emit('broadcast:stop');
      stopLecture(); // before the voice and pictures are gone
      closeOwnDoc();
      closePeersByPurpose('broadcast');
      if (filmRef.current?.own) URL.revokeObjectURL(filmRef.current.url);
      stopStream(filmStreamRef.current);
      stopStream(micStreamRef.current); stopStream(webcamStreamRef.current); stopStream(screenStreamRef.current);
      mixedRef.current?.stop();
    };
  }, []);

  // Preview <video> elements mount conditionally - attach streams once they exist.
  useEffect(() => {
    if (isScreenSharing && screenVideoRef.current && screenStreamRef.current) {
      screenVideoRef.current.srcObject = screenStreamRef.current;
      screenVideoRef.current.play().catch(() => {});
    }
  }, [isScreenSharing]);
  useEffect(() => {
    if (shareWebcam && webcamVideoRef.current && webcamStreamRef.current) {
      webcamVideoRef.current.srcObject = webcamStreamRef.current;
    }
  }, [shareWebcam, hasCamera]);

  const applyToPeers = () => {
    const audio = currentAudio();
    const screen = currentScreen();
    peersRef.current.forEach((p) => {
      p.audio = setOutgoingTrack(p.sessionId, p.audio, audio, outRef.current);
      p.video = setOutgoingTrack(p.sessionId, p.video, screen, outRef.current);
      sendMeta(p.sessionId, metaFor());
    });
    applyLimits();
  };

  // Another microphone was picked: students keep listening without a break.
  useMicSwitch((mic) => {
    const old = micStreamRef.current;
    const track = mic.getAudioTracks()[0];
    track.enabled = shareMic;
    micStreamRef.current = mic;
    if (mixedRef.current) mixedRef.current.replaceInput(old?.getAudioTracks()[0] || null, track);
    else { setOutTrack('audio', track); applyToPeers(); }
    stopStream(old);
  });

  const startScreen = async () => {
    setError(null);
    setPicking(false);
    try {
      const scr = await getScreenStream(true);
      stopFilm();
      screenStreamRef.current = scr;
      const v = scr.getVideoTracks()[0];
      const sys = scr.getAudioTracks()[0];
      setOutTrack('video', v);
      if (screenVideoRef.current) { screenVideoRef.current.srcObject = scr; screenVideoRef.current.play().catch(() => {}); }
      // mix mic + system audio so students hear the voice AND the file/video
      const mic = micStreamRef.current?.getAudioTracks()[0];
      if (sys) {
        mixedRef.current?.stop();
        const toMix = [mic, sys].filter(Boolean) as MediaStreamTrack[];
        mixedRef.current = mixAudioTracks(toMix);
        sysIndexRef.current = toMix.indexOf(sys);
        if (muteSysAudioRef.current) mixedRef.current?.setGain(sysIndexRef.current, 0);
        setOutTrack('audio', mixedRef.current?.track || mic || null);
      }
      isScreenSharingRef.current = true;
      applyToPeers();
      v.onended = () => stopScreen();
      setIsScreenSharing(true);
    } catch (e: any) {
      setError(e?.message === 'SCREEN_CAPTURE_UNSUPPORTED' ? t(language, 'staff.bsErrScreenUnsupported') : (e?.message || t(language, 'staff.bsErrScreenFail')));
    }
  };
  const stopScreen = () => {
    if (!isScreenSharingRef.current) return;
    isScreenSharingRef.current = false;
    stopStream(screenStreamRef.current); screenStreamRef.current = null;
    setOutTrack('video', null);
    mixedRef.current?.stop(); mixedRef.current = null;
    setOutTrack('audio', micStreamRef.current?.getAudioTracks()[0] || null);
    applyToPeers();
    setIsScreenSharing(false);
  };

  // A film or sound goes out the way the screen does: its picture as the big one, its sound mixed with the voice.
  const startFilm = (next: Film) => {
    setError(null);
    setPicking(false);
    stopScreen();
    stopFilm();
    filmRef.current = next;
    setFilm(next);
  };
  /** Sends what the player plays. At the end of a film its tracks are over; when it plays again the browser puts
   *  new ones into the same stream, and they have to take the place of the old ones. */
  const sendFilm = () => {
    const el = filmElRef.current as (HTMLVideoElement & { captureStream?: () => MediaStream }) | null;
    if (!filmRef.current || !el?.captureStream) return;
    if (!filmStreamRef.current) {
      const stream = el.captureStream();
      filmStreamRef.current = stream;
      stream.addEventListener('addtrack', () => { if (filmStreamRef.current === stream) sendFilm(); });
    }
    const live = filmStreamRef.current.getTracks().filter((x) => x.readyState === 'live');
    const sound = live.find((x) => x.kind === 'audio') || null;
    const picture = live.find((x) => x.kind === 'video') || null;
    if ((!sound || sound === filmSoundRef.current) && (!picture || picture === currentScreen())) return;
    if (sound && sound !== filmSoundRef.current) {
      filmSoundRef.current = sound;
      mixedRef.current?.stop();
      const mic = micStreamRef.current?.getAudioTracks()[0];
      mixedRef.current = mixAudioTracks([mic, sound].filter(Boolean) as MediaStreamTrack[]);
      sysIndexRef.current = -1; // this is the file alone, never a student's voice
      setOutTrack('audio', mixedRef.current?.track || mic || null);
    }
    if (picture) setOutTrack('video', picture);
    applyToPeers();
  };
  const stopFilm = () => {
    const was = filmRef.current;
    if (!was) return;
    filmRef.current = null;
    setFilm(null);
    if (was.own) URL.revokeObjectURL(was.url);
    stopStream(filmStreamRef.current); filmStreamRef.current = null; filmSoundRef.current = null;
    setOutTrack('video', null);
    mixedRef.current?.stop(); mixedRef.current = null;
    setOutTrack('audio', micStreamRef.current?.getAudioTracks()[0] || null);
    applyToPeers();
  };
  const filmFailed = () => {
    if (!filmRef.current) return; // closed on purpose
    stopFilm();
    setError(t(language, 'staff.bfCannot'));
  };

  // A document opens on the students' screens, in front of the broadcast; voice and camera go on.
  const showDocument = (media: MediaItem) => {
    setPicking(false);
    stopScreen();
    stopFilm();
    if (!isBroadcastingRef.current) startBroadcast();
    ownDocRef.current = media.id;
    openTeacherDoc(media, lastStartRef.current.type === 'ALL' ? 'ALL' : lastStartRef.current.selectedCabins);
  };

  // Handle students announcing readiness -> create sendonly peer + offer
  useEffect(() => {
    const onReady = (data: { cabinNumber: number; studentSocketId: string; join?: string }) => {
      if (!isBroadcastingRef.current) return;
      const before = peersRef.current.get(data.cabinNumber);
      if (before) closePeer(before.sessionId);
      const sessionId = `bcast:${mySocketId()}:${data.cabinNumber}${data.join ? `:${data.join}` : ''}`; // none: a page of an older version
      const out = outRef.current;
      createPeer({
        sessionId, remoteSocketId: data.studentSocketId, purpose: 'broadcast',
        polite: false, localStream: out,
      });
      const audio = currentAudio();
      const screen = currentScreen();
      const camTrack = camOutRef.current.getVideoTracks()[0];
      const cam = camTrack ? addMediaTrack(sessionId, camTrack, camOutRef.current) : null;
      sendMeta(sessionId, metaFor());
      peersRef.current.set(data.cabinNumber, {
        sessionId,
        audio: audio ? getSender(sessionId, audio) : null,
        video: screen ? getSender(sessionId, screen) : null,
        cam,
      });
      applyLimits();
      setViewerCount(peersRef.current.size);
    };
    const onViewerLeft = (data: { cabinNumber: number }) => {
      const n = Number(data?.cabinNumber);
      const p = peersRef.current.get(n);
      if (!p) return;
      closePeer(p.sessionId);
      peersRef.current.delete(n);
      applyLimits();
      setViewerCount(peersRef.current.size);
    };
    // Socket reconnected while on air: the server forgot the broadcast, so announce it again.
    const onReconnect = () => {
      if (!isBroadcastingRef.current || !lastStartRef.current) return;
      closePeersByPurpose('broadcast');
      peersRef.current.clear();
      setViewerCount(0);
      socket.emit('broadcast:start', lastStartRef.current);
    };
    socket.on('broadcast:viewer-ready', onReady);
    socket.on('broadcast:viewer-left', onViewerLeft);
    socket.on('connect', onReconnect);
    return () => {
      socket.off('broadcast:viewer-ready', onReady);
      socket.off('broadcast:viewer-left', onViewerLeft);
      socket.off('connect', onReconnect);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startBroadcast = () => {
    isBroadcastingRef.current = true;
    setIsBroadcasting(true);
    const payload = {
      type: target,
      selectedCabins,
      options: { hasScreen: isScreenSharing, hasWebcam: shareWebcam, hasAudio: shareMic },
      title: `${professorName} — Arabic Lab Live`,
    };
    lastStartRef.current = payload;
    socket.emit('broadcast:start', payload);
  };
  const stopBroadcast = () => {
    stopLecture();
    closeOwnDoc();
    isBroadcastingRef.current = false;
    setIsBroadcasting(false);
    socket.emit('broadcast:stop');
    closePeersByPurpose('broadcast');
    peersRef.current.clear();
    setViewerCount(0);
  };

  const nobodyChosen = !isBroadcasting && target === 'SELECTED' && selectedCabins.length === 0;
  const toggleCabin = (n: number) => setSelectedCabins((p) => (p.includes(n) ? p.filter((x) => x !== n) : [...p, n]));

  const toggleMic = () => {
    const next = !shareMic; setShareMic(next);
    micOnRef.current = next;
    micStreamRef.current?.getAudioTracks().forEach((t) => (t.enabled = next));
  };
  const toggleWebcam = () => {
    const next = !shareWebcam; setShareWebcam(next);
    camOnRef.current = next;
    webcamStreamRef.current?.getVideoTracks().forEach((t) => (t.enabled = next));
    peersRef.current.forEach((p) => sendMeta(p.sessionId, metaFor()));
  };

  // What the students see big. Their camera picture of the professor is small only beside something else.
  const showsFilm = Boolean(film?.video);
  const bigCamera = shareWebcam && hasCamera && !isScreenSharing && !showsFilm;

  return (
    <div className="modal-backdrop">
      <div className="glass-panel-elevated w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden relative">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white font-arabic">{t(language, 'staff.bsTitle')}</h2>
            <p className="text-sm text-slate-400">{t(language, 'staff.bsSub')}</p>
          </div>
          <div className="flex items-center gap-3">
            {isBroadcasting && <span className="status-badge status-disabled"><span className="pulse-dot" /><span>{t(language, 'staff.bsOnAir')} • {tf(language, viewerCount === 1 ? 'staff.bsViewersOne' : 'staff.bsViewersMany', { n: viewerCount })}</span></span>}
            <button onClick={onClose} className="btn-icon" title={t(language, 'close')} aria-label={t(language, 'close')}><X className="w-4 h-4" aria-hidden="true" /></button>
          </div>
        </div>

        <div className="px-5 py-3 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => (isScreenSharing ? stopScreen() : startScreen())}
              className="btn-outline btn-sm" aria-pressed={isScreenSharing}>
              {isScreenSharing ? <ScreenShareOff className="w-3.5 h-3.5" aria-hidden="true" /> : <ScreenShare className="w-3.5 h-3.5" aria-hidden="true" />}<span>{isScreenSharing ? t(language, 'staff.bsStopShare') : t(language, 'staff.bsShareScreen')}</span>
            </button>
            <button onClick={() => (film ? stopFilm() : setPicking((v) => !v))} className="btn-outline btn-sm" aria-pressed={Boolean(film) || picking}>
              <FileText className="w-3.5 h-3.5" aria-hidden="true" /><span>{t(language, film ? 'staff.bsStopFile' : 'staff.bsShowFile')}</span>
            </button>
            <button onClick={toggleWebcam} className="btn-outline btn-sm" aria-pressed={shareWebcam}>
              {shareWebcam ? <Video className="w-3.5 h-3.5" aria-hidden="true" /> : <VideoOff className="w-3.5 h-3.5" aria-hidden="true" />}<span>{shareWebcam ? t(language, 'staff.bsCamOn') : t(language, 'staff.bsCamOff')}</span>
            </button>
            <button onClick={toggleMic} className="btn-outline btn-sm" aria-pressed={shareMic}>
              {shareMic ? <Mic className="w-3.5 h-3.5" aria-hidden="true" /> : <MicOff className="w-3.5 h-3.5" aria-hidden="true" />}<span>{shareMic ? t(language, 'staff.bsMicOn') : t(language, 'staff.bsMicOff')}</span>
            </button>
            <MicSettings language={language} className="btn-outline btn-sm" panelClassName="start-0 top-full mt-2" />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="segmented">
              <button onClick={() => setTarget('ALL')} aria-pressed={target === 'ALL'}>{t(language, 'staff.bsAll')}</button>
              <button onClick={() => setTarget('SELECTED')} aria-pressed={target === 'SELECTED'}>{t(language, 'staff.bsChoose')}</button>
            </div>
            <button onClick={recStartedAt === null ? startLecture : stopLecture} title={t(language, 'staff.bsRecordTip')} aria-pressed={recStartedAt !== null}
              className={recStartedAt === null ? 'btn-outline' : 'btn-danger'}>
              {recStartedAt === null ? <CircleDot className="w-4 h-4 text-red-400" aria-hidden="true" /> : <Square className="w-4 h-4" aria-hidden="true" />}
              <span className="tabular-nums">{recStartedAt === null ? t(language, 'staff.bsRecord') : tf(language, 'staff.bsRecordStop', { time: formatDuration(recSeconds) })}</span>
            </button>
            {!isBroadcasting ? (
              <button onClick={startBroadcast} disabled={nobodyChosen} className="btn-gold"><RadioTower className="w-4 h-4" aria-hidden="true" /><span>{t(language, 'staff.bsStart')}</span></button>
            ) : (
              <button onClick={stopBroadcast} className="btn-danger"><Square className="w-4 h-4" aria-hidden="true" /><span>{t(language, 'staff.bsStop')}</span></button>
            )}
          </div>
        </div>

        {error && <div className="px-5 py-2.5 bg-amber-500/10 border-b border-amber-500/20 text-sm text-amber-200">{error}</div>}

        {target === 'SELECTED' && (
          <div className="px-5 py-3 border-b border-white/10 flex items-center gap-3 overflow-x-auto">
            <span className="text-sm text-slate-400 flex items-center gap-1.5 whitespace-nowrap"><Users className="w-4 h-4" aria-hidden="true" />{t(language, 'staff.bsChooseLabel')}</span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {Array.from({ length: cabinLimit }).map((_, i) => { const n = i + 1; const sel = selectedCabins.includes(n); return (
                <button key={n} onClick={() => toggleCabin(n)} aria-pressed={sel} className={`text-xs font-medium px-2 py-1 rounded-lg border ${sel ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-200' : 'border-white/10 text-slate-400 hover:text-white hover:border-white/20'}`}>{String(n).padStart(2, '0')}</button>
              ); })}
            </div>
            {nobodyChosen && <span className="text-xs text-amber-200">{t(language, 'staff.bsPickOne')}</span>}
          </div>
        )}

        <div className={`relative flex-1 overflow-hidden flex items-center justify-center min-h-[440px] ${isScreenSharing || showsFilm || bigCamera ? 'media-stage' : 'media-empty'}`}>
          {picking && (
            <BroadcastFilePicker language={language} onAir={isBroadcasting} nobody={nobodyChosen} onDocument={showDocument} onFilm={startFilm} onClose={() => setPicking(false)} />
          )}
          {film && (
            <div key={film.url} className={showsFilm ? 'w-full h-full flex items-center justify-center' : 'absolute top-4 inset-x-4 z-10 glass-panel-elevated p-3'}>
              {!showsFilm && <p className="text-sm text-slate-100 mb-2 flex items-center gap-2"><Headphones className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" /><span className="truncate" dir="auto">{film.title}</span></p>}
              <video ref={filmElRef} src={film.url} autoPlay controls playsInline onPlaying={sendFilm} onError={filmFailed}
                className={showsFilm ? 'w-full h-full max-h-[62vh] object-contain' : 'w-full h-12'} />
            </div>
          )}
          {isScreenSharing ? (
            <video ref={screenVideoRef} autoPlay playsInline muted className="w-full h-full max-h-[62vh] object-contain" />
          ) : showsFilm ? null : bigCamera ? (
            <p className="absolute bottom-0 inset-x-0 z-10 px-5 py-2.5 bg-black/70 text-sm text-slate-100 text-center">{t(language, 'staff.bsHint')}</p>
          ) : (
            <div className="text-center p-10 max-w-md">
              <span className="media-empty-icon mb-4"><ScreenShare className="w-6 h-6" aria-hidden="true" /></span>
              <h3 className="media-empty-title text-base">{t(language, isBroadcasting ? 'staff.bsLiveTitle' : 'staff.bsReadyTitle')}</h3>
              <p className="media-empty-sub text-sm mt-1.5">{t(language, 'staff.bsHint')}</p>
              <div className="flex flex-wrap items-center justify-center gap-2 mt-5">
                {[
                  { on: isScreenSharing, label: t(language, 'staff.bsSrcScreen') },
                  { on: shareWebcam, label: t(language, 'staff.bsSrcCamera') },
                  { on: shareMic, label: t(language, 'staff.bsSrcMic') },
                ].map((src) => (
                  <span key={src.label} className={`status-badge ${src.on ? 'status-online' : 'status-offline'}`}>
                    <span className="pulse-dot" />{src.label}
                  </span>
                ))}
              </div>
            </div>
          )}
          {shareWebcam && (
            <div className={bigCamera ? 'absolute inset-0' : 'absolute bottom-4 end-4 w-36 h-36 rounded-full overflow-hidden ring-2 ring-white/20 shadow-lg z-10 media-empty pointer-events-none'}>
              {/* shown until the camera picture arrives */}
              <div className={`absolute inset-0 flex-col items-center justify-center gap-1 text-center ${hasCamera ? 'hidden' : 'flex'}`}>
                <span className="media-empty-icon is-sm is-muted"><Video className="w-4 h-4" aria-hidden="true" /></span>
                <span className="media-empty-sub text-[11px]">{t(language, 'staff.bsCamPreview')}</span>
              </div>
              <video ref={webcamVideoRef} autoPlay playsInline muted className={`relative w-full h-full ${bigCamera ? 'object-contain' : 'object-cover'}`} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
