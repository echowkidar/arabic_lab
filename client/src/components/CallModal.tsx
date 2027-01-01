import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ActiveCall, User, Language, MediaShare } from '../types';
import { PhoneOff, Phone, Mic, MicOff, Video, VideoOff, ScreenShare, ScreenShareOff, ShieldCheck, ArrowLeftRight, Maximize2, Minimize2, AppWindow, Monitor, PhoneForwarded, Pause, Play, CircleDot, Layers, Square, PictureInPicture2, Fullscreen, Shrink } from 'lucide-react';
import { popupSupported, resizeCallPopup, showMainWindow, useMainWindowState, usePopupWindow } from '../services/callPopup';
import { closeCallFloat, floatKind, openCallFloat, setCallPinned, toggleVideoFloat, useCallFloat, useCallPinned } from '../services/callFloat';
import { useDrag } from '../services/useDrag';
import { useFills, useResting, useWholeScreen } from '../services/useWholeScreen';
import { socket } from '../services/socket';
import { callSession, createPeer, closePeer, getSender, limitVideo, setOutgoingTrack, sendMeta, addMediaTrack, CAMERA_LIMIT, RtcMeta, SCREEN_LIMIT } from '../services/rtcEngine';
import { getMicStream, getWebcamStream, getScreenStream, getAutoScreenStream, isElectron, mixAudioTracks, stopStream, MixedAudio } from '../services/mediaCapture';
import { useEchoGuard } from '../services/echoGuard';
import { useMicSwitch } from '../services/useMicSwitch';
import { MicSettings } from './common/MicSettings';
import { CallMediaPanel } from './professor/CallMediaPanel';
import { emitLed, releaseLed } from '../services/teacherLed';
import { openCabinTracks, useCabinTracks } from '../services/liveTracks';
import { useStudentDoc, useTeacherDoc } from '../services/docSync';
import { getRecorderCard, getRecState, onRecState, pauseRecording, resumeRecording, CallRecordingEnd, RecorderCard, RecState } from '../services/recordingControl';
import { startCallRecording, saveCallRecording, CallRecording } from '../services/callRecorder';
import { holdRefresh } from '../services/autoRefresh';
import { t, tf } from '../i18n';

interface CallModalProps {
  call: ActiveCall;
  currentUser: User;
  onEndCall: () => void;
  /** Another call is in front: this one stays connected, silent both ways. */
  held?: boolean;
  /** Calls waiting behind this one. */
  heldCalls?: ActiveCall[];
  onSwitchCall?: (roomId: string) => void;
  /** The professor's recording of this call: being saved, saved, or kept on this computer. */
  onRecording?: (state: 'saving' | 'saved' | 'failed') => void;
  /** Something to tell the user, also after the call has closed. */
  onNotice?: (text: string) => void;
  language: Language;
}

// Desktop app: its frameless popup is moved by dragging anything but the buttons.
const dragRegion = { WebkitAppRegion: 'drag' } as React.CSSProperties;
const noDragRegion = { WebkitAppRegion: 'no-drag' } as React.CSSProperties;

export const CallModal: React.FC<CallModalProps> = ({ call, currentUser, onEndCall, held = false, heldCalls = [], onSwitchCall, onRecording, onNotice, language }) => {
  const [isMuted, setIsMuted] = useState(false);
  // A student cannot switch their microphone off: the professor calls to hear them.
  const canMute = currentUser.role !== 'STUDENT';
  const [isVideoOff, setIsVideoOff] = useState(call.callType === 'AUDIO');
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [duration, setDuration] = useState(0);
  const [status, setStatus] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [remoteVideoOn, setRemoteVideoOn] = useState(true);
  const showRemoteVideo = hasRemoteVideo && remoteVideoOn;
  // A shared screen (second video stream): the professor's, or the student's desktop.
  const [hasRemoteScreen, setHasRemoteScreen] = useState(false);
  const [screenIsMain, setScreenIsMain] = useState(true);
  const [sendingAutoScreen, setSendingAutoScreen] = useState(false);
  const autoScreenRef = useRef<MediaStream | null>(null);
  // The student's screen is sent only when the professor asks for it (button),
  // so a call is a normal call and does not duplicate the Monitor view.
  const [wantScreen, setWantScreen] = useState(false);
  const [screenUnavailable, setScreenUnavailable] = useState(false);
  const sharedForReqRef = useRef('');       // student: request answered with the screen they already share
  const screenReqRef = useRef('');          // professor: id of the last request
  const handledScreenReqRef = useRef('');   // student: last request acted on
  const screenSenderRef = useRef<RTCRtpSender | null>(null);
  const screenStreamIdRef = useRef('');
  const mountedRef = useRef(true);
  const remoteScreenRef = useRef<HTMLVideoElement | null>(null);

  // Student receiving the professor's call: stay small so their work is not interrupted.
  const studentWithProf = currentUser.role === 'STUDENT' && call.peerRole === 'PROFESSOR';
  // The professor called this student: only the professor can end the call.
  const canHangUp = !(studentWithProf && !call.isCaller);
  const profWithStudent = currentUser.role !== 'STUDENT' && call.peerRole === 'STUDENT';
  // Student: the professor is on another call for a moment.
  const [onHold, setOnHold] = useState(false);
  // Professor: is the student recording right now?
  const [studentRec, setStudentRec] = useState<RecState>('off');
  const handledRecReqRef = useRef('');
  const pausedByProfRef = useRef(false);
  const heldRef = useRef(held);
  const [expanded, setExpanded] = useState(!studentWithProf);
  // A document opened together takes the screen; the call goes on in a small window beside it.
  const teacherDoc = useTeacherDoc();
  const studentDoc = useStudentDoc();
  const docOpen = Boolean(currentUser.role === 'STUDENT' ? studentDoc : teacherDoc);
  // The professor's screen is unreadable in the small window: open the call while it is shared.
  const watchingScreen = studentWithProf && hasRemoteScreen;
  useEffect(() => { setExpanded(!docOpen && (!studentWithProf || watchingScreen)); }, [docOpen, studentWithProf, watchingScreen]);
  // The call over the whole screen: nothing of the app, the browser or the taskbar around it.
  const { full, toggle: toggleFull } = useWholeScreen(expanded && !held);
  const winState = useMainWindowState();
  const appInFront = winState.visible && !winState.minimized && winState.focused;
  // Working in Word or another program: the call goes on in a small window on top of it.
  const pinned = useCallPinned();
  const showPopup = popupSupported() && (!appInFront || pinned) && !held;
  const isRtlLang = language === 'ar' || language === 'ur';
  const isVideoCall = call.callType === 'VIDEO';
  // A voice call has a picture too while a screen is shared.
  const hasStage = isVideoCall || hasRemoteScreen;
  const popupSize = hasRemoteScreen ? { width: 560, height: 382 } : isVideoCall ? { width: 360, height: 262 } : { width: 340, height: 76 };
  const popupOpts = {
    ...popupSize,
    title: `${call.peerName} — ${t(language, isVideoCall ? 'core.videoCall' : 'core.voiceCall')}`,
    lang: language,
    dir: isRtlLang ? 'rtl' : 'ltr',
  };
  const appPopupRoot = usePopupWindow(showPopup, popupOpts);
  useEffect(() => {
    if (appPopupRoot) resizeCallPopup(popupSize.width, popupSize.height);
  }, [appPopupRoot, popupSize.width, popupSize.height]);
  // The same in a browser, opened with a button.
  const floatRoot = useCallFloat();
  const popupRoot = appPopupRoot ?? floatRoot;
  const popupOptsRef = useRef(popupOpts);
  popupOptsRef.current = popupOpts;
  // Chrome and Edge can open it by themselves when the professor goes to another tab.
  useEffect(() => {
    if (held || popupSupported() || floatKind() !== 'window' || !navigator.mediaSession) return;
    const set = (cb: (() => void) | null) => {
      try { navigator.mediaSession.setActionHandler('enterpictureinpicture' as MediaSessionAction, cb); } catch { /* not in this browser */ }
    };
    set(() => { openCallFloat(popupOptsRef.current).catch(() => {}); });
    return () => set(null);
  }, [held]);

  // Remote audio always plays from this element, whatever layout is on screen.
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  useEchoGuard(remoteAudioRef);
  const remoteMainStreamRef = useRef<MediaStream | null>(null);
  const remoteScreenStreamRef = useRef<MediaStream | null>(null);
  const localDisplayStreamRef = useRef<MediaStream | null>(null);
  const popupVideoRef = useRef<HTMLVideoElement | null>(null);
  const popupScreenRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const mixedRef = useRef<MixedAudio | null>(null);
  // The student already hears the lab file from their own player: while it plays here
  // too, a screen share must not send it again with the desktop audio.
  const sysIndexRef = useRef(-1);
  const labFilePlayingRef = useRef(false);
  const onLabFilePlaying = (playing: boolean) => {
    labFilePlayingRef.current = playing;
    if (sysIndexRef.current >= 0) mixedRef.current?.setGain(sysIndexRef.current, playing ? 0 : 1);
  };
  // Files played from this call, by media id. `before`: it was already running when the call joined it.
  const ledFilesRef = useRef(new Map<string, { share: MediaShare; before: boolean }>());
  const onLead = (share: MediaShare, before: boolean) => {
    ledFilesRef.current.set(share.mediaId, { share, before: ledFilesRef.current.get(share.mediaId)?.before ?? before });
  };
  const filesOpenRef = useRef<boolean | null>(null);
  const localCompositeRef = useRef<MediaStream>(new MediaStream());

  const sessionId = callSession(call.roomId);
  const peerCreatedRef = useRef(false);
  const mediaReadyRef = useRef(false);
  const callRef = useRef(call);
  callRef.current = call;
  const audioSenderRef = useRef<RTCRtpSender | null>(null);
  const screenSharingRef = useRef(false);
  const [tileIsScreen, setTileIsScreen] = useState(false);
  const callRecRef = useRef<CallRecording | null>(null);
  const [recStart, setRecStart] = useState<number | null>(null); // call time when recording began
  const [peerRecords, setPeerRecords] = useState(false);          // the professor records this call
  const onRecordingRef = useRef(onRecording);
  onRecordingRef.current = onRecording;
  // The Voice Recorder on the student's screen, started by the professor: both voices.
  const voiceRecRef = useRef<RecorderCard | null>(null);         // student: set while it records for this call
  const voiceRecEndRef = useRef<CallRecordingEnd | null>(null);  // student: how the last one ended
  const handledPcRecReqRef = useRef('');                         // student: last request acted on
  const [voiceRecOn, setVoiceRecOn] = useState(false);           // student: shown on screen
  const [pcRec, setPcRec] = useState<'off' | 'starting' | 'on' | 'stopping'>('off'); // professor
  const [pcRecStart, setPcRecStart] = useState(0);               // professor: call time when it began
  const pcRecReqRef = useRef('');                                // professor: id of the last request
  const pcRecSeenRef = useRef('');                               // professor: last answer acted on
  const pcRecTimerRef = useRef(0);
  const onHoldRef = useRef(false);
  onHoldRef.current = onHold;
  const durationRef = useRef(0);
  durationRef.current = duration;
  const notify = (key: Parameters<typeof t>[1]) => onNotice?.(t(language, key));
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  // What is on screen now, for the recorder.
  const viewRef = useRef({ remoteCam: false, localCam: false, remoteScreen: false });
  viewRef.current = { remoteCam: showRemoteVideo && !held, localCam: !isVideoOff && !held, remoteScreen: hasRemoteScreen && !held };

  // Acquire local media once
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const mic = await getMicStream().catch(() => null);
        if (mic) micStreamRef.current = mic;
        if (call.callType === 'VIDEO') {
          const cam = await getWebcamStream().catch(() => null);
          if (cam) camStreamRef.current = cam;
        }
        if (cancelled) { stopStream(mic); stopStream(camStreamRef.current); return; }

        const composite = localCompositeRef.current;
        mic?.getAudioTracks().forEach((t) => composite.addTrack(t));
        camStreamRef.current?.getVideoTracks().forEach((t) => composite.addTrack(t));
        localDisplayStreamRef.current = composite;
        if (localVideoRef.current) localVideoRef.current.srcObject = composite;
        if (heldRef.current) composite.getTracks().forEach((t) => { t.enabled = false; });
      } catch (e) {
        console.warn('Local media error:', e);
      }
      if (cancelled) return;
      // Only connect once our own mic/cam are attached, otherwise a fast accept
      // would create a peer with no outgoing tracks (one-way call).
      mediaReadyRef.current = true;
      maybeCreatePeer();
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const maybeCreatePeer = () => {
    if (peerCreatedRef.current || !mediaReadyRef.current) return;
    const c = callRef.current;
    const remote = c.peerSocketId;
    // Callee can connect immediately; caller waits until the callee accepted.
    if (!remote) return;
    if (c.isCaller && !c.accepted) return;
    peerCreatedRef.current = true;

    const composite = localCompositeRef.current;
    let meta: RtcMeta = {};
    const inbound = new Map<string, MediaStream>();
    // Route each inbound stream: a shared screen (tagged via meta.screen)
    // goes to the screen view, everything else (camera + voice) to the main view.
    const route = (stream: MediaStream) => {
      if (meta.screen && stream.id === meta.screen) {
        remoteScreenStreamRef.current = stream;
        if (remoteScreenRef.current && remoteScreenRef.current.srcObject !== stream) remoteScreenRef.current.srcObject = stream;
        remoteScreenRef.current?.play().catch(() => {});
        if (popupScreenRef.current && popupScreenRef.current.srcObject !== stream) popupScreenRef.current.srcObject = stream;
        setHasRemoteScreen(meta.screenOn !== 'off' && stream.getVideoTracks().length > 0);
        return;
      }
      remoteMainStreamRef.current = stream;
      if (remoteAudioRef.current && remoteAudioRef.current.srcObject !== stream) {
        remoteAudioRef.current.srcObject = stream;
      }
      remoteAudioRef.current?.play().catch(() => {});
      if (remoteVideoRef.current && remoteVideoRef.current.srcObject !== stream) {
        remoteVideoRef.current.srcObject = stream;
      }
      remoteVideoRef.current?.play().catch(() => {});
      if (popupVideoRef.current && popupVideoRef.current.srcObject !== stream) popupVideoRef.current.srcObject = stream;
      if (stream.getVideoTracks().length > 0) setHasRemoteVideo(true);
    };
    createPeer({
      sessionId,
      remoteSocketId: remote,
      purpose: 'call',
      polite: !c.isCaller,
      localStream: composite,
      onTrack: (stream) => { inbound.set(stream.id, stream); route(stream); },
      // Peer tells us when it has no live video (camera off / screen share ended)
      onMeta: (m) => {
        meta = m;
        setRemoteVideoOn(m.video !== 'off');
        if (m.screenOn === 'off' || m.screenOn === 'unavailable') setHasRemoteScreen(false);
        if (m.screenOn === 'unavailable' && m.screenReq && m.screenReq === screenReqRef.current) {
          setScreenUnavailable(true);
          setWantScreen(false);
        }
        // Student side: the professor asked to see (or stop seeing) the screen.
        if (studentWithProf && m.screenReq && m.screenReq !== handledScreenReqRef.current) {
          handledScreenReqRef.current = m.screenReq;
          if (m.wantScreen === 'on') void startAutoScreen(m.screenReq);
          else stopAutoScreen();
        }
        setOnHold(m.hold === 'on');
        setPeerRecords(m.callRec === 'on');
        if (profWithStudent && m.rec) setStudentRec(m.rec as RecState);
        // Student side: the professor starts / stops the Voice Recorder on this screen.
        if (studentWithProf && m.pcRecReq && m.pcRecReq !== handledPcRecReqRef.current) {
          handledPcRecReqRef.current = m.pcRecReq;
          if (m.pcRecCmd === 'start') startVoiceRec();
          else stopVoiceRec();
        }
        if (profWithStudent && m.pcRecFor && m.pcRecFor === pcRecReqRef.current) onPcRecAnswer(m.pcRec || '', m.pcRecFor);
        // Student side: the professor pauses / continues our recording to give instructions.
        if (studentWithProf && m.recReq && m.recReq !== handledRecReqRef.current) {
          handledRecReqRef.current = m.recReq;
          pausedByProfRef.current = m.recCmd === 'pause' && getRecState() === 'on';
          if (m.recCmd === 'pause') pauseRecording();
          else resumeRecording();
        }
        inbound.forEach(route);
      },
      onState: (st) => {
        if (st === 'connected') setStatus('connected');
        else if (st === 'failed' || st === 'disconnected') setStatus('disconnected');
      },
    });
    const micTrack = composite.getAudioTracks()[0];
    audioSenderRef.current = micTrack ? getSender(sessionId, micTrack) : null;
    composite.getVideoTracks().forEach((v) => limitVideo(getSender(sessionId, v), CAMERA_LIMIT));
    if (studentWithProf) sendMeta(sessionId, { rec: getRecState() });
    if (heldRef.current) sendMeta(sessionId, { hold: 'on', video: 'off' });
  };

  // Send a screen beside the camera, so the other side sees both. The first time adds
  // a track; later times reuse that sender.
  const publishScreen = async (track: MediaStreamTrack, stream: MediaStream, req?: string) => {
    const answer: RtcMeta = req ? { screenReq: req } : {};
    if (screenSenderRef.current) {
      await screenSenderRef.current.replaceTrack(track);
      sendMeta(sessionId, { screen: screenStreamIdRef.current, screenOn: 'on', ...answer });
    } else {
      screenStreamIdRef.current = stream.id;
      sendMeta(sessionId, { screen: stream.id, screenOn: 'on', ...answer }); // before the renegotiation offer
      screenSenderRef.current = addMediaTrack(sessionId, track, stream);
      limitVideo(screenSenderRef.current, SCREEN_LIMIT);
    }
  };

  // Student side, on the professor's request: send the whole screen (desktop app,
  // no picker).
  const startAutoScreen = async (req: string) => {
    const unavailable = () => sendMeta(sessionId, { screenOn: 'unavailable', screenReq: req });
    if (screenSharingRef.current) { // already sharing it themselves
      sharedForReqRef.current = req;
      sendMeta(sessionId, { screen: screenStreamIdRef.current, screenOn: 'on', screenReq: req });
      return;
    }
    if (!isElectron()) { unavailable(); return; } // a browser would need the student to pick
    if (autoScreenRef.current) {
      sendMeta(sessionId, { screen: screenStreamIdRef.current, screenOn: 'on', screenReq: req });
      return;
    }
    try {
      const scr = await getAutoScreenStream(false); // video only; voice stays on the mic track
      const track = scr.getVideoTracks()[0];
      // Call ended, or the professor already said "hide" while we were capturing.
      if (!mountedRef.current || handledScreenReqRef.current !== req || !track) {
        stopStream(scr);
        if (!track) unavailable();
        return;
      }
      autoScreenRef.current = scr;
      await publishScreen(track, scr, req);
      setSendingAutoScreen(true);
      track.addEventListener('ended', () => {
        if (autoScreenRef.current !== scr) return;
        autoScreenRef.current = null;
        sendMeta(sessionId, { screenOn: 'off' });
        setSendingAutoScreen(false);
      });
    } catch (e) {
      console.warn('Auto screen for call unavailable:', e);
      unavailable();
    }
  };

  const stopAutoScreen = () => {
    sharedForReqRef.current = '';
    const scr = autoScreenRef.current;
    if (!scr) return;
    autoScreenRef.current = null;
    screenSenderRef.current?.replaceTrack(null).catch(() => {});
    stopStream(scr);
    sendMeta(sessionId, { screenOn: 'off' });
    setSendingAutoScreen(false);
  };

  // Professor side: ask the student to show / stop showing their screen.
  const handleToggleStudentScreen = () => {
    const next = !wantScreen;
    const req = `${Date.now()}`;
    screenReqRef.current = req;
    setWantScreen(next);
    setScreenUnavailable(false);
    if (next) setScreenIsMain(true);
    else setHasRemoteScreen(false);
    sendMeta(sessionId, { wantScreen: next ? 'on' : 'off', screenReq: req });
  };

  // React to acceptance / peer socket id changes (caller side)
  useEffect(() => { maybeCreatePeer(); /* eslint-disable-next-line */ }, [call.accepted, call.peerSocketId]);

  // Student: let the professor see when we record.
  useEffect(() => {
    if (!studentWithProf) return;
    const off = onRecState((rec) => {
      if (rec !== 'paused') pausedByProfRef.current = false; // the next pause may be the student's own
      sendMeta(sessionId, { rec });
    });
    return () => {
      off();
      // Call over: a recording the professor paused goes on.
      if (pausedByProfRef.current) resumeRecording();
    };
  }, [studentWithProf, sessionId]);

  const handleToggleStudentRec = () => {
    sendMeta(sessionId, { recReq: `${Date.now()}`, recCmd: studentRec === 'paused' ? 'resume' : 'pause' });
  };

  // Student: the Voice Recorder on screen records both voices. The professor starts it, both can stop it.
  const answerPcRec = (state: 'on' | 'saved' | 'failed' | 'busy') => sendMeta(sessionId, { pcRec: state, pcRecFor: handledPcRecReqRef.current });
  const startVoiceRec = () => {
    if (voiceRecRef.current) { answerPcRec('on'); return; }
    const recorder = getRecorderCard();
    if (!recorder) { answerPcRec('failed'); return; }
    voiceRecEndRef.current = null;
    try {
      const began = recorder.start(
        // On hold the student is not listened to, so they are not recorded either.
        () => (onHoldRef.current ? [] : [
          mixedRef.current?.track || micStreamRef.current?.getAudioTracks()[0],
          ...(remoteMainStreamRef.current?.getAudioTracks() || []),
        ]),
        () => { setVoiceRecOn(true); answerPcRec('on'); },
        (how) => {
          voiceRecRef.current = null;
          voiceRecEndRef.current = how;
          if (mountedRef.current) setVoiceRecOn(false);
          answerPcRec(how === 'failed' ? 'failed' : 'saved');
          notifyRef.current(how === 'saved' ? 'core.pcRecSavedHere' : how === 'ask' ? 'core.pcRecAskSave' : 'core.pcRecFailedHere');
        },
      );
      if (began === 'busy') answerPcRec('busy');
      else voiceRecRef.current = recorder;
    } catch (e) {
      console.error('The Voice Recorder did not start:', e);
      answerPcRec('failed');
    }
  };
  const stopVoiceRec = () => {
    if (voiceRecRef.current) voiceRecRef.current.stop();
    // The student stopped it at the same moment: the professor still waits for an answer.
    else if (voiceRecEndRef.current) answerPcRec(voiceRecEndRef.current === 'failed' ? 'failed' : 'saved');
  };

  // Professor: the same from the other side.
  const askPcRec = (cmd: 'start' | 'stop') => {
    const req = `${Date.now()}`;
    pcRecReqRef.current = req;
    sendMeta(sessionId, { pcRecReq: req, pcRecCmd: cmd });
    return req;
  };
  const onPcRecAnswer = (state: string, req: string) => {
    if (pcRecSeenRef.current === `${req}:${state}`) return;
    pcRecSeenRef.current = `${req}:${state}`;
    clearTimeout(pcRecTimerRef.current);
    if (state === 'on') {
      setPcRecStart(durationRef.current);
      setPcRec('on');
      return;
    }
    setPcRec('off');
    notifyRef.current(state === 'saved' ? 'core.pcRecSaved' : state === 'busy' ? 'core.pcRecBusy' : 'core.pcRecFailed');
  };
  const handleTogglePcRec = () => {
    const starting = pcRec === 'off';
    const req = askPcRec(starting ? 'start' : 'stop');
    setPcRec(starting ? 'starting' : 'stopping');
    clearTimeout(pcRecTimerRef.current);
    pcRecTimerRef.current = window.setTimeout(() => {
      if (pcRecReqRef.current !== req) return;
      if (starting) askPcRec('stop'); // it must not begin later, when nobody expects it
      pcRecReqRef.current = '';
      setPcRec('off');
      notifyRef.current('core.pcRecNoAnswer');
    }, 8000);
  };

  // Hold: keep the connection, but nothing is heard or seen on either side.
  useEffect(() => {
    if (heldRef.current === held) return;
    heldRef.current = held;
    micStreamRef.current?.getAudioTracks().forEach((t) => { t.enabled = !held && !isMuted; });
    camStreamRef.current?.getVideoTracks().forEach((t) => { t.enabled = !held && !isVideoOff; });
    if (held) stopScreenShare(); // its sound would carry the other call
    const cam = camStreamRef.current?.getVideoTracks()[0];
    sendMeta(sessionId, { hold: held ? 'on' : 'off', video: cam?.enabled && cam.readyState === 'live' ? 'on' : 'off' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [held]);

  // Duration
  useEffect(() => {
    const t = setInterval(() => setDuration((d) => d + 1), 1000);
    return () => clearInterval(t);
  }, []);

  // Cleanup
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopCallRecording(); // before the voices and pictures are gone
      stopVoiceRec();
      clearTimeout(pcRecTimerRef.current);
      closePeer(sessionId);
      mixedRef.current?.stop();
      stopStream(micStreamRef.current);
      stopStream(camStreamRef.current);
      stopStream(screenStreamRef.current);
      stopStream(autoScreenRef.current);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the files as they are when the call ends
      ledFilesRef.current.forEach(({ share: s, before }) => {
        if (s.mode === 'student') releaseLed(s.mediaId); // the student's own again
        // Started in this call for this cabin only: nobody would control it any more, so it stops.
        else if (!before && s.targetType === 'CABINS' && s.cabins.length === 1) emitLed(s, 'stop', 0);
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Audio and video elements are re-created when the layout changes: hand them their streams again.
  useEffect(() => {
    // Own small picture: the camera, also while sharing; without a camera, the shared screen.
    const showsScreen = isScreenSharing && (isVideoOff || !camStreamRef.current);
    localDisplayStreamRef.current = showsScreen ? screenStreamRef.current : localCompositeRef.current;
    setTileIsScreen(showsScreen);
    const attach = (el: HTMLMediaElement | null, stream: MediaStream | null) => {
      if (!el || !stream) return;
      if (el.srcObject !== stream) el.srcObject = stream;
      el.play().catch(() => {});
    };
    attach(remoteAudioRef.current, remoteMainStreamRef.current);
    attach(remoteVideoRef.current, remoteMainStreamRef.current);
    attach(remoteScreenRef.current, remoteScreenStreamRef.current);
    attach(localVideoRef.current, localDisplayStreamRef.current);
    attach(popupVideoRef.current, remoteMainStreamRef.current);
    attach(popupScreenRef.current, remoteScreenStreamRef.current);
  }, [expanded, popupRoot, hasRemoteVideo, hasRemoteScreen, isScreenSharing, isVideoOff, remoteVideoOn, held]);

  const handleToggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    micStreamRef.current?.getAudioTracks().forEach((t) => (t.enabled = !next));
  };

  // Another microphone was picked during the call: swap it without reconnecting.
  useMicSwitch((mic) => {
    const old = micStreamRef.current;
    const oldTrack = old?.getAudioTracks()[0] || null;
    const track = mic.getAudioTracks()[0];
    track.enabled = !isMuted && !held;
    micStreamRef.current = mic;
    const composite = localCompositeRef.current;
    if (oldTrack) composite.removeTrack(oldTrack);
    composite.addTrack(track);
    if (mixedRef.current) mixedRef.current.replaceInput(oldTrack, track);
    else if (peerCreatedRef.current) audioSenderRef.current = setOutgoingTrack(sessionId, audioSenderRef.current, track, composite);
    stopStream(old);
  });

  const handleToggleVideo = () => {
    const next = !isVideoOff;
    setIsVideoOff(next);
    camStreamRef.current?.getVideoTracks().forEach((t) => (t.enabled = !next));
    sendMeta(sessionId, { video: next ? 'off' : 'on' });
  };

  const stopScreenShare = () => {
    if (!screenSharingRef.current) return;
    screenSharingRef.current = false;
    stopStream(screenStreamRef.current);
    screenStreamRef.current = null;
    mixedRef.current?.stop();
    mixedRef.current = null;
    screenSenderRef.current?.replaceTrack(null).catch(() => {});
    sendMeta(sessionId, { screenOn: 'off' });
    // Back to mic-only audio
    const micTrack = micStreamRef.current?.getAudioTracks()[0] || null;
    if (audioSenderRef.current) setOutgoingTrack(sessionId, audioSenderRef.current, micTrack, localCompositeRef.current);
    setIsScreenSharing(false);
    // The professor had asked for this screen: go on with the automatic one.
    const req = sharedForReqRef.current;
    sharedForReqRef.current = '';
    if (req && req === handledScreenReqRef.current) void startAutoScreen(req);
  };

  const startScreenShare = async () => {
    if (screenSharingRef.current || !peerCreatedRef.current) return;
    try {
      const screen = await getScreenStream(true); // includes system/desktop audio
      screenStreamRef.current = screen;
      screenSharingRef.current = true;
      const composite = localCompositeRef.current;
      const screenVideo = screen.getVideoTracks()[0];
      // Beside the camera, which stays visible in the corner. Works in a voice call too.
      await publishScreen(screenVideo, screen);

      // Mix mic + system audio so the other side hears both voice AND the file
      const sysAudio = screen.getAudioTracks()[0];
      const micTrack = micStreamRef.current?.getAudioTracks()[0];
      if (sysAudio) {
        const toMix = [micTrack, sysAudio].filter(Boolean) as MediaStreamTrack[];
        // System audio also records the other person's voice from our speakers:
        // silence it while they talk, or they hear themselves (double voice).
        mixedRef.current = mixAudioTracks(toMix, { duckIndex: toMix.indexOf(sysAudio), duckBy: remoteMainStreamRef.current });
        sysIndexRef.current = toMix.indexOf(sysAudio);
        if (labFilePlayingRef.current) mixedRef.current?.setGain(sysIndexRef.current, 0);
        const outAudio = mixedRef.current?.track || sysAudio;
        audioSenderRef.current = setOutgoingTrack(sessionId, audioSenderRef.current, outAudio, composite);
      }
      // Browser/OS "Stop sharing" button: always STOP (never restart) sharing.
      screenVideo.onended = () => stopScreenShare();
      setIsScreenSharing(true);
    } catch (e) {
      screenSharingRef.current = false;
      console.warn('Screen share failed:', e);
    }
  };

  const handleToggleScreenShare = () => {
    if (screenSharingRef.current) stopScreenShare();
    else void startScreenShare();
  };

  // Professor: record the whole call. It is saved under Recordings, also when the call ends.
  const canRecord = currentUser.role !== 'STUDENT';
  const stopCallRecording = () => {
    const rec = callRecRef.current;
    if (!rec) return;
    callRecRef.current = null;
    sendMeta(sessionId, { callRec: 'off' });
    if (mountedRef.current) setRecStart(null);
    const c = callRef.current;
    const pad = String(c.peerCabin || '').padStart(2, '0');
    const title = `${c.peerCabin ? `Cabin ${pad} (${c.peerName})` : c.peerName} - Call Recording`;
    const hold = `callrec:${c.roomId}`;
    holdRefresh(hold, true); // no automatic app refresh until the file is safe
    onRecordingRef.current?.('saving');
    void rec.stop()
      .then((file) => saveCallRecording(file, title, c.peerCabin))
      .then((ok) => onRecordingRef.current?.(ok ? 'saved' : 'failed'))
      .finally(() => holdRefresh(hold, false));
  };
  const startRecordingCall = () => {
    if (callRecRef.current) return;
    try {
      callRecRef.current = startCallRecording(() => {
        const v = viewRef.current;
        const remote = remoteMainStreamRef.current;
        const cams: MediaStream[] = [];
        if (v.remoteCam && remote) cams.push(remote);
        if (v.localCam && camStreamRef.current) cams.push(camStreamRef.current);
        return {
          // On hold the student is not listened to, so they are not recorded either.
          audio: heldRef.current ? [] : [mixedRef.current?.track || micStreamRef.current?.getAudioTracks()[0], ...(remote?.getAudioTracks() || [])],
          screen: (v.remoteScreen && remoteScreenStreamRef.current) || screenStreamRef.current,
          cams,
          label: callRef.current.peerName,
        };
      }, () => stopCallRecording());
      setRecStart(duration);
      sendMeta(sessionId, { callRec: 'on' });
    } catch (e) {
      console.error('Call recording failed:', e);
      onRecordingRef.current?.('failed');
    }
  };

  const handleHangup = () => {
    socket.emit('call-ended', {
      targetSocketId: call.peerSocketId,
      cabinNumber: call.peerCabin || currentUser.cabinNumber,
      roomId: call.roomId,
    });
    onEndCall();
  };

  const screenMain = hasRemoteScreen && (screenIsMain || !showRemoteVideo);
  const mainCls = 'w-full h-full object-contain';
  const callBoxRef = useRef<HTMLDivElement | null>(null);
  // Over the whole screen the bars leave after three quiet seconds, and come back with the mouse.
  const resting = useResting(full && status === 'connected' && !onHold, callBoxRef);
  const cameraFills = useFills(full && !screenMain && showRemoteVideo, remoteVideoRef);
  const barCls = full ? `relative z-40 bg-[var(--bg-surface-elevated)] transition-opacity duration-200 motion-reduce:transition-none ${resting ? 'opacity-0 pointer-events-none' : ''}` : '';
  const pipCls = `absolute ${full ? 'top-24' : 'top-4'} left-4 w-56 h-36 rounded-xl border border-white/20 bg-black object-cover shadow-lg z-20 cursor-move touch-none`;
  // Everything that lies over a file or a shared screen can be dragged out of the way.
  const smallRef = useRef<HTMLDivElement | null>(null);
  const ownTileRef = useRef<HTMLDivElement | null>(null);
  const layoutKey = `${expanded}|${held}|${full}`;
  const smallDrag = useDrag(smallRef, layoutKey);
  const ownDrag = useDrag(ownTileRef, layoutKey, true);
  const pipDrag = useDrag(screenMain ? remoteVideoRef : remoteScreenRef, `${layoutKey}|${screenMain}|${hasRemoteScreen}|${showRemoteVideo}`, true);

  const handleFloat = () => {
    if (popupSupported()) { setCallPinned(!pinned); return; }
    if (floatKind() === 'window') {
      if (floatRoot) closeCallFloat();
      else openCallFloat(popupOpts).catch((e) => console.warn('Floating window failed:', e));
    } else {
      toggleVideoFloat(hasRemoteScreen ? remoteScreenRef.current : remoteVideoRef.current).catch((e) => console.warn('Floating video failed:', e));
    }
  };
  // Older browsers float only a picture: nothing to show in a voice call.
  const canFloat = popupSupported() || floatKind() === 'window' || (floatKind() === 'video' && (showRemoteVideo || hasRemoteScreen));
  const floating = pinned || Boolean(floatRoot);
  const openApp = () => {
    if (popupSupported()) { setCallPinned(false); showMainWindow(); return; }
    window.focus();
    closeCallFloat();
  };

  // What is on the student's Voice Recorder: the professor can listen to it. The call becomes small, beside the tracks.
  const studentTracks = useCabinTracks(profWithStudent ? call.peerCabin : null);
  const tracksBtn = studentTracks.length > 0 && call.peerCabin && (
    <button onClick={() => { setExpanded(false); openCabinTracks(call.peerCabin!); }} title={t(language, 'media.liveTip')} className="btn-outline !border-amber-500/40">
      <Layers className="w-4 h-4 text-amber-400" aria-hidden /><span>{t(language, 'media.liveTracks')} ({studentTracks.length})</span>
    </button>
  );

  // While the student records something of their own, theirs goes on.
  const pcRecDisabled = pcRec === 'starting' || pcRec === 'stopping' || (pcRec === 'off' && (status !== 'connected' || studentRec !== 'off'));

  const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  const statusText = onHold ? t(language, 'core.onHold') : status === 'connected'
    ? t(language, isVideoCall ? 'core.videoCall' : 'core.voiceCall')
    : status === 'disconnected' ? t(language, 'core.callReconnecting') : t(language, 'core.callConnecting');

  const muteBtn = (
    <button onClick={handleToggleMute} aria-pressed={isMuted} className={`btn-icon btn-sm ${isMuted ? '!text-red-300 !border-red-500/40' : ''}`}
      title={t(language, isMuted ? 'core.unmute' : 'core.mute')} aria-label={t(language, isMuted ? 'core.unmute' : 'core.mute')}>
      {isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
    </button>
  );
  const endBtn = (
    <button onClick={handleHangup} className="btn-icon btn-sm btn-hangup"
      title={t(language, 'core.endCall')} aria-label={t(language, 'core.endCall')}>
      <PhoneOff className="w-3.5 h-3.5" />
    </button>
  );

  /** Small call bar: who, status and quick controls. */
  const recordedNote = (peerRecords || voiceRecOn || pcRec === 'on') && (
    <span className="inline-flex items-center gap-1.5 text-red-300"><span className="rec-dot shrink-0" />{t(language, pcRec === 'on' ? 'core.pcRecRunning' : 'core.callBeingRecorded')}</span>
  );

  const callBar = (extra: React.ReactNode) => (
    <div className="flex items-center gap-2.5 px-3 py-2.5 min-w-0">
      <div className="relative w-9 h-9 rounded-full bg-emerald-700 ring-1 ring-emerald-500 text-[#fff] flex items-center justify-center shrink-0">
        {isVideoCall ? <Video className="w-4 h-4" aria-hidden /> : <Phone className="w-4 h-4" aria-hidden />}
        <span className={`absolute -bottom-0.5 -end-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[var(--bg-surface-elevated)] ${status === 'connected' && !onHold ? 'bg-emerald-400' : 'bg-amber-400'}`} />
      </div>
      <div className="min-w-0 flex-1 leading-tight">
        <div className="text-[13px] font-semibold text-white truncate">{studentWithProf ? t(language, 'core.roleProfessor') : call.peerName}</div>
        <div className="text-[11px] text-slate-400 truncate tabular-nums">{statusText} · {fmt(duration)}</div>
        {recordedNote && <div className="text-[11px] truncate">{recordedNote}</div>}
      </div>
      <div className="flex items-center gap-1.5 shrink-0" style={noDragRegion}>
        {canMute && muteBtn}
        {extra}
        {canHangUp && endBtn}
      </div>
    </div>
  );

  /** Picture of the small windows: the shared screen with the camera in its corner, or the camera. */
  const smallStage = (cam: React.RefObject<HTMLVideoElement | null>, screen: React.RefObject<HTMLVideoElement | null>) => (
    <>
      <video ref={screen} autoPlay playsInline muted className={hasRemoteScreen ? 'w-full h-full object-contain' : 'hidden'} />
      <video ref={cam} autoPlay playsInline muted
        className={!showRemoteVideo ? 'hidden' : hasRemoteScreen ? 'absolute bottom-2 end-2 w-1/4 aspect-[4/3] rounded-lg border border-white/30 object-cover shadow-lg' : 'w-full h-full object-cover'} />
      {!showRemoteVideo && !hasRemoteScreen && (
        <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-400">
          {t(language, hasRemoteVideo ? 'core.cameraOff' : 'core.waitingForVideo')}
        </div>
      )}
    </>
  );

  const remoteAudio = <audio ref={remoteAudioRef} autoPlay muted={held} className="hidden" />;

  if (held) return remoteAudio;

  // Floating popup outside the app (desktop app hidden, minimised or behind other windows).
  const popup = popupRoot && createPortal(
    <div className="h-screen w-screen flex flex-col overflow-hidden select-none" style={{ background: 'var(--bg-surface-elevated)', ...dragRegion }}>
      {hasStage && <div className="relative flex-1 bg-black min-h-0">{smallStage(popupVideoRef, popupScreenRef)}</div>}
      {callBar(
        <button onClick={openApp} className="btn-icon btn-sm" title={t(language, 'core.openApp')} aria-label={t(language, 'core.openApp')}>
          <AppWindow className="w-3.5 h-3.5" />
        </button>,
      )}
    </div>,
    popupRoot,
  );

  if (!expanded) {
    return (
      <>
        {remoteAudio}
        {popup}
        <div ref={smallRef} style={smallDrag.style} className={`fixed bottom-4 end-4 z-[1090] ${pcRec === 'on' ? 'w-[28rem]' : 'w-[22rem]'} max-w-[calc(100vw-1rem)] glass-panel-elevated`} role="status" aria-live="polite">
          <div {...smallDrag.handlers} className="cursor-move select-none touch-none" title={t(language, 'core.dragCall')}>
            {hasStage && <div className="relative aspect-video bg-black rounded-t-xl overflow-hidden">{smallStage(remoteVideoRef, remoteScreenRef)}</div>}
            {callBar(
              <>
                {profWithStudent && pcRec === 'on' && (
                  <button onClick={handleToggleStudentRec} aria-pressed={studentRec === 'paused'} className="btn-icon btn-sm"
                    title={t(language, studentRec === 'paused' ? 'recContinue' : 'recPause')} aria-label={t(language, studentRec === 'paused' ? 'recContinue' : 'recPause')}>
                    {studentRec === 'paused' ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  </button>
                )}
                {profWithStudent && (
                  <button onClick={handleTogglePcRec} disabled={pcRecDisabled} aria-pressed={pcRec === 'on'} className={`btn-icon btn-sm ${pcRec === 'on' ? '!text-red-300 !border-red-500/40' : ''}`}
                    title={pcRec === 'on' ? tf(language, 'core.pcRecStop', { time: '' }).trim() : t(language, 'core.pcRecStart')} aria-label={pcRec === 'on' ? tf(language, 'core.pcRecStop', { time: '' }).trim() : t(language, 'core.pcRecStart')}>
                    {pcRec === 'on' ? <Square className="w-3.5 h-3.5" /> : <CircleDot className="w-3.5 h-3.5 text-red-400" />}
                  </button>
                )}
                {canFloat && (
                  <button onClick={handleFloat} aria-pressed={floating} className="btn-icon btn-sm" title={t(language, 'core.floatCallTip')} aria-label={t(language, 'core.floatCall')}>
                    <PictureInPicture2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button onClick={() => setExpanded(true)} className="btn-icon btn-sm" title={t(language, 'core.expandCall')} aria-label={t(language, 'core.expandCall')}>
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </>,
            )}
          </div>
          {profWithStudent && call.peerCabin && (
            <div className="px-3 pb-2.5 flex flex-col items-end gap-2">
              {tracksBtn}
              <CallMediaPanel inline cabin={call.peerCabin} language={language} openRef={filesOpenRef} onPlayingChange={onLabFilePlaying} onLead={onLead} />
            </div>
          )}
        </div>
      </>
    );
  }

  return (
    <div className={`modal-backdrop z-[1050] ${full ? 'whole-screen' : ''} ${resting ? 'cursor-none' : ''}`}>
      {remoteAudio}
      {popup}
      <div ref={callBoxRef} className={full ? 'w-full h-full flex flex-col overflow-hidden relative' : 'glass-panel-elevated w-full max-w-4xl max-h-[calc(100vh-1rem)] flex flex-col overflow-hidden relative'}>
        <div data-bar className={`shrink-0 px-5 py-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-3 ${barCls}`}>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-base font-semibold text-white truncate">{call.peerName}</h3>
              {call.peerCabin && (
                <span className="text-xs text-slate-400">
                  {tf(language, 'core.cabinN', { n: String(call.peerCabin).padStart(2, '0') })}
                </span>
              )}
            </div>
            <p className="text-sm text-slate-400 flex items-center gap-2 mt-0.5">
              <span className={`w-2 h-2 rounded-full ${status === 'connected' ? 'bg-emerald-400' : 'bg-amber-400'}`} />
              {statusText} • {fmt(duration)}
              {recordedNote}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="status-badge status-online">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden /> <span>{t(language, 'core.privateConnection')}</span>
            </span>
            {canFloat && (
              <button onClick={handleFloat} aria-pressed={floating} title={t(language, 'core.floatCallTip')} className="btn-outline btn-sm">
                <PictureInPicture2 className="w-3.5 h-3.5" aria-hidden /><span>{t(language, 'core.floatCall')}</span>
              </button>
            )}
            <button onClick={toggleFull} aria-pressed={full} title={t(language, full ? 'core.exitFullscreen' : 'core.fullscreenTip')} className="btn-outline btn-sm">
              {full ? <Shrink className="w-3.5 h-3.5" aria-hidden /> : <Fullscreen className="w-3.5 h-3.5" aria-hidden />}<span>{t(language, full ? 'core.exitFullscreen' : 'core.fullscreen')}</span>
            </button>
            <button onClick={() => setExpanded(false)} className="btn-icon" title={t(language, 'core.collapseCall')} aria-label={t(language, 'core.collapseCall')}>
              <Minimize2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {heldCalls.map((h) => (
          <div key={h.roomId} data-bar className={barCls}><div className="px-5 py-2.5 border-b border-amber-500/25 bg-amber-500/10 flex items-center gap-3">
            <Pause className="w-4 h-4 text-amber-300 shrink-0" aria-hidden />
            <span className="text-sm text-amber-100 min-w-0 flex-1 truncate">
              {t(language, 'core.onHold')}: <strong>{h.peerName}</strong>
              {h.peerCabin ? ` · ${tf(language, 'core.cabinN', { n: String(h.peerCabin).padStart(2, '0') })}` : ''}
            </span>
            <button onClick={() => onSwitchCall?.(h.roomId)} className="btn-outline btn-sm">
              <PhoneForwarded className="w-3.5 h-3.5" aria-hidden /><span>{t(language, 'core.switchCall')}</span>
            </button>
          </div></div>
        ))}
        {profWithStudent && studentRec !== 'off' && (
          <div data-bar className={`px-5 py-2.5 border-b border-white/10 flex items-center gap-3 ${barCls}`} role="status">
            {studentRec === 'on' ? <span className="rec-dot shrink-0" /> : <Pause className="w-4 h-4 text-amber-300 shrink-0" aria-hidden />}
            <span className="text-sm text-slate-200 min-w-0 flex-1">{t(language, studentRec === 'paused' ? 'core.studentRecPaused' : pcRec !== 'off' ? 'core.pcRecBoth' : 'core.studentRecording')}</span>
            <button onClick={handleToggleStudentRec} className="btn-outline btn-sm">
              {studentRec === 'on' ? <Pause className="w-3.5 h-3.5" aria-hidden /> : <Mic className="w-3.5 h-3.5" aria-hidden />}<span>{t(language, studentRec === 'on' ? 'recPause' : 'recContinue')}</span>
            </button>
          </div>
        )}

        {/* Gives way on small screens, so the buttons below always stay visible. */}
        <div onDoubleClick={(e) => { if (!(e.target as Element).closest('button')) toggleFull(); }}
          className={`bg-black flex items-center justify-center overflow-hidden ${full ? 'absolute inset-0' : 'relative h-[min(62vh,36rem)] min-h-0 shrink'}`}>
          {/* Peer camera + voice (stays mounted so audio keeps playing) */}
          <video
            ref={remoteVideoRef}
            autoPlay playsInline muted
            {...(screenMain ? pipDrag.handlers : {})} style={screenMain ? pipDrag.style : undefined}
            className={`${screenMain ? pipCls : cameraFills ? 'w-full h-full object-cover object-[50%_35%]' : mainCls} ${showRemoteVideo ? 'block' : 'hidden'}`}
          />
          {/* Shared screen */}
          <video
            ref={remoteScreenRef}
            autoPlay playsInline muted
            {...(screenMain ? {} : pipDrag.handlers)} style={screenMain ? undefined : pipDrag.style}
            className={hasRemoteScreen ? (screenMain ? mainCls : pipCls) : 'hidden'}
          />
          {screenUnavailable && (
            <div className={`absolute ${full ? 'top-24' : 'top-4'} inset-x-4 z-30 flex justify-center pointer-events-none`}>
              <span className="text-xs text-amber-100 bg-black/75 border border-amber-500/40 rounded-lg px-3 py-1.5">{t(language, 'core.studentScreenUnavailable')}</span>
            </div>
          )}
          {wantScreen && !hasRemoteScreen && !screenUnavailable && (
            <div className={`absolute ${full ? 'top-24' : 'top-4'} inset-x-4 z-30 flex justify-center pointer-events-none`}>
              <span className="text-xs text-slate-200 bg-black/75 rounded-lg px-3 py-1.5">{t(language, 'core.studentScreenLoading')}</span>
            </div>
          )}
          {hasRemoteScreen && showRemoteVideo && (
            <button onClick={() => setScreenIsMain((v) => !v)}
              className={`absolute ${full ? 'top-24' : 'top-4'} right-4 z-30 btn-outline btn-sm bg-black/70 ${resting ? 'invisible' : ''}`}>
              <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden />
              <span>{screenIsMain ? t(language, 'showCamera') : t(language, 'showScreen')}</span>
            </button>
          )}
          {!hasRemoteScreen && !showRemoteVideo && (
            <div className="absolute inset-0 flex flex-col items-center justify-center media-empty p-12 text-center">
              <span className="media-empty-icon mb-4 !w-20 !h-20 !rounded-full">
                {call.callType === 'AUDIO' ? <Phone className="w-8 h-8" aria-hidden /> : <VideoOff className="w-8 h-8" aria-hidden />}
              </span>
              <h3 className="media-empty-title text-lg">{call.peerName}</h3>
              <p className="media-empty-sub text-sm mt-1">
                {call.callType === 'AUDIO' ? t(language, 'core.voiceCall') : t(language, hasRemoteVideo ? 'core.cameraOff' : 'core.waitingForVideo')}
              </p>
            </div>
          )}
          <div ref={ownTileRef} {...ownDrag.handlers} style={ownDrag.style} title={t(language, 'core.dragCall')}
            className={`absolute ${full ? 'bottom-24 max-2xl:bottom-36' : 'bottom-4'} end-4 w-44 h-32 rounded-xl media-empty ring-1 ring-white/20 overflow-hidden shadow-lg z-10 cursor-move select-none touch-none`}>
            {(isVideoOff || call.callType === 'AUDIO') && !isScreenSharing && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
                <span className="media-empty-icon is-sm is-muted"><VideoOff className="w-4 h-4" aria-hidden /></span>
                <span className="media-empty-sub text-[11px]">{t(language, 'core.stageNoCamera')}</span>
              </div>
            )}
            <video ref={localVideoRef} autoPlay playsInline muted className={`relative w-full h-full object-cover ${(isVideoOff || call.callType === 'AUDIO') && !isScreenSharing ? 'opacity-0' : ''}`} />
            <div className="absolute bottom-1.5 left-2 right-2 flex items-center justify-between pointer-events-none">
              <span className="text-[11px] font-medium text-white bg-black/70 px-1.5 py-0.5 rounded truncate max-w-[90px]">{currentUser.name}</span>
              <span className={`text-[11px] px-1.5 rounded font-medium ${isMuted ? 'bg-red-500 text-white' : 'bg-black/70 text-slate-200'}`}>
                {isMuted ? t(language, 'core.muted') : tileIsScreen ? t(language, 'core.screen') : t(language, 'core.you')}
              </span>
            </div>
          </div>
        </div>

        {/* A running recording stays in sight while the bars are away. */}
        {resting && (recordedNote || recStart !== null) && (
          <div className="absolute top-3 inset-x-0 z-30 flex justify-center text-xs pointer-events-none">
            <span className="bg-black/70 rounded-lg px-3 py-1.5">
              {recordedNote || <span className="inline-flex items-center gap-1.5 text-red-300"><span className="rec-dot shrink-0" />{t(language, 'core.callBeingRecorded')}</span>}
            </span>
          </div>
        )}

        <div data-bar className={`shrink-0 px-5 py-4 border-t border-white/10 flex flex-wrap items-center justify-center gap-2 ${full ? 'mt-auto' : ''} ${barCls}`}>
          {canMute && (
            <button onClick={handleToggleMute} title={t(language, isMuted ? 'core.unmute' : 'core.mute')} aria-pressed={isMuted} className="btn-outline">
              {isMuted ? <MicOff className="w-4 h-4 text-red-400" aria-hidden /> : <Mic className="w-4 h-4" aria-hidden />}<span>{t(language, isMuted ? 'core.unmute' : 'core.mute')}</span>
            </button>
          )}
          <MicSettings language={language} className="btn-outline" panelClassName="start-0 bottom-full mb-2" />
          {isVideoCall && ( // a voice call has no camera to turn on
            <button onClick={handleToggleVideo} title={t(language, isVideoOff ? 'core.turnCameraOn' : 'core.turnCameraOff')} aria-pressed={isVideoOff} className="btn-outline">
              {isVideoOff ? <VideoOff className="w-4 h-4 text-red-400" aria-hidden /> : <Video className="w-4 h-4" aria-hidden />}<span>{t(language, isVideoOff ? 'core.cameraOffLabel' : 'core.cameraOnLabel')}</span>
            </button>
          )}
          <button onClick={handleToggleScreenShare} disabled={(!isScreenSharing && status !== 'connected') || sendingAutoScreen}
            title={t(language, 'core.shareScreenTip')} aria-pressed={isScreenSharing}
            className="btn-outline">
            {isScreenSharing ? <ScreenShareOff className="w-4 h-4" aria-hidden /> : <ScreenShare className="w-4 h-4" aria-hidden />}<span>{t(language, isScreenSharing ? 'core.stopSharing' : 'core.shareScreen')}</span>
          </button>
          {profWithStudent && (
            <button onClick={handleToggleStudentScreen} disabled={status !== 'connected' && !wantScreen}
              title={t(language, wantScreen ? 'core.hideStudentScreen' : 'core.viewStudentScreen')} aria-pressed={wantScreen} className="btn-outline">
              <Monitor className="w-4 h-4" aria-hidden /><span>{t(language, wantScreen ? 'core.hideStudentScreen' : 'core.viewStudentScreen')}</span>
            </button>
          )}
          {profWithStudent && call.peerCabin && <CallMediaPanel cabin={call.peerCabin} language={language} openRef={filesOpenRef} onPlayingChange={onLabFilePlaying} onLead={onLead} />}
          {tracksBtn}
          {canRecord && (
            <button onClick={recStart === null ? startRecordingCall : stopCallRecording} disabled={status !== 'connected' && recStart === null}
              title={t(language, 'core.recordCallTip')} aria-pressed={recStart !== null} className={recStart === null ? 'btn-outline' : 'btn-danger'}>
              {recStart === null ? <CircleDot className="w-4 h-4 text-red-400" aria-hidden /> : <Square className="w-4 h-4" aria-hidden />}
              <span>{recStart === null ? t(language, 'staff.monRecord') : tf(language, 'staff.monStop', { time: fmt(duration - recStart) })}</span>
            </button>
          )}
          {profWithStudent && (
            <button onClick={handleTogglePcRec} disabled={pcRecDisabled}
              title={t(language, 'core.pcRecTip')} aria-pressed={pcRec === 'on'} className={pcRec === 'on' ? 'btn-danger' : 'btn-outline'}>
              {pcRec === 'on' ? <Square className="w-4 h-4" aria-hidden /> : <CircleDot className="w-4 h-4 text-red-400" aria-hidden />}
              <span>{pcRec === 'on' ? tf(language, 'core.pcRecStop', { time: fmt(duration - pcRecStart) })
                : t(language, pcRec === 'starting' ? 'core.pcRecStarting' : pcRec === 'stopping' ? 'core.pcRecStopping' : 'core.pcRecStart')}</span>
            </button>
          )}
          {canHangUp && (
            <button onClick={handleHangup} title={t(language, 'core.endCall')} className="btn-hangup">
              <PhoneOff className="w-4 h-4" aria-hidden /><span>{t(language, 'core.endCall')}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
