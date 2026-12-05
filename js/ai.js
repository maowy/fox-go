/* 小狐狸围棋 · 陪练 AI
 * 不是要下得多强，而是要像一个大一点的孩子：会吃子、会逃跑、会围地，
 * 但也会看漏、会心软，让 5 岁的小朋友有赢的机会。
 */
(function (global) {
  'use strict';

  if (typeof module !== 'undefined' && module.exports) {
    global.Go = require('./engine.js');
  }
  const { BLACK, WHITE, opponent, neighborsFor } = global.Go;

  const STAGES = [
    {
      id: 1,
      name: '小猫咪',
      size: 5,
      skill: 0.08,
      mercy: 1.0,
      mistake: 0.5,
      color: '#F6A96B',
      desc: '刚开始学，落子轻轻的',
      tip: '先学会数气：棋子旁边连着的空点，就是它的气。',
    },
    {
      id: 2,
      name: '小兔子',
      size: 5,
      skill: 0.26,
      mercy: 0.85,
      mistake: 0.32,
      color: '#F4C95D',
      desc: '会吃子啦，要小心',
      tip: '被叫吃的时候，往气多的方向长一手。',
    },
    {
      id: 3,
      name: '小刺猬',
      size: 5,
      skill: 0.48,
      mercy: 0.55,
      mistake: 0.18,
      color: '#8FBF7A',
      desc: '会躲也会咬，认真起来啦',
      tip: '先找对方只剩一口气的棋，再决定自己下哪里。',
    },
    {
      id: 4,
      name: '小鹿',
      size: 7,
      color: '#7FC8A9',
      skill: 0.42,
      mercy: 0.7,
      mistake: 0.22,
      desc: '棋盘变大啦，7 路',
      tip: '棋盘大了，先把棋下在离边线两格的地方。',
    },
    {
      id: 5,
      name: '小松鼠',
      size: 7,
      skill: 0.6,
      mercy: 0.45,
      mistake: 0.12,
      color: '#C9A26B',
      desc: '会围地的小松鼠',
      tip: '围地就像盖小房子，先把墙角围起来。',
    },
    {
      id: 6,
      name: '小老虎',
      size: 9,
      skill: 0.52,
      mercy: 0.6,
      mistake: 0.18,
      color: '#F2A25C',
      desc: '九路棋盘，大展身手',
      tip: '九路棋盘上，星位附近是好地方。',
    },
    {
      id: 7,
      name: '小飞龙',
      size: 9,
      skill: 0.72,
      mercy: 0.3,
      mistake: 0.08,
      color: '#7FB3D5',
      desc: '飞龙在天，招招有力',
      tip: '下棋前先看整盘：哪里能吃、哪里会被吃。',
    },
    {
      id: 8,
      name: '围棋小仙',
      size: 9,
      skill: 0.88,
      mercy: 0.12,
      mistake: 0.03,
      color: '#B79CE0',
      desc: '九路大考，稳住就能赢',
      tip: '不着急，一手一手想清楚，就是高手的样子。',
    },
    {
      id: 9,
      name: '小熊猫',
      size: 15,
      skill: 0.3,
      mercy: 0.9,
      mistake: 0.3,
      color: '#C9A26B',
      desc: '大棋盘，先学占角',
      tip: '15 路棋盘大，先占四个角，再往边上走。',
    },
    {
      id: 10,
      name: '小考拉',
      size: 15,
      skill: 0.44,
      mercy: 0.7,
      mistake: 0.2,
      color: '#8FBF7A',
      desc: '会守角，也会连接',
      tip: '占住角以后，在角旁边守一手，别急着跑中间。',
    },
    {
      id: 11,
      name: '小袋鼠',
      size: 15,
      skill: 0.57,
      mercy: 0.52,
      mistake: 0.14,
      color: '#7FC8A9',
      desc: '会围边，棋盘越下越满',
      tip: '角是金，边是银。角守住，再往边上长。',
    },
    {
      id: 12,
      name: '小麒麟',
      size: 15,
      skill: 0.7,
      mercy: 0.35,
      mistake: 0.09,
      color: '#F2A25C',
      desc: '会看整盘棋了',
      tip: '落子前先看整盘：哪里能吃、哪里会被吃、哪里能围。',
    },
    {
      id: 13,
      name: '小凤凰',
      size: 15,
      skill: 0.82,
      mercy: 0.2,
      mistake: 0.05,
      color: '#B79CE0',
      desc: '招招有想法，别大意',
      tip: '不只看眼前一手，想一想对方下一手会下哪里。',
    },
    {
      id: 14,
      name: '围棋小老师',
      size: 15,
      skill: 0.92,
      mercy: 0.08,
      mistake: 0.02,
      color: '#7FB3D5',
      desc: '最后一关，试试整盘棋',
      tip: '你已经会下整盘棋了。慢慢想，下出自己喜欢的一手。',
    },
  ];

  function stageById(id) {
    return STAGES[Math.max(0, Math.min(STAGES.length - 1, (id || 1) - 1))];
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function effectiveParams(stage, mercyOffset) {
    const off = mercyOffset || 0;
    const skill = clamp(stage.skill - off * 0.28, 0.04, 0.95);
    const mercy = clamp(stage.mercy + off, 0, 1);
    const mistake = clamp(stage.mistake + off * 0.55, 0, 0.65);
    return {
      skill,
      mercy,
      mistake,
      capture: 3 + 9 * skill,
      safety: 0.25 + 0.75 * skill,
      save: 0.25 + 0.85 * skill,
      attack: 1.2 + 2.2 * skill,
      connect: 0.5 + 2.5 * skill,
      cut: 0.4 + 2 * skill,
      jitter: 1.6,
    };
  }

  function uniqueGroups(groups) {
    const out = [];
    const seen = new Set();
    for (const g of groups) {
      const key = g.stones[0];
      if (!seen.has(key)) {
        seen.add(key);
        out.push(g);
      }
    }
    return out;
  }

  // 15 路开局：先占星位/空角，别一上来就钻进中间。
  function openingPoint(game, color) {
    if (game.size !== 15 || game.moveNumber >= 6) return -1;
    const points = [[3, 3], [11, 3], [3, 11], [11, 11], [7, 7]];
    let best = -1;
    let bestScore = -1e9;
    for (const [x, y] of points) {
      const idx = game.index(x, y);
      if (game.board[idx] !== 0 || !game.isLegal(idx, color)) continue;
      let score = (x === 7 && y === 7) ? -1.5 : 3;
      for (let k = 0; k < game.board.length; k++) {
        if (game.board[k] === 0) continue;
        const q = game.coord(k);
        score += Math.min(10, Math.abs(q.x - x) + Math.abs(q.y - y)) * 0.18;
      }
      score += Math.random() * 0.25;
      if (score > bestScore) { bestScore = score; best = idx; }
    }
    return best;
  }

  function evaluate(game, i, color, p, terrMap, beforeAtari) {
    const nei = neighborsFor(game.size);
    const opp = opponent(color);
    const sim = game.clone();
    const res = sim.play(i, color);
    if (!res.ok) return null;

    const own = sim.groupAt(i);
    let s = 0;

    // 提子
    const cap = res.captured.length;
    if (cap) {
      s += cap * p.capture;
      if (cap >= 2) s += (cap - 1) * p.capture * 0.5;
      // 心软：不一口吃掉小朋友太多子
      if (cap >= 3) s -= p.mercy * 14;
    }

    // 自己的气
    if (own.liberties.length === 1) {
      s -= (8 + own.stones.length * 3.2) * p.safety;
    } else {
      s += Math.min(own.liberties.length, 4) * 0.35;
    }

    // 救回自己的棋
    let savedStones = 0;
    const adj = new Set(nei[i]);
    for (const g of beforeAtari) {
      if (g.stones.some((st) => adj.has(st)) && own.liberties.length >= 2) {
        savedStones += g.stones.length;
      }
    }
    if (savedStones) s += savedStones * p.save;

    // 连接
    let ownAdj = 0;
    const seenOwn = new Set();
    for (const q of nei[i]) {
      if (game.board[q] === color && !seenOwn.has(q)) {
        const g = game.groupAt(q);
        if (g) {
          seenOwn.add(g.stones[0]);
          ownAdj++;
        }
      }
    }
    if (ownAdj >= 2) s += (ownAdj - 1) * p.connect;

    // 叫吃对方
    let oppAtari = 0;
    const seenOpp = new Set();
    for (const q of nei[i]) {
      if (game.board[q] === opp && !seenOpp.has(q)) {
        const g = sim.groupAt(q);
        if (g) {
          seenOpp.add(g.stones[0]);
          if (g.liberties.length === 1) oppAtari += 1;
        }
      }
    }
    if (oppAtari && own.liberties.length > 1) s += oppAtari * p.attack;

    // 切断对方
    let oppAdj = 0;
    const seenCut = new Set();
    for (const q of nei[i]) {
      if (sim.board[q] === opp && !seenCut.has(q)) {
        const g = sim.groupAt(q);
        if (g) {
          seenCut.add(g.stones[0]);
          oppAdj++;
        }
      }
    }
    if (oppAdj >= 2) s += (oppAdj - 1) * p.cut;

    // 不填自己的眼
    if (game.isEyeLike(i, color)) s -= 60;

    // 不往自己的地里塞子，也不往对方地里送死
    if (terrMap) {
      if (terrMap[i] === color) s -= 4 + 8 * game.fillRatio();
      if (terrMap[i] === opp) s -= 2 + 6 * game.fillRatio();
    }

    // 位置感
    const c = game.coord(i);
    const size = game.size;
    const cx = (size - 1) / 2;
    const cy = (size - 1) / 2;
    const dc = Math.abs(c.x - cx) + Math.abs(c.y - cy);
    const edge = Math.min(c.x, size - 1 - c.x, c.y, size - 1 - c.y);
    if (game.fillRatio() < 0.45) {
      if (size >= 13) {
        if (edge === 0) s -= 4;
        else if (edge === 1) s -= 1.5;
        else if (edge === 2 || edge === 3) s += 1.9;
        else if (edge >= 5) s -= 0.8;
      } else if (size >= 9) {
        if (edge === 0) s -= 3;
        else if (edge === 1) s -= 1.2;
        else if (edge === 2 || edge === 3) s += 1.1;
      } else {
        if (dc <= 1.2) s += 0.9;
        if (edge === 0) s -= 0.4;
      }
    }

    // 离已有棋子太远/太近
    let nearest = 99;
    for (let k = 0; k < game.board.length; k++) {
      if (game.board[k] !== 0) {
        const q = game.coord(k);
        const d = Math.abs(q.x - c.x) + Math.abs(q.y - c.y);
        if (d < nearest) nearest = d;
      }
    }
    if (nearest === 1) s += 0.9;
    else if (nearest === 2) s += 0.5;
    else if (nearest > 4) s -= 0.5;

    // 随机的小抖动，让同一局面不总是同一手
    s += Math.random() * p.jitter;

    return { index: i, score: s, captured: cap, liberties: own.liberties.length, oppAtari };
  }

  /**
   * 选一手棋。
   * @returns {{index:number, pass:boolean, reason:string, candidates:number}}
   *          index = -1 表示停一手
   */
  function choose(game, stageId, mercyOffset) {
    const stage = stageById(stageId);
    const p = effectiveParams(stage, mercyOffset);
    const color = game.turn;
    const opp = opponent(color);
    const opening = openingPoint(game, color);
    if (opening >= 0) {
      return { index: opening, pass: false, reason: '先占个角', candidates: 0 };
    }
    const terrMap = game.score().map;
    const beforeAtari = uniqueGroups(game.atariGroups(color)).filter((g) => g.liberties.length === 1);

    const candidates = [];
    for (let i = 0; i < game.board.length; i++) {
      if (game.board[i] !== 0) continue;
      if (game.isEyeLike(i, color)) continue;
      const ev = evaluate(game, i, color, p, terrMap, beforeAtari);
      if (ev) candidates.push(ev);
    }

    if (!candidates.length) {
      return { index: -1, pass: true, reason: '没有好地方下了', candidates: 0 };
    }

    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];
    const fill = game.fillRatio();
    const sc = game.score();
    const lead = color === WHITE ? sc.white - sc.black : sc.black - sc.white;
    const lastPass = game.lastMove === -1;

    // 收关：对方停一手且自己不落后，就跟着停
    if (lastPass && lead >= 0 && game.moveNumber > 6) {
      return { index: -1, pass: true, reason: '跟着停一手，数子啦', candidates: candidates.length };
    }
    // 没什么可下的时候停一手
    if (game.moveNumber > game.size * game.size * 0.55 && fill > 0.7 && best.score < 2.2) {
      return { index: -1, pass: true, reason: '棋盘快满了', candidates: candidates.length };
    }
    if (game.moveNumber > game.size * game.size * 0.8 && best.score < 4) {
      return { index: -1, pass: true, reason: '没有更好的地方了', candidates: candidates.length };
    }

    // 看漏一手：小朋友有机会赢，AI 也会犯错
    if (Math.random() < p.mistake) {
      const pool = candidates.slice(0, Math.max(3, Math.ceil(candidates.length * 0.7)));
      // 不选提子最大的那手，避免"故意送死"太假
      const safePool = pool.filter((m) => m.captured < 2);
      const pickFrom = safePool.length ? safePool : pool;
      const pick = pickFrom[(Math.random() * pickFrom.length) | 0];
      return { index: pick.index, pass: false, reason: '随手下一手', candidates: candidates.length };
    }

    // 按分数加权挑一手，水平越低越随机
    const top = candidates.slice(0, Math.min(8, candidates.length));
    const temp = 1.1 + (1 - p.skill) * 4.2;
    const weights = top.map((m) => Math.exp((m.score - top[0].score) / temp));
    let total = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    let pick = top[0];
    for (let i = 0; i < top.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        pick = top[i];
        break;
      }
    }

    return {
      index: pick.index,
      pass: false,
      reason: pick.captured ? '吃掉你的棋' : pick.oppAtari ? '叫吃' : '下了一手',
      candidates: candidates.length,
    };
  }

  const api = { STAGES, stageById, choose, effectiveParams };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.AI = api;
})(typeof window !== 'undefined' ? window : globalThis);
