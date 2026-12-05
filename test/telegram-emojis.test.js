import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPremiumEmojiMarkup,
  applyPremiumEmojiToPayload,
  applyPremiumEmojiToReplyMarkup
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
  assert.notEqual(payload.reply_markup, keyboard);
  assert.deepEqual(payload.reply_markup.inline_keyboard[0][0], {
    text: 'Results',
    callback_data: 'results',
    icon_custom_emoji_id: '5431577498364158238'
  });
  assert.equal(keyboard.inline_keyboard[0][0].text, '📊 Results');
});

test('converts only the first mapped emoji in each inline button', () => {
  const keyboard = {
    inline_keyboard: [[
      { text: '📨 📢 Xabarlar', callback_data: 'messages' },
      { text: '✅', callback_data: 'done' },
      { text: '📊 Statistika', callback_data: 'stats', icon_custom_emoji_id: 'existing-id' },
      { text: '📅 Sana', callback_data: 'date' }
    ]]
  };
  const converted = applyPremiumEmojiToReplyMarkup(keyboard);

  assert.deepEqual(converted.inline_keyboard[0], [
    {
      text: '📢 Xabarlar',
      callback_data: 'messages',
      icon_custom_emoji_id: '5406631276042002796'
    },
    { text: '✅', callback_data: 'done' },
    { text: '📊 Statistika', callback_data: 'stats', icon_custom_emoji_id: 'existing-id' },
    { text: '📅 Sana', callback_data: 'date' }
  ]);
  assert.equal(keyboard.inline_keyboard[0][0].text, '📨 📢 Xabarlar');
});

test('leaves unmapped emoji and non-HTML payloads unchanged', () => {
  assert.equal(applyPremiumEmojiMarkup('📅 🛑 👤 ▫️'), '📅 🛑 👤 ▫️');
  const payload = { text: '📊', parse_mode: 'MarkdownV2' };
  assert.equal(applyPremiumEmojiToPayload('sendMessage', payload), payload);
});
