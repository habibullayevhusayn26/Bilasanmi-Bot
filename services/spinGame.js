import { randomInt } from 'node:crypto';

export const SPIN_TOTAL_LIMIT = 200;

export class SpinError extends Error {
  constructor(code, status, message) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export async function migrateLegacySpinProbabilities(spinPrizes) {
  const prizes = await spinPrizes.find({}).toArray();
  const legacyPrizes = prizes.filter((prize) => prize.probabilityPercent === undefined);
  if (!legacyPrizes.length) return;
  if (legacyPrizes.some((prize) => !Number.isInteger(prize.weight) || prize.weight < 1)) {
    throw new Error('Legacy spin prize is missing a valid weight; fix the prize configuration before startup.');
  }
  const configuredTotal = prizes
    .filter((prize) => prize.probabilityPercent !== undefined)
    .reduce((total, prize) => total + prize.probabilityPercent, 0);
  const remainingPercent = SPIN_TOTAL_LIMIT - configuredTotal;
  if (remainingPercent < 0) {
    throw new Error(`Configured spin prize probabilities exceed ${SPIN_TOTAL_LIMIT}%.`);
  }
  const totalWeight = legacyPrizes.reduce((total, prize) => total + prize.weight, 0);
  const allocations = legacyPrizes.map((prize) => {
    const exact = prize.weight * remainingPercent / totalWeight;
    return { prize, probabilityPercent: Math.floor(exact), remainder: exact % 1 };
  });
  let undistributed = remainingPercent - allocations.reduce((total, item) => total + item.probabilityPercent, 0);
  allocations.sort((left, right) => right.remainder - left.remainder);
  for (let index = 0; undistributed > 0; index++, undistributed--) {
    allocations[index % allocations.length].probabilityPercent++;
  }
  for (const { prize, probabilityPercent } of allocations) {
    await spinPrizes.updateOne(
      { _id: prize._id, probabilityPercent: { $exists: false } },
      { $set: { probabilityPercent }, $unset: { weight: '' } }
    );
  }
}

export function chooseSpinPrize(prizes, chooseNumber = randomInt) {
  const available = prizes.filter((prize) =>
    Number.isInteger(prize.probabilityPercent) && prize.probabilityPercent > 0 &&
    Number.isInteger(prize.remaining) && prize.remaining > 0
  );
  const totalProbability = available.reduce((total, prize) => total + prize.probabilityPercent, 0);
  if (!totalProbability) return null;

  let choice = chooseNumber(totalProbability);
  for (const prize of available) {
    if (choice < prize.probabilityPercent) return prize;
    choice -= prize.probabilityPercent;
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
      const configuredPrizes = await spinPrizes.find({}, { session }).toArray();
      const configuredTotal = configuredPrizes.reduce((total, prize) => total + prize.probabilityPercent, 0);
      if (configuredTotal > SPIN_TOTAL_LIMIT) {
        throw new SpinError('SPIN_ODDS_NOT_CONFIGURED', 409, 'Baraban sovrinlarining ehtimoli jami 200% dan oshmasligi kerak.');
      }
      const availablePrizes = configuredPrizes.filter((prize) => prize.remaining > 0);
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
