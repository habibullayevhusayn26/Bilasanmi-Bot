import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';
import { createAdminPanel } from './admin.js';
import { chooseSpinPrize, migrateLegacySpinProbabilities, SPIN_TOTAL_LIMIT, SpinError, spinOnce } from './services/spinGame.js';
import {
  buildResultsCard,
  configureResultsCard,
  getResultsText,
  invalidateResultsCardCache,
  reserveResultsCardRequest,
  sendResultsWithFallback
} from './services/resultsCard.js';
import {
  applyPremiumEmojiMarkup,
  applyPremiumEmojiToPayload,
  applyPremiumEmojiToReplyMarkup
} from './services/telegramEmojis.js';
import { registerUser as registerNewUser } from './services/userRegistration.js';
import { createInlineQuizResult } from './services/inlineMode.js';
import {
  setLocalizedBotNames,
  setLocalizedBotShortDescriptions
} from './services/botDescriptions.js';
import { createSubscriberNotifier } from './services/subscriberNotifications.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

async function loadEnv() {
  try {
    const contents = await readFile(path.join(ROOT, '.env'), 'utf8');
    for (const line of contents.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!match || process.env[match[1]] !== undefined) continue;
      const value = match[2].replace(/^(['"])(.*)\1$/, '$2');
      process.env[match[1]] = value;
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

await loadEnv();

const BOT_TOKEN = process.env.BOT_TOKEN || '';
const WEB_APP_URL = process.env.WEB_APP_URL || '';
const MONGODB_URI = process.env.MONGODB_URI || '';
const MONGODB_DB = process.env.MONGODB_DB || 'meni_bilasanmi';
const PORT = Number(process.env.PORT || 3000);
const BOT_POLLING = process.env.BOT_POLLING !== 'false';
const MAX_BODY_BYTES = 64 * 1024;
const MAX_AUTH_AGE_SECONDS = 24 * 60 * 60;
const MIN_QUESTIONS = 5;
const MAX_QUESTIONS = 15;
const ADMIN_IDS = new Set((process.env.ADMIN_IDS || '')
  .split(',')
  .map((id) => id.trim())
  .filter((id) => /^\d+$/.test(id)));
const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg'
};
const NO_CACHE_FILES = new Set([
  '/',
  '/index.html',
  '/spin-wheel.html',
  '/css/style.css',
  '/js/app.js',
  '/js/holiday.js'
]);
const STATIC_FILES = new Map([
  ['/', path.join(ROOT, 'index.html')],
  ['/spin-wheel.html', path.join(ROOT, 'spin-wheel.html')],
  ['/js/spin-wheel.js', path.join(ROOT, 'js', 'spin-wheel.js')],
  ['/index.html', path.join(ROOT, 'index.html')],
  ['/css/style.css', path.join(ROOT, 'css', 'style.css')],
  ['/js/app.js', path.join(ROOT, 'js', 'app.js')],
  ['/js/holiday.js', path.join(ROOT, 'js', 'holiday.js')],
  ['/js/templates.js', path.join(ROOT, 'js', 'templates.js')],
  ['/images/banner.png', path.join(ROOT, 'images', 'banner.png')],
  ['/assets/referral-story.png', path.join(ROOT, 'assets', 'referral-story.png')],
  ['/images/new-year-2027.png', path.join(ROOT, 'images', 'new-year-2027.png')],
  ['/images/corner-top-left.png', path.join(ROOT, 'images', 'corner-top-left.png')],
  ['/images/corner-bottom-right.png', path.join(ROOT, 'images', 'corner-bottom-right.png')],
  ['/music/Bobby%20Helms%20Jingle%20Bell%20Rock.m4a', path.join(ROOT, 'music', 'Bobby Helms Jingle Bell Rock.m4a')],
  ['/music/Harry%20Potter%20Hedwig%20s%20Song%20HQ.m4a', path.join(ROOT, 'music', 'Harry Potter Hedwig s Song HQ.m4a')]
]);

class HttpError extends Error {
  constructor(status, message, channels = undefined) {
    super(message);
    this.status = status;
    this.channels = channels;
  }
}

function requireConfiguration() {
  if (!/^\d+:[A-Za-z0-9_-]+$/.test(BOT_TOKEN)) {
    throw new Error('BOT_TOKEN is missing or invalid. Set it in .env.');
  }
  if (!/^mongodb(?:\+srv)?:\/\//.test(MONGODB_URI)) {
    throw new Error('MONGODB_URI is missing or invalid. Set it in .env.');
  }
  if (!/^[A-Za-z0-9_-]+$/.test(MONGODB_DB)) {
    throw new Error('MONGODB_DB must contain only letters, numbers, underscores, or hyphens.');
  }
  let url;
  try {
    url = new URL(WEB_APP_URL);
  } catch {
    throw new Error('WEB_APP_URL must be a public HTTPS URL.');
  }
  if (url.protocol !== 'https:') {
    throw new Error('WEB_APP_URL must use HTTPS for Telegram Web Apps.');
  }
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
    throw new Error('PORT must be a valid TCP port.');
  }
}

function sendJson(response, status, value) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  response.end(JSON.stringify(value));
}

async function readJson(request) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > MAX_BODY_BYTES) throw new HttpError(413, 'So‘rov hajmi juda katta.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'JSON formati noto‘g‘ri.');
  }
}

function authenticate(initData) {
  if (!initData) throw new HttpError(401, 'Telegram orqali qayta kiring.');
  const params = new URLSearchParams(initData);
  const receivedHash = params.get('hash');
  const authDate = Number(params.get('auth_date'));
  const userValue = params.get('user');
  if (!receivedHash || !/^[a-f0-9]{64}$/i.test(receivedHash) || !userValue || !Number.isFinite(authDate)) {
    throw new HttpError(401, 'Telegram tasdiqlash ma’lumoti noto‘g‘ri.');
  }
  const now = Math.floor(Date.now() / 1000);
  if (authDate > now + 30 || now - authDate > MAX_AUTH_AGE_SECONDS) {
    throw new HttpError(401, 'Telegram tasdiqlash muddati tugagan. Ilovani qayta oching.');
  }
  // Telegram's bot-token HMAC includes signature; only hash is excluded.
  params.delete('hash');
  const checkString = [...params.entries()]
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
  const secretKey = createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  const expectedHash = createHmac('sha256', secretKey).update(checkString).digest();
  const actualHash = Buffer.from(receivedHash, 'hex');
  if (actualHash.length !== expectedHash.length || !timingSafeEqual(actualHash, expectedHash)) {
    throw new HttpError(401, 'Telegram tasdiqlash imzosi noto‘g‘ri.');
  }
  let telegramUser;
  try {
    telegramUser = JSON.parse(userValue);
  } catch {
    throw new HttpError(401, 'Telegram foydalanuvchisi noto‘g‘ri.');
  }
  if (!telegramUser.id) throw new HttpError(401, 'Telegram foydalanuvchisi topilmadi.');
  return {
    id: String(telegramUser.id),
    name: [telegramUser.first_name, telegramUser.last_name].filter(Boolean).join(' ') || 'Do‘st'
  };
}

let mongoClient;
let quizzes;
let users;
let channels;
let broadcasts;
let letters;
let spinPrizes;
let spins;
let botUsername = '';
let botId;
let adminPanel;
let subscriberNotifier;
const adminStates = new Map();
let broadcastJob = null;
let letterJob = null;
let shuttingDown = false;

function ownerQuiz(quiz) {
  return {
    id: quiz._id,
    title: quiz.title,
    owner: quiz.owner,
    questions: quiz.questions,
    results: quiz.results.map(({ name, score, answers }) => ({ name, score, answers })),
    published: quiz.published,
    role: 'owner'
  };
}

async function quizFor(id) {
  const quiz = await quizzes.findOne({ _id: id });
  if (!quiz) throw new HttpError(404, 'Test topilmadi.');
  return quiz;
}

function cleanQuestions(value) {
  if (!Array.isArray(value) || value.length > MAX_QUESTIONS) {
    throw new HttpError(400, 'Savollar soni noto‘g‘ri.');
  }
  return value.map((question) => {
    if (!question || typeof question.text !== 'string') {
      throw new HttpError(400, 'Savol matni noto‘g‘ri.');
    }
    const text = question.text.trim();
    if (!text || text.length > 140 || !Array.isArray(question.options) ||
        question.options.length < 2 || question.options.length > 4) {
      throw new HttpError(400, 'Savol yoki javoblar soni noto‘g‘ri.');
    }
    const options = question.options.map((option) => String(option).trim());
    const hasValidRight = Number.isInteger(question.right) &&
      question.right >= 0 && question.right < options.length;
    if (options.some((option) => !option || option.length > 60) ||
        (question.right !== null && !hasValidRight)) {
      throw new HttpError(400, 'Javob variantlari noto‘g‘ri.');
    }
    return { text, options, right: question.right };
  });
}

function botInfo() {
  return { bot: botUsername };
}

function escapeTelegramHtml(value) {
  return String(value ?? '').replace(/[&<>]/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;'
  }[char]));
}

async function notifyQuizOwner(quiz, user, score) {
  const text = [
    '🔔 <b>Testingiz yechildi!</b>',
    '',
    `👤 <b>${escapeTelegramHtml(user.name)}</b> testingizni yechdi.`,
    `📝 Test: <b>${escapeTelegramHtml(quiz.title)}</b>`,
    `📊 Natija: <b>${score}/${quiz.questions.length}</b>`
  ].join('\n');

  try {
    await telegramApi('sendMessage', {
      chat_id: quiz.ownerId,
      text,
      parse_mode: 'HTML'
    });
  } catch (error) {
    console.error(`Quiz owner notification failed for quiz ${quiz._id}:`, error.message);
  }
}

async function registerUser(user, startPayload = '') {
  const referralId = /^ref_(.+)$/.exec(startPayload)?.[1] || '';
  return registerNewUser(user, {
    users,
    referralId,
    onNewSubscriber: (newUser) => subscriberNotifier.enqueue(newUser)
  });
}

function referralQuery(referrerId) {
  return {
    $or: [
      { referredByIds: referrerId },
      { referredBy: referrerId }
    ]
  };
}

function nextLetterUnlock(now = new Date()) {
  const year = now.getUTCFullYear();
  let unlockAt = new Date(Date.UTC(year, 11, 31, 18, 59, 0));
  if (now >= unlockAt) unlockAt = new Date(Date.UTC(year + 1, 11, 31, 18, 59, 0));
  return unlockAt;
}

async function requireChannelMembership(user) {
  const required = await channels.find({}).toArray();
  const memberships = await Promise.all(required.map(async (channel) => {
    try {
      const member = await telegramApi('getChatMember', {
        chat_id: channel._id,
        user_id: Number(user.id)
      });
      return { channel, member };
    } catch (error) {
      console.error(`Subscription check failed for channel ${channel._id}:`, error.message);
      throw new HttpError(503, 'Kanal obunasini tekshirib bo‘lmadi. Keyinroq urinib ko‘ring.');
    }
  }));
  const missing = memberships
    .filter(({ member }) => !['creator', 'administrator', 'member'].includes(member.status) &&
      !(member.status === 'restricted' && member.is_member))
    .map(({ channel }) => ({ title: channel.title, url: channel.link }));
  if (missing.length) {
    throw new HttpError(403, 'Ilovadan foydalanish uchun kanallarga obuna bo‘ling.', missing);
  }
}

async function handleApi(action, body, user) {
  if (action === 'me') {
    const userQuizzes = await quizzes.find(
      { ownerId: user.id },
      { projection: { _id: 1, title: 1, questions: 1, published: 1, results: 1 } }
    ).sort({ createdAt: -1 }).toArray();
    const referrals = await users.find(
      referralQuery(user.id),
      { projection: { name: 1 } }
    ).toArray();
    const now = new Date();
    const receivedLetters = await letters.find(
      { recipientIds: user.id },
      { projection: { senderId: 1, senderName: 1, text: 1, unlockAt: 1, createdAt: 1 } }
    ).sort({ createdAt: -1 }).toArray();
    const sentLetters = await letters.find(
      { senderId: user.id },
      { projection: { recipientIds: 1, text: 1, unlockAt: 1, createdAt: 1 } }
    ).sort({ createdAt: -1 }).toArray();
    const [spin, friendSpinCount, configuredPrizes] = await Promise.all([
      spins.findOne({ userId: user.id }),
      spins.countDocuments({ invitedBy: user.id }),
      spinPrizes.find(
        {},
        { projection: { _id: 1, name: 1, probabilityPercent: 1, remaining: 1 } }
      ).toArray()
    ]);
    const totalSpinProbability = configuredPrizes.reduce((total, prize) => total + prize.probabilityPercent, 0);
    const availablePrizes = configuredPrizes.filter((prize) => prize.remaining > 0);
    const isAdminUser = ADMIN_IDS.has(user.id);
    return {
      id: user.id,
      name: user.name,
      isAdmin: isAdminUser,
      spin: {
        hasSpun: isAdminUser ? false : Boolean(spin),
        prizeName: isAdminUser ? '' : (spin?.prizeName || ''),
        claimRequested: isAdminUser ? false : Boolean(spin?.claimRequestedAt),
        friendSpinCount,
        friendsRequired: 5,
        probabilitiesConfigured: totalSpinProbability <= SPIN_TOTAL_LIMIT,
        canClaim: isAdminUser ? false : Boolean(spin?.prizeName && !spin.claimRequestedAt && friendSpinCount >= 5),
        prizes: availablePrizes.map((prize) => ({
          id: String(prize._id),
          name: prize.name,
          probabilityPercent: prize.probabilityPercent,
          remaining: prize.remaining
        }))
      },
      referrals: referrals.map((referral) => ({
        id: referral._id,
        name: referral.name || 'Do‘st'
      })),
      quizzes: userQuizzes.map((quiz) => ({
        id: quiz._id,
        title: quiz.title,
        count: quiz.questions.length,
        published: quiz.published,
        attempts: quiz.results.length
      })),
      receivedLetters: receivedLetters.map((letter) => ({
        id: letter._id,
        senderName: letter.senderName,
        unlockAt: letter.unlockAt,
        text: letter.unlockAt <= now ? letter.text : null,
        unlocked: letter.unlockAt <= now
      })),
      sentLetters: sentLetters.map((letter) => ({
        id: letter._id,
        recipientCount: letter.recipientIds.length,
        unlockAt: letter.unlockAt,
        createdAt: letter.createdAt
      })),
      ...botInfo()
    };
  }

  if (action === 'spin') {
    if (ADMIN_IDS.has(user.id)) {
      const prizes = await spinPrizes.find({ remaining: { $gt: 0 } }).toArray();
      const prize = chooseSpinPrize(prizes);
      if (!prize) throw new HttpError(503, 'Hozircha sovrinlar qolmagan.');
      return {
        prizeId: prize._id,
        prizeName: prize.name,
        adminTestSpin: true,
        ...botInfo()
      };
    }
    let result;
    try {
      result = await spinOnce({ mongoClient, spinPrizes, spins, users, userId: user.id });
    } catch (error) {
      if (error instanceof SpinError) throw new HttpError(error.status, error.message);
      throw error;
    }
    return { ...result, ...botInfo() };
  }

  if (action === 'spin-claim') {
    if (!ADMIN_IDS.size) {
      throw new HttpError(503, 'Sovrin olish so‘rovi hozircha qabul qilinmaydi. Admin bilan bog‘laning.');
    }
    const spin = await spins.findOne({ userId: user.id });
    if (!spin) throw new HttpError(400, 'Avval bepul spinni aylantiring.');
    if (spin.claimRequestedAt) throw new HttpError(409, 'Sovrin olish so‘rovingiz adminga yuborilgan.');
    const friendSpinCount = await spins.countDocuments({ invitedBy: user.id });
    if (friendSpinCount < 5) {
      throw new HttpError(403, `Sovrinni olish uchun ${5 - friendSpinCount} ta do‘stingiz spin qilishi kerak.`);
    }
    const requestedAt = new Date();
    const update = await spins.updateOne(
      { userId: user.id, claimRequestedAt: { $exists: false } },
      { $set: { claimRequestedAt: requestedAt } }
    );
    if (!update.matchedCount) {
      throw new HttpError(409, 'Sovrinni olish so‘rovi avval yuborilgan.');
    }
    const notification = `🎁 <b>Spin sovrinini olish so‘rovi</b>\n\n` +
      `👤 <a href="tg://user?id=${escapeHtml(user.id)}">${escapeHtml(user.name)}</a>\n` +
      `🏆 Sovrin: <b>${escapeHtml(spin.prizeName)}</b>\n` +
      `✅ Spin qilgan yangi do‘stlari: <b>${friendSpinCount}/5</b>`;
    const deliveries = await Promise.allSettled([...ADMIN_IDS].map((adminId) =>
      telegramApi('sendMessage', { chat_id: adminId, text: notification, parse_mode: 'HTML' })
    ));
    if (!deliveries.some((delivery) => delivery.status === 'fulfilled')) {
      await spins.updateOne(
        { userId: user.id, claimRequestedAt: requestedAt },
        { $unset: { claimRequestedAt: '' } }
      );
      for (const delivery of deliveries) {
        if (delivery.status === 'rejected') console.error('Spin prize claim notification failed:', delivery.reason);
      }
      throw new HttpError(503, 'Adminlarga so‘rov yuborilmadi. Keyinroq qayta urinib ko‘ring.');
    }
    for (const delivery of deliveries) {
      if (delivery.status === 'rejected') console.error('Spin prize claim notification failed:', delivery.reason);
    }
    return { requested: true, ...botInfo() };
  }

  if (action === 'letter-send') {
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (text.length < 1 || text.length > 1000) {
      throw new HttpError(400, 'Maktub 1–1000 belgidan iborat bo‘lsin.');
    }
    const recipientId = typeof body.recipientId === 'string' ? body.recipientId.trim() : '';
    if (!recipientId) {
      throw new HttpError(400, 'Maktub yuborish uchun bitta do‘stni tanlang.');
    }
    const recipient = await users.findOne({
      _id: recipientId,
      ...referralQuery(user.id)
    }, { projection: { _id: 1 } });
    if (!recipient) {
      throw new HttpError(403, 'Tanlangan foydalanuvchi do‘stlaringiz ro‘yxatida yo‘q.');
    }
    const recipientIds = [recipientId];
    const unlockAt = nextLetterUnlock(new Date());
    const letter = {
      _id: randomBytes(9).toString('hex'),
      senderId: user.id,
      senderName: user.name,
      recipientIds,
      text,
      unlockAt,
      createdAt: new Date(),
      deliveredIds: []
    };
    await letters.insertOne(letter);
    for (const recipientId of recipientIds) {
      try {
        await telegramApi('sendMessage', {
          chat_id: recipientId,
          text: `💌 ${escapeHtml(user.name)} sizga yopiq Yangi yil maktubi qoldirdi.\n\nMaktub 31-dekabr kuni soat 23:59 da ochiladi.`,
          parse_mode: 'HTML'
        });
      } catch (error) {
        console.error(`Could not notify letter recipient ${recipientId}:`, error.message);
      }
    }
    return { sent: true, unlockAt, recipientCount: recipientIds.length, ...botInfo() };
  }

  if (action === 'open') {
    const quiz = await quizFor(String(body.id || ''));
    if (quiz.ownerId === user.id) return { ...ownerQuiz(quiz), ...botInfo() };
    if (!quiz.published) throw new HttpError(404, 'Test hali e’lon qilinmagan.');
    const previous = quiz.results.find((result) => result.userId === user.id);
    if (previous) {
      return {
        role: 'guest',
        id: quiz._id,
        result: { score: previous.score, total: quiz.questions.length },
        ...botInfo()
      };
    }
    return {
      role: 'guest',
      id: quiz._id,
      owner: quiz.owner,
      questions: quiz.questions.map(({ text, options }) => ({ text, options })),
      ...botInfo()
    };
  }

  if (action === 'delete') {
    const id = String(body.id || '');
    if (!id) throw new HttpError(400, 'O‘chiriladigan test IDsi ko‘rsatilmagan.');
    const quiz = await quizzes.findOne(
      { _id: id, ownerId: user.id },
      { projection: { results: 1 } }
    );
    if (!quiz) throw new HttpError(404, 'Test topilmadi.');
    const deleted = await quizzes.deleteOne({ _id: id, ownerId: user.id });
    if (!deleted.deletedCount) throw new HttpError(404, 'Test topilmadi.');
    invalidateResultsCardCache(user.id, ...(quiz.results || []).map((result) => result.userId));
    return { deleted: true, ...botInfo() };
  }

  if (action === 'save') {
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title || title.length > 50) throw new HttpError(400, 'Test nomi 1–50 belgidan iborat bo‘lsin.');
    const questions = cleanQuestions(body.questions);
    if (body.id) {
      const id = String(body.id);
      const existing = await quizFor(id);
      if (existing.ownerId !== user.id) throw new HttpError(403, 'Bu test sizga tegishli emas.');
      if (existing.results.length) throw new HttpError(409, 'Test yechilgach savollarni o‘zgartirib bo‘lmaydi.');
      if (existing.published && questions.some((question) => question.right === null)) {
        throw new HttpError(400, 'E’lon qilingan testda har bir savol uchun to‘g‘ri javobni belgilang.');
      }
      const updated = await quizzes.updateOne(
        { _id: id, ownerId: user.id, 'results.0': { $exists: false } },
        { $set: { title, questions, updatedAt: new Date() } }
      );
      if (!updated.matchedCount) {
        const latest = await quizFor(id);
        if (latest.ownerId !== user.id) throw new HttpError(403, 'Bu test sizga tegishli emas.');
        throw new HttpError(409, 'Test yechilgach savollarni o‘zgartirib bo‘lmaydi.');
      }
      return { ...ownerQuiz(await quizFor(id)), ...botInfo() };
    }

    const quiz = {
      _id: randomBytes(9).toString('hex'),
      ownerId: user.id,
      owner: user.name,
      title,
      questions,
      results: [],
      published: false,
      createdAt: new Date(),
      updatedAt: new Date()
    };
    await quizzes.insertOne(quiz);
    invalidateResultsCardCache(user.id);
    return { ...ownerQuiz(quiz), ...botInfo() };
  }

  if (action === 'publish') {
    const id = String(body.id || '');
    const quiz = await quizFor(id);
    if (quiz.ownerId !== user.id) throw new HttpError(403, 'Bu test sizga tegishli emas.');
    if (quiz.questions.length < MIN_QUESTIONS || quiz.questions.length > MAX_QUESTIONS) {
      throw new HttpError(400, `Testni e’lon qilish uchun ${MIN_QUESTIONS}–${MAX_QUESTIONS} ta savol kerak.`);
    }
    if (quiz.questions.some((question) =>
      !Number.isInteger(question.right) || question.right < 0 || question.right >= question.options.length
    )) {
      throw new HttpError(400, 'E’lon qilishdan oldin har bir savol uchun to‘g‘ri javobni belgilang.');
    }
    const updated = await quizzes.updateOne(
      {
        _id: id,
        ownerId: user.id,
        'questions.4': { $exists: true },
        'questions.15': { $exists: false }
      },
      { $set: { published: true, updatedAt: new Date() } }
    );
    if (!updated.matchedCount) {
      throw new HttpError(409, 'Savollar o‘zgardi. Sahifani yangilab qayta urinib ko‘ring.');
    }
    return { ...ownerQuiz(await quizFor(id)), ...botInfo() };
  }

  if (action === 'submit') {
    const id = String(body.id || '');
    const quiz = await quizzes.findOne({ _id: id });
    if (!quiz || !quiz.published) throw new HttpError(404, 'E’lon qilingan test topilmadi.');
    if (quiz.ownerId === user.id) throw new HttpError(403, 'O‘z testingizni yecha olmaysiz.');
    const previous = quiz.results.find((entry) => entry.userId === user.id);
    if (previous) return { score: previous.score, total: quiz.questions.length, ...botInfo() };
    if (!Array.isArray(body.answers) || body.answers.length !== quiz.questions.length ||
        body.answers.some((answer, index) => !Number.isInteger(answer) ||
          answer < 0 || answer >= quiz.questions[index].options.length)) {
      throw new HttpError(400, 'Javoblar to‘liq yoki to‘g‘ri formatda emas.');
    }
    const score = body.answers.reduce(
      (total, answer, index) => total + Number(answer === quiz.questions[index].right),
      0
    );
    const submitted = await quizzes.updateOne(
      { _id: id, ownerId: { $ne: user.id }, published: true, 'results.userId': { $ne: user.id } },
      {
        $push: {
          results: {
            userId: user.id,
            name: user.name,
            answers: body.answers,
            score,
            completedAt: new Date()
          }
        },
        $set: { updatedAt: new Date() }
      }
    );
    if (!submitted.matchedCount) {
      const latest = await quizFor(id);
      const repeated = latest.results.find((entry) => entry.userId === user.id);
      if (repeated) return { score: repeated.score, total: latest.questions.length, ...botInfo() };
      if (latest.ownerId === user.id) throw new HttpError(403, 'O‘z testingizni yecha olmaysiz.');
      if (!latest.published) throw new HttpError(404, 'E’lon qilingan test topilmadi.');
      throw new HttpError(409, 'Javob saqlanmadi. Qayta urinib ko‘ring.');
    }
    invalidateResultsCardCache(
      user.id,
      quiz.ownerId,
      ...(quiz.results || []).map((result) => result.userId)
    );
    await notifyQuizOwner(quiz, user, score);
    return { score, total: quiz.questions.length, ...botInfo() };
  }

  throw new HttpError(404, 'API amali topilmadi.');
}

async function serveStatic(pathname, response) {
  const filename = STATIC_FILES.get(pathname);
  if (!filename) return sendJson(response, 404, { error: 'Sahifa topilmadi.' });
  try {
    const contents = await readFile(filename);
    response.writeHead(200, {
      'Content-Type': MIME_TYPES[path.extname(filename)] || 'application/octet-stream',
      'Cache-Control': NO_CACHE_FILES.has(pathname) ? 'no-store, max-age=0' : 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff'
    });
    response.end(contents);
  } catch (error) {
    if (error.code === 'ENOENT') return sendJson(response, 404, { error: 'Fayl topilmadi.' });
    throw error;
  }
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    if (request.method === 'GET' && url.pathname === '/health') {
      return sendJson(response, 200, { ok: true });
    }
    if (request.method === 'GET') return await serveStatic(url.pathname, response);
    if (request.method !== 'POST' || !url.pathname.startsWith('/api/')) {
      return sendJson(response, 405, { error: 'Bu HTTP amali qo‘llab-quvvatlanmaydi.' });
    }
    const body = await readJson(request);
    const user = authenticate(request.headers['x-init-data']);
    await registerUser(user);
    await requireChannelMembership(user);
    const result = await handleApi(url.pathname.slice('/api/'.length), body, user);
    return sendJson(response, 200, result);
  } catch (error) {
    if (response.headersSent) {
      response.destroy(error);
      return;
    }
    if (error instanceof HttpError) {
      const payload = { error: error.message };
      if (error.channels) payload.channels = error.channels;
      return sendJson(response, error.status, payload);
    }
    console.error('Request failed:', error);
    return sendJson(response, 500, { error: 'Serverda ichki xatolik yuz berdi.' });
  }
});

async function telegramRequest(method, options) {
  const response = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, options);
  const result = await response.json();
  if (!response.ok || !result.ok) {
    const error = new Error(`Telegram ${method} failed: ${result.description || response.statusText}`);
    error.errorCode = result.error_code;
    error.parameters = result.parameters || {};
    throw error;
  }
  return result.result;
}

async function telegramApi(method, payload = {}) {
  const formattedPayload = applyPremiumEmojiToPayload(method, payload);
  return telegramRequest(method, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(formattedPayload)
  });
}

async function telegramPhoto(chatId, image, caption, replyMarkup) {
  const form = new FormData();
  form.append('chat_id', String(chatId));
  form.append('photo', new Blob([image], { type: 'image/png' }), 'natijalar.png');
  form.append('caption', applyPremiumEmojiMarkup(caption));
  form.append('parse_mode', 'HTML');
  if (replyMarkup) {
    form.append('reply_markup', JSON.stringify(applyPremiumEmojiToReplyMarkup(replyMarkup)));
  }
  return telegramRequest('sendPhoto', { method: 'POST', body: form });
}

function appLink(quizId) {
  const url = new URL(WEB_APP_URL);
  if (quizId) url.searchParams.set('quiz', quizId);
  return url.toString();
}

function referralAppLink(userId) {
  const url = new URL(WEB_APP_URL);
  url.searchParams.set('startapp', `ref_${userId}`);
  return url.toString();
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"]/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;'
  }[char]));
}

function startKeyboard(quizId) {
  if (quizId) {
    return {
      inline_keyboard: [[{
        text: 'Testni yechish',
        web_app: { url: appLink(quizId) },
        style: 'primary'
      }]]
    };
  }
  const musicUrl = new URL(appLink());
  musicUrl.hash = 'music';
  return {
    inline_keyboard: [
      [{ text: '➕ Yangi test tuzish', web_app: { url: appLink() }, style: 'primary' }],
      [
        { text: '📊 Natijalarim', callback_data: 'results' },
        { text: '♫ Musiqa', web_app: { url: musicUrl.toString() } }
      ]
    ]
  };
}

async function sendStart(message, user, startPayload) {
  const name = escapeHtml(user.name);
  const referralInvite = startPayload?.match(/^ref_(.+)$/)?.[1];
  if (referralInvite) {
    return telegramApi('sendPhoto', {
      chat_id: message.chat.id,
      photo: new URL('/images/banner.png', WEB_APP_URL).toString(),
      caption: `🎁 <b>${name}, do‘sting sizni botga taklif qildi!</b>\n\nDo‘stlaring seni qanchalik yaxshi bilishini tekshirish uchun ilovani oching.`,
      parse_mode: 'HTML',
      reply_markup: startKeyboard()
    });
  }
  const quizId = startPayload;
  const caption = quizId
    ? `🎄 <b>Meni bilasanmi? · 2027</b>\n\nSalom, <b>${name}</b>!\n\n` +
      '<blockquote>Do‘stingiz yuborgan testni yechib, natijangizni ko‘ring.</blockquote>'
    : `🎄 <b>Meni bilasanmi? · 2027</b>\n\nSalom, <b>${name}</b>! Yangi yil muborak 🎄\n\n` +
      '<blockquote>Test tuz, linkni do‘stlaringga yubor va ular seni qanchalik bilishini ko‘r.</blockquote>';
  return telegramApi('sendPhoto', {
    chat_id: message.chat.id,
    photo: new URL('/images/banner.png', WEB_APP_URL).toString(),
    caption,
    parse_mode: 'HTML',
    reply_markup: startKeyboard(quizId)
  });
}

async function sendResults(callbackQuery) {
  const userId = String(callbackQuery.from.id);
  const retryAfter = reserveResultsCardRequest(userId);
  if (retryAfter) {
    await telegramApi('answerCallbackQuery', {
      callback_query_id: callbackQuery.id,
      text: `Natijalar yaqinda yuborildi. ${retryAfter} soniyadan keyin qayta urinib ko‘ring.`,
      show_alert: true
    });
    return;
  }
  await telegramApi('answerCallbackQuery', { callback_query_id: callbackQuery.id });
  const chatId = callbackQuery.message.chat.id;
  const replyMarkup = callbackQuery.message.reply_markup;
  let statusMessage;
  try {
    statusMessage = await telegramApi('sendMessage', {
      chat_id: chatId,
      text: '⏳ Natijangiz tayyorlanmoqda...'
    });
  } catch (error) {
    console.error('Could not send results progress message:', error.message);
  }
  const refreshUploadAction = () => {
    telegramApi('sendChatAction', { chat_id: chatId, action: 'upload_photo' })
      .catch((error) => console.error('Could not refresh results upload animation:', error.message));
  };
  refreshUploadAction();
  const actionTimer = setInterval(refreshUploadAction, 4000);
  try {
    await sendResultsWithFallback({
      userId,
      buildCard: () => buildResultsCard(userId, callbackQuery.from),
      getText: () => getResultsText(userId),
      sendPhoto: (image, caption) => telegramPhoto(chatId, image, caption, replyMarkup),
      sendText: (text) => telegramApi('sendMessage', {
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        reply_markup: replyMarkup
      })
    });
  } catch (error) {
    console.error('Could not prepare results:', error);
    await telegramApi('sendMessage', {
      chat_id: chatId,
      text: 'Natijalaringizni tayyorlashda xatolik yuz berdi. Keyinroq qayta urinib ko‘ring.',
      reply_markup: replyMarkup
    });
  } finally {
    clearInterval(actionTimer);
    if (statusMessage?.message_id) {
      try {
        await telegramApi('deleteMessage', { chat_id: chatId, message_id: statusMessage.message_id });
      } catch (error) {
        console.error('Could not remove results progress message:', error.message);
      }
    }
  }
}

async function handleTelegramUpdate(update) {
  if (update.inline_query) {
    await telegramApi('answerInlineQuery', {
      inline_query_id: update.inline_query.id,
      results: [createInlineQuizResult(botUsername)],
      is_personal: true,
      cache_time: 0
    });
    return;
  }
  if (update.callback_query) {
    if (update.callback_query.data === 'results') {
      await sendResults(update.callback_query);
      return;
    }
    if (adminPanel) await adminPanel.handleAdminCallback(update.callback_query);
    return;
  }
  const message = update.message;
  if (!message?.chat?.id || !message.from) return;
  if (message.chat.type !== 'private') return;
  const user = {
    id: String(message.from.id),
    name: [message.from.first_name, message.from.last_name].filter(Boolean).join(' ') || 'Do‘st'
  };
  const start = typeof message.text === 'string'
    ? message.text.match(/^\/start(?:@\w+)?(?:\s+([A-Za-z0-9_-]+))?/)
    : null;
  await registerUser(user, start?.[1] || '');
  if (adminPanel && await adminPanel.handleAdminMessage(message)) return;
  if (typeof message.text !== 'string') return;
  if (!start) {
    await telegramApi('sendMessage', {
      chat_id: message.chat.id,
      text: 'Test tuzish yoki do‘stingiz yuborgan testni yechish uchun tugmani bosing.',
      reply_markup: { inline_keyboard: [[{ text: 'Ilovani ochish', web_app: { url: appLink() }, style: 'primary' }]] }
    });
    return;
  }
  await sendStart(message, user, start[1]);
}

async function deliverUnlockedLetters() {
  if (!letters) return;
  const now = new Date();
  const pending = await letters.find({
    unlockAt: { $lte: now },
    $expr: { $gt: [{ $size: '$recipientIds' }, { $size: { $ifNull: ['$deliveredIds', []] } }] }
  }).toArray();
  for (const letter of pending) {
    const deliveredIds = Array.isArray(letter.deliveredIds) ? letter.deliveredIds : [];
    for (const recipientId of letter.recipientIds) {
      if (deliveredIds.includes(recipientId)) continue;
      try {
        const letterUrl = new URL(appLink());
        letterUrl.searchParams.set('letter', letter._id);
        await telegramApi('sendMessage', {
          chat_id: recipientId,
          text: `🎁 Yangi yil maktubi ochildi!\n\n${escapeHtml(letter.senderName)} yuborgan yopiq maktubni ilovadan o‘qishingiz mumkin.`,
          reply_markup: {
            inline_keyboard: [[{
              text: 'Maktubni ochish',
              web_app: { url: letterUrl.toString() },
              style: 'primary'
            }]]
          }
        });
        await letters.updateOne(
          { _id: letter._id },
          { $addToSet: { deliveredIds: recipientId } }
        );
      } catch (error) {
        console.error(`Could not deliver unlocked letter ${letter._id} to ${recipientId}:`, error.message);
      }
    }
  }
}

async function startTelegramBot() {
  const me = await telegramApi('getMe');
  botUsername = me.username;
  botId = me.id;
  configureResultsCard({ quizzes, telegramApi, botToken: BOT_TOKEN, botUsername });
  adminPanel = createAdminPanel({
    telegramApi, users, quizzes, channels, broadcasts, spinPrizes, adminIds: ADMIN_IDS, botId,
    webAppUrl: WEB_APP_URL
  });
  await Promise.all([
    setLocalizedBotNames(telegramApi),
    setLocalizedBotShortDescriptions(telegramApi)
  ]);
  try {
    await telegramApi('setChatMenuButton', {
      menu_button: {
        type: 'web_app',
        text: 'Meni bilasanmi',
        web_app: { url: appLink() }
      }
    });
  } catch (error) {
    console.error('Could not set Telegram menu button:', error.message);
  }
  await deliverUnlockedLetters();
  if (!letterJob) {
    letterJob = setInterval(() => {
      deliverUnlockedLetters().catch(error => console.error('Letter delivery job failed:', error.message));
    }, 60 * 1000);
  }
  console.log(`Telegram bot @${botUsername} connected; long polling is active.`);
  let offset = 0;
  while (!shuttingDown) {
    try {
      const updates = await telegramApi('getUpdates', {
        offset,
        timeout: 30,
        allowed_updates: ['message', 'callback_query', 'inline_query']
      });
      for (const update of updates) {
        if (shuttingDown) break;
        offset = update.update_id + 1;
        try {
          await handleTelegramUpdate(update);
        } catch (error) {
          console.error(`Could not handle Telegram update ${update.update_id}:`, error.message);
        }
      }
    } catch (error) {
      console.error('Telegram polling failed; retrying in 3 seconds:', error.message);
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
}

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (letterJob) clearInterval(letterJob);
  console.log(`Shutting down (${signal}).`);
  const closeServer = new Promise((resolve) => {
    if (!server.listening) return resolve();
    server.close(resolve);
  });
  const cleanup = [
    closeServer,
    mongoClient ? mongoClient.close() : Promise.resolve()
  ];
  const results = await Promise.allSettled(cleanup);
  for (const result of results) {
    if (result.status === 'rejected') console.error('Shutdown cleanup failed:', result.reason);
  }
}

process.once('SIGINT', () => { void shutdown('SIGINT'); });
process.once('SIGTERM', () => { void shutdown('SIGTERM'); });

async function start() {
  requireConfiguration();
  mongoClient = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  try {
    await mongoClient.connect();
    const database = mongoClient.db(MONGODB_DB);
    quizzes = database.collection('quizzes');
    users = database.collection('users');
    channels = database.collection('required_channels');
    broadcasts = database.collection('broadcasts');
    letters = database.collection('letters');
    spinPrizes = database.collection('spin_prizes');
    spins = database.collection('spins');
    await migrateLegacySpinProbabilities(spinPrizes);
    subscriberNotifier = createSubscriberNotifier({
      users,
      telegramApi,
      adminIds: ADMIN_IDS
    });
    await Promise.all([
      quizzes.createIndex({ ownerId: 1, createdAt: -1 }),
      quizzes.createIndex({ 'results.userId': 1 }),
      users.createIndex({ firstSeen: 1 }),
      users.createIndex({ lastSeen: 1, blocked: 1 }),
      broadcasts.createIndex({ createdAt: -1 }),
      letters.createIndex({ unlockAt: 1 }),
      letters.createIndex({ senderId: 1, createdAt: -1 }),
      letters.createIndex({ recipientIds: 1, createdAt: -1 }),
      spins.createIndex({ userId: 1 }, { unique: true }),
      spins.createIndex({ invitedBy: 1 }),
      spinPrizes.createIndex({ remaining: 1 })
    ]);
  } catch (error) {
    await mongoClient.close();
    throw new Error(`MongoDB connection failed: ${error.message}`);
  }
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(PORT, '0.0.0.0', resolve);
    });
  } catch (error) {
    await mongoClient.close();
    throw error;
  }
  console.log(`Web app server listening on port ${PORT}.`);
  if (!ADMIN_IDS.size) console.warn('Admin panel disabled: add Telegram numeric IDs to ADMIN_IDS in .env.');
  if (BOT_POLLING) {
    startTelegramBot().catch((error) => {
      console.error('Telegram bot startup failed:', error);
      shutdown('Telegram startup failure').finally(() => { process.exitCode = 1; });
    });
  } else {
    console.log('Telegram polling is disabled (BOT_POLLING=false).');
  }
}

start().catch((error) => {
  console.error('Startup failed:', error.message);
  process.exitCode = 1;
});
