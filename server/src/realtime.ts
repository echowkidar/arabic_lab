import type { Server as SocketIOServer } from 'socket.io';

// Lets REST controllers push live notifications (new submission, grade,
// new shared material) without importing the whole socket module.
let io: SocketIOServer | null = null;

export function setRealtime(server: SocketIOServer) {
  io = server;
}

export function emitTo(room: string | string[], event: string, data: unknown) {
  if (!io) return;
  io.to(room).emit(event, data);
}

// Every room belongs to one lab. There is no room for "all professors" or "cabin 5" as such:
// that is what keeps the labs apart. A connection joins only rooms of its own lab.
export const staffRoom = (labId: string) => `lab:${labId}:staff`;
export const studentsRoom = (labId: string) => `lab:${labId}:students`;
export const cabinRoom = (labId: string, cabinNumber: number) => `lab:${labId}:cabin-${cabinNumber}`;
