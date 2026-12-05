import assert from 'node:assert/strict';
import test from 'node:test';
import { registerUser } from '../services/userRegistration.js';

test('notifies every admin once when a new subscriber is inserted', async () => {
  const sent = [];
  const user = { id: '12345', name: 'Urinov <Ravshan>' };
  const result = await registerUser(user, {
    users: {
      async updateOne() {
        return { upsertedCount: 1 };
      },
      async countDocuments() {
        return 7473;
      }
    },
    adminIds: new Set(['100', '200']),
    async telegramApi(method, payload) {
      sent.push({ method, payload });
    },
    logger: { error() {} }
  });

  assert.equal(result, true);
  assert.equal(sent.length, 2);
  assert.ok(sent.every(({ method }) => method === 'sendMessage'));
  assert.ok(sent.every(({ payload }) => payload.parse_mode === 'HTML'));
  assert.ok(sent.every(({ payload }) =>
    payload.text === 'Botga yangi obunachi qo‘shildi: ' +
      '<a href="tg://user?id=12345">Urinov &lt;Ravshan&gt;</a>\nObunachilar soni: 7473'
  ));
});

test('does not notify admins again for an existing subscriber', async () => {
  let countCalls = 0;
  let sends = 0;
  const result = await registerUser({ id: '12345', name: 'Ravshan' }, {
    users: {
      async updateOne() {
        return { upsertedCount: 0 };
      },
      async countDocuments() {
        countCalls += 1;
        return 1;
      }
    },
    adminIds: new Set(['100']),
    async telegramApi() {
      sends += 1;
    },
    logger: { error() {} }
  });

  assert.equal(result, false);
  assert.equal(countCalls, 0);
  assert.equal(sends, 0);
});

test('keeps subscriber registration successful if an admin notification fails', async () => {
  const errors = [];
  const result = await registerUser({ id: '12345', name: 'Ravshan' }, {
    users: {
      async updateOne() {
        return { upsertedCount: 1 };
      },
      async countDocuments() {
        return 1;
      }
    },
    adminIds: new Set(['100']),
    async telegramApi() {
      throw new Error('admin blocked the bot');
    },
    logger: { error(...args) { errors.push(args); } }
  });

  assert.equal(result, true);
  assert.equal(errors.length, 1);
});
