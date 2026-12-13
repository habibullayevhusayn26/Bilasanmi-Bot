import assert from 'node:assert/strict';
import test from 'node:test';
import { createAdminPanel } from '../admin.js';

function createPanel() {
  const prizes = [];
  const sent = [];
  const panel = createAdminPanel({
    async telegramApi(method, payload) {
      sent.push({ method, payload });
      return {};
    },
    users: {},
    quizzes: {},
    channels: {},
    broadcasts: {},
    spinPrizes: {
      async countDocuments() {
        return prizes.length;
      },
      async insertOne(prize) {
        prizes.push(prize);
      }
    },
    adminIds: new Set(['42']),
    botId: 1
  });
  return { panel, prizes, sent };
}

async function beginPrizeEntry(panel) {
  await panel.handleAdminCallback({
    id: 'callback',
    from: { id: 42 },
    message: { chat: { id: 42, type: 'private' }, message_id: 1 },
    data: 'adm:spinadd'
  });
}

async function sendAdminText(panel, text) {
  return panel.handleAdminMessage({
    chat: { id: 42, type: 'private' },
    from: { id: 42 },
    text
  });
}

test('admin can add a prize with weighted odds and finite inventory', async () => {
  const { panel, prizes, sent } = createPanel();
  await beginPrizeEntry(panel);
  assert.match(sent[sent.length - 1].payload.text, /sovrin nomini yuboring/i);
  assert.equal(await sendAdminText(panel, 'Premium obuna'), true);
  assert.match(sent[sent.length - 1].payload.text, /ehtimolini kiriting/i);
  assert.equal(prizes.length, 0);
  assert.equal(await sendAdminText(panel, '10'), true);
  assert.match(sent[sent.length - 1].payload.text, /nechta borligini kiriting/i);
  assert.equal(prizes.length, 0);
  const handled = await sendAdminText(panel, '20');

  assert.equal(handled, true);
  assert.equal(prizes.length, 1);
  assert.deepEqual(
    { name: prizes[0].name, weight: prizes[0].weight, quantity: prizes[0].quantity, remaining: prizes[0].remaining },
    { name: 'Premium obuna', weight: 10, quantity: 20, remaining: 20 }
  );
});

test('admin prize entry validates each answer and keeps the current step active', async () => {
  const { panel, prizes, sent } = createPanel();
  await beginPrizeEntry(panel);
  await sendAdminText(panel, 'Premium obuna');
  await sendAdminText(panel, '0');
  assert.match(sent[sent.length - 1].payload.text, /Ehtimol qiymati/);
  await sendAdminText(panel, '10');
  await sendAdminText(panel, 'unlimited');

  assert.equal(prizes.length, 0);
  assert.match(sent[sent.length - 1].payload.text, /Sovrin soni/);
  await sendAdminText(panel, '20');
  assert.equal(prizes.length, 1);
});
