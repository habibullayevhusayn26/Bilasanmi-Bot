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

let photoMode = 'avatar';
let selectedPhotoId;
let profileRequests = 0;

const quizzes = {
  async countDocuments(query) {
    if (query.ownerId) return query.ownerId === 'u1' ? 1 : 0;
    return query['results.userId'] === 'u1' ? 1 : 0;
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
    profileRequests += 1;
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

before(() => {
  configureResultsCard({
    quizzes,
    telegramApi,
    botToken: '123456:test-token',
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

test('builds a PNG card with the Telegram avatar and database results', async () => {
  photoMode = 'avatar';
  invalidateResultsCardCache('u1');
  const image = await buildResultsCard('u1');
  const metadata = await sharp(image).metadata();

  assert.equal(metadata.format, 'png');
  assert.equal(metadata.width, 1122);
  assert.equal(metadata.height, 1402);
  assert.equal(selectedPhotoId, 'large-photo');
});

test('uses the name initial when Telegram has no profile photo', async () => {
  photoMode = 'none';
  invalidateResultsCardCache('u1');
  const image = await buildResultsCard('u1');

  assert.equal((await sharp(image).metadata()).format, 'png');
});

test('continues rendering when profile-photo download fails', async (context) => {
  context.mock.method(console, 'warn', () => {});
  photoMode = 'failure';
  invalidateResultsCardCache('u1');
  const image = await buildResultsCard('u1');

  assert.equal((await sharp(image).metadata()).width, 1122);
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

test('caches cards, invalidates the cache, and enforces the five-second limit', async () => {
  photoMode = 'none';
  invalidateResultsCardCache('cache-user');
  const requestCount = profileRequests;

  await buildResultsCard('cache-user');
  await buildResultsCard('cache-user');
  assert.equal(profileRequests, requestCount + 1);
  invalidateResultsCardCache('cache-user');
  await buildResultsCard('cache-user');
  assert.equal(profileRequests, requestCount + 2);

  assert.equal(reserveResultsCardRequest('rate-user', 1000), 0);
  assert.equal(reserveResultsCardRequest('rate-user', 5999), 1);
  assert.equal(reserveResultsCardRequest('rate-user', 6000), 0);
});
