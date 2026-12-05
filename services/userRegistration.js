function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[character]));
}

export async function registerUser(user, { users, telegramApi, adminIds, logger = console }) {
  const now = new Date();
  const result = await users.updateOne(
    { _id: user.id },
    { $set: { name: user.name, lastSeen: now, blocked: false }, $setOnInsert: { firstSeen: now } },
    { upsert: true }
  );
  if (!result.upsertedCount) return false;
  if (!adminIds.size) return true;

  let subscriberCount;
  try {
    subscriberCount = await users.countDocuments({});
  } catch (error) {
    logger.error('Could not count subscribers for admin notification:', error.message);
    return true;
  }

  const text = `Botga yangi obunachi qo‘shildi: <a href="tg://user?id=${escapeHtml(user.id)}">${escapeHtml(user.name)}</a>\n` +
    `Obunachilar soni: ${subscriberCount}`;
  await Promise.all([...adminIds].map(async (adminId) => {
    try {
      await telegramApi('sendMessage', {
        chat_id: adminId,
        text,
        parse_mode: 'HTML'
      });
    } catch (error) {
      logger.error(`Could not notify admin ${adminId} about a new subscriber:`, error.message);
    }
  }));
  return true;
}
