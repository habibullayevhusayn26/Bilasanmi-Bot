import assert from 'node:assert/strict';
import test from 'node:test';
import { createInlineQuizResult } from '../services/inlineMode.js';

test('creates an inline result that opens the bot Mini App to create a quiz', () => {
  assert.deepEqual(createInlineQuizResult('Do_u_knowmebot'), {
    type: 'article',
    id: 'create-quiz',
    title: '➕ Test tuzish',
    description: 'Meni bilasanmi? Mini App’da yangi test yarating.',
    input_message_content: {
      message_text: '📝 Meni bilasanmi? Botda test tuzing.'
    },
    reply_markup: {
      inline_keyboard: [[{
        text: '➕ Test tuzish',
        url: 'https://t.me/Do_u_knowmebot?startapp'
      }]]
    }
  });
});
