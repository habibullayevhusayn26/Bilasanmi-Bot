export async function registerUser(user, { users, onNewSubscriber, referralId = '', logger = console }) {
  const now = new Date();
  const update = { $set: { name: user.name, lastSeen: now, blocked: false }, $setOnInsert: { firstSeen: now } };
  if (referralId && referralId !== user.id) {
    update.$setOnInsert.referredBy = referralId;
  }
  const result = await users.updateOne(
    { _id: user.id },
    update,
    { upsert: true }
  );
  if (referralId && referralId !== user.id && !result.upsertedCount) {
    await users.updateOne(
      { _id: user.id, referredBy: { $in: [null, ''] } },
      { $set: { referredBy: referralId } }
    );
  }
  if (!result.upsertedCount) return false;

  try {
    onNewSubscriber(user);
  } catch (error) {
    logger.error('Could not queue new subscriber notification:', error.message);
  }
  return true;
}
