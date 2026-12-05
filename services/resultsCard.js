import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WIDTH = 1122;
const HEIGHT = 1402;
const DESIGN_WIDTH = 768;
const DESIGN_HEIGHT = 960;
const SCALE = WIDTH / DESIGN_WIDTH;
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
let browser;
let browserPromise;
let backgroundUriPromise;
let fontDataPromise;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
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
  backgroundUriPromise = null;
  fontDataPromise = null;
}

async function getBackgroundUri() {
  if (!backgroundUriPromise) {
    backgroundUriPromise = readFile(requireRuntime().backgroundPath)
      .then((contents) => `data:image/png;base64,${contents.toString('base64')}`);
  }
  return backgroundUriPromise;
}

async function getFontData() {
  if (!fontDataPromise) {
    const fontPath = path.join(ROOT, 'assets', 'fonts');
    fontDataPromise = Promise.all([
      readFile(path.join(fontPath, 'poppins-700.woff2')),
      readFile(path.join(fontPath, 'poppins-800.woff2'))
    ]).then(([bold, extraBold]) => ({
      bold: bold.toString('base64'),
      extraBold: extraBold.toString('base64')
    }));
  }
  return fontDataPromise;
}

async function getBrowser() {
  if (browser && (typeof browser.isConnected !== 'function' || browser.isConnected())) {
    return browser;
  }
  if (!browserPromise) {
    const launch = runtime.launchBrowser || (() => puppeteer.launch({
      headless: true,
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
    }));
    browserPromise = Promise.resolve().then(launch).then((instance) => {
      browser = instance;
      instance.on('disconnected', () => {
        if (browser === instance) browser = null;
      });
      return instance;
    }).finally(() => {
      browserPromise = null;
    });
  }
  return browserPromise;
}

export async function initializeResultsCardBrowser() {
  await getBrowser();
}

export async function closeResultsCardBrowser() {
  const current = browser || (browserPromise ? await browserPromise : null);
  browser = null;
  if (current && (typeof current.isConnected !== 'function' || current.isConnected())) {
    await current.close();
  }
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

async function getAvatarDataUri(userId) {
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
    const image = response instanceof Response
      ? Buffer.from(await response.arrayBuffer())
      : Buffer.from(response);
    const jpeg = await sharp(image).rotate().jpeg().toBuffer();
    return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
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
  const recent = recentRows.map((result) => ({
    title: result.title || 'Nomsiz test',
    correct: Math.max(0, Number(result.correct) || 0),
    total: Math.max(0, Number(result.total) || 0)
  }));

  return {
    createdCount,
    friendAttempts: friendRows[0]?.total || 0,
    completedCount,
    recent
  };
}

function textForSummary(summary) {
  const recentLines = summary.recent.map((result) =>
    `• ${escapeHtml(result.title)} — <b>${result.correct}/${result.total}</b>`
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

function buildHtml({ backgroundUri, fontData, avatarUri, name, summary, botUsername }) {
  const safeName = escapeHtml(truncate(name || 'Do‘st', 18));
  const initial = escapeHtml(Array.from(name || 'D')[0]?.toLocaleUpperCase('uz') || 'D');
  const title = summary.recent[0]?.title || 'Hali test yechilmagan';
  const correct = summary.recent[0]?.correct ?? 0;
  const total = summary.recent[0]?.total ?? 1;
  const progress = total ? Math.max(0, Math.min(1, correct / total)) : 0;
  const countSize = (value) => {
    const length = formatCount(value).length;
    return length > 4 ? 42 : length > 2 ? 55 : 68;
  };
  const nameSize = safeName.length > 14 ? 31 : safeName.length > 10 ? 35 : 40;
  const handle = botUsername ? `@${botUsername}` : '@Do_u_knowmebot';
  const avatar = avatarUri
    ? `<img class="avatar" src="${avatarUri}" alt="">`
    : `<span class="avatar-fallback">${initial}</span>`;
  const cards = [
    { x: 48, count: summary.createdCount, color: 'yellow', lines: ['Siz yaratgan', 'testlar'] },
    { x: 276, count: summary.friendAttempts, color: 'pink', lines: ['Do‘stlar', 'yechgan'] },
    { x: 504, count: summary.completedCount, color: 'cyan', lines: ['Siz yechgan', 'testlar'] }
  ].map((card) => `
    <div class="stat ${card.color}" style="left:${card.x}px">
      <div class="stat-number" style="font-size:${countSize(card.count)}px">${escapeHtml(formatCount(card.count))}</div>
      <div class="stat-label">${card.lines.map(escapeHtml).join('<br>')}</div>
    </div>`).join('');
  const imageElement = (uri, className) => `<img class="${className}" src="${uri}" alt="">`;
  const progressWidth = (894 * progress) / SCALE;

  return `<!doctype html>
<html lang="uz">
<head>
<meta charset="utf-8">
<style>
@font-face{font-family:Poppins;src:url(data:font/woff2;base64,${fontData.bold}) format('woff2');font-weight:700}
@font-face{font-family:Poppins;src:url(data:font/woff2;base64,${fontData.extraBold}) format('woff2');font-weight:800}
*{box-sizing:border-box}
html,body{margin:0;width:${WIDTH}px;height:${HEIGHT}px;overflow:hidden;background:#19004b}
.canvas{position:relative;width:${DESIGN_WIDTH}px;height:${DESIGN_HEIGHT}px;transform:scale(${SCALE});transform-origin:top left;overflow:hidden;font-family:Poppins,Montserrat,Arial,sans-serif}
.background{position:absolute;inset:0;width:100%;height:100%;object-fit:fill}
.layer{position:absolute;inset:0}
.brand{position:absolute;left:130px;top:61px;color:#fff;font-size:46px;font-weight:800;line-height:1;text-shadow:0 3px 4px #27104e}
.brand span{color:#ffe12d}
.pill{position:absolute;right:53px;top:64px;min-width:145px;height:40px;padding:0 13px;border-radius:22px;background:#28d7dc;color:#082455;display:flex;align-items:center;justify-content:center;gap:4px;font-size:18px;font-weight:800}
.avatar-wrap{position:absolute;left:52px;top:167px;width:122px;height:122px;border-radius:50%;border:6px solid #ffe14d;background:#f32c84;box-shadow:0 0 16px #ffc928}
.avatar,.avatar-fallback{width:100%;height:100%;display:flex;align-items:center;justify-content:center;border-radius:50%;object-fit:cover;color:#fff;font-size:55px;font-weight:800}
.greeting{position:absolute;left:200px;top:177px;color:#ffe12d;font-size:23px;font-weight:800}
.name{position:absolute;left:200px;top:204px;max-width:276px;white-space:nowrap;overflow:hidden;color:#fff;font-size:${nameSize}px;font-weight:800;line-height:1.2;text-shadow:0 2px 4px #241042}
.year{position:absolute;right:49px;top:194px;color:#ffca30;font-size:84px;font-weight:800;font-style:italic;line-height:1;text-shadow:0 0 8px #fff1a3,0 6px 6px #b45400;transform:rotate(-8deg)}
.section-title{position:absolute;left:50px;top:327px;color:#fff;font-size:29px;font-weight:800;line-height:1.2;text-shadow:0 2px 5px #1e074e}
.stat{position:absolute;top:374px;width:216px;height:186px;border:2px solid rgba(255,255,255,.68);border-radius:29px;display:flex;flex-direction:column;align-items:center;box-shadow:0 7px 14px rgba(13,0,45,.4),inset 0 1px 5px rgba(255,255,255,.7)}
.stat.yellow{background:linear-gradient(145deg,rgba(255,241,61,.96),rgba(255,185,18,.97));color:#21145a}
.stat.pink{background:linear-gradient(145deg,rgba(255,90,173,.95),rgba(242,29,116,.97));color:#fff}
.stat.cyan{background:linear-gradient(145deg,rgba(71,247,247,.96),rgba(12,203,225,.97));color:#071e54}
.stat-number{position:absolute;top:12px;width:100%;text-align:center;line-height:1.3;font-weight:800}
.stat-label{position:absolute;top:116px;width:100%;padding:0 8px;text-align:center;font-size:19px;font-weight:800;line-height:1.25}
.recent-title{position:absolute;left:50px;top:603px;color:#fff;font-size:28px;font-weight:800;line-height:1.2;text-shadow:0 2px 5px #1e074e}
.recent-panel{position:absolute;left:52px;top:652px;width:664px;height:109px;border:1.5px solid rgba(255,255,255,.45);border-radius:28px;background:rgba(131,40,189,.43);box-shadow:0 5px 16px rgba(14,0,44,.32),inset 0 1px 10px rgba(255,255,255,.18)}
.recent-name{position:absolute;left:77px;top:674px;width:490px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#fff;font-size:29px;font-weight:800}
.score{position:absolute;right:78px;top:668px;color:#ffe12d;font-size:38px;font-weight:800;text-shadow:0 2px 4px #9a4c04}
.track{position:absolute;left:77px;top:725px;width:612px;height:16px;border-radius:10px;background:rgba(255,255,255,.27);overflow:hidden}
.progress{height:100%;width:${progressWidth}px;border-radius:inherit;background:linear-gradient(90deg,#ff4a96,#ffdb3a)}
.footer{position:absolute;left:0;right:0;top:868px;color:#ffdb27;text-align:center;font-size:23px;font-weight:800;text-shadow:0 2px 4px #4e0c91}
</style>
</head>
<body>
<main class="canvas">
${imageElement(backgroundUri, 'background')}
<div class="layer">
  <div class="brand">Bilasanmi<span>?</span></div>
  <div class="pill"><span>📊</span><span>Natijalarim</span></div>
  <div class="avatar-wrap">${avatar}</div>
  <div class="greeting">Salom,</div>
  <div class="name">${safeName}</div>
  <div class="year">2027</div>
  <div class="section-title">Natijalaringiz</div>
  ${cards}
  <div class="recent-title">So‘nggi yechgan testlaringiz</div>
  <div class="recent-panel"></div>
  <div class="recent-name">${escapeHtml(truncate(title, 32))}</div>
  <div class="score">${correct}/${total}</div>
  <div class="track"><div class="progress"></div></div>
  <div class="footer">${escapeHtml(handle)}</div>
</div>
</main>
</body>
</html>`;
}

async function renderCard(html) {
  return withRenderSlot(async () => {
    const currentBrowser = await getBrowser();
    const page = await currentBrowser.newPage();
    try {
      await page.setViewport({ width: WIDTH, height: HEIGHT, deviceScaleFactor: 1 });
      await page.setContent(html, { waitUntil: 'load' });
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(Array.from(document.images, (image) => {
          if (image.complete) return Promise.resolve();
          return new Promise((resolve, reject) => {
            image.onload = resolve;
            image.onerror = reject;
          });
        }));
      });
      return Buffer.from(await page.screenshot({ type: 'png' }));
    } finally {
      await page.close();
    }
  });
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
    const [summary, name, avatarUri, backgroundUri, fontData] = await Promise.all([
      getResultsSnapshot(id),
      getDisplayName(id, fallbackUser),
      getAvatarDataUri(id),
      getBackgroundUri(),
      getFontData()
    ]);
    summaryCache.set(id, { summary, expiresAt: Date.now() + CACHE_MS });
    const image = await renderCard(buildHtml({
      backgroundUri,
      fontData,
      avatarUri,
      name,
      summary: {
        ...summary,
        recent: summary.recent.length
          ? summary.recent
          : [{ title: 'Hali test yechilmagan', correct: 0, total: 1 }]
      },
      botUsername: runtime.botUsername || 'Do_u_knowmebot'
    }));
    const currentRevision = revisions.get(id) || 0;
    if (currentRevision === revision) {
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
