import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseSpinPrize } from '../services/spinGame.js';

test('admin test prize selection can choose a valid prize repeatedly', () => {
  const prizes = [
    { _id: 'gift-a', name: 'A', probabilityPercent: 100, remaining: 1 },
    { _id: 'gift-b', name: 'B', probabilityPercent: 100, remaining: 1 }
  ];

  assert.equal(chooseSpinPrize(prizes, () => 0)._id, 'gift-a');
  assert.equal(chooseSpinPrize(prizes, () => 199)._id, 'gift-b');
  assert.equal(prizes[0].remaining, 1);
  assert.equal(prizes[1].remaining, 1);
});
