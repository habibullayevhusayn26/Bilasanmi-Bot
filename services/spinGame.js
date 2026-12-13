import { randomInt } from 'node:crypto';

export class SpinError extends Error {
  constructor(code, status, message) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function chooseSpinPrize(prizes, chooseNumber = randomInt) {
  const available = prizes.filter((prize) =>
    Number.isInteger(prize.weight) && prize.weight > 0 &&
    Number.isInteger(prize.remaining) && prize.remaining > 0
  );
  const totalWeight = available.reduce((total, prize) => total + prize.weight, 0);
  if (!totalWeight) return null;

  let choice = chooseNumber(totalWeight);
  for (const prize of available) {
    if (choice < prize.weight) return prize;
    choice -= prize.weight;
  }
  throw new Error('Spin prize selection was outside the weighted range.');
}

export async function spinOnce({ mongoClient, spinPrizes, spins, users, userId }) {
  const session = mongoClient.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      if (await spins.findOne({ userId }, { session })) {
        throw new SpinError('SPIN_ALREADY_USED', 409, 'Siz bepul spin imkoniyatingizni ishlatib bo‘lgansiz.');
      }
      const availablePrizes = await spinPrizes.find(
        { remaining: { $gt: 0 } },
        { session }
      ).toArray();
      const prize = chooseSpinPrize(availablePrizes);
      if (!prize) throw new SpinError('SPIN_NO_STOCK', 503, 'Hozircha sovrinlar qolmagan. Keyinroq urinib ko‘ring.');
      const stockUpdate = await spinPrizes.updateOne(
        { _id: prize._id, remaining: { $gt: 0 } },
        { $inc: { remaining: -1 } },
        { session }
      );
      if (!stockUpdate.matchedCount) {
        throw new SpinError('SPIN_STOCK_CHANGED', 409, 'Sovrinlar soni o‘zgardi. Qayta urinib ko‘ring.');
      }
      const inviter = await users.findOne(
        { _id: userId },
        { projection: { spinInvitedBy: 1 }, session }
      );
      const spin = {
        userId,
        prizeId: prize._id,
        prizeName: prize.name,
        invitedBy: inviter?.spinInvitedBy && inviter.spinInvitedBy !== userId
          ? inviter.spinInvitedBy
          : null,
        spunAt: new Date()
      };
      await spins.insertOne(spin, { session });
      result = { prizeId: spin.prizeId, prizeName: spin.prizeName };
    });
  } catch (error) {
    if (error.code === 11000) {
      throw new SpinError('SPIN_ALREADY_USED', 409, 'Siz bepul spin imkoniyatingizni ishlatib bo‘lgansiz.');
    }
    throw error;
  } finally {
    await session.endSession();
  }
  return result;
}
