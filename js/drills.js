/* 小狐狸围棋 · 每日小挑战
 * 三种题型：找叫吃（吃子）、逃跑、连接。
 * 题目由规则引擎现场生成并验证，保证一定有解。
 */
(function (global) {
  'use strict';

  if (typeof module !== 'undefined' && module.exports) {
    global.Go = require('./engine.js');
  }
  const { BLACK, WHITE, EMPTY } = global.Go;

  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function setup(size, stones, turn) {
    return global.Go.Game.fromSetup(size, stones, turn);
  }

  function groupsAlive(g) {
    return g.groups(BLACK).every((x) => x.liberties.length > 0) && g.groups(WHITE).every((x) => x.liberties.length > 0);
  }

  function uniquePoints(list) {
    return Array.from(new Set(list));
  }

  function makeCapture(rng) {
    const size = 5;
    const len = 2 + (rng() < 0.25 ? 1 : 0);
    const horizontal = rng() < 0.5;
    const x = horizontal ? 1 : 1 + ((rng() * 2) | 0);
    const y = horizontal ? 1 + ((rng() * 2) | 0) : 1;
    const chain = [];
    for (let k = 0; k < len; k++) {
      const px = horizontal ? x + k : x;
      const py = horizontal ? y : y + k;
      if (px >= size || py >= size) return null;
      chain.push({ x: px, y: py });
    }
    const stones = chain.map((p) => ({ index: p.y * size + p.x, color: WHITE }));
    const g = setup(size, stones, BLACK);
    const libs = uniquePoints(g.groupAt(stones[0].index).liberties);
    if (libs.length < 3) return null;
    const answer = libs[(rng() * libs.length) | 0];
    for (const lib of libs) {
      if (lib !== answer) stones.push({ index: lib, color: BLACK });
    }
    const check = setup(size, stones, BLACK);
    if (!groupsAlive(check)) return null;
    const whiteGroups = check.groups(WHITE);
    if (whiteGroups.length !== 1 || whiteGroups[0].liberties.length !== 1) return null;
    if (whiteGroups[0].liberties[0] !== answer) return null;
    if (!check.isLegal(answer, BLACK)) return null;
    const r = check.play(answer, BLACK);
    if (!r.ok || r.captured.length !== len) return null;
    return {
      type: 'capture',
      size,
      stones,
      solution: [answer],
      answerText: '堵住最后一口气，吃掉它',
      instruction: `白棋 ${len} 颗只剩最后一口气，点一下，把它吃掉！`,
      hint: '找白棋周围只剩一个空点的地方。',
    };
  }

  function makeEscape(rng) {
    const size = 5;
    const horizontal = rng() < 0.5;
    const len = 2;
    const x = horizontal ? 1 : 1 + ((rng() * 2) | 0);
    const y = horizontal ? 1 + ((rng() * 2) | 0) : 1;
    const chain = [];
    for (let k = 0; k < len; k++) {
      const px = horizontal ? x + k : x;
      const py = horizontal ? y : y + k;
      if (px >= size || py >= size) return null;
      chain.push({ x: px, y: py });
    }
    const stones = chain.map((p) => ({ index: p.y * size + p.x, color: BLACK }));
    const g = setup(size, stones, BLACK);
    const libs = uniquePoints(g.groupAt(stones[0].index).liberties);
    if (libs.length < 3) return null;
    const answer = libs[(rng() * libs.length) | 0];
    for (const lib of libs) {
      if (lib !== answer) stones.push({ index: lib, color: WHITE });
    }
    const check = setup(size, stones, BLACK);
    if (!groupsAlive(check)) return null;
    const blackGroups = check.groups(BLACK);
    if (blackGroups.length !== 1 || blackGroups[0].liberties.length !== 1) return null;
    if (blackGroups[0].liberties[0] !== answer) return null;
    if (!check.isLegal(answer, BLACK)) return null;
    const r = check.play(answer, BLACK);
    if (!r.ok || r.captured.length > 0) return null;
    const after = check.groupAt(answer);
    if (!after || after.liberties.length < 2) return null;
    return {
      type: 'escape',
      size,
      stones,
      solution: [answer],
      answerText: '往气多的方向长一手',
      instruction: '黑棋被叫吃了，只剩最后一口气。快帮它逃出来！',
      hint: '点黑棋旁边那个空点，连成更大的棋块，气就变多了。',
    };
  }

  function makeConnect(rng) {
    const size = 5;
    const horizontal = rng() < 0.5;
    const x = 1 + ((rng() * 2) | 0);
    const y = 1 + ((rng() * 2) | 0);
    const a = horizontal ? { x, y } : { x, y };
    const b = horizontal ? { x: x + 2, y } : { x, y: y + 2 };
    if (b.x >= size - 1 || b.y >= size - 1) return null;
    const gap = horizontal ? { x: x + 1, y } : { x, y: y + 1 };
    const stones = [
      { index: a.y * size + a.x, color: BLACK },
      { index: b.y * size + b.x, color: BLACK },
    ];
    // 在缺口上下放两颗白棋，让"连接"更有意义
    const side1 = horizontal ? { x: gap.x, y: gap.y - 1 } : { x: gap.x - 1, y: gap.y };
    const side2 = horizontal ? { x: gap.x, y: gap.y + 1 } : { x: gap.x + 1, y: gap.y };
    if (side1.x >= 0 && side1.y >= 0 && side1.x < size && side1.y < size) {
      stones.push({ index: side1.y * size + side1.x, color: WHITE });
    }
    if (side2.x >= 0 && side2.y >= 0 && side2.x < size && side2.y < size) {
      stones.push({ index: side2.y * size + side2.x, color: WHITE });
    }
    const gapIndex = gap.y * size + gap.x;
    const check = setup(size, stones, BLACK);
    if (!groupsAlive(check)) return null;
    if (check.board[gapIndex] !== EMPTY) return null;
    if (!check.isLegal(gapIndex, BLACK)) return null;
    const beforeGroups = check.groups(BLACK);
    if (beforeGroups.length !== 2) return null;
    const r = check.play(gapIndex, BLACK);
    if (!r.ok) return null;
    const after = check.groupAt(gapIndex);
    if (!after || after.stones.length !== 3 || after.liberties.length < 2) return null;
    return {
      type: 'connect',
      size,
      stones,
      solution: [gapIndex],
      answerText: '手拉手连起来',
      instruction: '两块黑棋想手拉手。点中间的空点，把它们连起来！',
      hint: '找两块黑棋中间的那个空点。',
    };
  }

  const MAKERS = { capture: makeCapture, escape: makeEscape, connect: makeConnect };

  const FALLBACK = {
    capture: {
      type: 'capture',
      size: 5,
      stones: [
        { index: 7, color: WHITE },
        { index: 12, color: WHITE },
        { index: 2, color: BLACK },
        { index: 6, color: BLACK },
        { index: 8, color: BLACK },
        { index: 11, color: BLACK },
        { index: 13, color: BLACK },
      ],
      solution: [17],
      answerText: '堵住最后一口气，吃掉它',
      instruction: '白棋 2 颗只剩最后一口气，点一下，把它吃掉！',
      hint: '找白棋周围只剩一个空点的地方。',
    },
    escape: {
      type: 'escape',
      size: 5,
      stones: [
        { index: 7, color: BLACK },
        { index: 12, color: BLACK },
        { index: 2, color: WHITE },
        { index: 6, color: WHITE },
        { index: 8, color: WHITE },
        { index: 11, color: WHITE },
        { index: 13, color: WHITE },
      ],
      solution: [17],
      answerText: '往气多的方向长一手',
      instruction: '黑棋被叫吃了，只剩最后一口气。快帮它逃出来！',
      hint: '点黑棋旁边那个空点，连成更大的棋块，气就变多了。',
    },
    connect: {
      type: 'connect',
      size: 5,
      stones: [
        { index: 11, color: BLACK },
        { index: 13, color: BLACK },
        { index: 7, color: WHITE },
        { index: 17, color: WHITE },
      ],
      solution: [12],
      answerText: '手拉手连起来',
      instruction: '两块黑棋想手拉手。点中间的空点，把它们连起来！',
      hint: '找两块黑棋中间的那个空点。',
    },
  };

  function makeOne(type, seed) {
    const rng = mulberry32(seed);
    for (let k = 0; k < 120; k++) {
      const p = MAKERS[type](rng);
      if (p) return p;
    }
    return FALLBACK[type];
  }

  function todayPuzzles(dateKey) {
    const base = hash('fox-go-' + dateKey);
    return [makeOne('capture', base + 1), makeOne('escape', base + 2), makeOne('connect', base + 3)].map((p, i) => ({
      ...p,
      id: `${dateKey}-${i}`,
      title: ['找叫吃', '快逃跑', '手拉手'][i],
    }));
  }

  function check(puzzle, index) {
    return puzzle.solution.includes(index);
  }

  const api = { todayPuzzles, makeOne, check, FALLBACK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Drills = api;
})(typeof window !== 'undefined' ? window : globalThis);
