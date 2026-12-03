const assert = require('node:assert/strict');
const Go = require('../js/engine.js');
global.Go = Go;
const AI = require('../js/ai.js');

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

test('8 个关卡都能正常选点', () => {
  for (const st of AI.STAGES) {
    const g = new Go.Game(st.size);
    const mv = AI.choose(g, st.id, 0);
    assert.ok(mv.pass || (mv.index >= 0 && mv.index < g.board.length));
    assert.ok(g.isLegal(mv.index, g.turn));
  }
});

test('AI 不填自己的眼', () => {
  const g = new Go.Game(5);
  // 黑棋在中间围一个眼，周围还有很多空点
  g.board[g.index(1, 2)] = Go.BLACK;
  g.board[g.index(3, 2)] = Go.BLACK;
  g.board[g.index(2, 1)] = Go.BLACK;
  g.board[g.index(2, 3)] = Go.BLACK;
  g.turn = Go.BLACK;
  for (let k = 0; k < 12; k++) {
    const mv = AI.choose(g, 3, 0);
    assert.notEqual(mv.index, g.index(2, 2), '不应填自己的眼');
    if (mv.pass) break;
    g.play(mv.index, g.turn);
    if (g.turn === Go.WHITE) break;
  }
});

test('同关卡自对弈能收完，落子合法', () => {
  for (const id of [1, 3, 5, 8]) {
    const st = AI.stageById(id);
    for (let round = 0; round < 2; round++) {
      const g = new Go.Game(st.size);
      let guard = 0;
      while (!g.ended && guard++ < 400) {
        const mv = AI.choose(g, id, 0);
        if (mv.pass) {
          g.pass(g.turn);
        } else {
          const r = g.play(mv.index, g.turn);
          assert.equal(r.ok, true, `第${id}关落子非法: ${mv.index}`);
        }
        if (g.passNumber >= 2) break;
      }
      const s = g.score();
      assert.ok(s.black + s.white > 0);
      assert.ok(g.moveNumber < 400);
    }
  }
});

test('高关卡比低关卡强（5 路对照 40 盘）', () => {
  // 临时把 8 关参数放到 5 路棋盘上对照
  const strong = { ...AI.stageById(8), size: 5 };
  const weak = { ...AI.stageById(1), size: 5 };
  let strongWins = 0;
  for (let k = 0; k < 40; k++) {
    const g = new Go.Game(5);
    const blackIsStrong = k % 2 === 0;
    let guard = 0;
    while (!g.ended && guard++ < 120) {
      const isStrong = (g.turn === Go.BLACK) === blackIsStrong;
      const st = isStrong ? strong : weak;
      const mv = AI.choose(g, st.id, 0);
      if (mv.pass) g.pass(g.turn);
      else g.play(mv.index, g.turn);
    }
    const s = g.score();
    if ((s.black > s.white) === blackIsStrong) strongWins++;
  }
  console.log(`      强 AI 胜率 ${strongWins}/40`);
  assert.ok(strongWins >= 24, `强 AI 应该赢多，实际 ${strongWins}/40`);
});

test('落子耗时在可接受范围', () => {
  const g = new Go.Game(9);
  g.board[g.index(4, 4)] = Go.BLACK;
  g.turn = Go.WHITE;
  const t0 = Date.now();
  for (let k = 0; k < 10; k++) AI.choose(g, 8, 0);
  const per = (Date.now() - t0) / 10;
  console.log(`      9 路单手 ${per.toFixed(1)}ms`);
  assert.ok(per < 600, `AI 太慢: ${per}ms`);
});

console.log(`\n${passed} tests passed`);
