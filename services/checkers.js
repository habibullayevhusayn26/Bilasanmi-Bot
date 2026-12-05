const SIZE = 8;
const DIAGONALS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

function inside(row, column) {
  return row >= 0 && row < SIZE && column >= 0 && column < SIZE;
}

function indexAt(row, column) {
  return row * SIZE + column;
}

function colorOf(piece) {
  return piece?.toLowerCase() || null;
}

function isKing(piece) {
  return piece === 'W' || piece === 'B';
}

function pieceCaptures(board, from, turn) {
  const piece = board[from];
  if (colorOf(piece) !== turn) return [];
  const row = Math.floor(from / SIZE);
  const column = from % SIZE;
  const moves = [];

  if (!isKing(piece)) {
    for (const [rowStep, columnStep] of DIAGONALS) {
      const enemyRow = row + rowStep;
      const enemyColumn = column + columnStep;
      const landingRow = row + rowStep * 2;
      const landingColumn = column + columnStep * 2;
      if (!inside(landingRow, landingColumn) || !inside(enemyRow, enemyColumn)) continue;
      const enemy = indexAt(enemyRow, enemyColumn);
      const landing = indexAt(landingRow, landingColumn);
      if (colorOf(board[enemy]) === (turn === 'w' ? 'b' : 'w') && !board[landing]) {
        moves.push({ from, to: landing, capture: enemy });
      }
    }
    return moves;
  }

  for (const [rowStep, columnStep] of DIAGONALS) {
    let scanRow = row + rowStep;
    let scanColumn = column + columnStep;
    while (inside(scanRow, scanColumn) && !board[indexAt(scanRow, scanColumn)]) {
      scanRow += rowStep;
      scanColumn += columnStep;
    }
    if (!inside(scanRow, scanColumn)) continue;

    const enemy = indexAt(scanRow, scanColumn);
    if (colorOf(board[enemy]) !== (turn === 'w' ? 'b' : 'w')) continue;
    scanRow += rowStep;
    scanColumn += columnStep;
    while (inside(scanRow, scanColumn) && !board[indexAt(scanRow, scanColumn)]) {
      moves.push({ from, to: indexAt(scanRow, scanColumn), capture: enemy });
      scanRow += rowStep;
      scanColumn += columnStep;
    }
  }
  return moves;
}

export function createInitialCheckersBoard() {
  const board = Array(SIZE * SIZE).fill(null);
  for (let row = 0; row < 3; row += 1) {
    for (let column = 0; column < SIZE; column += 1) {
      if ((row + column) % 2 === 1) board[indexAt(row, column)] = 'b';
    }
  }
  for (let row = 5; row < SIZE; row += 1) {
    for (let column = 0; column < SIZE; column += 1) {
      if ((row + column) % 2 === 1) board[indexAt(row, column)] = 'w';
    }
  }
  return board;
}

export function getLegalCheckersMoves(board, turn, forcedFrom = null) {
  if (!Array.isArray(board) || board.length !== SIZE * SIZE || !['w', 'b'].includes(turn)) return [];
  const sources = forcedFrom === null
    ? board.flatMap((piece, index) => colorOf(piece) === turn ? [index] : [])
    : [forcedFrom];
  const captures = sources.flatMap((from) => pieceCaptures(board, from, turn));
  if (captures.length || forcedFrom !== null) return captures;

  const rowStep = turn === 'w' ? -1 : 1;
  const moves = [];
  for (let from = 0; from < board.length; from += 1) {
    const piece = board[from];
    if (colorOf(piece) !== turn) continue;
    const row = Math.floor(from / SIZE);
    const column = from % SIZE;
    const directions = isKing(piece)
      ? DIAGONALS
      : DIAGONALS.filter(([step]) => step === rowStep);

    for (const [step, columnStep] of directions) {
      let nextRow = row + step;
      let nextColumn = column + columnStep;
      while (inside(nextRow, nextColumn) && !board[indexAt(nextRow, nextColumn)]) {
        moves.push({ from, to: indexAt(nextRow, nextColumn), capture: null });
        if (!isKing(piece)) break;
        nextRow += step;
        nextColumn += columnStep;
      }
    }
  }
  return moves;
}

export function applyCheckersMove(game, from, to) {
  const move = getLegalCheckersMoves(game.board, game.turn, game.captureFrom)
    .find((candidate) => candidate.from === from && candidate.to === to);
  if (!move || game.status !== 'playing') {
    throw new Error('Bu yurish qoidalarga mos emas yoki navbat sizniki emas.');
  }

  const board = [...game.board];
  let piece = board[from];
  board[from] = null;
  if (move.capture !== null) board[move.capture] = null;
  const row = Math.floor(to / SIZE);
  if (piece === 'w' && row === 0) piece = 'W';
  if (piece === 'b' && row === SIZE - 1) piece = 'B';
  board[to] = piece;

  const nextCapture = move.capture === null ? [] : pieceCaptures(board, to, game.turn);
  if (nextCapture.length) {
    return {
      ...game,
      board,
      captureFrom: to,
      lastMove: { from, to, captured: move.capture }
    };
  }

  const nextTurn = game.turn === 'w' ? 'b' : 'w';
  const opponentHasPieces = board.some((current) => colorOf(current) === nextTurn);
  const opponentHasMoves = getLegalCheckersMoves(board, nextTurn).length > 0;
  const finished = !opponentHasPieces || !opponentHasMoves;
  return {
    ...game,
    board,
    turn: nextTurn,
    captureFrom: null,
    status: finished ? 'finished' : 'playing',
    winner: finished ? game.turn : null,
    moveNumber: (game.moveNumber || 1) + 1,
    lastMove: { from, to, captured: move.capture }
  };
}
