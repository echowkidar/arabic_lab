import React, { useState, useEffect, useRef } from 'react';
import { User, Cabin, Recording, ActiveCall, Language } from './types';
import { Navbar } from './components/Navbar';
import { CabinCard } from './components/CabinCard';
import { SilentMonitorModal } from './components/SilentMonitorModal';
import { BroadcastStudioModal } from './components/BroadcastStudioModal';
import { CallModal } from './components/CallModal';
import { IncomingCallToast } from './components/IncomingCallToast';
import { MediaLibraryModal } from './components/professor/MediaLibraryModal';
import { TeacherDocViewer } from './components/professor/TeacherDocViewer';
import { LiveTracksModal } from './components/professor/LiveTracksModal';
import { SubmissionsModal } from './components/professor/SubmissionsModal';
import { t, tf } from './i18n';
import { RecordingsModal } from './components/RecordingsModal';
import { AdminModal } from './components/AdminModal';
import { HelpModal } from './components/HelpModal';
import { GridViewMenu, loadGridPrefs, saveGridPrefs, useEffectiveCols, GridPrefs } from './components/GridViewMenu';
import { StudentCabinView } from './components/StudentCabinView';
import { LockedCabin } from './components/student/LockedCabin';
import { OwnerConsole } from './components/owner/OwnerConsole';
import { LicenseModal } from './components/professor/LicenseModal';
import { LoginView } from './components/LoginView';
import { countPendingWork, fetchCabins, fetchRecordings, getMe, onAuthFailure, PendingWork, refreshAuthToken, tokenIssuedAt, AuthFailureReason } from './services/api';
import { StudentRecording } from './types';
import { socket, connectSocket, disconnectSocket, updateSocketToken } from './services/socket';
import { callLine, noteOtherSide, watchCalls } from './services/callLine';
import { callSession, reviveSignalling } from './services/rtcEngine';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { ConnectionBadge } from './components/common/ConnectionBadge';
import { holdRefresh, startAutoRefresh } from './services/autoRefresh';
import { askNotificationPermissionOnGesture, registerCallWorker } from './services/callNotify';
import { Search, Video, Hand, KeyRound } from 'lucide-react';

const NO_WORK: PendingWork = { recordings: 0, practice: 0 };

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(localStorage.getItem('arabic_lab_token'));
  const [cabins, setCabins] = useState<Cabin[]>([]);
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [language, setLanguageState] = useState<Language>(() => {
    try { const v = localStorage.getItem('arabic_lab_lang'); return v === 'ar' || v === 'ur' ? v : 'en'; } catch { return 'en'; }
  });
  // The desktop app shows its own start screen in this language, before this page is there.
  useEffect(() => { try { (window as any).electronAPI?.setLanguage?.(language); } catch { /* browser or older desktop build */ } }, [language]);
  const setLanguage = (l: Language) => { setLanguageState(l); try { localStorage.setItem('arabic_lab_lang', l); } catch { /* noop */ } };
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' || language === 'ur' ? 'rtl' : 'ltr';
  }, [language]);

  const [activeMonitorCabin, setActiveMonitorCabin] = useState<Cabin | null>(null);
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [mediaOpen, setMediaOpen] = useState(false);
  const [mediaTargetCabins, setMediaTargetCabins] = useState<number[] | undefined>();
  const openMediaFor = (n?: number) => { setMediaTargetCabins(n != null ? [n] : undefined); setMediaOpen(true); };
  const [submissionsOpen, setSubmissionsOpen] = useState(false);
  const [pendingWork, setPendingWork] = useState<PendingWork>(NO_WORK);
  const pendingAskRef = useRef(0);
  const [submissionToast, setSubmissionToast] = useState<StudentRecording | null>(null);
  const [recordingsOpen, setRecordingsOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [licenseOpen, setLicenseOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [watchingBroadcast, setWatchingBroadcast] = useState(false);
  // The last call is the one in front; the professor's earlier ones wait on hold.
  const [calls, setCalls] = useState<ActiveCall[]>([]);
  const activeCall = calls[calls.length - 1] || null;
  const dropCall = (roomId: string) => setCalls((prev) => (prev.some((c) => c.roomId === roomId) ? prev.filter((c) => c.roomId !== roomId) : prev));
  const [incomingCall, setIncomingCall] = useState<any | null>(null);
  const incomingCallRef = useRef<any | null>(null);
  incomingCallRef.current = incomingCall;
  const userRef = useRef<User | null>(null);
  userRef.current = user;
  const activeCallRef = useRef<ActiveCall | null>(null);
  activeCallRef.current = activeCall;
  const callsRef = useRef<ActiveCall[]>([]);
  callsRef.current = calls;
  const langRef = useRef(language);
  langRef.current = language;
  const [callNotice, setCallNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const showCallNotice = (msg: string) => {
    setCallNotice(msg);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setCallNotice(null), 5000);
  };

  // Session-ended / disabled notice (also shown on the login screen).
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const authNoticeTimerRef = useRef<number | null>(null);
  const showAuthNotice = (reason: AuthFailureReason) => {
    setAuthNotice(t(langRef.current, reason === 'DISABLED' ? 'core.accountDisabled' : reason === 'PASSWORD_CHANGED' ? 'core.passwordChanged' : 'core.sessionEnded'));
    if (authNoticeTimerRef.current) clearTimeout(authNoticeTimerRef.current);
    authNoticeTimerRef.current = window.setTimeout(() => setAuthNotice(null), 15000);
  };

  // Outgoing call that nobody answers: stop ringing after 45s.
  useEffect(() => {
    if (!activeCall || !activeCall.isCaller || activeCall.accepted) return;
    const roomId = activeCall.roomId;
    const timer = window.setTimeout(() => {
      if (activeCallRef.current?.roomId !== roomId || activeCallRef.current.accepted) return;
      socket.emit('call-ended', { roomId });
      dropCall(roomId);
      showCallNotice(t(langRef.current, 'core.noAnswer'));
    }, 45000);
    return () => clearTimeout(timer);
  }, [activeCall?.roomId, activeCall?.accepted]);
  const [raisedHandsAlert, setRaisedHandsAlert] = useState<{ cabinNumber: number; studentName: string }[]>([]);
  // Dismissed from the banner while the hand is still up: a new snapshot must not bring it back.
  const dismissedHandsRef = useRef(new Set<number>());
  const dismissHands = () => {
    raisedHandsAlert.forEach((h) => dismissedHandsRef.current.add(Number(h.cabinNumber)));
    setRaisedHandsAlert([]);
  };

  const [filterType, setFilterType] = useState<'ALL' | 'ONLINE' | 'SPEAKING' | 'HANDS' | 'INCALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  // Professor's dashboard layout: cards per row and which cabins are shown (saved per computer).
  const [gridPrefs, setGridPrefsState] = useState<GridPrefs>(() => loadGridPrefs());
  const setGridPrefs = (p: GridPrefs) => { setGridPrefsState(p); saveGridPrefs(p); };
  const effectiveCols = useEffectiveCols(gridPrefs.cols);
  // Fit-to-screen: with 6 or fewer cabins the cards grow to fill the whole screen.
  const gridRef = useRef<HTMLElement | null>(null);
  const [viewport, setViewport] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const [gridTop, setGridTop] = useState(260);
  useEffect(() => {
    // Only store a value when it really changed - setting a new object on every
    // render caused an endless render loop ("Maximum update depth exceeded").
    const measure = () => {
      const w = window.innerWidth, h = window.innerHeight;
      setViewport((v) => (v.w === w && v.h === h ? v : { w, h }));
      if (gridRef.current) {
        const top = Math.round(gridRef.current.getBoundingClientRect().top + window.scrollY);
        setGridTop((t) => (Math.abs(t - top) < 2 ? t : top));
      }
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  });

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    let retryTimer: number | undefined;
    const attempt = () => {
      getMe()
        .then((res) => { if (!cancelled) { setUser(res.user); if (res.user.role !== 'OWNER') connectSocket(res.user); } })
        .catch((e: any) => {
          if (cancelled) return;
          if (e?.status === 401 || e?.status === 403) {
            // The server rejected the token: only now is a re-login really needed.
            localStorage.removeItem('arabic_lab_token'); setUser(null); setToken(null);
            showAuthNotice(e?.code === 'ACCOUNT_DISABLED' ? 'DISABLED' : 'ENDED');
          } else {
            // Network not up yet (desktop app often starts first): keep trying.
            retryTimer = window.setTimeout(attempt, 5000);
          }
        });
    };
    attempt();
    return () => { cancelled = true; if (retryTimer) clearTimeout(retryTimer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Keep the JWT fresh: on start if older than 12 h, then every 6 h. After an outage it is looked
  // at again: a refresh may have been missed, and the login would end soon after the return.
  useEffect(() => {
    if (!user) return;
    const doRefresh = async () => {
      try {
        const r = await refreshAuthToken();
        localStorage.setItem('arabic_lab_token', r.token);
        updateSocketToken(r.token);
      } catch { /* a real 401 is handled by the auth-failure bus; network errors retry next cycle */ }
    };
    const refreshIfOld = () => {
      const iat = tokenIssuedAt(localStorage.getItem('arabic_lab_token'));
      if (iat && Date.now() / 1000 - iat > 12 * 3600) void doRefresh();
    };
    refreshIfOld();
    const id = window.setInterval(doRefresh, 6 * 3600 * 1000);
    socket.on('connect', refreshIfOld);
    return () => { clearInterval(id); socket.off('connect', refreshIfOld); };
  }, [user?.id]);

  /** Professor or admin. The owner of the app is neither staff nor a cabin. */
  const isStaff = user?.role === 'PROFESSOR' || user?.role === 'ADMIN';
  /** A cabin PC that no licence key covers: it signs in and waits. */
  const cabinLocked = user?.role === 'STUDENT' && user.licensed === false;
  const cabinsAskRef = useRef(0);

  /** The cabin with what the server just said about it over the live connection. */
  const withLive = (c: Cabin, u: any): Cabin => {
    if (!u || c.licensed === false) return c;
    const isOnline = Boolean(u.online);
    return {
      ...c, ...u, online: isOnline,
      screenData: isOnline ? (u.screenData || c.screenData) : null,
      status: !c.student?.isActive ? 'DISABLED' : isOnline ? (u.inCall ? 'IN_CALL' : 'ONLINE') : 'OFFLINE',
    };
  };
  /** Live updates that arrived while a list of cabins was on its way: newer than that list. */
  const liveSinceAskRef = useRef(new Map<number, any>());
  const loadLabData = async () => {
    if (!user || user.role === 'OWNER' || cabinLocked) return; // the server would refuse
    const ask = ++cabinsAskRef.current;
    liveSinceAskRef.current.clear();
    try {
      const [c, r] = await Promise.all([
        fetchCabins(),
        isStaff ? fetchRecordings() : Promise.resolve([] as Recording[]),
      ]);
      if (ask !== cabinsAskRef.current) return; // a slow older answer must not win
      const live = new Map(liveSinceAskRef.current);
      setCabins(Array.from(new Map(c.map((x) => [x.cabinNumber, x])).values()).map((x) => withLive(x, live.get(x.cabinNumber))));
      setRecordings(r);
      // A cabin that is not active any more: nothing to watch, no hand to answer.
      const off = new Set(c.filter((x) => x.licensed === false).map((x) => x.cabinNumber));
      setActiveMonitorCabin((cur) => (cur && off.has(cur.cabinNumber) ? null : cur));
      setRaisedHandsAlert((prev) => (prev.some((h) => off.has(Number(h.cabinNumber))) ? prev.filter((h) => !off.has(Number(h.cabinNumber))) : prev));
    } catch (err) {
      console.warn('Data load error:', err);
    }
  };

  useEffect(() => { if (user) loadLabData(); /* eslint-disable-next-line */ }, [user]);

  // Student work waiting for the professor, recordings and practice sessions (badge on the navbar)
  const refreshPending = async () => {
    if (!isStaff) return;
    const ask = ++pendingAskRef.current;
    try {
      const work = await countPendingWork();
      if (ask === pendingAskRef.current) setPendingWork(work); // a slow older answer must not win
    } catch { /* the last number stays */ }
  };
  useEffect(() => {
    if (!isStaff) return;
    void refreshPending();
    // A whole class records at the same time: one question to the server for all news of a moment.
    let timer: number | undefined;
    const refreshSoon = () => {
      timer ??= window.setTimeout(() => { timer = undefined; void refreshPending(); }, 400);
    };
    const onNew = (d: { recording: StudentRecording }) => {
      refreshSoon(); // no "+ 1": the same recording is announced again when it is submitted
      setSubmissionToast(d.recording);
      playChime();
      window.setTimeout(() => setSubmissionToast((cur) => (cur?.id === d.recording.id ? null : cur)), 8000);
    };
    // 'connect': news during an outage never arrived.
    const news = ['submission:removed', 'submissions:changed', 'practice:submitted', 'practice:updated', 'practice:removed', 'connect'];
    socket.on('submission:new', onNew);
    news.forEach((name) => socket.on(name, refreshSoon));
    return () => { window.clearTimeout(timer); socket.off('submission:new', onNew); news.forEach((name) => socket.off(name, refreshSoon)); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const playChime = () => {
    try {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.3);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.5);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.5);
      setTimeout(() => ctx.close().catch(() => {}), 700);
    } catch { /* noop */ }
  };

  // Tell the peer we're leaving.
  const sayEnded = (c: ActiveCall) => {
    socket.emit('call-ended', {
      targetSocketId: c.peerSocketId,
      cabinNumber: c.peerCabin || user?.cabinNumber || undefined,
      roomId: c.roomId,
    });
  };
  const endAllCalls = () => { callsRef.current.forEach(sayEnded); setCalls([]); };

  const answered = (c: ActiveCall) => !c.isCaller || Boolean(c.accepted);
  /** Put a call in front. The professor's running call waits on hold; a student has one call,
   *  and a call that is still ringing is given up. */
  const bringToFront = (next: ActiveCall) => {
    const cur = activeCallRef.current;
    const leaving = cur && cur.roomId !== next.roomId && (user?.role === 'STUDENT' || !answered(cur)) ? cur : null;
    if (leaving) sayEnded(leaving);
    setCalls((prev) => [...prev.filter((c) => c.roomId !== next.roomId && c.roomId !== leaving?.roomId), next]);
  };
  const switchToCall = (roomId: string) => {
    const c = callsRef.current.find((x) => x.roomId === roomId);
    if (c) bringToFront(c);
  };

  const acceptCall = (callData: any) => {
    socket.emit('call-response', {
      accepted: true,
      callerSocketId: callData.fromSocketId,
      roomId: callData.roomId,
      responderName: user?.name || 'User',
      responderCabin: user?.cabinNumber || undefined,
    });
    bringToFront({
      roomId: callData.roomId,
      peerSocketId: callData.fromSocketId,
      peerName: callData.fromName,
      peerCabin: callData.fromCabin,
      peerRole: callData.fromRole,
      callType: callData.callType,
      isCaller: false,
    });
    // Never Monitor + call at once: the student's voice would play twice, and the
    // monitor's desktop audio would send our own voice back to us (double voice).
    setActiveMonitorCabin(null);
    setIncomingCall(null);
  };

  // Professor changed this cabin's permissions (classmate calls / sign out).
  const isStudentUser = user?.role === 'STUDENT';

  // Browser (not desktop app): get the call notification worker ready, and ask the
  // professor for notification permission on their first click so calls can be
  // answered while the browser is minimised.
  const signedIn = Boolean(user);
  useEffect(() => {
    if (!signedIn || userRef.current?.role === 'OWNER') return;
    void registerCallWorker();
    return isStudentUser ? undefined : askNotificationPermissionOnGesture();
  }, [signedIn, isStudentUser]);
  useEffect(() => {
    if (!isStudentUser) return;
    const onPerms = (data: { allowPeerCalls?: boolean; allowLogout?: boolean }) => {
      setUser((prev: any) => (prev ? { ...prev, ...data } : prev));
    };
    socket.on('cabin:permissions', onPerms);
    return () => { socket.off('cabin:permissions', onPerms); };
  }, [isStudentUser]);

  useEffect(() => {
    if (!user || user.role === 'OWNER' || cabinLocked) return;

    const onIncomingCall = (callData: any) => {
      // Student receiving a PROFESSOR call -> auto-accept (no clicking needed).
      if (user.role === 'STUDENT' && callData.fromRole === 'PROFESSOR') {
        acceptCall(callData);
        return;
      }
      // Everyone else -> small non-intrusive toast (desktop stays usable).
      // A toast that is still showing gets properly declined instead of being overwritten.
      const prevCall = incomingCallRef.current;
      if (prevCall && prevCall.roomId !== callData.roomId) {
        socket.emit('call-response', { accepted: false, callerSocketId: prevCall.fromSocketId, roomId: prevCall.roomId, responderName: user.name || 'User' });
      }
      setIncomingCall(callData);
      playChime();
    };
    socket.on('incoming-call', onIncomingCall);

    const onCallResponse = (data: { accepted: boolean; responderSocketId: string; roomId: string; responderName: string; reason?: string }) => {
      if (data.accepted) {
        setCalls((prev) => prev.map((c) => (c.roomId === data.roomId ? { ...c, peerSocketId: data.responderSocketId, accepted: true } : c)));
      } else {
        if (activeCallRef.current?.roomId === data.roomId) {
          showCallNotice(data.reason === 'NOT_ALLOWED'
            ? t(langRef.current, 'student.callNotAllowed')
            : data.reason === 'UNAVAILABLE'
            ? t(langRef.current, 'core.callUnavailable')
            : t(langRef.current, 'core.callDeclined'));
        }
        dropCall(data.roomId);
      }
    };
    socket.on('call-response-received', onCallResponse);

    const onCallEnded = (data: { roomId?: string }) => {
      // The call that waited on hold comes back to the front by itself.
      if (data?.roomId) dropCall(data.roomId);
      else setCalls((prev) => prev.slice(0, -1));
      setIncomingCall((prev: any) => (prev && data?.roomId && prev.roomId !== data.roomId ? prev : null));
    };
    socket.on('call-ended-by-peer', onCallEnded);

    // Caller hung up before we answered, or another professor already took it.
    const onCallDismiss = (data: { roomId: string }) => {
      setIncomingCall((prev: any) => (prev && prev.roomId === data?.roomId ? null : prev));
    };
    socket.on('call-dismiss', onCallDismiss);

    // The other side has lost the server. Does the call still run between the two computers?
    const onPeerLost = (data: { roomId: string }, answer?: (runs: boolean) => void) => {
      const known = callsRef.current.some((c) => c.roomId === data?.roomId);
      if (known) noteOtherSide(data.roomId, true);
      answer?.(known && callLine(data.roomId) === 'runs');
    };
    socket.on('call-peer-lost', onPeerLost);
    const onPeerBack = (data: { roomId: string; socketId: string }) => {
      if (!data?.roomId || !data.socketId) return;
      noteOtherSide(data.roomId, false);
      setCalls((prev) => prev.map((c) => (c.roomId === data.roomId ? { ...c, peerSocketId: data.socketId } : c)));
      reviveSignalling(callSession(data.roomId), data.socketId);
    };
    socket.on('call-peer-back', onPeerBack);
    const stopWatching = watchCalls(() => callsRef.current.filter(answered).map((c) => c.roomId), (roomId, how) => {
      const c = callsRef.current.find((x) => x.roomId === roomId);
      if (!c) return;
      sayEnded(c);
      dropCall(roomId);
      if (how === 'lost') showCallNotice(t(langRef.current, 'core.callDroppedReconnect'));
    });

    const onHandRaised = (data: any) => {
      if (!data || typeof data.cabinNumber === 'undefined') return;
      const n = Number(data.cabinNumber);
      playChime();
      dismissedHandsRef.current.delete(n);
      setRaisedHandsAlert((prev) => (prev.some((h) => Number(h.cabinNumber) === n) ? prev : [...prev, { ...data, cabinNumber: n }]));
      setCabins((prev) => prev.map((c) => (Number(c.cabinNumber) === n ? { ...c, handRaised: true } : c)));
    };
    socket.on('hand-raised', onHandRaised);

    const onHandLowered = (data: any) => {
      if (!data || typeof data.cabinNumber === 'undefined') return;
      const n = Number(data.cabinNumber);
      dismissedHandsRef.current.delete(n);
      setRaisedHandsAlert((prev) => prev.filter((h) => Number(h.cabinNumber) !== n));
      setCabins((prev) => prev.map((c) => (Number(c.cabinNumber) === n ? { ...c, handRaised: false } : c)));
    };
    socket.on('hand-lowered', onHandLowered);

    const onSnapshot = (snapshot: Record<number, any>) => {
      if (!snapshot || typeof snapshot !== 'object') return;
      // A hand raised while this page was away from the server is known from the snapshot only.
      const hands: { cabinNumber: number; studentName: string }[] = [];
      Object.values(snapshot).forEach((live) => {
        const n = Number(live.cabinNumber);
        if (!live.online || !live.handRaised) dismissedHandsRef.current.delete(n);
        else if (!dismissedHandsRef.current.has(n)) hands.push({ cabinNumber: n, studentName: live.studentName || '' });
      });
      setRaisedHandsAlert((prev) => {
        const kept = prev.filter((h) => {
          const live = snapshot[h.cabinNumber];
          return !live || (Boolean(live.online) && Boolean(live.handRaised));
        });
        return [...kept, ...hands.filter((h) => !kept.some((k) => Number(k.cabinNumber) === h.cabinNumber))];
      });
      setCabins((prev) => prev.map((c) => {
        const live = snapshot[c.cabinNumber];
        if (!live || c.licensed === false) return c;
        const isOnline = Boolean(live.online);
        return {
          ...c, online: isOnline,
          status: !c.student?.isActive ? 'DISABLED' : isOnline ? (live.inCall ? 'IN_CALL' : 'ONLINE') : 'OFFLINE',
          socketId: live.socketId, audioLevel: live.audioLevel || 0,
          inCall: Boolean(live.inCall), handRaised: Boolean(live.handRaised),
          screenData: live.screenData || c.screenData,
          isScreenShared: Boolean(live.isScreenShared), isWebcamActive: Boolean(live.isWebcamActive),
        };
      }));
    };
    socket.on('cabin-snapshot', onSnapshot);

    const onCabinUpdated = (u: any) => {
      if (!u || typeof u.cabinNumber !== 'number') return;
      if (u.online === false || u.handRaised === false) {
        dismissedHandsRef.current.delete(u.cabinNumber);
        setRaisedHandsAlert((prev) => prev.filter((h) => Number(h.cabinNumber) !== Number(u.cabinNumber)));
      }
      liveSinceAskRef.current.set(u.cabinNumber, u);
      setCabins((prev) => prev.map((c) => (c.cabinNumber === u.cabinNumber ? withLive(c, u) : c)));
    };
    socket.on('cabin-updated', onCabinUpdated);

    // Audio levels arrive many times a second: buffer them and flush ~4x/s.
    const levelBuf = new Map<number, number>();
    let levelTimer: number | null = null;
    const flushLevels = () => {
      levelTimer = null;
      if (levelBuf.size === 0) return;
      const batch = new Map(levelBuf);
      levelBuf.clear();
      setCabins((prev) => prev.map((c) => {
        const lvl = batch.get(c.cabinNumber);
        if (lvl === undefined || c.licensed === false) return c;
        const status = c.inCall ? 'IN_CALL' : 'ONLINE';
        if (c.audioLevel === lvl && c.online && c.status === status) return c;
        return { ...c, audioLevel: lvl, online: true, status };
      }));
    };
    const onAudioLevel = (data: { cabinNumber: number; level: number }) => {
      if (!data || typeof data.cabinNumber === 'undefined') return;
      levelBuf.set(Number(data.cabinNumber), data.level);
      if (levelTimer === null) levelTimer = window.setTimeout(flushLevels, 250);
    };
    socket.on('cabin-audio-level', onAudioLevel);

    // Socket dropped and came back: go on with the calls that the server still knows. The others are over.
    let wasDown = false;
    const onDisc = (reason: string) => { if (reason !== 'io client disconnect') wasDown = true; };
    const onReconn = () => {
      if (!wasDown) return;
      wasDown = false;
      setIncomingCall(null);
      callsRef.current.forEach((c) => {
        const over = () => {
          if (!callsRef.current.some((x) => x.roomId === c.roomId)) return;
          sayEnded(c);
          dropCall(c.roomId);
          showCallNotice(t(langRef.current, 'core.callDroppedReconnect'));
        };
        if (!answered(c)) { over(); return; }
        socket.timeout(10000).emit('call-resume', { roomId: c.roomId }, (err: Error | null, known?: { ok: boolean; peerSocketId: string }) => {
          if (err && !socket.connected) return; // away again: asked once more on the next return
          if (!known?.ok) over();
          else if (known.peerSocketId) onPeerBack({ roomId: c.roomId, socketId: known.peerSocketId });
          else noteOtherSide(c.roomId, true); // not back yet
        });
      });
    };
    socket.on('disconnect', onDisc);
    socket.on('connect', onReconn);

    const onScreenUpdate = (data: { cabinNumber: number; screenData: string }) => {
      if (!data || typeof data.cabinNumber !== 'number') return;
      setCabins((prev) => prev.map((c) => (c.cabinNumber === data.cabinNumber && c.licensed !== false ? { ...c, screenData: data.screenData, isScreenShared: true, online: true, status: c.inCall ? 'IN_CALL' : 'ONLINE' } : c)));
    };
    socket.on('cabin-screen-update', onScreenUpdate);

    return () => {
      socket.off('incoming-call', onIncomingCall); socket.off('call-response-received', onCallResponse); socket.off('call-ended-by-peer', onCallEnded); socket.off('call-dismiss', onCallDismiss);
      socket.off('call-peer-lost', onPeerLost); socket.off('call-peer-back', onPeerBack); stopWatching();
      socket.off('hand-raised', onHandRaised); socket.off('hand-lowered', onHandLowered); socket.off('cabin-snapshot', onSnapshot);
      socket.off('cabin-updated', onCabinUpdated); socket.off('cabin-audio-level', onAudioLevel); socket.off('cabin-screen-update', onScreenUpdate);
      socket.off('disconnect', onDisc); socket.off('connect', onReconn);
      if (levelTimer !== null) clearTimeout(levelTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // The number of active cabins can change at any time (a key entered or withdrawn). A page that was
  // away from the server at that moment asks again when it is back.
  const refreshUserRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (!user || user.role === 'OWNER') return;
    let stopped = false;
    let asked = 0;
    let retry: number | undefined;
    const refresh = () => {
      window.clearTimeout(retry);
      const ask = ++asked;
      getMe()
        .then(({ user: fresh }) => {
          const cur = userRef.current;
          if (stopped || ask !== asked || !cur) return;
          if (cur.licensed !== fresh.licensed || JSON.stringify(cur.lab) !== JSON.stringify(fresh.lab)) {
            if (fresh.role === 'STUDENT' && fresh.licensed === false) {
              // The cabin was switched off: give up its calls and everything it had open.
              if (socket.connected) endAllCalls(); else setCalls([]);
              setIncomingCall(null); setHelpOpen(false); setWatchingBroadcast(false); setCabins([]);
            }
            setUser(fresh);
          }
          if (!socket.connected) connectSocket(fresh);
        })
        .catch((e: { status?: number }) => {
          if (!stopped && ask === asked && e?.status !== 401 && e?.status !== 403) retry = window.setTimeout(refresh, 5000);
        });
    };
    refreshUserRef.current = refresh;
    socket.on('license:changed', refresh);
    socket.on('connect', refresh);
    return () => { stopped = true; window.clearTimeout(retry); socket.off('license:changed', refresh); socket.off('connect', refresh); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);
  // A cabin that has just become active registers again. In an effect, so that the cabin
  // screen is already listening when the server answers.
  const wasLockedRef = useRef(false);
  useEffect(() => {
    if (user && wasLockedRef.current && !cabinLocked) connectSocket(user);
    wasLockedRef.current = cabinLocked;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cabinLocked]);

  const handleLoginSuccess = (u: User, t: string) => { setUser(u); setToken(t); if (u.role !== 'OWNER') connectSocket(u); };
  const handleLogout = () => {
    endAllCalls(); disconnectSocket(); localStorage.removeItem('arabic_lab_token');
    setUser(null); setToken(null);
    // Reset everything so the next user starts clean.
    setActiveMonitorCabin(null); setIncomingCall(null);
    setRecordings([]); setCabins([]); setRaisedHandsAlert([]); dismissedHandsRef.current.clear();
    setPendingWork(NO_WORK); setSubmissionToast(null);
    setBroadcastOpen(false); setMediaOpen(false); setMediaTargetCabins(undefined); setSubmissionsOpen(false);
    setRecordingsOpen(false); setAdminOpen(false); setLicenseOpen(false); setHelpOpen(false); setWatchingBroadcast(false);
    setCallNotice(null);
  };
  // Session revoked / token expired / account disabled: sign out and say why.
  const forceLogoutRef = useRef<(r: AuthFailureReason) => void>(() => {});
  forceLogoutRef.current = (reason) => {
    if (!userRef.current && !localStorage.getItem('arabic_lab_token')) return;
    handleLogout();
    showAuthNotice(reason);
  };
  useEffect(() => onAuthFailure((r) => forceLogoutRef.current(r)), []);

  // Tell the desktop app when it must not restart for an update.
  const busy = Boolean(activeCall || activeMonitorCabin || broadcastOpen || watchingBroadcast);
  useEffect(() => {
    try { (window as any).electronAPI?.setBusy?.(busy); } catch { /* browser or older desktop build */ }
  }, [busy]);
  // Desktop app: pick up a new version of these screens while nothing is going on.
  useEffect(() => { holdRefresh('app', busy || Boolean(incomingCall)); }, [busy, incomingCall]);
  useEffect(() => startAutoRefresh(), []);

  const handleStartCall = (target: Cabin | number | 'PROFESSOR', type: 'VIDEO' | 'AUDIO') => {
    // Not kept for later either: it would ring after the return, when nobody is calling any more.
    if (!socket.connected) { showCallNotice(t(langRef.current, 'core.callNoConnection')); return; }
    if (target === 'PROFESSOR') {
      const roomId = `prof-call-${user?.cabinNumber || 1}-${Date.now()}`;
      bringToFront({ roomId, peerSocketId: '', peerName: t(langRef.current, 'core.roleProfessor'), peerRole: 'PROFESSOR', callType: type, isCaller: true });
      socket.emit('call-user-request', { fromRole: 'STUDENT', fromName: user?.name || tf(langRef.current, 'core.cabinN', { n: user?.cabinNumber || 1 }), fromCabin: user?.cabinNumber || 1, callType: type, roomId });
      return;
    }
    const cabinNum = typeof target === 'number' ? target : target.cabinNumber;
    const targetCabin = cabins.find((c) => c.cabinNumber === cabinNum);
    const waiting = user?.role !== 'STUDENT' && callsRef.current.find((c) => c.peerCabin === cabinNum);
    if (waiting) { switchToCall(waiting.roomId); return; }
    const roomId = `room-c${cabinNum}-${Date.now()}`;
    bringToFront({ roomId, peerSocketId: targetCabin?.socketId || '', peerName: targetCabin?.student?.name || tf(langRef.current, 'core.cabinN', { n: cabinNum }), peerCabin: cabinNum, peerRole: 'STUDENT', callType: type, isCaller: true });
    socket.emit('call-user-request', { fromRole: user?.role || 'PROFESSOR', fromName: user?.name || 'Professor', targetCabin: cabinNum, targetSocketId: targetCabin?.socketId, callType: type, roomId });
    if (activeMonitorCabin) setActiveMonitorCabin(null);
  };

  // A call or lecture recording is on its way to Recordings.
  const onRecordingState = (s: 'saving' | 'saved' | 'failed', saving: Parameters<typeof t>[1], saved: Parameters<typeof t>[1]) => {
    showCallNotice(t(langRef.current, s === 'saving' ? saving : s === 'saved' ? saved : 'core.callRecFailed'));
    if (s === 'saved') void loadLabData();
  };

  const rejectIncoming = () => {
    if (!incomingCall) return;
    socket.emit('call-response', { accepted: false, callerSocketId: incomingCall.fromSocketId, roomId: incomingCall.roomId, responderName: user?.name || 'User' });
    setIncomingCall(null);
  };

  if (!user) {
    return (
      <>
        <LoginView onLoginSuccess={handleLoginSuccess} language={language} onSelectLanguage={setLanguage} />
        {authNotice && (
          <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[70] px-4 py-3 rounded-lg glass-panel-elevated text-sm text-slate-100" role="alert">
            {authNotice}
          </div>
        )}
      </>
    );
  }

  if (user.role === 'OWNER') {
    return (
      <>
        <OwnerConsole user={user} language={language} onSelectLanguage={setLanguage} onLogout={handleLogout} />
        {authNotice && (
          <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[70] px-4 py-3 rounded-lg glass-panel-elevated text-sm text-slate-100" role="alert">
            {authNotice}
          </div>
        )}
      </>
    );
  }

  if (cabinLocked) {
    return <LockedCabin user={user} language={language} onSelectLanguage={setLanguage} onLogout={handleLogout} />;
  }

  const activeCabins = cabins.filter((c) => c.licensed !== false);
  /** Previous / next in the live view goes round the active cabins. */
  const stepMonitor = (step: 1 | -1) => {
    const list = [...activeCabins].sort((a, b) => a.cabinNumber - b.cabinNumber);
    if (step < 0) list.reverse();
    const from = activeMonitorCabin?.cabinNumber ?? 0;
    const next = list.find((c) => (c.cabinNumber - from) * step > 0) || list[0];
    if (next) setActiveMonitorCabin(next);
  };

  const filteredCabins = cabins.filter((c) => {
    if (gridPrefs.cabins && !gridPrefs.cabins.includes(c.cabinNumber)) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      if (!(c.student?.name?.toLowerCase().includes(q) || `cabin ${c.cabinNumber}`.includes(q) || `c-${c.cabinNumber}`.includes(q))) return false;
    }
    if (filterType === 'ONLINE') return c.online;
    if (filterType === 'SPEAKING') return c.audioLevel > 20;
    if (filterType === 'HANDS') return c.handRaised;
    if (filterType === 'INCALL') return c.inCall;
    return true;
  });

  const isRtl = language === 'ar' || language === 'ur';

  // 1 → full screen, 2 → halves, 3 → thirds, 4 → 2×2, 5–6 → 3×2 (or the professor's own column choice).
  const fitCount = filteredCabins.length;
  const AUTO_FIT_COLS: Record<number, number> = { 1: 1, 2: 2, 3: 3, 4: 2, 5: 3, 6: 3 };
  const fitCols = fitCount > 0 && fitCount <= 6 ? Math.min(effectiveCols ?? AUTO_FIT_COLS[fitCount], fitCount) : null;
  const fitRows = fitCols ? Math.ceil(fitCount / fitCols) : 0;
  const GRID_GAP = 14;
  const fitRowH = fitRows ? (viewport.h - gridTop - 20 - (fitRows - 1) * GRID_GAP) / fitRows : 0;
  const fitMode = Boolean(fitCols) && viewport.w >= 900 && fitRowH >= 340;
  const gridCols = fitMode ? fitCols : effectiveCols;
  const cardSize: 'md' | 'lg' | 'xl' = fitMode && fitCount <= 2 ? 'xl' : fitMode || (gridCols && gridCols <= 3) ? 'lg' : 'md';

  return (
    <div className={`min-h-screen p-4 md:p-6 pb-16 max-w-[1800px] mx-auto ${isRtl ? 'font-arabic' : 'font-sans'}`} dir={isRtl ? 'rtl' : 'ltr'}>
      <Navbar
        user={user} onLogout={handleLogout}
        onOpenBroadcast={user.role === 'PROFESSOR' ? () => setBroadcastOpen(true) : undefined}
        onOpenMedia={isStaff ? () => openMediaFor() : undefined}
        onOpenSubmissions={isStaff ? () => { setSubmissionsOpen(true); setSubmissionToast(null); } : undefined}
        pendingSubmissions={pendingWork.recordings + pendingWork.practice}
        onOpenRecordings={() => { setRecordingsOpen(true); void loadLabData(); }}
        onOpenAdmin={isStaff ? () => setAdminOpen(true) : undefined}
        onOpenLicense={isStaff ? () => setLicenseOpen(true) : undefined}
        onOpenHelp={() => setHelpOpen(true)}
        recordingsCount={recordings.length}
        language={language} onSelectLanguage={setLanguage}
      />

      {isStaff && <ConnectionBadge language={language} staff />}

      {isStaff && user.lab?.cabinLimit === 0 && (
        <div className="mb-4 px-4 py-3 rounded-xl bg-amber-500/10 ring-1 ring-amber-400/40 flex flex-wrap items-center justify-between gap-3" role="status">
          <span className="text-sm font-semibold text-slate-100">{t(language, 'core.noLicence')}</span>
          <button onClick={() => setLicenseOpen(true)} className="btn-primary btn-sm">
            <KeyRound className="w-3.5 h-3.5" aria-hidden />{t(language, 'core.enterLicenceKey')}
          </button>
        </div>
      )}

      {raisedHandsAlert.length > 0 && isStaff && (
        <div className="mb-4 px-4 py-3 rounded-xl bg-orange-500/10 ring-1 ring-orange-400/40 flex flex-wrap items-center justify-between gap-3" role="alert">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="flex items-center gap-2 text-sm font-semibold text-orange-200">
              <Hand className="w-4 h-4 text-orange-400" aria-hidden />
              {t(language, 'core.studentsNeedHelp')}
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {raisedHandsAlert.map((h) => (
                <button key={h.cabinNumber} title={t(language, 'core.startVideoWithStudentTip')}
                  onClick={() => { const c = cabins.find((x) => x.cabinNumber === h.cabinNumber); if (c) handleStartCall(c, 'VIDEO'); }}
                  className="btn-sm inline-flex items-center gap-1.5 rounded-md bg-orange-500 hover:bg-orange-400 text-white text-xs font-semibold">
                  <Video className="w-3.5 h-3.5" aria-hidden />
                  {tf(language, 'core.cabinN', { n: String(h.cabinNumber).padStart(2, '0') })} · {h.studentName}
                </button>
              ))}
            </div>
          </div>
          <button onClick={dismissHands} className="btn-ghost btn-sm">{t(language, 'core.dismiss')}</button>
        </div>
      )}

      {incomingCall && (
        <IncomingCallToast
          fromName={incomingCall.fromName}
          fromCabin={incomingCall.fromCabin}
          callType={incomingCall.callType}
          roomId={incomingCall.roomId}
          onAccept={() => acceptCall(incomingCall)}
          onReject={rejectIncoming}
          language={language}
          hasActiveCall={Boolean(activeCall)}
          holdsCurrent={isStaff && Boolean(activeCall && answered(activeCall))}
        />
      )}

      {submissionToast && !submissionsOpen && (
        <button
          onClick={() => {
            // Its number may still be on the way: the voice recordings open all the same.
            setPendingWork((w) => ({ ...w, recordings: w.recordings || 1 }));
            void refreshPending();
            setSubmissionsOpen(true);
            setSubmissionToast(null);
          }}
          className="fixed top-5 right-5 z-[70] w-80 text-left glass-panel-elevated p-4 hover:bg-[var(--bg-surface-hover)] transition-colors border-l-4 !border-l-emerald-400">
          <div className="text-xs font-semibold text-emerald-300">{t(language, 'newSubmission')}</div>
          <div className="text-sm font-bold text-white mt-1 truncate">
            {submissionToast.cabinNumber ? `${t(language, 'cabin')} ${String(submissionToast.cabinNumber).padStart(2, '0')} · ` : ''}{submissionToast.learner?.name}
          </div>
          <div className="text-[11px] text-slate-400 truncate">{t(language, 'rollNo')} {submissionToast.learner?.rollNo} · {submissionToast.title}</div>
        </button>
      )}

      {authNotice && (
        <div className="fixed bottom-16 left-1/2 -translate-x-1/2 z-[70] px-4 py-3 rounded-lg glass-panel-elevated text-sm text-slate-100" role="alert">
          {authNotice}
        </div>
      )}

      {callNotice && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[1100] px-4 py-3 rounded-lg glass-panel-elevated text-sm text-slate-100" role="status">
          {callNotice}
        </div>
      )}

      {user.role === 'STUDENT' ? (
        <StudentCabinView user={user} onStartCall={(t, ty) => handleStartCall(t, ty)} onBroadcastWatching={setWatchingBroadcast} inCall={Boolean(activeCall)} professorInCall={activeCall?.peerRole === 'PROFESSOR' && (!activeCall.isCaller || Boolean(activeCall.accepted))} language={language} />
      ) : (
        <main className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              {[
                { label: t(language, 'core.statCabins'), value: user.lab ? `${user.lab.cabinLimit} / ${user.lab.cabinSlots}` : activeCabins.length, tone: 'text-slate-100' },
                { label: t(language, 'core.statOnline'), value: cabins.filter((c) => c.online).length, tone: 'text-emerald-300' },
                { label: t(language, 'core.statSpeaking'), value: cabins.filter((c) => c.online && c.audioLevel > 20).length, tone: 'text-sky-300' },
                { label: t(language, 'core.statHands'), value: cabins.filter((c) => c.handRaised).length, tone: 'text-orange-300' },
              ].map((s) => (
                <div key={s.label} className="glass-panel px-3.5 py-2 flex items-baseline gap-2">
                  <span dir="ltr" className={`text-lg font-semibold tabular-nums ${s.tone}`}>{s.value}</span>
                  <span className="text-xs text-slate-400">{s.label}</span>
                </div>
              ))}
            </div>
            <div className="flex items-center flex-wrap gap-2">
              <div className="relative">
                <Search className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" aria-hidden />
                <input type="search" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t(language, 'core.searchPlaceholder')}
                  aria-label={t(language, 'core.searchCabins')}
                  className="input !ps-9 w-60" />
              </div>
              <GridViewMenu prefs={gridPrefs} onChange={setGridPrefs} language={language} count={user.lab?.cabinSlots ?? cabins.length} limit={user.lab?.cabinLimit ?? activeCabins.length} />
              <div className="segmented" role="group" aria-label={t(language, 'core.filterCabins')}>
                {(['ALL', 'ONLINE', 'SPEAKING', 'HANDS', 'INCALL'] as const).map((f) => (
                  <button key={f} type="button" aria-pressed={filterType === f} onClick={() => setFilterType(f)}>
                    {t(language, f === 'ALL' ? 'core.filterAll' : f === 'ONLINE' ? 'core.filterOnline' : f === 'SPEAKING' ? 'core.filterSpeaking' : f === 'HANDS' ? 'core.filterHands' : 'core.filterInCall')}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {cabins.length > 0 && filteredCabins.length === 0 && (
            <div className="glass-panel py-12 text-center">
              <p className="text-sm font-medium text-slate-200">{t(language, 'core.noCabinsMatch')}</p>
              <button onClick={() => { setFilterType('ALL'); setSearchQuery(''); setGridPrefs({ ...gridPrefs, cabins: null }); }} className="btn-ghost btn-sm mt-3">{t(language, 'core.showAllCabins')}</button>
            </div>
          )}

          <section ref={gridRef} className={`cabin-grid ${gridCols ? 'is-fixed' : ''}`} aria-busy={cabins.length === 0}
            style={gridCols ? ({
              gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`,
              ...(fitMode ? { gridTemplateRows: `repeat(${fitRows}, ${Math.floor(fitRowH)}px)`, gap: GRID_GAP } : {}),
            } as React.CSSProperties) : undefined}>
            {/* Loading: skeleton cards instead of an empty page */}
            {cabins.length === 0 && Array.from({ length: Math.min(10, gridPrefs.cabins?.length ?? 10) }).map((_, i) => (
              <div key={`sk-${i}`} className="glass-card p-3 space-y-3 animate-pulse" aria-hidden>
                <div className="flex items-center justify-between">
                  <div className="space-y-1.5"><div className="h-2.5 w-12 rounded bg-white/10" /><div className="h-3.5 w-24 rounded bg-white/10" /></div>
                  <div className="h-4 w-14 rounded-full bg-white/10" />
                </div>
                <div className="aspect-video rounded-lg media-empty" />
                <div className="grid grid-cols-2 gap-1.5"><div className="h-7 rounded-md bg-white/[0.06]" /><div className="h-7 rounded-md bg-white/[0.06]" /><div className="h-7 rounded-md bg-white/[0.06]" /><div className="h-7 rounded-md bg-white/[0.06]" /></div>
              </div>
            ))}
            {filteredCabins.map((cabin) => (
              <CabinCard key={cabin.cabinNumber} size={cardSize} fill={fitMode} cabin={cabin} onMonitor={(c) => setActiveMonitorCabin(c)} onCall={(c, type) => handleStartCall(c, type)} onShareFiles={(c) => openMediaFor(c.cabinNumber)} onActivate={() => setLicenseOpen(true)} language={language} />
            ))}
          </section>
        </main>
      )}

      {activeMonitorCabin && user && (
        <ErrorBoundary variant="dialog" onReset={() => setActiveMonitorCabin(null)}>
        <SilentMonitorModal
          key={`monitor-${activeMonitorCabin.cabinNumber}`}
          cabin={cabins.find((c) => c.cabinNumber === activeMonitorCabin.cabinNumber) || activeMonitorCabin}
          currentUser={user}
          onClose={() => setActiveMonitorCabin(null)}
          cabinTotal={user.lab?.cabinLimit ?? 0}
          onNextCabin={() => stepMonitor(1)}
          onPrevCabin={() => stepMonitor(-1)}
          onStartCall={(c, type) => handleStartCall(c, type)}
          onShareFiles={(c) => openMediaFor(c.cabinNumber)}
          onRecordingSaved={() => { void loadLabData(); }}
          language={language}
        />
        </ErrorBoundary>
      )}

      {broadcastOpen && <ErrorBoundary variant="dialog" onReset={() => setBroadcastOpen(false)}><BroadcastStudioModal cabinLimit={user.lab?.cabinLimit ?? 0} onRecording={(s) => onRecordingState(s, 'staff.bsRecSaving', 'staff.bsRecSaved')} studentAudioPlaying={Boolean(activeCall || activeMonitorCabin)} currentUser={user || undefined} onClose={() => setBroadcastOpen(false)} language={language} /></ErrorBoundary>}
      {mediaOpen && <ErrorBoundary variant="dialog" onReset={() => { setMediaOpen(false); setMediaTargetCabins(undefined); }}><MediaLibraryModal key={`media-${(mediaTargetCabins || []).join(',') || 'all'}`} cabins={cabins} initialCabins={mediaTargetCabins} inCall={Boolean(activeCall)} onClose={() => { setMediaOpen(false); setMediaTargetCabins(undefined); }} language={language} /></ErrorBoundary>}
      {submissionsOpen && <ErrorBoundary variant="dialog" onReset={() => { setSubmissionsOpen(false); void refreshPending(); }}><SubmissionsModal pending={pendingWork} onClose={() => { setSubmissionsOpen(false); void refreshPending(); }} language={language} /></ErrorBoundary>}
      {isStaff && <TeacherDocViewer language={language} />}
      {isStaff && (
        <LiveTracksModal language={language} callCabin={activeCall && answered(activeCall) ? activeCall.peerCabin : null}
          nameOf={(n) => cabins.find((c) => c.cabinNumber === n)?.student?.name || ''} />
      )}
      {/* key: a new call always gets a fresh CallModal (new media + peer) */}
      {/* Fixed order: moving a call's elements in the page would stop its sound. */}
      {[...calls].sort((a, b) => a.roomId.localeCompare(b.roomId)).map((c) => (
        <ErrorBoundary key={`call-${c.roomId}`} variant="dialog" onReset={() => { sayEnded(c); dropCall(c.roomId); }}>
          <CallModal call={c} currentUser={user} onEndCall={() => dropCall(c.roomId)} language={language}
            held={c !== activeCall} heldCalls={c === activeCall ? calls.slice(0, -1) : undefined} onSwitchCall={switchToCall}
            onRecording={(s) => onRecordingState(s, 'core.callRecSaving', 'core.callRecSaved')}
            onNotice={showCallNotice} />
        </ErrorBoundary>
      ))}
      {recordingsOpen && <ErrorBoundary variant="dialog" onReset={() => setRecordingsOpen(false)}><RecordingsModal recordings={recordings} onClose={() => setRecordingsOpen(false)} onRefresh={loadLabData} language={language} /></ErrorBoundary>}
      {adminOpen && <ErrorBoundary variant="dialog" onReset={() => setAdminOpen(false)}><AdminModal cabinLimit={user.lab?.cabinLimit ?? 0} online={cabins.filter((c) => c.online).length} onClose={() => setAdminOpen(false)} onChanged={() => { void loadLabData(); }} language={language} /></ErrorBoundary>}
      {licenseOpen && isStaff && <ErrorBoundary variant="dialog" onReset={() => setLicenseOpen(false)}><LicenseModal cabinLimit={user.lab?.cabinLimit ?? 0} online={cabins.filter((c) => c.online).length} language={language} onClose={() => setLicenseOpen(false)} onActivated={() => { refreshUserRef.current(); void loadLabData(); }} /></ErrorBoundary>}
      {helpOpen && <ErrorBoundary variant="dialog" onReset={() => setHelpOpen(false)}><HelpModal user={user} language={language} onClose={() => setHelpOpen(false)} /></ErrorBoundary>}
    </div>
  );
}

export default App;
