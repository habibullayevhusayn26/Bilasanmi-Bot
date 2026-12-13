import assert from 'node:assert/strict';
import test from 'node:test';
import { createAdminPanel } from '../admin.js';

function createPanel(initialPrizes = []) {
  const prizes = [...initialPrizes];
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
      find() {
        return { async toArray() { return prizes; } };
      },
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

test('admin can add a prize with percentage odds and finite inventory', async () => {
  const { panel, prizes, sent } = createPanel();
  await beginPrizeEntry(panel);
  assert.match(sent[sent.length - 1].payload.text, /sovrin nomini yuboring/i);
  assert.equal(await sendAdminText(panel, 'Premium obuna'), true);
  assert.match(sent[sent.length - 1].payload.text, /ehtimolini foizda kiriting/i);
  assert.equal(prizes.length, 0);
  assert.equal(await sendAdminText(panel, '100'), true);
  assert.match(sent[sent.length - 1].payload.text, /nechta borligini kiriting/i);
  assert.equal(prizes.length, 0);
  const handled = await sendAdminText(panel, '20');

  assert.equal(handled, true);
  assert.equal(prizes.length, 1);
  assert.deepEqual(
    { name: prizes[0].name, probabilityPercent: prizes[0].probabilityPercent, quantity: prizes[0].quantity, remaining: prizes[0].remaining },
    { name: 'Premium obuna', probabilityPercent: 100, quantity: 20, remaining: 20 }
  );
});

test('admin prize entry validates each answer and keeps the current step active', async () => {
  const { panel, prizes, sent } = createPanel();
  await beginPrizeEntry(panel);
  await sendAdminText(panel, 'Premium obuna');
  await sendAdminText(panel, '0');
  assert.match(sent[sent.length - 1].payload.text, /butun foiz/i);
  await sendAdminText(panel, '100');
  await sendAdminText(panel, 'unlimited');

  assert.equal(prizes.length, 0);
  assert.match(sent[sent.length - 1].payload.text, /Sovrin soni/);
  await sendAdminText(panel, '20');
  assert.equal(prizes.length, 1);
});

test('admin cannot configure prize probabilities above 200 percent', async () => {
  const { panel, prizes, sent } = createPanel([
    { _id: 'existing', name: 'Mavjud', probabilityPercent: 70, quantity: 2, remaining: 2 }
  ]);
  await beginPrizeEntry(panel);
  await sendAdminText(panel, 'Yangi sovrin');
  await sendAdminText(panel, '140');
  assert.match(sent[sent.length - 1].payload.text, /eng katta foiz: <b>130%/);
  await sendAdminText(panel, '130');
  await sendAdminText(panel, '5');

  assert.equal(prizes.length, 2);
  assert.equal(prizes[1].probabilityPercent, 130);
});
