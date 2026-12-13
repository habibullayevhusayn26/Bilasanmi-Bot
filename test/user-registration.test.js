import assert from 'node:assert/strict';
import test from 'node:test';
import { registerUser } from '../services/userRegistration.js';

test('queues a notification only when a new subscriber is inserted', async () => {
  const queued = [];
  let updateCount = 0;
  const result = await registerUser({ id: '12345', name: 'Ravshan' }, {
    users: {
      async updateOne() {
        updateCount += 1;
        return { upsertedCount: 1 };
      }
    },
    onNewSubscriber(user) {
      queued.push(user);
    }
  });

  assert.equal(result, true);
  assert.equal(updateCount, 1);
  assert.deepEqual(queued, [{ id: '12345', name: 'Ravshan' }]);
});

test('does not queue a notification for an existing subscriber', async () => {
  let queued = 0;
  const result = await registerUser({ id: '12345', name: 'Ravshan' }, {
    users: {
      async updateOne() {
        return { upsertedCount: 0 };
      }
    },
    onNewSubscriber() {
      queued += 1;
    }
  });

  assert.equal(result, false);
  assert.equal(queued, 0);
});

test('does not wait for notification delivery before returning', async () => {
  const result = await registerUser({ id: '12345', name: 'Ravshan' }, {
    users: {
      async updateOne() {
        return { upsertedCount: 1 };
      }
    },
    onNewSubscriber() {
      return new Promise(() => {});
    }
  });

  assert.equal(result, true);
});

test('stores the referral id when a new subscriber is inserted', async () => {
  let update;
  await registerUser({ id: 'child', name: 'Aziz' }, {
    users: {
      async updateOne(filter, payload) {
        update = { filter, payload };
        return { upsertedCount: 1 };
      }
    },
    referralId: 'parent',
    onNewSubscriber() {}
  });

  assert.deepEqual(update.filter, { _id: 'child' });
  assert.equal(update.payload.$setOnInsert.referredBy, 'parent');
  assert.equal(update.payload.$setOnInsert.spinInvitedBy, 'parent');
  assert.deepEqual(update.payload.$addToSet, { referredByIds: 'parent' });
});

test('adds an existing subscriber to multiple inviters', async () => {
  const updates = [];
  await registerUser({ id: 'child', name: 'Aziz' }, {
    users: {
      async updateOne(filter, payload) {
        updates.push({ filter, payload });
        return { upsertedCount: 0 };
      }
    },
    referralId: 'parent',
    onNewSubscriber() {}
  });
  await registerUser({ id: 'child', name: 'Aziz' }, {
    users: {
      async updateOne(filter, payload) {
        updates.push({ filter, payload });
        return { upsertedCount: 0 };
      }
    },
    referralId: 'another-parent',
    onNewSubscriber() {}
  });

  assert.equal(updates.length, 2);
  assert.deepEqual(updates.map(({ payload }) => payload.$addToSet), [
    { referredByIds: 'parent' },
    { referredByIds: 'another-parent' }
  ]);
});
