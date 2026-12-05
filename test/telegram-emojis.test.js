import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPremiumEmojiMarkup,
  applyPremiumEmojiToPayload
} from '../services/telegramEmojis.js';

test('converts supplied emoji IDs to Telegram HTML markup', () => {
  assert.equal(
    applyPremiumEmojiMarkup('📊 ✅ 🎄'),
    '<tg-emoji emoji-id="5431577498364158238">📊</tg-emoji> ' +
      '<tg-emoji emoji-id="5123163417326126159">✅</tg-emoji> ' +
      '<tg-emoji emoji-id="5463156670609768068">🎄</tg-emoji>'
  );
});

test('adds HTML parse mode to supported message fields only', () => {
  const keyboard = { inline_keyboard: [[{ text: '📊 Results', callback_data: 'results' }]] };
  const payload = applyPremiumEmojiToPayload('sendMessage', {
    text: '📊 Natijalarim',
    reply_markup: keyboard
  });

  assert.equal(payload.parse_mode, 'HTML');
  assert.match(payload.text, /<tg-emoji emoji-id="5431577498364158238">📊<\/tg-emoji>/);
  assert.equal(payload.reply_markup, keyboard);
  assert.equal(keyboard.inline_keyboard[0][0].text, '📊 Results');
});

test('leaves unmapped emoji and non-HTML payloads unchanged', () => {
  assert.equal(applyPremiumEmojiMarkup('📅 🛑 👤 ▫️'), '📅 🛑 👤 ▫️');
  const payload = { text: '📊', parse_mode: 'MarkdownV2' };
  assert.equal(applyPremiumEmojiToPayload('sendMessage', payload), payload);
});
