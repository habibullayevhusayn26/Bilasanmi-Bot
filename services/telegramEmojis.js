const PREMIUM_EMOJI_IDS = new Map([
  ['⬅️', '5971875759906626201'],
  ['📊', '5431577498364158238'],
  ['📨', '5406631276042002796'],
  ['📢', '5972335630644943766'],
  ['👥', '5974040135661002415'],
  ['❌', '5391126096211110962'],
  ['🗑', '5974547070650948587'],
  ['➕', '5397916757333654639'],
  ['🛠', '5215392879320505675'],
  ['🆕', '4918438965029110683'],
  ['📝', '5334882760735598374'],
  ['✅', '5123163417326126159'],
  ['🚫', '5393391124524067990'],
  ['🗓', '5413879192267805083'],
  ['🔥', '5345956908706592240'],
  ['📈', '5373001317042101552'],
  ['✏️', '5395444784611480792'],
  ['🔘', '5116444615301399317'],
  ['👆', '5469718869536940860'],
  ['⏳', '5213452215527677338'],
  ['⚠️', '5393289832015359590'],
  ['🔗', '5393243708361567810'],
  ['🎨', '5431456208487716895'],
  ['🔵', '5231031220317484418'],
  ['🟢', '5393585776736889461'],
  ['🔴', '5228752542598464650'],
  ['🔔', '5974065364298898185'],
  ['🎄', '5463156670609768068']
]);

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const emojiPattern = new RegExp(
  [...PREMIUM_EMOJI_IDS.keys()]
    .sort((left, right) => right.length - left.length)
    .map(escapeRegex)
    .join('|'),
  'gu'
);
const inlineButtonEmojiPattern = new RegExp(
  [...PREMIUM_EMOJI_IDS.keys()]
    .sort((left, right) => right.length - left.length)
    .map(escapeRegex)
    .join('|'),
  'u'
);

export function applyPremiumEmojiMarkup(text) {
  return String(text ?? '').replace(emojiPattern, (emoji) =>
    `<tg-emoji emoji-id="${PREMIUM_EMOJI_IDS.get(emoji)}">${emoji}</tg-emoji>`
  );
}

export function applyPremiumEmojiToReplyMarkup(replyMarkup) {
  if (!Array.isArray(replyMarkup?.inline_keyboard)) return replyMarkup;

  let changed = false;
  const inlineKeyboard = replyMarkup.inline_keyboard.map((row) =>
    row.map((button) => {
      if (typeof button?.text !== 'string' || button.icon_custom_emoji_id) return button;

      const match = inlineButtonEmojiPattern.exec(button.text);
      if (!match) return button;

      const text = button.text.replace(match[0], '').trim();
      if (!text) return button;

      changed = true;
      return {
        ...button,
        text,
        icon_custom_emoji_id: PREMIUM_EMOJI_IDS.get(match[0])
      };
    })
  );

  return changed ? { ...replyMarkup, inline_keyboard: inlineKeyboard } : replyMarkup;
}

export function applyPremiumEmojiToPayload(method, payload) {
  const replyMarkup = applyPremiumEmojiToReplyMarkup(payload?.reply_markup);
  const payloadWithEmojiButtons = replyMarkup === payload?.reply_markup
    ? payload
    : { ...payload, reply_markup: replyMarkup };
  const field = method === 'sendPhoto' ? 'caption' : 'text';
  if (!['sendMessage', 'editMessageText', 'sendPhoto'].includes(method) ||
      typeof payloadWithEmojiButtons?.[field] !== 'string' ||
      (payloadWithEmojiButtons.parse_mode && payloadWithEmojiButtons.parse_mode !== 'HTML')) {
    return payloadWithEmojiButtons;
  }
  const text = applyPremiumEmojiMarkup(payloadWithEmojiButtons[field]);
  return text === payloadWithEmojiButtons[field]
    ? payloadWithEmojiButtons
    : { ...payloadWithEmojiButtons, [field]: text, parse_mode: 'HTML' };
}
