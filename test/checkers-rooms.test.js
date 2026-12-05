import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CheckersRoomError,
  createCheckersRoomService
} from '../services/checkersRooms.js';

class MemoryRooms {
  documents = new Map();

  async insertOne(room) {
    if (this.documents.has(room._id)) {
      const error = new Error('duplicate key');
      error.code = 11000;
      throw error;
    }
    this.documents.set(room._id, structuredClone(room));
  }

  async findOne({ _id }) {
    const room = this.documents.get(_id);
    return room ? structuredClone(room) : null;
  }

  async updateOne(filter, update) {
    const room = this.documents.get(filter._id);
    if (!room || Object.entries(filter).some(([key, value]) => room[key] !== value)) {
      return { matchedCount: 0 };
    }
    Object.assign(room, structuredClone(update.$set));
    for (const [key, amount] of Object.entries(update.$inc || {})) {
      room[key] = (room[key] || 0) + amount;
    }
    return { matchedCount: 1 };
  }
}

function setup() {
  let currentTime = 1_800_000_000_000;
  const rooms = new MemoryRooms();
  const service = createCheckersRoomService({
    rooms,
    now: () => currentTime,
    generateCode: () => 'ABCDEF0123456789'
  });
  return {
    rooms,
    service,
    advanceTime(ms) { currentTime += ms; }
  };
}

test('creates a waiting room and allows only one guest to consume its invite', async () => {
  const { service } = setup();
  const owner = { id: '1', name: 'Owner' };
  const guest = { id: '2', name: 'Guest' };
  const room = await service.create(owner);
  assert.equal(room.status, 'waiting');
  assert.equal(room.color, 'w');
  assert.equal(room.board.length, 64);

  const joined = await service.join(guest, room.code.toLowerCase());
  assert.equal(joined.status, 'playing');
  assert.equal(joined.color, 'b');
  assert.equal(joined.players.white.name, 'Owner');
  assert.equal(joined.players.black.name, 'Guest');
  assert.equal((await service.join(guest, room.code)).status, 'playing');

  await assert.rejects(
    service.join({ id: '3', name: 'Another' }, room.code),
    (error) => error instanceof CheckersRoomError && error.status === 409
  );
});

test('authorizes turns and saves the board after each legal move', async () => {
  const { service } = setup();
  const room = await service.create({ id: '1', name: 'Owner' });
  await service.join({ id: '2', name: 'Guest' }, room.code);

  await assert.rejects(
    service.move({ id: '2' }, room.code, 40, 33),
    (error) => error instanceof CheckersRoomError && error.status === 409
  );
  const next = await service.move({ id: '1' }, room.code, 40, 33);
  assert.equal(next.turn, 'b');
  assert.equal(next.version, 2);
  assert.equal(next.board[33], 'w');
  assert.equal(next.board[40], null);
});

test('rejects users outside the room and expired rooms', async () => {
  const { service, advanceTime } = setup();
  const room = await service.create({ id: '1', name: 'Owner' });
  await assert.rejects(
    service.getState('3', room.code),
    (error) => error instanceof CheckersRoomError && error.status === 403
  );
  advanceTime(24 * 60 * 60 * 1000 + 1);
  await assert.rejects(
    service.join({ id: '2', name: 'Guest' }, room.code),
    (error) => error instanceof CheckersRoomError && error.status === 410
  );
});
