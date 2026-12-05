import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCheckersMove,
  createInitialCheckersBoard,
  getLegalCheckersMoves
} from '../services/checkers.js';

function emptyGame(board, turn = 'w') {
  return {
    board,
    turn,
    captureFrom: null,
    status: 'playing',
    winner: null,
    moveNumber: 1
  };
}

test('creates the standard 8x8 starting position and legal opening moves', () => {
  const board = createInitialCheckersBoard();

  assert.equal(board.length, 64);
  assert.equal(board.filter((piece) => piece === 'w').length, 12);
  assert.equal(board.filter((piece) => piece === 'b').length, 12);
  assert.equal(getLegalCheckersMoves(board, 'w').length, 7);
});

test('requires a capture and lets men capture backwards', () => {
  const board = Array(64).fill(null);
  board[26] = 'w';
  board[35] = 'b';
  board[40] = 'w';

  assert.deepEqual(getLegalCheckersMoves(board, 'w'), [
    { from: 26, to: 44, capture: 35 }
  ]);
});

test('forces a multiple capture with the same piece', () => {
  const board = Array(64).fill(null);
  board[40] = 'w';
  board[33] = 'b';
  board[19] = 'b';
  const game = emptyGame(board);
  const first = applyCheckersMove(game, 40, 26);

  assert.equal(first.turn, 'w');
  assert.equal(first.captureFrom, 26);
  assert.deepEqual(getLegalCheckersMoves(first.board, first.turn, first.captureFrom), [
    { from: 26, to: 12, capture: 19 }
  ]);
  const second = applyCheckersMove(first, 26, 12);
  assert.equal(second.turn, 'b');
  assert.equal(second.captureFrom, null);
});

test('allows flying king captures and promotes a man on the far row', () => {
  const kingBoard = Array(64).fill(null);
  kingBoard[40] = 'W';
  kingBoard[26] = 'b';
  assert.deepEqual(
    getLegalCheckersMoves(kingBoard, 'w').map(({ to }) => to),
    [19, 12, 5]
  );

  const promotionBoard = Array(64).fill(null);
  promotionBoard[17] = 'w';
  promotionBoard[10] = 'b';
  const promoted = applyCheckersMove(emptyGame(promotionBoard), 17, 3);
  assert.equal(promoted.board[3], 'W');
  assert.equal(promoted.status, 'finished');
  assert.equal(promoted.winner, 'w');
});

test('ends the game when the next player has no legal moves', () => {
  const board = Array(64).fill(null);
  board[40] = 'w';
  board[56] = 'b';
  const game = applyCheckersMove(emptyGame(board), 40, 33);

  assert.equal(game.status, 'finished');
  assert.equal(game.winner, 'w');
});
