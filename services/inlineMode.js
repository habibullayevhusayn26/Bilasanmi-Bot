export function createInlineQuizResult(botUsername) {
  return {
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
        url: `https://t.me/${botUsername}?startapp`
      }]]
    }
  };
}
