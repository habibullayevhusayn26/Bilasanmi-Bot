function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[character]));
}

function subscriberLink(user) {
  const name = Array.from(String(user.name ?? 'Do‘st')).slice(0, 80).join('');
  return `<a href="tg://user?id=${escapeHtml(user.id)}">${escapeHtml(name)}</a>`;
}

export function createSubscriberNotifier({
  users,
  telegramApi,
  adminIds,
  logger = console,
  batchWindowMs = 5000
}) {
  const pending = [];
  let timer;
  let flushQueue = Promise.resolve();

  async function sendBatch(batch) {
    let subscriberCount = '—';
    try {
      subscriberCount = await users.countDocuments({});
    } catch (error) {
      logger.error('Could not count subscribers for admin notification:', error.message);
    }

    const text = batch.length === 1
      ? `Botga yangi obunachi qo‘shildi: ${subscriberLink(batch[0])}\nObunachilar soni: ${subscriberCount}`
      : `Botga ${batch.length} ta yangi obunachi qo‘shildi:\n` +
        `${batch.slice(0, 20).map((user) => `• ${subscriberLink(user)}`).join('\n')}` +
        `${batch.length > 20 ? `\n… yana ${batch.length - 20} ta` : ''}\n` +
        `Obunachilar soni: ${subscriberCount}`;

    await Promise.all([...adminIds].map(async (adminId) => {
      try {
        await telegramApi('sendMessage', {
          chat_id: adminId,
          text,
          parse_mode: 'HTML'
        });
      } catch (error) {
        logger.error(`Could not notify admin ${adminId} about new subscribers:`, error.message);
      }
    }));
  }

  function flush() {
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (!pending.length || !adminIds.size) return flushQueue;

    const batch = pending.splice(0);
    flushQueue = flushQueue.then(() => sendBatch(batch));
    return flushQueue;
  }

  function enqueue(user) {
    if (!adminIds.size) return;
    pending.push({ id: user.id, name: user.name });
    if (timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      void flush().catch((error) =>
        logger.error('Could not send batched subscriber notifications:', error.message)
      );
    }, batchWindowMs);
    timer.unref?.();
  }

  return { enqueue, flush };
}
