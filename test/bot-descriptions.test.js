import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BOT_NAMES,
  BOT_SHORT_DESCRIPTIONS,
  setLocalizedBotNames,
  setLocalizedBotShortDescriptions
} from '../services/botDescriptions.js';

test('sets a default and localized bot name with Telegram language codes', async () => {
  const calls = [];
  await setLocalizedBotNames(async (method, payload) => {
    calls.push({ method, payload });
  });

  assert.equal(calls.length, 8);
  assert.ok(calls.every(({ method }) => method === 'setMyName'));
  assert.deepEqual(calls[0].payload, { name: BOT_NAMES.default });
  for (const languageCode of ['ru', 'en', 'tr', 'ar', 'ky', 'kk', 'fa']) {
    const call = calls.find(({ payload }) => payload.language_code === languageCode);
    assert.ok(call);
    assert.equal(call.payload.name, BOT_NAMES[languageCode]);
  }
  assert.ok(Object.values(BOT_NAMES).every((name) =>
    Array.from(name).length <= 64 && name.startsWith('🤔')
  ));
});

test('sets a default and localized short description with Telegram language codes', async () => {
  const calls = [];
  await setLocalizedBotShortDescriptions(async (method, payload) => {
    calls.push({ method, payload });
  });

  assert.equal(calls.length, 8);
  assert.ok(calls.every(({ method }) => method === 'setMyShortDescription'));
  assert.deepEqual(calls[0].payload, {
    short_description: BOT_SHORT_DESCRIPTIONS.default
  });
  for (const languageCode of ['ru', 'en', 'tr', 'ar', 'ky', 'kk', 'fa']) {
    const call = calls.find(({ payload }) => payload.language_code === languageCode);
    assert.ok(call);
    assert.equal(call.payload.short_description, BOT_SHORT_DESCRIPTIONS[languageCode]);
  }
  assert.ok(Object.values(BOT_SHORT_DESCRIPTIONS).every((description) =>
    Array.from(description).length <= 120 && /[👥📝🔗📊]/u.test(description)
  ));
});

test('logs a failed language update without preventing other descriptions', async () => {
  const calls = [];
  const errors = [];
  await setLocalizedBotShortDescriptions(async (method, payload) => {
    calls.push(payload);
    if (payload.language_code === 'ru') throw new Error('Telegram unavailable');
  }, {
    error(...args) {
      errors.push(args);
    }
  });

  assert.equal(calls.length, 8);
  assert.equal(errors.length, 1);
  assert.match(errors[0][0], /short description for ru/);
});
