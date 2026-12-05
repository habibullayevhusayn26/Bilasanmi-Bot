import assert from 'node:assert/strict';
import test from 'node:test';
import { createSubscriberNotifier } from '../services/subscriberNotifications.js';

test('sends the familiar message for one subscriber', async () => {
  const sent = [];
  const notifier = createSubscriberNotifier({
    users: { async countDocuments() { return 7473; } },
    async telegramApi(method, payload) { sent.push({ method, payload }); },
    adminIds: new Set(['100']),
    batchWindowMs: 60_000
  });

  notifier.enqueue({ id: '12345', name: 'Urinov <Ravshan>' });
  await notifier.flush();

  assert.equal(sent.length, 1);
  assert.equal(sent[0].method, 'sendMessage');
  assert.equal(sent[0].payload.parse_mode, 'HTML');
  assert.equal(
    sent[0].payload.text,
    'Botga yangi obunachi qo‘shildi: ' +
      '<a href="tg://user?id=12345">Urinov &lt;Ravshan&gt;</a>\nObunachilar soni: 7473'
  );
});

test('batches a burst of new subscribers into one admin message', async () => {
  const sent = [];
  let countCalls = 0;
  const notifier = createSubscriberNotifier({
    users: {
      async countDocuments() {
        countCalls += 1;
        return 1033;
      }
    },
    async telegramApi(method, payload) { sent.push({ method, payload }); },
    adminIds: new Set(['100']),
    batchWindowMs: 60_000
  });

  notifier.enqueue({ id: '123', name: 'Ali' });
  notifier.enqueue({ id: '456', name: 'Laylo' });
  await notifier.flush();

  assert.equal(sent.length, 1);
  assert.equal(countCalls, 1);
  assert.match(sent[0].payload.text, /Botga 2 ta yangi obunachi qo‘shildi/);
  assert.match(sent[0].payload.text, /<a href="tg:\/\/user\?id=123">Ali<\/a>/);
  assert.match(sent[0].payload.text, /<a href="tg:\/\/user\?id=456">Laylo<\/a>/);
  assert.match(sent[0].payload.text, /Obunachilar soni: 1033/);
});

test('logs a failed admin message without blocking the notification flush', async () => {
  const errors = [];
  const notifier = createSubscriberNotifier({
    users: { async countDocuments() { return 1; } },
    async telegramApi() { throw new Error('admin blocked the bot'); },
    adminIds: new Set(['100']),
    logger: { error(...args) { errors.push(args); } },
    batchWindowMs: 60_000
  });

  notifier.enqueue({ id: '123', name: 'Ali' });
  await notifier.flush();

  assert.equal(errors.length, 1);
  assert.match(errors[0][0], /Could not notify admin 100/);
});
