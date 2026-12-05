import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WIDTH = 1122;
const HEIGHT = 1402;
const DESIGN_WIDTH = 768;
const DESIGN_HEIGHT = 960;
const SCALE_X = WIDTH / DESIGN_WIDTH;
const SCALE_Y = HEIGHT / DESIGN_HEIGHT;
const CACHE_MS = 60_000;
const RATE_LIMIT_MS = 5_000;
const MAX_CONCURRENT_RENDERS = 3;
const RESULTS_CAPTION = '📊 Natijalaringiz tayyor! Do‘stlaringga ulashing 🎄';

const cardCache = new Map();
const summaryCache = new Map();
const inFlight = new Map();
const requestTimes = new Map();
const revisions = new Map();
const renderWaiters = [];
let activeRenders = 0;
let runtime;
let backgroundPromise;

function escapeXml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;'
  }[character]));
}

function truncate(value, limit) {
  const characters = Array.from(String(value ?? '').trim());
  return characters.length > limit
    ? `${characters.slice(0, limit - 1).join('')}…`
    : characters.join('');
}

function formatCount(value) {
  const count = Number(value);
  return Number.isFinite(count) ? String(Math.max(0, Math.floor(count))) : '0';
}

function requireRuntime() {
  if (!runtime) throw new Error('Results card service has not been configured.');
  return runtime;
}

function pruneExpiredState(now = Date.now()) {
  for (const [id, entry] of cardCache) {
    if (entry.expiresAt <= now) cardCache.delete(id);
  }
  for (const [id, entry] of summaryCache) {
    if (entry.expiresAt <= now) summaryCache.delete(id);
  }
  for (const [id, requestedAt] of requestTimes) {
    if (now - requestedAt >= RATE_LIMIT_MS) requestTimes.delete(id);
  }
}

export function configureResultsCard(options) {
  if (!options?.quizzes || typeof options.telegramApi !== 'function' || !options.botToken) {
    throw new TypeError('Results card configuration requires quizzes, telegramApi, and botToken.');
  }
  runtime = {
    ...options,
    backgroundPath: options.backgroundPath || path.join(ROOT, 'assets', 'natijalarim_bg.png')
  };
}

async function getBackground() {
  if (!backgroundPromise) backgroundPromise = readFile(requireRuntime().backgroundPath);
  return backgroundPromise;
}

async function withRenderSlot(render) {
  if (activeRenders >= MAX_CONCURRENT_RENDERS) {
    await new Promise((resolve) => renderWaiters.push(resolve));
  }
  activeRenders += 1;
  try {
    return await render();
  } finally {
    activeRenders -= 1;
    renderWaiters.shift()?.();
  }
}

function choosePhotoSize(photos) {
  if (!Array.isArray(photos) || !photos.length) return null;
  const sizes = photos[0];
  if (!Array.isArray(sizes) || !sizes.length) return null;
  const ordered = [...sizes].sort((left, right) =>
    (left.width * left.height) - (right.width * right.height)
  );
  return ordered.find((photo) => photo.width >= 160 || photo.height >= 160) || ordered.at(-1);
}

async function getAvatar(userId) {
  const { telegramApi, botToken, downloadProfilePhoto } = requireRuntime();
  try {
    const photos = await telegramApi('getUserProfilePhotos', {
      user_id: Number(userId),
      limit: 1
    });
    const photo = choosePhotoSize(photos?.photos);
    if (!photo) return null;
    const file = await telegramApi('getFile', { file_id: photo.file_id });
    if (!file?.file_path) throw new Error('Telegram did not return a profile photo path.');

    const response = downloadProfilePhoto
      ? await downloadProfilePhoto(file.file_path)
      : await fetch(`https://api.telegram.org/file/bot${botToken}/${file.file_path}`, {
        signal: AbortSignal.timeout(8000)
      });
    if (response instanceof Response && !response.ok) {
      throw new Error(`Profile photo download failed with HTTP ${response.status}.`);
    }
    const contents = response instanceof Response
      ? Buffer.from(await response.arrayBuffer())
      : Buffer.from(response);
    return await sharp(contents).rotate().jpeg().toBuffer();
  } catch (error) {
    const message = String(error?.message || error).replaceAll(botToken, '[redacted]');
    console.warn('Telegram profile photo unavailable; using the name initial:', message);
    return null;
  }
}

async function getDisplayName(userId, fallbackUser) {
  const { telegramApi } = requireRuntime();
  try {
    const chat = await telegramApi('getChat', { chat_id: Number(userId) });
    const telegramName = [chat?.first_name, chat?.last_name].filter(Boolean).join(' ').trim();
    if (telegramName) return truncate(telegramName, 18);
  } catch (error) {
    console.warn('Could not read the Telegram display name:', error.message);
  }
  const fallbackName = [fallbackUser?.first_name, fallbackUser?.last_name]
    .filter(Boolean).join(' ').trim();
  return truncate(fallbackName || 'Do‘st', 18);
}

async function getResultsSnapshot(userId) {
  const { quizzes } = requireRuntime();
  const id = String(userId);
  const [createdCount, friendRows, completedCount, recentRows] = await Promise.all([
    quizzes.countDocuments({ ownerId: id }),
    quizzes.aggregate([
      { $match: { ownerId: id } },
      { $project: { attempts: { $size: { $ifNull: ['$results', []] } } } },
      { $group: { _id: null, total: { $sum: '$attempts' } } }
    ]).toArray(),
    quizzes.countDocuments({ 'results.userId': id }),
    quizzes.aggregate([
      { $match: { 'results.userId': id } },
      { $unwind: '$results' },
      { $match: { 'results.userId': id } },
      {
        $project: {
          title: 1,
          correct: '$results.score',
          total: { $size: { $ifNull: ['$questions', []] } },
          completedAt: { $ifNull: ['$results.completedAt', '$updatedAt'] }
        }
      },
      { $sort: { completedAt: -1 } },
      { $limit: 10 }
    ]).toArray()
  ]);
  return {
    createdCount,
    friendAttempts: friendRows[0]?.total || 0,
    completedCount,
    recent: recentRows.map((result) => ({
      title: result.title || 'Nomsiz test',
      correct: Math.max(0, Number(result.correct) || 0),
      total: Math.max(0, Number(result.total) || 0)
    }))
  };
}

function textForSummary(summary) {
  const recentLines = summary.recent.map((result) =>
    `• ${escapeXml(result.title)} — <b>${result.correct}/${result.total}</b>`
  );
  return [
    '📊 <b>Natijalaringiz</b>',
    '',
    `<blockquote>Siz yaratgan testlar: <b>${formatCount(summary.createdCount)}</b>\n` +
      `Do‘stlar yechgan: <b>${formatCount(summary.friendAttempts)}</b>\n` +
      `Siz yechgan testlar: <b>${formatCount(summary.completedCount)}</b></blockquote>`,
    recentLines.length ? `\n<b>So‘nggi yechgan testlaringiz:</b>\n${recentLines.join('\n')}` : ''
  ].join('\n');
}

export async function getResultsText(userId) {
  pruneExpiredState();
  const id = String(userId);
  const cached = summaryCache.get(id);
  if (cached && cached.expiresAt > Date.now()) return textForSummary(cached.summary);
  const summary = await getResultsSnapshot(id);
  summaryCache.set(id, { summary, expiresAt: Date.now() + CACHE_MS });
  return textForSummary(summary);
}

function statCard({ x, count, color, firstLine, secondLine }) {
  const value = escapeXml(formatCount(count));
  const numberSize = value.length > 4 ? 42 : value.length > 2 ? 55 : 68;
  return `<g filter="url(#shadow)">
    <rect x="${x}" y="374" width="216" height="186" rx="29" fill="url(#${color})" stroke="#FFFFFF" stroke-opacity=".68" stroke-width="2"/>
    <text x="${x + 108}" y="459" fill="${color === 'pink' ? '#FFFFFF' : '#201451'}" font-family="Arial,sans-serif" font-size="${numberSize}" font-weight="bold" text-anchor="middle">${value}</text>
    <text x="${x + 108}" y="514" fill="${color === 'pink' ? '#FFFFFF' : '#201451'}" font-family="Arial,sans-serif" font-size="19" font-weight="bold" text-anchor="middle">${escapeXml(firstLine)}</text>
    <text x="${x + 108}" y="539" fill="${color === 'pink' ? '#FFFFFF' : '#201451'}" font-family="Arial,sans-serif" font-size="19" font-weight="bold" text-anchor="middle">${escapeXml(secondLine)}</text>
  </g>`;
}

function buildOverlay({ name, avatar, summary, botUsername }) {
  const safeName = escapeXml(truncate(name || 'Do‘st', 18));
  const initial = escapeXml(Array.from(name || 'D')[0]?.toLocaleUpperCase('uz') || 'D');
  const nameSize = safeName.length > 14 ? 31 : safeName.length > 10 ? 35 : 40;
  const latest = summary.recent[0] || { title: 'Hali test yechilmagan', correct: 0, total: 1 };
  const title = escapeXml(truncate(latest.title, 32));
  const correct = latest.correct;
  const total = latest.total || 1;
  const progress = Math.max(0, Math.min(1, correct / total));
  const progressWidth = (894 * progress) / SCALE_X;
  const handle = escapeXml(`@${botUsername || 'Do_u_knowmebot'}`);
  const avatarGraphic = avatar
    ? '<circle cx="113" cy="228" r="58" fill="none" stroke="#FFE14D" stroke-width="6" filter="url(#glow)"/>'
    : `<circle cx="113" cy="228" r="58" fill="url(#pink)" stroke="#FFE14D" stroke-width="6" filter="url(#glow)"/>
       <text x="113" y="247" fill="#FFFFFF" font-family="Arial,sans-serif" font-size="55" font-weight="bold" text-anchor="middle">${initial}</text>`;
  const stats = [
    { x: 48, count: summary.createdCount, color: 'yellow', firstLine: 'Siz yaratgan', secondLine: 'testlar' },
    { x: 276, count: summary.friendAttempts, color: 'pink', firstLine: 'Do‘stlar', secondLine: 'yechgan' },
    { x: 504, count: summary.completedCount, color: 'cyan', firstLine: 'Siz yechgan', secondLine: 'testlar' }
  ].map(statCard).join('');

  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${DESIGN_WIDTH} ${DESIGN_HEIGHT}">
<defs>
  <linearGradient id="yellow" x2="0" y2="1"><stop stop-color="#FFF13D"/><stop offset="1" stop-color="#FFB912"/></linearGradient>
  <linearGradient id="pink" x2="0" y2="1"><stop stop-color="#FF5AAD"/><stop offset="1" stop-color="#F21D74"/></linearGradient>
  <linearGradient id="cyan" x2="0" y2="1"><stop stop-color="#47F7F7"/><stop offset="1" stop-color="#0CCBE1"/></linearGradient>
  <linearGradient id="score"><stop stop-color="#FF4A96"/><stop offset="1" stop-color="#FFDB3A"/></linearGradient>
  <filter id="shadow" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="7" stdDeviation="7" flood-color="#08001F" flood-opacity=".42"/></filter>
  <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="7" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
</defs>
<g font-family="Arial,sans-serif">
  <text x="130" y="103" fill="#FFFFFF" font-size="46" font-weight="bold">Bilasanmi<tspan fill="#FFE12D">?</tspan></text>
  <rect x="570" y="64" width="145" height="40" rx="20" fill="#28D7DC"/>
  <rect x="586" y="76" width="5" height="17" rx="1" fill="#FFFFFF"/><rect x="594" y="81" width="5" height="12" rx="1" fill="#FFFFFF"/><rect x="602" y="72" width="5" height="21" rx="1" fill="#FFFFFF"/>
  <text x="658" y="90" fill="#082455" font-size="17" font-weight="bold" text-anchor="middle">Natijalarim</text>
  ${avatarGraphic}
  <text x="200" y="201" fill="#FFE12D" font-size="23" font-weight="bold">Salom,</text>
  <text x="200" y="247" fill="#FFFFFF" font-size="${nameSize}" font-weight="bold">${safeName}</text>
  <text x="475" y="244" fill="#FFCA30" font-size="84" font-style="italic" font-weight="bold" filter="url(#glow)" transform="rotate(-8 570 220)">2027</text>
  <text x="50" y="355" fill="#FFFFFF" font-size="29" font-weight="bold">Natijalaringiz</text>
  ${stats}
  <text x="50" y="629" fill="#FFFFFF" font-size="28" font-weight="bold">So‘nggi yechgan testlaringiz</text>
  <rect x="52" y="652" width="664" height="109" rx="28" fill="#8328BD" fill-opacity=".43" stroke="#FFFFFF" stroke-opacity=".45" stroke-width="1.5" filter="url(#shadow)"/>
  <text x="77" y="713" fill="#FFFFFF" font-size="29" font-weight="bold">${title}</text>
  <text x="690" y="711" fill="#FFE12D" font-size="38" font-weight="bold" text-anchor="end">${correct}/${total}</text>
  <rect x="77" y="725" width="612" height="16" rx="8" fill="#FFFFFF" fill-opacity=".27"/>
  <rect x="77" y="725" width="${progressWidth}" height="16" rx="8" fill="url(#score)"/>
  <text x="384" y="892" fill="#FFDB27" font-size="23" font-weight="bold" text-anchor="middle">${handle}</text>
</g>
</svg>`);
}

async function renderCard({ background, avatar, name, summary, botUsername }) {
  const overlay = buildOverlay({ name, avatar, summary, botUsername });
  const layers = [];
  if (avatar) {
    const diameter = Math.round(110 * SCALE_X);
    const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${diameter}" height="${diameter}"><circle cx="${diameter / 2}" cy="${diameter / 2}" r="${diameter / 2}" fill="#FFFFFF"/></svg>`);
    const avatarLayer = await sharp(avatar)
      .resize(diameter, diameter, { fit: 'cover' })
      .composite([{ input: mask, blend: 'dest-in' }])
      .png()
      .toBuffer();
    layers.push({
      input: avatarLayer,
      left: Math.round(58 * SCALE_X),
      top: Math.round(173 * SCALE_Y)
    });
  }
  layers.push({ input: overlay, left: 0, top: 0 });
  return sharp(background)
    .resize(WIDTH, HEIGHT, { fit: 'fill' })
    .composite(layers)
    .png({ compressionLevel: 6 })
    .toBuffer();
}

export function reserveResultsCardRequest(userId, now = Date.now()) {
  pruneExpiredState(now);
  const id = String(userId);
  const previous = requestTimes.get(id);
  if (previous !== undefined && now - previous < RATE_LIMIT_MS) {
    return Math.ceil((RATE_LIMIT_MS - (now - previous)) / 1000);
  }
  requestTimes.set(id, now);
  return 0;
}

export function invalidateResultsCardCache(...userIds) {
  for (const userId of userIds) {
    const id = String(userId);
    const wasBuilding = inFlight.has(id);
    cardCache.delete(id);
    summaryCache.delete(id);
    inFlight.delete(id);
    if (wasBuilding) revisions.set(id, (revisions.get(id) || 0) + 1);
    else revisions.delete(id);
  }
}

export async function buildResultsCard(userId, fallbackUser = null) {
  requireRuntime();
  pruneExpiredState();
  const id = String(userId);
  const cached = cardCache.get(id);
  if (cached && cached.expiresAt > Date.now()) return Buffer.from(cached.buffer);
  if (inFlight.has(id)) return Buffer.from(await inFlight.get(id));

  const revision = revisions.get(id) || 0;
  const promise = (async () => {
    const [summary, name, avatar, background] = await Promise.all([
      getResultsSnapshot(id),
      getDisplayName(id, fallbackUser),
      getAvatar(id),
      getBackground()
    ]);
    summaryCache.set(id, { summary, expiresAt: Date.now() + CACHE_MS });
    const image = await withRenderSlot(() => renderCard({
      background,
      avatar,
      name,
      summary,
      botUsername: runtime.botUsername
    }));
    if ((revisions.get(id) || 0) === revision) {
      cardCache.set(id, { buffer: image, expiresAt: Date.now() + CACHE_MS });
    }
    return image;
  })();
  inFlight.set(id, promise);
  try {
    return Buffer.from(await promise);
  } finally {
    if (inFlight.get(id) === promise) {
      inFlight.delete(id);
      revisions.delete(id);
    } else if (!inFlight.has(id)) {
      revisions.delete(id);
    }
  }
}

export async function sendResultsWithFallback({
  userId,
  buildCard = buildResultsCard,
  getText = getResultsText,
  sendPhoto,
  sendText
}) {
  let stage = 'card rendering';
  try {
    const image = await buildCard(userId);
    stage = 'Telegram photo upload';
    await sendPhoto(image, RESULTS_CAPTION);
    return 'photo';
  } catch (error) {
    console.error(`Results image failed during ${stage}; falling back to text:`, error);
    await sendText(await getText(userId));
    return 'text';
  }
}
