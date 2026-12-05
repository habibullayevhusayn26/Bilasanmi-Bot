const DAY = 24 * 60 * 60 * 1000;

const keyboard = (rows) => ({ inline_keyboard: rows });
const callbackButton = (text, data, style) => ({
  text,
  callback_data: data,
  ...(style ? { style } : {})
});
const escapeHtml = (value) => String(value ?? '').replace(/[&<>]/g, (char) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;'
}[char]));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createAdminPanel({ telegramApi, users, quizzes, channels, broadcasts, adminIds, botId }) {
  const states = new Map();
  let job = null;
  const back = keyboard([[callbackButton('⬅️ Orqaga', 'adm:menu')]]);
  const isAdmin = (id) => adminIds.has(String(id));

  function adminKeyboard() {
    return keyboard([
      [callbackButton('📊 Statistika', 'admin:stats', 'primary')],
      [
        callbackButton('📨 Xabar yuborish', 'admin:broadcast', 'success'),
        callbackButton('📢 Majburiy obuna', 'admin:subscribe')
      ],
      [
        callbackButton('👥 Foydalanuvchilar', 'admin:users'),
        callbackButton('❌ Yopish', 'admin:close', 'danger')
      ]
    ]);
  }

  async function send(chatId, text, replyMarkup) {
    return telegramApi('sendMessage', {
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      ...(replyMarkup ? { reply_markup: replyMarkup } : {})
    });
  }

  async function edit(query, text, replyMarkup) {
    try {
      return await telegramApi('editMessageText', {
        chat_id: query.message.chat.id,
        message_id: query.message.message_id,
        text,
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        reply_markup: replyMarkup
      });
    } catch (error) {
      if (/message is not modified/i.test(error.message)) return;
      throw error;
    }
  }

  async function showMenu(query) {
    states.delete(String(query.from.id));
    return edit(query, await statistics(), adminKeyboard());
  }

  async function showChannels(query) {
    const list = await channels.find({}).sort({ title: 1 }).toArray();
    const rows = list.map((channel) => ([
      { text: `📢 ${channel.title || channel._id}`, url: channel.link },
      callbackButton('🗑 O‘chirish', `adm:chdel:${channel._id}`)
    ]));
    rows.push([callbackButton('➕ Kanal qo‘shish', 'adm:chadd')]);
    rows.push([callbackButton('⬅️ Orqaga', 'adm:menu')]);
    const text = `📢 <b>Majburiy obuna</b>\n\n${list.length
      ? `Userlar quyidagi ${list.length} ta kanalga obuna bo‘lishi shart:`
      : 'Hozircha majburiy obuna kanallari yo‘q.'}`;
    return edit(query, text, keyboard(rows));
  }

  async function statistics() {
    const now = new Date();
    const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const weekStart = new Date(todayStart.getTime() - 6 * DAY);
    const monthStart = new Date(todayStart.getTime() - 29 * DAY);
    const [
      total,
      blocked,
      today,
      quizCount,
      week,
      month,
      activeToday,
      channelCount,
      sentTotal,
      lastBroadcast,
      dailyRows
    ] = await Promise.all([
      users.countDocuments({}),
      users.countDocuments({ blocked: true }),
      users.countDocuments({ firstSeen: { $gte: todayStart } }),
      quizzes.countDocuments({}),
      users.countDocuments({ firstSeen: { $gte: new Date(now.getTime() - 7 * DAY) } }),
      users.countDocuments({ firstSeen: { $gte: monthStart } }),
      users.countDocuments({ lastSeen: { $gte: todayStart }, blocked: { $ne: true } }),
      channels.countDocuments({}),
      broadcasts.aggregate([{ $group: { _id: null, count: { $sum: '$sent' } } }]).toArray(),
      broadcasts.find({}).sort({ createdAt: -1 }).limit(1).next(),
      users.aggregate([
        { $match: { firstSeen: { $gte: weekStart } } },
        {
          $group: {
            _id: {
              $dateToString: { format: '%Y-%m-%d', date: '$firstSeen', timezone: 'UTC' }
            },
            count: { $sum: 1 }
          }
        }
      ]).toArray()
    ]);

    const joins = new Map(dailyRows.map((row) => [row._id, row.count]));
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(weekStart.getTime() + index * DAY);
      const key = date.toISOString().slice(0, 10);
      return { key, label: key.slice(5), count: joins.get(key) || 0 };
    });
    const max = Math.max(1, ...days.map((day) => day.count));
    const chart = days.map((day) =>
      `<code>${day.label}</code> ${'█'.repeat(Math.round((day.count / max) * 10)) || '▫️'} ${day.count}`
    ).join('\n');

    return [
      '🛠 <b>Admin panel</b>',
      '',
      `<blockquote>👥 Foydalanuvchilar: <b>${total}</b>\n🆕 Bugun yangi: <b>${today}</b>\n📝 Tuzilgan testlar: <b>${quizCount}</b></blockquote>`,
      '',
      `✅ Faol: <b>${total - blocked}</b>`,
      `🚫 Botni bloklagan: <b>${blocked}</b>`,
      '',
      `📅 7 kunda: <b>${week}</b>`,
      `🗓 30 kunda: <b>${month}</b>`,
      `🔥 Bugun faol bo‘lgan: <b>${activeToday}</b>`,
      '',
      `📢 Majburiy obuna kanallari: <b>${channelCount}</b>`,
      `📨 Yuborilgan xabarlar: <b>${sentTotal[0]?.count || 0}</b>`,
      lastBroadcast ? `   └ oxirgisi: ${lastBroadcast.sent}/${lastBroadcast.total} yetkazildi` : '',
      '',
      '📈 <b>So‘nggi 7 kunda yangi userlar:</b>',
      chart
    ].filter((line) => line !== '').join('\n');
  }

  async function showStats(query) {
    const text = await statistics();
    return edit(query, text, adminKeyboard());
  }

  async function sendAdmin(chatId) {
    return send(chatId, await statistics(), adminKeyboard());
  }

  async function showUsers(query) {
    const [total, recentUsers] = await Promise.all([
      users.countDocuments({}),
      users.find({}, { projection: { name: 1 } }).sort({ firstSeen: -1 }).limit(20).toArray()
    ]);
    const lines = recentUsers.map((user, index) =>
      `${index + 1}. ${escapeHtml(user.name || 'Foydalanuvchi')} <code>${escapeHtml(user._id)}</code>`
    );
    const text = `👥 <b>Foydalanuvchilar (${total})</b>\n\n<blockquote>${lines.join('\n') || 'Hali foydalanuvchilar yo‘q.'}</blockquote>`;
    return edit(query, text, back);
  }

  async function activeCount() {
    return users.countDocuments({ blocked: { $ne: true } });
  }

  function parseButtons(text) {
    const rows = [];
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      const row = [];
      for (const item of line.split('|')) {
        const separator = item.indexOf(' - ');
        if (separator < 0) throw new Error(`Noto‘g‘ri format: "${item.trim()}"`);
        const label = item.slice(0, separator).trim();
        const url = item.slice(separator + 3).trim();
        if (!label || label.length > 64) throw new Error('Tugma matni 1–64 belgidan iborat bo‘lsin.');
        if (!/^(https?:\/\/|tg:\/\/)/i.test(url)) {
          throw new Error('Havola http(s):// yoki tg:// bilan boshlanishi kerak.');
        }
        row.push({ text: label, url });
      }
      if (row.length > 8) throw new Error('Bir qatorda 8 tadan ko‘p tugma bo‘lmasin.');
      rows.push(row);
    }
    if (!rows.length || rows.length > 8) throw new Error('1–8 qator tugma kiriting.');
    return { inline_keyboard: rows };
  }

  async function sendPreview(message, state) {
    const draft = state.draft;
    await telegramApi('copyMessage', {
      chat_id: message.chat.id,
      from_chat_id: draft.chatId,
      message_id: draft.messageId,
      ...(draft.markup ? { reply_markup: draft.markup } : {})
    });
    const count = await activeCount();
    const rows = [
      [callbackButton(`✅ Yuborish (${count} ta user)`, 'adm:bc_go')],
      [callbackButton(draft.markup ? '✏️ Tugmalarni o‘zgartirish' : '🔘 Inline tugma qo‘shish', 'adm:bc_btn')]
    ];
    if (draft.markup) rows.push([callbackButton('🗑 Tugmalarni olib tashlash', 'adm:bc_nobtn')]);
    rows.push([callbackButton('❌ Bekor qilish', 'adm:cancel')]);
    return send(message.chat.id, '👆 Xabar shunday ko‘rinadi. Davom etamizmi?', keyboard(rows));
  }

  function progress(index, total, sent, blocked, failed) {
    return `⏳ <b>Yuborilmoqda...</b> ${index}/${total}\n\n` +
      `✅ Yetkazildi: ${sent}\n🚫 Bloklagan: ${blocked}\n⚠️ Xato: ${failed}`;
  }

  async function updateProgress(chatId, messageId, text, replyMarkup) {
    try {
      await telegramApi('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        text,
        parse_mode: 'HTML',
        reply_markup: replyMarkup
      });
    } catch (error) {
      if (!/message is not modified/i.test(error.message)) {
        console.error('Broadcast progress update failed:', error.message);
      }
    }
  }

  async function runBroadcast(adminId, draft) {
    if (job) return;
    const currentJob = { stop: false };
    job = currentJob;
    let sent = 0;
    let failed = 0;
    let blocked = 0;
    let index = 0;
    let total = 0;
    let statusMessage;
    const stopKeyboard = keyboard([[callbackButton('🛑 To‘xtatish', 'adm:bc_stop')]]);
    try {
      const recipients = await users.find(
        { blocked: { $ne: true } },
        { projection: { _id: 1 } }
      ).toArray();
      total = recipients.length;
      statusMessage = await send(adminId, progress(0, total, sent, blocked, failed), stopKeyboard);
      const extra = draft.markup ? { reply_markup: draft.markup } : {};
      while (index < total && !currentJob.stop) {
        const userId = recipients[index]._id;
        try {
          await telegramApi('copyMessage', {
            chat_id: userId,
            from_chat_id: draft.chatId,
            message_id: draft.messageId,
            ...extra
          });
          sent++;
        } catch (error) {
          if (error.errorCode === 429) {
            await sleep(((error.parameters?.retry_after || 5) + 1) * 1000);
            continue;
          }
          const description = error.message || '';
          if (error.errorCode === 403 || /chat not found|user is deactivated/i.test(description)) {
            blocked++;
            await users.updateOne({ _id: userId }, { $set: { blocked: true } });
          } else {
            failed++;
            console.error(`Broadcast failed for user ${userId}:`, description);
          }
        }
        index++;
        if (index % 25 === 0) await sleep(1000);
        if (index % 200 === 0) {
          await updateProgress(
            adminId,
            statusMessage.message_id,
            progress(index, total, sent, blocked, failed),
            stopKeyboard
          );
        }
      }

      const stopped = currentJob.stop;
      await broadcasts.insertOne({
        adminId,
        total,
        sent,
        failed,
        blocked,
        stopped,
        createdAt: new Date()
      });
      await updateProgress(
        adminId,
        statusMessage.message_id,
        `${stopped ? '🛑 <b>To‘xtatildi</b>' : '✅ <b>Yuborish yakunlandi!</b>'}\n\n` +
          `👥 Jami: ${total}\n✅ Yetkazildi: ${sent}\n🚫 Bloklagan: ${blocked}\n⚠️ Xato: ${failed}`,
        back
      );
    } finally {
      if (job === currentJob) job = null;
    }
  }

  async function addRequiredChannel(message, state) {
    const forwardedChat = message.forward_origin?.type === 'channel'
      ? message.forward_origin.chat?.id
      : message.forward_from_chat?.id;
    let reference = forwardedChat ? String(forwardedChat) : (message.text || '').trim();
    const publicLink = reference.match(/^(?:https?:\/\/)?t\.me\/([A-Za-z0-9_]{4,})\/?$/);
    if (publicLink) reference = `@${publicLink[1]}`;
    if (!reference) return send(message.chat.id, '❌ @username, kanal ID yuboring yoki postni forward qiling.');

    let chat;
    try {
      chat = await telegramApi('getChat', { chat_id: reference });
    } catch (error) {
      console.error('Could not resolve required channel:', error.message);
      return send(message.chat.id, '❌ Kanal topilmadi. Username/ID va bot ruxsatlarini tekshiring.');
    }
    if (!['channel', 'supergroup'].includes(chat.type)) {
      return send(message.chat.id, '❌ Faqat kanal yoki supergroup qo‘shish mumkin.');
    }

    let botMember;
    try {
      botMember = await telegramApi('getChatMember', { chat_id: chat.id, user_id: botId });
    } catch (error) {
      console.error('Could not check bot channel permissions:', error.message);
      return send(message.chat.id, '❌ Botning kanal adminligi tekshirilmadi.');
    }
    if (!['administrator', 'creator'].includes(botMember.status)) {
      return send(message.chat.id, '❌ Avval botni kanalga admin qiling.');
    }

    let link = chat.username ? `https://t.me/${chat.username}` : chat.invite_link;
    if (!link) {
      try {
        link = await telegramApi('exportChatInviteLink', { chat_id: chat.id });
      } catch (error) {
        console.error('Could not export required channel invite link:', error.message);
      }
    }
    if (!link) {
      state.step = 'channel_link';
      state.channel = { id: String(chat.id), title: chat.title };
      return send(message.chat.id, '🔗 Yopiq kanal taklif havolasini yuboring (https://t.me/+...).');
    }

    await channels.updateOne(
      { _id: String(chat.id) },
      { $set: { title: chat.title || chat.username || String(chat.id), link } },
      { upsert: true }
    );
    states.delete(String(message.from.id));
    await send(message.chat.id, `✅ <b>${escapeHtml(chat.title)}</b> majburiy obunaga qo‘shildi.`);
    return send(message.chat.id, '📢 Majburiy obuna bo‘limi:', keyboard([
      [callbackButton('📢 Kanallar ro‘yxati', 'adm:ch')]
    ]));
  }

  async function handleAdminMessage(message) {
    if (message.chat.type !== 'private' || !message.from || !isAdmin(message.from.id)) return false;
    const adminId = String(message.from.id);
    const text = message.text || '';
    if (/^\/admin(?:@\w+)?(?:\s|$)/.test(text)) {
      states.delete(adminId);
      await sendAdmin(message.chat.id);
      return true;
    }
    if (/^\/cancel(?:@\w+)?(?:\s|$)/.test(text)) {
      states.delete(adminId);
      await send(message.chat.id, '❌ Bekor qilindi.', adminKeyboard());
      return true;
    }
    const state = states.get(adminId);
    if (!state) return false;

    if (state.step === 'broadcast_message') {
      if (message.media_group_id) {
        await send(message.chat.id, '⚠️ Albom qo‘llab-quvvatlanmaydi. Bitta media yuboring.');
        return true;
      }
      state.draft = { chatId: message.chat.id, messageId: message.message_id, markup: null };
      state.step = 'broadcast_preview';
      await sendPreview(message, state);
      return true;
    }
    if (state.step === 'broadcast_buttons') {
      if (!message.text) {
        await send(message.chat.id, '❌ Tugmalarni matn ko‘rinishida yuboring.');
        return true;
      }
      try {
        state.draft.markup = parseButtons(message.text);
      } catch (error) {
        await send(message.chat.id, `❌ ${escapeHtml(error.message)}\nQaytadan yuboring yoki /cancel.`);
        return true;
      }
      state.step = 'broadcast_preview';
      await sendPreview(message, state);
      return true;
    }
    if (state.step === 'channel_add') {
      await addRequiredChannel(message, state);
      return true;
    }
    if (state.step === 'channel_link') {
      const link = (message.text || '').trim();
      if (!/^https:\/\/t\.me\/(?:\+|joinchat\/).+/i.test(link)) {
        await send(message.chat.id, '❌ Havola https://t.me/+... ko‘rinishida bo‘lishi kerak.');
        return true;
      }
      await channels.updateOne(
        { _id: state.channel.id },
        { $set: { title: state.channel.title, link } },
        { upsert: true }
      );
      states.delete(adminId);
      await send(message.chat.id, `✅ <b>${escapeHtml(state.channel.title)}</b> qo‘shildi.`);
      await send(message.chat.id, '📢 Majburiy obuna bo‘limi:', keyboard([
        [callbackButton('📢 Kanallar ro‘yxati', 'adm:ch')]
      ]));
      return true;
    }
    return false;
  }

  async function handleAdminCallback(query) {
    if (!isAdmin(query.from?.id) || query.message?.chat?.type !== 'private') {
      await telegramApi('answerCallbackQuery', {
        callback_query_id: query.id,
        text: 'Adminlar uchun.',
        show_alert: true
      });
      return;
    }
    const adminId = String(query.from.id);
    const callbackData = query.data || '';
    const data = ({
      'admin:stats': 'adm:stats',
      'admin:broadcast': 'adm:bc',
      'admin:subscribe': 'adm:ch'
    })[callbackData] || callbackData;
    try {
      await telegramApi('answerCallbackQuery', {
        callback_query_id: query.id,
        ...(data === 'adm:bc_stop' ? { text: 'To‘xtatilmoqda...' } : {})
      });
      if (callbackData === 'admin:close') {
        states.delete(adminId);
        return telegramApi('deleteMessage', {
          chat_id: query.message.chat.id,
          message_id: query.message.message_id
        });
      }
      if (callbackData === 'admin:users') return showUsers(query);
      if (data === 'adm:menu') return showMenu(query);
      if (data === 'adm:cancel') {
        states.delete(adminId);
        return edit(query, '❌ Bekor qilindi.', back);
      }
      if (data === 'adm:stats') return showStats(query);
      if (data === 'adm:ch') return showChannels(query);
      if (data === 'adm:chadd') {
        states.set(adminId, { step: 'channel_add' });
        return edit(
          query,
          '➕ <b>Kanal qo‘shish</b>\n\n' +
            'Botni kanalga admin qiling, so‘ng @username, kanal ID yoki postni forward qiling.\n' +
            'Bekor qilish: /cancel',
          keyboard([[callbackButton('❌ Bekor qilish', 'adm:cancel')]])
        );
      }
      if (data.startsWith('adm:chdel:')) {
        const id = data.slice('adm:chdel:'.length);
        await channels.deleteOne({ _id: id });
        return showChannels(query);
      }
      if (data === 'adm:bc') {
        if (job) return send(query.message.chat.id, '⏳ Xabar yuborish jarayoni allaqachon ketmoqda.');
        states.set(adminId, { step: 'broadcast_message' });
        return edit(
          query,
          '📨 <b>Xabar yuborish</b>\n\nYuboriladigan matn yoki bitta media xabarni yuboring. ' +
            'Albom qo‘llab-quvvatlanmaydi. Bekor qilish: /cancel',
          keyboard([[callbackButton('❌ Bekor qilish', 'adm:cancel')]])
        );
      }
      if (data === 'adm:bc_btn' || data === 'adm:bc_nobtn') {
        const state = states.get(adminId);
        if (!state?.draft) return send(query.message.chat.id, 'Xabar topilmadi. /admin ni qayta bosing.');
        if (data === 'adm:bc_nobtn') {
          state.draft.markup = null;
          return sendPreview(query.message, state);
        }
        state.step = 'broadcast_buttons';
        return send(
          query.message.chat.id,
          '🔘 Inline tugmalarni yuboring.\nFormat: <code>Tugma matni - https://link</code>\n' +
            'Har qator yangi qator; bir qatordagi tugmalarni | bilan ajrating.',
          keyboard([[callbackButton('❌ Bekor qilish', 'adm:cancel')]])
        );
      }
      if (data === 'adm:bc_go') {
        const state = states.get(adminId);
        if (!state?.draft) return send(query.message.chat.id, 'Xabar topilmadi. /admin ni qayta bosing.');
        if (job) return send(query.message.chat.id, '⏳ Boshqa yuborish jarayoni ketyapti.');
        states.delete(adminId);
        runBroadcast(query.message.chat.id, state.draft)
          .catch((error) => console.error('Broadcast failed:', error));
        return;
      }
      if (data === 'adm:bc_stop') {
        if (job) job.stop = true;
        return;
      }
    } catch (error) {
      console.error('Admin panel action failed:', error);
      await send(query.message.chat.id, '❌ Amalni bajarib bo‘lmadi. Loglarni tekshiring.');
    }
  }

  return { handleAdminMessage, handleAdminCallback, sendAdmin };
}
