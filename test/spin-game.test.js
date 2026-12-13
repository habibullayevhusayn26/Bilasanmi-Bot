import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseSpinPrize, SpinError, spinOnce } from '../services/spinGame.js';

const prizes = [
  { _id: 'small', weight: 1, remaining: 3 },
  { _id: 'large', weight: 4, remaining: 2 },
  { _id: 'empty', weight: 100, remaining: 0 }
];

test('chooses a prize using relative weights and ignores depleted stock', () => {
  assert.equal(chooseSpinPrize(prizes, () => 0)._id, 'small');
  assert.equal(chooseSpinPrize(prizes, () => 1)._id, 'large');
  assert.equal(chooseSpinPrize(prizes, () => 4)._id, 'large');
});

test('returns no prize when the inventory is empty', () => {
  assert.equal(chooseSpinPrize([{ weight: 1, remaining: 0 }]), null);
});

function createSpinStore(initialPrizes, inviterId = 'inviter') {
  const inventory = initialPrizes.map((prize) => ({ ...prize }));
  const spinRecords = [];
  let endedSessions = 0;
  return {
    inventory,
    spinRecords,
    get endedSessions() { return endedSessions; },
    mongoClient: {
      startSession() {
        return {
          async withTransaction(operation) {
            return operation();
          },
          async endSession() {
            endedSessions += 1;
          }
        };
      }
    },
    spinPrizes: {
      find() {
        return { async toArray() { return inventory.filter((prize) => prize.remaining > 0); } };
      },
      async updateOne(filter) {
        const prize = inventory.find((item) => item._id === filter._id && item.remaining > 0);
        if (!prize) return { matchedCount: 0 };
        prize.remaining -= 1;
        return { matchedCount: 1 };
      }
    },
    spins: {
      async findOne(filter) {
        return spinRecords.find((spin) => spin.userId === filter.userId) || null;
      },
      async insertOne(spin) {
        if (spinRecords.some((existing) => existing.userId === spin.userId)) {
          const error = new Error('duplicate user spin');
          error.code = 11000;
          throw error;
        }
        spinRecords.push(spin);
      }
    },
    users: {
      async findOne() {
        return { spinInvitedBy: inviterId };
      }
    }
  };
}

test('records one spin, reserves one prize, and credits the first-time inviter', async () => {
  const store = createSpinStore([{ _id: 'gift', name: 'Sovrin', weight: 1, remaining: 1 }]);
  const result = await spinOnce({ ...store, userId: 'friend' });

  assert.deepEqual(result, { prizeId: 'gift', prizeName: 'Sovrin' });
  assert.equal(store.inventory[0].remaining, 0);
  assert.equal(store.spinRecords[0].invitedBy, 'inviter');
  assert.equal(store.endedSessions, 1);
});

test('does not allow a second spin by the same user', async () => {
  const store = createSpinStore([{ _id: 'gift', name: 'Sovrin', weight: 1, remaining: 2 }]);
  await spinOnce({ ...store, userId: 'friend' });

  await assert.rejects(
    spinOnce({ ...store, userId: 'friend' }),
    (error) => error instanceof SpinError && error.code === 'SPIN_ALREADY_USED'
  );
  assert.equal(store.inventory[0].remaining, 1);
  assert.equal(store.spinRecords.length, 1);
});

test('does not consume a spin when no prize is in stock', async () => {
  const store = createSpinStore([{ _id: 'gift', name: 'Sovrin', weight: 1, remaining: 0 }]);

  await assert.rejects(
    spinOnce({ ...store, userId: 'friend' }),
    (error) => error instanceof SpinError && error.code === 'SPIN_NO_STOCK'
  );
  assert.equal(store.spinRecords.length, 0);
  assert.equal(store.endedSessions, 1);
});
