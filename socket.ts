import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import {
  type RoomState,
  type ServerToClientEvents,
  type ClientToServerEvents,
  type Winner,
  type HandChoice,
} from '@contracts/game';

const rooms = new Map<string, RoomState>();
const socketToRoom = new Map<string, string>();
const socketToPlayer = new Map<string, 'p1' | 'p2'>();

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function createEmptyRoom(code: string): RoomState {
  return {
    code,
    p1Connected: false,
    p2Connected: false,
    p1Choice: null,
    p2Choice: null,
    p1Name: '',
    p2Name: '',
    phase: 'waiting_p2',
    winner: null,
    consequenceType: null,
    consequenceText: '',
    consequenceRevealed: false,
  };
}

function determineWinner(p1: HandChoice, p2: HandChoice): Winner {
  if (!p1 || !p2) return null;
  if (p1 === p2) return 'draw';
  if (
    (p1 === 'rock' && p2 === 'scissors') ||
    (p1 === 'paper' && p2 === 'rock') ||
    (p1 === 'scissors' && p2 === 'paper')
  ) {
    return 'p1';
  }
  return 'p2';
}

function broadcastRoomState(io: SocketIOServer, roomCode: string) {
  const room = rooms.get(roomCode);
  if (!room) return;
  io.to(roomCode).emit('room-state', room);
}

export function createSocketServer(httpServer: HttpServer) {
  const io = new SocketIOServer<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    cors: { origin: '*' },
    path: '/socket.io',
  });

  io.on('connection', (socket: Socket<ClientToServerEvents, ServerToClientEvents>) => {
    console.log('Client connected:', socket.id);

    socket.on('create-room', (playerName, callback) => {
      let code = generateRoomCode();
      while (rooms.has(code)) {
        code = generateRoomCode();
      }

      const room = createEmptyRoom(code);
      room.p1Connected = true;
      room.p1Name = playerName || 'Player 1';

      rooms.set(code, room);
      socketToRoom.set(socket.id, code);
      socketToPlayer.set(socket.id, 'p1');
      socket.join(code);

      callback({ code });
      broadcastRoomState(io, code);
    });

    socket.on('join-room', ({ code, playerName }, callback) => {
      const normalizedCode = code.toUpperCase().trim();
      const room = rooms.get(normalizedCode);

      if (!room) {
        callback({ error: 'Room not found. Check the code and try again.' });
        return;
      }

      if (room.p2Connected) {
        callback({ error: 'Room is full. Only 2 players allowed.' });
        return;
      }

      room.p2Connected = true;
      room.p2Name = playerName || 'Player 2';
      room.phase = 'p1_select';

      socketToRoom.set(socket.id, normalizedCode);
      socketToPlayer.set(socket.id, 'p2');
      socket.join(normalizedCode);

      callback({ success: true as const });
      io.to(normalizedCode).emit('player-joined', room.p2Name);
      broadcastRoomState(io, normalizedCode);
    });

    socket.on('make-choice', (choice) => {
      const roomCode = socketToRoom.get(socket.id);
      const player = socketToPlayer.get(socket.id);
      if (!roomCode || !player) return;

      const room = rooms.get(roomCode);
      if (!room) return;

      if (player === 'p1') {
        room.p1Choice = choice;
        room.phase = 'p2_select';
      } else {
        room.p2Choice = choice;
        room.phase = 'reveal';
      }

      broadcastRoomState(io, roomCode);
    });

    socket.on('reveal-complete', () => {
      const roomCode = socketToRoom.get(socket.id);
      if (!roomCode) return;

      const room = rooms.get(roomCode);
      if (!room) return;

      room.winner = determineWinner(room.p1Choice, room.p2Choice);
      room.phase = 'reveal_result';

      broadcastRoomState(io, roomCode);
    });

    socket.on('set-consequence-type', (type) => {
      const roomCode = socketToRoom.get(socket.id);
      if (!roomCode) return;

      const room = rooms.get(roomCode);
      if (!room) return;

      room.consequenceType = type;
      room.phase = 'write_consequence';

      broadcastRoomState(io, roomCode);
    });

    socket.on('set-consequence-text', (text) => {
      const roomCode = socketToRoom.get(socket.id);
      if (!roomCode) return;

      const room = rooms.get(roomCode);
      if (!room) return;

      room.consequenceText = text;
      room.consequenceRevealed = true;
      room.phase = 'show_consequence';

      broadcastRoomState(io, roomCode);
    });

    socket.on('reset-game', () => {
      const roomCode = socketToRoom.get(socket.id);
      if (!roomCode) return;

      const room = rooms.get(roomCode);
      if (!room) return;

      room.p1Choice = null;
      room.p2Choice = null;
      room.winner = null;
      room.consequenceType = null;
      room.consequenceText = '';
      room.consequenceRevealed = false;
      room.phase = 'p1_select';

      broadcastRoomState(io, roomCode);
    });

    socket.on('disconnect', () => {
      const roomCode = socketToRoom.get(socket.id);
      const player = socketToPlayer.get(socket.id);

      if (roomCode && player) {
        const room = rooms.get(roomCode);
        if (room) {
          if (player === 'p1') {
            room.p1Connected = false;
            io.to(roomCode).emit('player-left', room.p1Name);
          } else {
            room.p2Connected = false;
            io.to(roomCode).emit('player-left', room.p2Name);
          }

          // Clean up empty rooms after 5 minutes
          if (!room.p1Connected && !room.p2Connected) {
            rooms.delete(roomCode);
          } else {
            broadcastRoomState(io, roomCode);
          }
        }
      }

      socketToRoom.delete(socket.id);
      socketToPlayer.delete(socket.id);
      console.log('Client disconnected:', socket.id);
    });
  });

  return io;
}
