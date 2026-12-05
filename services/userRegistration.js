export async function registerUser(user, { users, onNewSubscriber, logger = console }) {
  const now = new Date();
  const result = await users.updateOne(
    { _id: user.id },
    { $set: { name: user.name, lastSeen: now, blocked: false }, $setOnInsert: { firstSeen: now } },
    { upsert: true }
  );
  if (!result.upsertedCount) return false;

  try {
    onNewSubscriber(user);
  } catch (error) {
    logger.error('Could not queue new subscriber notification:', error.message);
  }
  return true;
}
