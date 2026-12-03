const assert = require('node:assert/strict');
const { Game, BLACK, WHITE, EMPTY } = require('../js/engine.js');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ok  ' + name);
  } catch (e) {
    console.error('FAIL  ' + name);
    console.error(e.stack);
    process.exitCode = 1;
  }
}

function play(g, x, y, color) {
  return g.play(g.index(x, y), color);
}

test('落子与提子', () => {
  const g = new Game(5);
  g.board[g.index(2, 2)] = WHITE;
  g.board[g.index(1, 2)] = BLACK;
  g.board[g.index(3, 2)] = BLACK;
  g.board[g.index(2, 1)] = BLACK;
  g.turn = BLACK;
  const r = play(g, 2, 3, BLACK);
  assert.equal(r.ok, true);
  assert.equal(r.captured.length, 1);
  assert.equal(g.board[g.index(2, 2)], EMPTY);
  assert.equal(g.captures[BLACK], 1);
});

test('禁止自杀', () => {
  const g = new Game(5);
  g.board[g.index(1, 2)] = WHITE;
  g.board[g.index(3, 2)] = WHITE;
  g.board[g.index(2, 1)] = WHITE;
  g.board[g.index(2, 3)] = WHITE;
  const r = play(g, 2, 2, BLACK);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'suicide');
});

test('禁止填已有棋子', () => {
  const g = new Game(5);
  g.board[0] = BLACK;
  const r = play(g, 0, 0, WHITE);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'occupied');
});

test('打劫：不能立即提回', () => {
  const g = new Game(5);
  // 黑 (1,2)(3,2)(2,1)；白 (2,2)；白 (1,3)(3,3)(2,4)
  g.board[g.index(1, 2)] = BLACK;
  g.board[g.index(3, 2)] = BLACK;
  g.board[g.index(2, 1)] = BLACK;
  g.board[g.index(2, 2)] = WHITE;
  g.board[g.index(1, 3)] = WHITE;
  g.board[g.index(3, 3)] = WHITE;
  g.board[g.index(2, 4)] = WHITE;
  g.turn = BLACK;
  const r = play(g, 2, 3, BLACK);
  assert.equal(r.ok, true, '黑提一子');
  assert.equal(r.captured.length, 1);
  assert.equal(g.ko, g.index(2, 2), '劫点在刚被提掉的位置');
  const back = play(g, 2, 2, WHITE);
  assert.equal(back.ok, false);
  assert.equal(back.reason, 'ko');
});

test('打劫：找劫材后可提回', () => {
  const g = new Game(5);
  g.board[g.index(1, 2)] = BLACK;
  g.board[g.index(3, 2)] = BLACK;
  g.board[g.index(2, 1)] = BLACK;
  g.board[g.index(2, 2)] = WHITE;
  g.board[g.index(1, 3)] = WHITE;
  g.board[g.index(3, 3)] = WHITE;
  g.board[g.index(2, 4)] = WHITE;
  g.turn = BLACK;
  play(g, 2, 3, BLACK);
  // 白找劫材
  const elsewhere = g.legalMoves(WHITE)[0];
  assert.ok(elsewhere !== undefined);
  g.play(elsewhere, WHITE);
  // 黑应一手
  const blackReply = g.legalMoves(BLACK)[0];
  g.play(blackReply, BLACK);
  // 现在白可以提回
  const back = play(g, 2, 2, WHITE);
  assert.equal(back.ok, true);
  assert.equal(back.captured.length, 1);
});

test('数子：子 + 围地', () => {
  const g = new Game(5);
  // 黑围住左上角 (0,0)：黑 (1,0)(0,1)(1,1)
  g.board[g.index(1, 0)] = BLACK;
  g.board[g.index(0, 1)] = BLACK;
  g.board[g.index(1, 1)] = BLACK;
  // 白在右下角摆一个眼
  g.board[g.index(3, 3)] = WHITE;
  g.board[g.index(3, 4)] = WHITE;
  g.board[g.index(4, 3)] = WHITE;
  g.board[g.index(4, 4)] = WHITE;
  const s = g.score();
  assert.equal(s.blackStones, 3);
  assert.ok(s.blackTerritory >= 1);
  assert.equal(s.blackStones + s.whiteStones + s.blackTerritory + s.whiteTerritory + countNeutral(g), 25);
  assert.equal(s.black, s.blackStones + s.blackTerritory);
  assert.equal(s.white, s.whiteStones + s.whiteTerritory);
});

test('数子：单官不算', () => {
  const g = new Game(5);
  g.board[g.index(0, 0)] = BLACK;
  g.board[g.index(0, 1)] = WHITE;
  const s = g.score();
  // 左右两半都被双方接触，单官多，双方地都很少
  assert.equal(s.blackTerritory + s.whiteTerritory, 0);
});

test('终局：连续两次停一手', () => {
  const g = new Game(5);
  g.pass(BLACK);
  assert.equal(g.ended, false);
  g.pass(WHITE);
  assert.equal(g.ended, true);
});

test('眼位判断', () => {
  const g = new Game(5);
  g.board[g.index(1, 2)] = BLACK;
  g.board[g.index(3, 2)] = BLACK;
  g.board[g.index(2, 1)] = BLACK;
  g.board[g.index(2, 3)] = BLACK;
  assert.equal(g.isEyeLike(g.index(2, 2), BLACK), true);
  assert.equal(g.isEyeLike(g.index(2, 2), WHITE), false);
});

test('captureMoves 找得到叫吃点', () => {
  const g = new Game(5);
  g.board[g.index(2, 2)] = WHITE;
  g.board[g.index(1, 2)] = BLACK;
  g.board[g.index(3, 2)] = BLACK;
  g.board[g.index(2, 1)] = BLACK;
  const moves = g.captureMoves(BLACK);
  assert.equal(moves.length, 1);
  assert.equal(moves[0].index, g.index(2, 3));
  assert.equal(moves[0].captures, 1);
});

test('随机对局能正常终局且分数合理', () => {
  for (let t = 0; t < 20; t++) {
    const g = new Game(5);
    let guard = 0;
    while (!g.ended && guard++ < 100) {
      const moves = g.legalMoves(g.turn);
      if (!moves.length || (g.fillRatio() > 0.9 && Math.random() < 0.3)) {
        g.pass(g.turn);
      } else {
        g.play(moves[(Math.random() * moves.length) | 0], g.turn);
      }
    }
    const s = g.score();
    assert.ok(s.black >= 0 && s.white >= 0);
    assert.equal(s.black + s.white + countNeutral(g), 25, `子+地+单官应为25，实际 ${s.black}+${s.white}`);
  }
});

function countNeutral(g) {
  const s = g.score();
  let n = 0;
  for (let i = 0; i < g.board.length; i++) {
    if (g.board[i] === EMPTY && s.map[i] === 0) n++;
  }
  return n;
}

console.log(`\n${passed} tests passed`);
