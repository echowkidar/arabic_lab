import { useSyncExternalStore } from 'react';
import { io, Socket } from 'socket.io-client';
import { SERVER_URL, emitAuthFailure } from './api';

const SOCKET_URL = SERVER_URL || (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5000');

let activeUserSession: { id: string; role: string; cabinNumber?: number | null; name: string } | null = null;
export const connectedRole = () => activeUserSession?.role ?? null;

function authToken(): string {
  try {
    return localStorage.getItem('arabic_lab_token') || '';
  } catch {
    return '';
  }
}

export const socket: Socket = io(SOCKET_URL, {
  autoConnect: false,
  // Never give up: a page has to come back by itself, however long the server was away.
  // The wait grows from 1 s to a longest one that every page draws for itself. The library
  // stops being random once it gets there, and all the cabins must not knock at the same moment.
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000 + Math.random() * 5000,
  // JWT is verified server-side (socket middleware). Role/cabin are taken from
  // the token, never trusted from the client - this protects monitoring data.
  auth: (cb) => cb({ token: authToken() }),
});

socket.on('connect', () => {
  console.log('⚡ Classroom signaling socket connected:', socket.id);
  if (activeUserSession) {
    socket.emit('register-session', {
      userId: activeUserSession.id,
      role: activeUserSession.role,
      cabinNumber: activeUserSession.cabinNumber,
      name: activeUserSession.name,
    });
  }
});

// The server hangs up on a cabin that loses its licence, and socket.io then stays away by itself:
// come back, to wait there for the next key. (A revoked session has signed out by now.)
socket.on('disconnect', (reason) => {
  if (reason !== 'io server disconnect') return;
  window.setTimeout(() => { if (activeUserSession && !socket.connected) socket.connect(); }, 1000 + Math.random() * 2000);
});

socket.on('connect_error', (err) => {
  console.warn('Signaling socket connect error:', err?.message || err);
  const msg = String(err?.message || '');
  // Refused, so the socket does not try again: back to the login page.
  if (msg.includes('AUTH_DISABLED')) emitAuthFailure('DISABLED');
  else if (msg.includes('AUTH_INVALID') || msg.includes('AUTH_REQUIRED')) emitAuthFailure('ENDED');
});

// Server kicked this session (account disabled, password changed or reset, cabin changed).
socket.on('session:revoked', (d: { reason?: string }) => {
  emitAuthFailure(d?.reason === 'DISABLED' || d?.reason === 'PASSWORD_CHANGED' ? d.reason : 'ENDED');
});

const onConnectionChange = (changed: () => void) => {
  socket.on('connect', changed);
  socket.on('disconnect', changed);
  return () => { socket.off('connect', changed); socket.off('disconnect', changed); };
};
/** Is this page connected to the lab server right now? If not, it is trying again. */
export const useConnected = () => useSyncExternalStore(onConnectionChange, () => socket.connected);

/** Use a freshly issued JWT for this and every future (re)connect. */
export function updateSocketToken(token: string) {
  (socket.auth as any) = { token };
}

export function connectSocket(user: { id: string; role: string; cabinNumber?: number | null; name: string }) {
  activeUserSession = user;
  // Refresh auth token on (re)connect
  (socket.auth as any) = (cb: (d: any) => void) => cb({ token: authToken() });
  if (!socket.connected) {
    socket.connect();
  } else {
    socket.emit('register-session', {
      userId: user.id,
      role: user.role,
      cabinNumber: user.cabinNumber,
      name: user.name,
    });
  }
}

export function disconnectSocket() {
  activeUserSession = null;
  socket.disconnect(); // also cancels pending reconnect attempts
}
