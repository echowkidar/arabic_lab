import React, { useState, useEffect, useRef } from 'react';
import { User, Language, StudentRecording } from '../types';
import { Hand, Phone, Video, BookOpen, Users, Bell, RadioTower, ScreenShare, MonitorCheck } from 'lucide-react';
import { socket } from '../services/socket';
import { AudioAnalyzer } from '../services/audioAnalyzer';
import { BroadcastViewerModal } from './BroadcastViewerModal';
import { VoiceRecorder } from './student/VoiceRecorder';
import { MyRecordings } from './student/MyRecordings';
import { PracticeStudio } from './student/PracticeStudio';
import { MaterialsPlayer } from './student/MaterialsPlayer';
import { ProfessorDocViewer } from './student/ProfessorDocViewer';
import { ConnectionBadge } from './common/ConnectionBadge';
import { lockLearner, getLearnerSession } from '../services/learnerSession';
import { t, tf } from '../i18n';
import { labLine } from '../services/labLine';
import { getMicStream, getWebcamStream, getScreenStream, getAutoScreenStream, isLiveStream, mixAudioTracks, stopStream, isElectron, MixedAudio } from '../services/mediaCapture';
import { holdRefresh } from '../services/autoRefresh';
import { useMicSwitch } from '../services/useMicSwitch';
import { createPeer, closePeer, addMediaTrack, getSender, limitVideo, sendMeta, CAMERA_LIMIT, SCREEN_LIMIT, SMALL_CAMERA_LIMIT } from '../services/rtcEngine';

/** On its own: the level changes several times a second, and the rest of the page does not. */
const MicMeter: React.FC<{ language: Language; show: React.MutableRefObject<((level: number) => void) | null> }> = ({ language, show }) => {
  const [level, setLevel] = useState(0);
  useEffect(() => { show.current = setLevel; return () => { show.current = null; }; }, [show]);
  return (
    <span className="flex items-end gap-[3px] h-3.5" title={t(language, 'student.micLevel')} aria-label={`${t(language, 'student.micLevel')} ${level}%`}>
      {Array.from({ length: 8 }).map((_, idx) => (
        <span key={idx} style={{ height: `${30 + idx * 10}%` }}
          className={`w-1 rounded-sm ${level >= (idx + 1) * 12 ? (idx > 5 ? 'bg-amber-400' : 'bg-emerald-400') : 'bg-white/10'}`} />
      ))}
    </span>
  );
};

interface StudentCabinViewProps {
  user: User;
  onStartCall: (targetCabin: number | 'PROFESSOR', type: 'VIDEO' | 'AUDIO') => void;
  onBroadcastWatching?: (watching: boolean) => void;
  /** A call is active: its voices play on our speakers. */
  inCall?: boolean;
  /** That call is with the professor. */
  professorInCall?: boolean;
  language: Language;
}

export const StudentCabinView: React.FC<StudentCabinViewProps> = ({ user, onStartCall, onBroadcastWatching, inCall = false, professorInCall = false, language }) => {
  const cabinNumber = user.cabinNumber || 1;
  const cabinPad = String(cabinNumber).padStart(2, '0');

  const [handRaised, setHandRaised] = useState(false);
  const showLevelRef = useRef<((level: number) => void) | null>(null);
  const [selectedPeerCabin, setSelectedPeerCabin] = useState<number>(cabinNumber === 1 ? 2 : 1);
  // Classmates who can be called: the other active cabins.
  const peers = Array.from({ length: user.lab?.cabinLimit ?? 0 }, (_, i) => i + 1).filter((n) => n !== cabinNumber);
  const peerCabin = peers.includes(selectedPeerCabin) ? selectedPeerCabin : peers[0];
  const [activeExerciseTab, setActiveExerciseTab] = useState<'quran' | 'dialogue' | 'grammar'>('quran');
  const [hardwareOk, setHardwareOk] = useState(false);
  const [hardwareError, setHardwareError] = useState<string | null>(null);

  const [broadcast, setBroadcast] = useState<{ professorSocketId: string; title: string } | null>(null);
  const [recordingsVersion, setRecordingsVersion] = useState(0);
  const [wideRecorder, setWideRecorder] = useState(false); // tracks are open in the recorder
  const [browserScreenOn, setBrowserScreenOn] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  const micStreamRef = useRef<MediaStream | null>(null);
  const webcamStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const mixedRef = useRef<MixedAudio | null>(null);
  const sysIndexRef = useRef(-1); // desktop-audio input of the monitor mix
  // Desktop audio records whatever our speakers play. During a call or the
  // professor's broadcast that is the professor's own voice: sending it back in
  // the monitor feed makes them hear themselves, so it is silenced then.
  const muteSysAudioRef = useRef(false);
  const analyzerRef = useRef<AudioAnalyzer | null>(null);
  const webcamVideoRef = useRef<HTMLVideoElement | null>(null);
  const watchersRef = useRef<Set<string>>(new Set()); // active monitor sessionIds
  // Resolves once the initial mic/webcam attempt finished, so a monitor request
  // that arrives right after login still publishes mic + webcam.
  const devicesReadyRef = useRef<{ promise: Promise<void>; resolve: () => void } | null>(null);
  if (!devicesReadyRef.current) {
    let resolve = () => {};
    const promise = new Promise<void>((r) => { resolve = r; });
    devicesReadyRef.current = { promise, resolve };
  }

  // Mic level: shown ~8/s, emit to the server at most 4/s and only on a real change.
  // Level and screen preview are sent only while connected: the socket keeps what is sent
  // offline and would hand over hours of them, from all cabins at once, when it is back.
  const levelRef = useRef({ uiAt: 0, emitAt: 0, emitted: -100 });
  const handleLevel = (vol: number) => {
    const now = performance.now();
    const st = levelRef.current;
    if (now - st.uiAt >= 125) { st.uiAt = now; showLevelRef.current?.(vol); }
    if (socket.connected && now - st.emitAt >= 250 && Math.abs(vol - st.emitted) >= 3) {
      st.emitAt = now; st.emitted = vol;
      socket.emit('audio-level-update', { level: vol });
    }
  };
  const handRaisedRef = useRef(false);
  handRaisedRef.current = handRaised;

  // After a socket reconnect the server forgot our hand / webcam state: re-send it
  // once socket.ts has re-registered the session.
  useEffect(() => {
    const onConnect = () => {
      window.setTimeout(() => {
        if (handRaisedRef.current) socket.emit('raise-hand', { studentName: user.name });
        socket.emit('webcam-active', { active: Boolean(webcamStreamRef.current) });
      }, 400);
    };
    socket.on('connect', onConnect);
    return () => { socket.off('connect', onConnect); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The professor would lose the raised hand if the app refreshed itself.
  useEffect(() => {
    holdRefresh('hand', handRaised);
    return () => holdRefresh('hand', false);
  }, [handRaised]);

  // 1) Auto-acquire mic + webcam on mount (no manual click needed)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const mic = await getMicStream().catch(() => null);
        if (cancelled) { stopStream(mic); return; }
        if (mic && micStreamRef.current) stopStream(mic); // another mic was picked meanwhile
        else if (mic) {
          micStreamRef.current = mic;
          const analyzer = new AudioAnalyzer();
          analyzer.start(mic, handleLevel);
          analyzerRef.current = analyzer;
        }
        const cam = await getWebcamStream().catch(() => null);
        if (cancelled) { stopStream(cam); return; }
        if (cam) {
          webcamStreamRef.current = cam;
          if (webcamVideoRef.current) webcamVideoRef.current.srcObject = cam;
          socket.emit('webcam-active', { active: true });
        }
        if (!cancelled && (mic || cam)) { setHardwareOk(true); setHardwareError(null); }
        if (!mic && !cam && !cancelled) setHardwareError(t(language, 'student.hwNotAccessible'));
      } catch (e: any) {
        if (!cancelled) setHardwareError(e?.message || t(language, 'student.hwFailed'));
      }
      devicesReadyRef.current?.resolve();
    })();
    return () => {
      cancelled = true;
      analyzerRef.current?.stop();
      stopStream(micStreamRef.current);
      stopStream(webcamStreamRef.current);
      stopStream(screenStreamRef.current);
      mixedRef.current?.stop();
    };
  }, []);

  // Another microphone was picked: switch the level bars and any running monitor.
  useMicSwitch((mic) => {
    const old = micStreamRef.current;
    const oldTrack = old?.getAudioTracks()[0] || null;
    const track = mic.getAudioTracks()[0];
    micStreamRef.current = mic;
    analyzerRef.current?.stop();
    const analyzer = new AudioAnalyzer();
    analyzer.start(mic, handleLevel);
    analyzerRef.current = analyzer;
    if (mixedRef.current) mixedRef.current.replaceInput(oldTrack, track);
    else if (oldTrack) watchersRef.current.forEach((id) => { getSender(id, oldTrack)?.replaceTrack(track).catch(() => {}); });
    stopStream(old);
    setHardwareOk(true);
    setHardwareError(null);
  });

  // 2) Lightweight grid thumbnail via Electron desktopCapturer. Taking a picture of the screen is work for a
  // weak PC: less often while a call or a lecture needs it, and the same picture is not sent twice.
  const onAirRef = useRef(false);
  onAirRef.current = inCall || Boolean(broadcast);
  useEffect(() => {
    const api = (window as any).electronAPI;
    if (!api?.getDesktopSources) return;
    let stop = false;
    let busy = false;
    let last = '', sentAt = 0, takenAt = 0;
    const tick = async () => {
      const now = performance.now();
      if (stop || busy || !socket.connected || (onAirRef.current && now - takenAt < 9000)) return;
      busy = true;
      takenAt = now;
      try {
        const sources = await api.getDesktopSources({ types: ['screen'], thumbnailSize: { width: 480, height: 270 } });
        const picture = sources?.[0]?.thumbnail;
        // Again after a while all the same: a server that was restarted has none.
        if (picture && (picture !== last || now - sentAt > 30000)) {
          last = picture; sentAt = now;
          socket.emit('cabin-screen-frame', { screenData: picture });
        }
      } catch { /* noop */ } finally { busy = false; }
    };
    tick();
    const timer = setInterval(tick, 3000);
    const onReturn = () => { last = ''; }; // the server forgot the picture when it lost this cabin
    socket.on('connect', onReturn);
    return () => { stop = true; clearInterval(timer); socket.off('connect', onReturn); };
  }, []);

  // 3) Live A/V publish to a professor when monitoring starts
  useEffect(() => {
    const ensureScreen = async (): Promise<MediaStream | null> => {
      if (isLiveStream(screenStreamRef.current)) return screenStreamRef.current;
      // Browser/kiosk: the browser requires the student to pick the screen
      // (see the "Share screen with professor" button) - no silent capture.
      if (!isElectron()) return null;
      try {
        const scr = await getAutoScreenStream(true); // whole screen + desktop audio, no picker
        screenStreamRef.current = scr;
        return scr;
      } catch {
        return null; // publish mic + webcam only
      }
    };

    const stopped = new Set<string>();
    const MAX_STOPPED = 50;

    const onMonitorStart = async (data: { professorSocketId: string; sessionId: string }) => {
      const { professorSocketId, sessionId } = data;
      // Don't wait forever if the camera driver hangs.
      await Promise.race([devicesReadyRef.current?.promise, new Promise((r) => setTimeout(r, 5000))]);
      const scr = await ensureScreen();
      if (stopped.has(sessionId)) { // professor already closed the monitor
        stopped.delete(sessionId);
        if (watchersRef.current.size === 0) { stopStream(screenStreamRef.current); screenStreamRef.current = null; }
        return;
      }
      const micTrack = micStreamRef.current?.getAudioTracks()[0] || null;
      const sysAudio = scr?.getAudioTracks()[0] || null;

      // Mixed audio = teacher can hear mic + whatever plays on the desktop
      let audioTrack: MediaStreamTrack | null = micTrack;
      if (sysAudio) {
        const toMix = [micTrack, sysAudio].filter(Boolean) as MediaStreamTrack[];
        if (toMix.length > 0) {
          if (!mixedRef.current) {
            mixedRef.current = mixAudioTracks(toMix);
            sysIndexRef.current = toMix.indexOf(sysAudio);
            if (muteSysAudioRef.current) mixedRef.current?.setGain(sysIndexRef.current, 0);
          }
          audioTrack = mixedRef.current?.track || micTrack;
        }
      }

      const mainStream = new MediaStream();
      const screenVideo = scr?.getVideoTracks()[0];
      if (screenVideo) mainStream.addTrack(screenVideo);
      if (audioTrack) mainStream.addTrack(audioTrack);

      createPeer({
        sessionId, remoteSocketId: professorSocketId, purpose: 'monitor',
        polite: false, localStream: mainStream,
      });
      if (screenVideo) limitVideo(getSender(sessionId, screenVideo), SCREEN_LIMIT);
      // Second video track = webcam (professor shows it as PiP)
      const camTrack = webcamStreamRef.current?.getVideoTracks()[0];
      const camStream = camTrack ? new MediaStream([camTrack]) : null;
      if (camTrack && camStream) limitVideo(addMediaTrack(sessionId, camTrack, camStream), screenVideo ? SMALL_CAMERA_LIMIT : CAMERA_LIMIT);
      // Sent before the offer goes out, so the professor can route screen vs. webcam.
      sendMeta(sessionId, { main: mainStream.id, cam: camStream?.id });

      watchersRef.current.add(sessionId);
      holdRefresh('monitored', true);
    };

    const onMonitorStop = (data: { sessionId: string }) => {
      if (!watchersRef.current.has(data.sessionId)) {
        if (stopped.size >= MAX_STOPPED) stopped.clear();
        stopped.add(data.sessionId);
      }
      closePeer(data.sessionId);
      watchersRef.current.delete(data.sessionId);
      if (watchersRef.current.size === 0) {
        holdRefresh('monitored', false);
        // The EXE can re-capture silently next time; in a browser keep the
        // stream the student chose so monitoring keeps working.
        if (isElectron()) {
          stopStream(screenStreamRef.current);
          screenStreamRef.current = null;
        }
        mixedRef.current?.stop();
        mixedRef.current = null;
      }
    };

    socket.on('monitor:start', onMonitorStart);
    socket.on('monitor:stop', onMonitorStop);
    return () => {
      socket.off('monitor:start', onMonitorStart); socket.off('monitor:stop', onMonitorStop);
      watchersRef.current.forEach((id) => closePeer(id));
      watchersRef.current.clear();
      holdRefresh('monitored', false);
      mixedRef.current?.stop();
      mixedRef.current = null;
      stopped.clear();
    };
  }, []);

  // 4) Broadcast events + grade notifications
  useEffect(() => {
    const onBroadcast = (data: { professorSocketId: string; title: string }) => setBroadcast(data);
    // Only the one on screen: a professor who lost the network is back on a new connection, and the
    // server can notice the end of the old one much later. Without an id: nothing is running.
    const onBroadcastEnd = (d?: { professorSocketId?: string }) =>
      setBroadcast((b) => (b && d?.professorSocketId && d.professorSocketId !== b.professorSocketId ? b : null));
    const onRecUpdated = (d: { recording: StudentRecording; learnerId?: string }) => {
      if (d?.recording?.status !== 'GRADED') return;
      const me = getLearnerSession()?.learner.id;
      const owner = d.learnerId ?? (d.recording as any).learnerId;
      // A different learner's grade (shared cabin PC): never show it.
      if (owner && me && owner !== me) return;
      if (me && owner === me) showToast(`${t(language, 'gradeArrived')}: ${d.recording.marks}/${d.recording.maxMarks}`);
      else showToast(t(language, 'core.recordingGraded'));
    };
    socket.on('broadcast:incoming', onBroadcast);
    socket.on('broadcast:ended', onBroadcastEnd);
    socket.on('recording:updated', onRecUpdated);
    return () => {
      socket.off('broadcast:incoming', onBroadcast);
      socket.off('broadcast:ended', onBroadcastEnd);
      socket.off('recording:updated', onRecUpdated);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);

  useEffect(() => { onBroadcastWatching?.(Boolean(broadcast)); }, [broadcast]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const mute = inCall || Boolean(broadcast);
    muteSysAudioRef.current = mute;
    if (sysIndexRef.current >= 0) mixedRef.current?.setGain(sysIndexRef.current, mute ? 0 : 1);
  }, [inCall, broadcast]);
  useEffect(() => () => onBroadcastWatching?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Never leave a student's recordings unlocked for the next person.
  useEffect(() => () => lockLearner(), []);

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 5000);
  };

  // Browser/kiosk only: the browser needs one click + a screen pick.
  const shareScreenInBrowser = async () => {
    try {
      const scr = await getScreenStream(true);
      stopStream(screenStreamRef.current);
      screenStreamRef.current = scr;
      setBrowserScreenOn(true);
      scr.getVideoTracks()[0]?.addEventListener('ended', () => setBrowserScreenOn(false));
    } catch { /* student cancelled the picker */ }
  };

  // The professor has answered: the hand goes down here by itself. During the call that is the answer.
  const inCallRef = useRef(inCall);
  inCallRef.current = inCall;
  useEffect(() => {
    const onLowered = () => {
      setHandRaised(false);
      if (!inCallRef.current) showToast(t(language, 'student.handSeen'));
    };
    socket.on('hand-lowered', onLowered);
    return () => { socket.off('hand-lowered', onLowered); };
  }, [language]);

  const toggleHand = () => {
    if (!handRaised) { setHandRaised(true); socket.emit('raise-hand', { studentName: user.name }); }
    else { setHandRaised(false); socket.emit('lower-hand', {}); }
  };

  const retryHardware = async () => {
    setHardwareError(null);
    try {
      if (!micStreamRef.current) {
        const mic = await getMicStream();
        micStreamRef.current = mic;
        const analyzer = new AudioAnalyzer();
        analyzer.start(mic, handleLevel);
        analyzerRef.current = analyzer;
      }
      if (!webcamStreamRef.current) {
        const cam = await getWebcamStream();
        webcamStreamRef.current = cam;
        if (webcamVideoRef.current) webcamVideoRef.current.srcObject = cam;
        socket.emit('webcam-active', { active: true });
      }
      setHardwareOk(true);
    } catch (e: any) {
      setHardwareError(e?.message || t(language, 'student.hwStillFailed'));
    }
  };

  const eyebrow = 'text-[11px] font-medium text-slate-500 uppercase tracking-wide';

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      {broadcast && (
        <div className="glass-panel-elevated p-4 border-amber-500/40 flex flex-wrap items-center gap-3" role="status">
          <div className="w-9 h-9 rounded-full bg-amber-500 text-black flex items-center justify-center shrink-0"><RadioTower className="w-4 h-4" aria-hidden /></div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-amber-300">{t(language, 'student.broadcastLive')}</h3>
            <p className="text-xs text-slate-300 truncate">{broadcast.title}</p>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed top-5 end-5 z-[1046] max-w-sm px-4 py-3 rounded-xl glass-panel-elevated border-amber-500/40 text-sm text-amber-100 flex items-center gap-2" role="status">
          <Bell className="w-4 h-4 text-amber-400 shrink-0" aria-hidden />{toast}
        </div>
      )}

      {/* Header: who you are + the quick actions you may need at any time */}
      <div className="glass-panel-elevated p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <div className="w-14 h-14 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex flex-col items-center justify-center shrink-0">
            <span className="text-[11px] text-emerald-300/80 leading-none">{t(language, 'student.cabinLabel')}</span>
            <span className="text-xl font-bold font-heading text-white leading-tight">{cabinPad}</span>
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold text-white font-arabic truncate">{user.name}</h2>
              <ConnectionBadge language={language} />
            </div>
            <p className="text-xs text-slate-400 mt-0.5">{labLine(language, user.lab)}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={toggleHand} aria-pressed={handRaised} title={handRaised ? t(language, 'student.lowerHandTip') : t(language, 'student.raiseHandTip')}
            className={handRaised ? 'btn-gold' : 'btn-outline'}>
            <Hand className="w-4 h-4" aria-hidden />
            <span>{handRaised ? t(language, 'student.handRaised') : t(language, 'student.raiseHand')}</span>
          </button>
          <button onClick={() => onStartCall('PROFESSOR', 'VIDEO')} className="btn-call" title={t(language, 'student.callProfessorTip')}>
            <Video className="w-4 h-4" aria-hidden /><span>{t(language, 'student.callProfessor')}</span>
          </button>
          <button onClick={() => onStartCall('PROFESSOR', 'AUDIO')} className="btn-call" title={t(language, 'student.callProfessorVoice')} aria-label={t(language, 'student.callProfessorVoice')}>
            <Phone className="w-4 h-4" strokeWidth={2.75} aria-hidden /><span>{t(language, 'core.voiceCall')}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 lg:grid-rows-[auto_1fr] gap-5">
        <div className={`min-w-0 space-y-5 ${wideRecorder ? 'lg:col-span-12' : 'lg:col-span-7'}`}>
          <div className={eyebrow}>{t(language, 'student.recordPractice')}</div>
          <VoiceRecorder language={language} onSaved={() => setRecordingsVersion((v) => v + 1)} onTracks={setWideRecorder} />
        </div>
        <div className="min-w-0 lg:col-span-7 lg:col-start-1 lg:row-start-2 space-y-5">
          <MyRecordings language={language} refreshKey={recordingsVersion} />
          <PracticeStudio language={language} />

          <div className="glass-panel p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4 mb-4">
              <div className="flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-slate-400" aria-hidden />
                <h3 className="text-base font-semibold text-white font-arabic">{t(language, 'student.dailyPractice')}</h3>
              </div>
              <div className="segmented">
                {(['quran', 'dialogue', 'grammar'] as const).map((tab) => (
                  <button key={tab} onClick={() => setActiveExerciseTab(tab)} aria-pressed={activeExerciseTab === tab}>
                    {tab === 'quran' ? t(language, 'student.tabPronunciation') : tab === 'dialogue' ? t(language, 'student.tabDialogue') : t(language, 'student.tabGrammar')}
                  </button>
                ))}
              </div>
            </div>
            {activeExerciseTab === 'quran' && (
              <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 text-right">
                <span className="text-[11px] font-medium text-amber-300 mb-3 inline-block font-sans">{t(language, 'student.pronunciationLabel')}</span>
                <p className="text-2xl font-quran leading-relaxed text-slate-100 my-2">« وَلَا الضَّالِّينَ • قُلْ أَعُوذُ بِرَبِّ الفَلَقِ »</p>
                <p className="text-xs text-slate-400 mt-2 font-sans text-left">{t(language, 'student.readAloudHint')}</p>
              </div>
            )}
            {activeExerciseTab === 'dialogue' && (
              <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 text-right space-y-2 text-base font-arabic">
                <p className="text-slate-100"><strong>الطالب أ:</strong> أَهْلًا وَسَهْلًا، هَلْ هَذِهِ رِحْلَةُ الرِّيَاضِ؟</p>
                <p className="text-slate-100"><strong>الطالب ب:</strong> نَعَمْ، تَوَجَّهْ إِلَى البَوَّابَةِ رَقْمِ ٧.</p>
              </div>
            )}
            {activeExerciseTab === 'grammar' && (
              <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 text-right">
                <p className="text-lg font-arabic text-slate-100">« اللُّغَةُ العَرَبِيَّةُ جَمِيلَةٌ » — المبتدأ: اللغةُ، الخبر: جميلةٌ.</p>
              </div>
            )}
          </div>
        </div>

        <div className={`lg:col-span-5 lg:col-start-8 ${wideRecorder ? 'lg:row-start-2' : 'lg:row-start-1 lg:row-span-2'} space-y-5`}>
          <div className={eyebrow}>{t(language, 'student.fromProfessor')}</div>
          <MaterialsPlayer language={language} professorInCall={professorInCall} onNewMaterial={() => showToast(t(language, 'newMaterial'))} />

          {user.allowPeerCalls && peerCabin !== undefined && (<>
          <div className={eyebrow}>{t(language, 'student.withClassmate')}</div>
          <div className="glass-panel p-4">
            <div className="flex items-center gap-2 mb-1"><Users className="w-4 h-4 text-slate-400" aria-hidden /><h3 className="text-sm font-semibold text-white font-arabic">{t(language, 'student.talkCabin')}</h3></div>
            <p className="text-xs text-slate-400 mb-3">{t(language, 'student.talkCabinHint')}</p>
            <div className="space-y-3">
              <div>
                <label className="field-label" htmlFor="peer-cabin">{t(language, 'student.cabinLabel')}</label>
                <select id="peer-cabin" value={peerCabin} onChange={(e) => setSelectedPeerCabin(Number(e.target.value))} className="input">
                  {peers.map((n) => <option key={n} value={n}>{tf(language, 'student.cabinN', { n: String(n).padStart(2, '0') })}</option>)}
                </select>
              </div>
              <button onClick={() => onStartCall(peerCabin, 'VIDEO')} className="btn-call w-full">
                <Video className="w-4 h-4" aria-hidden /><span>{tf(language, 'student.callCabinN', { n: String(peerCabin).padStart(2, '0') })}</span>
              </button>
            </div>
          </div>
          </>)}

          {/* Equipment: one compact status line. The supervision notice is shown once, at sign-in. */}
          <div className="glass-panel px-4 py-3 space-y-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="flex items-center gap-2 text-sm font-medium text-slate-200">
                <MonitorCheck className="w-4 h-4 text-slate-400" aria-hidden />{t(language, 'student.micWebcam')}
              </span>
              <span className={`status-badge ${hardwareOk ? 'status-online' : 'status-disabled'}`}>
                <span className="pulse-dot" /><span>{hardwareOk ? t(language, 'student.working') : t(language, 'student.notReady')}</span>
              </span>
              {hardwareOk && <MicMeter language={language} show={showLevelRef} />}
              <span className="ms-auto flex items-center gap-2">
                {hardwareError && (
                  <button onClick={retryHardware} className="btn-outline btn-sm">{t(language, 'student.tryAgain')}</button>
                )}
                {!isElectron() && !browserScreenOn && (
                  <button onClick={shareScreenInBrowser} className="btn-outline btn-sm">
                    <ScreenShare className="w-3.5 h-3.5" aria-hidden /><span>{t(language, 'student.shareMyScreen')}</span>
                  </button>
                )}
              </span>
            </div>
            {hardwareError && <p className="text-xs text-red-300" role="alert">{hardwareError}</p>}
            {/* Hidden: keeps the webcam stream attached so the camera stays active for the lab. */}
            <video ref={webcamVideoRef} autoPlay playsInline muted className="hidden" />
          </div>
        </div>
      </div>

      <ProfessorDocViewer language={language} />

      {broadcast && (
        <BroadcastViewerModal
          professorSocketId={broadcast.professorSocketId}
          cabinNumber={cabinNumber}
          title={broadcast.title}
          onClose={() => setBroadcast(null)}
          professorInCall={professorInCall}
          inCall={inCall}
          handRaised={handRaised}
          onToggleHand={toggleHand}
          onCallProfessor={() => onStartCall('PROFESSOR', 'AUDIO')}
          language={language}
        />
      )}
    </div>
  );
};
