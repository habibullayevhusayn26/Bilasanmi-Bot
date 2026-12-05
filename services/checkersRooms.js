import { randomBytes } from 'node:crypto';
import {
  applyCheckersMove,
  createInitialCheckersBoard,
  getLegalCheckersMoves
} from './checkers.js';

const ROOM_TTL_MS = 24 * 60 * 60 * 1000;

export class CheckersRoomError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function roomCode(value) {
  const code = String(value ?? '').replace(/\s/g, '').toUpperCase();
  if (!/^[A-F0-9]{16}$/.test(code)) {
    throw new CheckersRoomError(400, 'Xona kodi noto‘g‘ri.');
  }
  return code;
}

function playerColor(room, userId) {
  if (room.whiteId === userId) return 'w';
  if (room.blackId === userId) return 'b';
  return null;
}

function roomView(room, userId) {
  const color = playerColor(room, userId);
  return {
    code: room._id,
    status: room.status,
    board: room.board,
    turn: room.turn,
    color,
    winner: room.winner,
    captureFrom: room.captureFrom,
    moveNumber: room.moveNumber,
    version: room.version,
    lastMove: room.lastMove,
    players: {
      white: { name: room.whiteName },
      black: room.blackId ? { name: room.blackName } : null
    },
    legalMoves: room.status === 'playing' && room.turn === color
      ? getLegalCheckersMoves(room.board, room.turn, room.captureFrom)
      : []
  };
}

export function createCheckersRoomService({
  rooms,
  now = () => Date.now(),
  generateCode = () => randomBytes(8).toString('hex').toUpperCase()
}) {
  async function getRoomForPlayer(rawCode, userId) {
    const code = roomCode(rawCode);
    const room = await rooms.findOne({ _id: code });
    if (!room) throw new CheckersRoomError(404, 'Shashka xonasi topilmadi.');
    if (room.expiresAt.getTime() <= now()) {
      throw new CheckersRoomError(410, 'Xona muddati tugagan.');
    }
    if (!playerColor(room, userId)) {
      throw new CheckersRoomError(403, 'Bu shashka xonasi siz uchun emas.');
    }
    return room;
  }

  async function create(user) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const code = generateCode();
      const timestamp = new Date(now());
      const room = {
        _id: code,
        status: 'waiting',
        whiteId: user.id,
        whiteName: user.name,
        blackId: null,
        blackName: null,
        board: createInitialCheckersBoard(),
        turn: 'w',
        captureFrom: null,
        winner: null,
        moveNumber: 1,
        version: 0,
        lastMove: null,
        createdAt: timestamp,
        updatedAt: timestamp,
        expiresAt: new Date(timestamp.getTime() + ROOM_TTL_MS)
      };
      try {
        await rooms.insertOne(room);
        return roomView(room, user.id);
      } catch (error) {
        if (error.code !== 11000 || attempt === 2) throw error;
      }
    }
    throw new Error('Shashka xonasini yaratib bo‘lmadi.');
  }

  async function join(user, rawCode) {
    const code = roomCode(rawCode);
    let room = await rooms.findOne({ _id: code });
    if (!room) throw new CheckersRoomError(404, 'Shashka xonasi topilmadi.');
    if (room.expiresAt.getTime() <= now()) {
      throw new CheckersRoomError(410, 'Xona muddati tugagan.');
    }
    const existingColor = playerColor(room, user.id);
    if (existingColor) return roomView(room, user.id);
    if (room.status !== 'waiting' || room.blackId) {
      throw new CheckersRoomError(409, 'Xonaga boshqa o‘yinchi qo‘shilgan.');
    }
    if (room.whiteId === user.id) {
      throw new CheckersRoomError(409, 'O‘z xonangizga taklif havolasi orqali qo‘shila olmaysiz.');
    }

    const timestamp = new Date(now());
    const joined = await rooms.updateOne(
      { _id: code, status: 'waiting', blackId: null, version: room.version },
      {
        $set: {
          blackId: user.id,
          blackName: user.name,
          status: 'playing',
          updatedAt: timestamp,
          expiresAt: new Date(timestamp.getTime() + ROOM_TTL_MS)
        },
        $inc: { version: 1 }
      }
    );
    if (!joined.matchedCount) {
      room = await rooms.findOne({ _id: code });
      if (room && playerColor(room, user.id)) return roomView(room, user.id);
      throw new CheckersRoomError(409, 'Xonaga boshqa o‘yinchi qo‘shilgan.');
    }
    room = await rooms.findOne({ _id: code });
    return roomView(room, user.id);
  }

  async function getState(userId, rawCode) {
    const room = await getRoomForPlayer(rawCode, userId);
    return roomView(room, userId);
  }

  async function move(user, rawCode, from, to) {
    const room = await getRoomForPlayer(rawCode, user.id);
    const color = playerColor(room, user.id);
    if (room.status !== 'playing') throw new CheckersRoomError(409, 'O‘yin hali boshlanmagan yoki tugagan.');
    if (room.turn !== color) throw new CheckersRoomError(409, 'Hozir navbat raqibingizda.');

    let next;
    try {
      next = applyCheckersMove(room, from, to);
    } catch (error) {
      throw new CheckersRoomError(400, error.message);
    }
    const timestamp = new Date(now());
    const updated = await rooms.updateOne(
      { _id: room._id, version: room.version, status: 'playing', turn: room.turn },
      {
        $set: {
          board: next.board,
          turn: next.turn,
          captureFrom: next.captureFrom,
          status: next.status,
          winner: next.winner,
          moveNumber: next.moveNumber,
          lastMove: next.lastMove,
          updatedAt: timestamp,
          expiresAt: new Date(timestamp.getTime() + ROOM_TTL_MS)
        },
        $inc: { version: 1 }
      }
    );
    if (!updated.matchedCount) {
      throw new CheckersRoomError(409, 'Vaziyat yangilandi. Taxtani tekshirib qayta yuring.');
    }
    const saved = await rooms.findOne({ _id: room._id });
    return roomView(saved, user.id);
  }

  return { create, join, getState, move };
}
