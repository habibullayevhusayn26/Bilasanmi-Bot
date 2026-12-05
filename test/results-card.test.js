import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import sharp from 'sharp';
import {
  buildResultsCard,
  configureResultsCard,
  invalidateResultsCardCache,
  reserveResultsCardRequest,
  sendResultsWithFallback
} from '../services/resultsCard.js';

let capturedHtml = '';
let capturedViewport;
let photoMode = 'avatar';
let selectedPhotoId;
let renderedPages = 0;
const quizDocuments = [
  {
    _id: 'created',
    ownerId: 'u1',
    title: 'Do‘stlar testi',
    questions: Array.from({ length: 5 }, () => ({})),
    results: [{ userId: 'u2', score: 3, completedAt: new Date('2026-12-01T10:00:00Z') }]
  },
  {
    _id: 'solved',
    ownerId: 'u2',
    title: 'Meni <bilasanmi>?',
    questions: Array.from({ length: 6 }, () => ({})),
    results: [{ userId: 'u1', score: 3, completedAt: new Date('2026-12-02T10:00:00Z') }]
  }
];

const quizzes = {
  async countDocuments(query) {
    if (query.ownerId) return quizDocuments.filter((quiz) => quiz.ownerId === query.ownerId).length;
    return quizDocuments.filter((quiz) =>
      quiz.results.some((result) => result.userId === query['results.userId'])
    ).length;
  },
  aggregate(pipeline) {
    const recent = pipeline.some((stage) => stage.$unwind);
    return {
      toArray: async () => recent
        ? [{ title: 'Meni <bilasanmi>?', correct: 3, total: 6 }]
        : [{ total: 1 }]
    };
  }
};

const telegramApi = async (method, payload) => {
  if (method === 'getChat') return { first_name: 'Azizbek', last_name: 'User' };
  if (method === 'getUserProfilePhotos') {
    if (photoMode === 'none') return { photos: [] };
    return {
      photos: [[
        { file_id: 'small-photo', width: 90, height: 90 },
        { file_id: 'large-photo', width: 320, height: 320 }
      ]]
    };
  }
  if (method === 'getFile') {
    selectedPhotoId = payload.file_id;
    return { file_path: 'photos/user.jpg' };
  }
  throw new Error(`Unexpected Telegram API method: ${method}`);
};

const browser = {
  on() {},
  isConnected() { return true; },
  async newPage() {
    renderedPages += 1;
    return {
      async setViewport(viewport) { capturedViewport = viewport; },
      async setContent(html) { capturedHtml = html; },
      async evaluate() {},
      async screenshot() { return Buffer.from('mock PNG'); },
      async close() {}
    };
  },
  async close() {}
};

before(() => {
  configureResultsCard({
    quizzes,
    telegramApi,
    botToken: '123456:test-token',
    launchBrowser: async () => browser,
    downloadProfilePhoto: async () => {
      if (photoMode === 'failure') throw new Error('download unavailable');
      return sharp({
        create: {
          width: 160,
          height: 160,
          channels: 3,
          background: { r: 230, g: 40, b: 120 }
        }
      }).jpeg().toBuffer();
    }
  });
});

test('builds a card with Telegram avatar and database results', async () => {
  photoMode = 'avatar';
  invalidateResultsCardCache('u1');
  const image = await buildResultsCard('u1');

  assert.equal(image.toString(), 'mock PNG');
  assert.equal(capturedViewport.width, 1122);
  assert.equal(capturedViewport.height, 1402);
  assert.equal(selectedPhotoId, 'large-photo');
  assert.match(capturedHtml, /data:image\/jpeg;base64,/);
  assert.match(capturedHtml, /Azizbek User/);
  assert.match(capturedHtml, /Meni &lt;bilasanmi&gt;\?/);
});

test('uses the name initial when Telegram has no profile photo', async () => {
  photoMode = 'none';
  invalidateResultsCardCache('u1');
  await buildResultsCard('u1');

  assert.match(capturedHtml, /class="avatar-fallback">A<\/span>/);
  assert.doesNotMatch(capturedHtml, /class="avatar" src="data:image\/jpeg/);
});

test('continues rendering when profile-photo download fails', async (context) => {
  context.mock.method(console, 'warn', () => {});
  photoMode = 'failure';
  invalidateResultsCardCache('u1');
  const image = await buildResultsCard('u1');

  assert.equal(image.toString(), 'mock PNG');
  assert.match(capturedHtml, /class="avatar-fallback">A<\/span>/);
});

test('falls back to the text results when photo generation fails', async (context) => {
  context.mock.method(console, 'error', () => {});
  let sentText = '';
  const outcome = await sendResultsWithFallback({
    userId: 'u1',
    buildCard: async () => { throw new Error('render failed'); },
    getText: async () => '📊 Natijalaringiz',
    sendPhoto: async () => assert.fail('photo must not be sent'),
    sendText: async (text) => { sentText = text; }
  });

  assert.equal(outcome, 'text');
  assert.equal(sentText, '📊 Natijalaringiz');
});

test('caches cards until invalidation and enforces the five-second limit', async () => {
  photoMode = 'none';
  invalidateResultsCardCache('cache-user');
  renderedPages = 0;

  await buildResultsCard('cache-user');
  await buildResultsCard('cache-user');
  assert.equal(renderedPages, 1);
  invalidateResultsCardCache('cache-user');
  await buildResultsCard('cache-user');
  assert.equal(renderedPages, 2);

  assert.equal(reserveResultsCardRequest('rate-user', 1000), 0);
  assert.equal(reserveResultsCardRequest('rate-user', 5999), 1);
  assert.equal(reserveResultsCardRequest('rate-user', 6000), 0);
});
