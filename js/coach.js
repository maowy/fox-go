/* 小狐狸围棋 · 教练与成长记录
 * 负责：每手棋的分析与点评、赛后小课堂、技能评估、徽章、家长周报。
 */
(function (global) {
  'use strict';

  if (typeof module !== 'undefined' && module.exports) {
    global.Go = require('./engine.js');
    global.AI = require('./ai.js');
  }
  const { BLACK, WHITE, opponent, neighborsFor } = global.Go;
  const AI = global.AI;

  const SKILLS = [
    { key: 'capture', label: '吃子高手', short: '吃子', color: '#F08A4B', desc: '找到只剩一口气的棋，把它吃掉' },
    { key: 'escape', label: '逃跑小能手', short: '逃跑', color: '#5BAE8B', desc: '被叫吃时，往气多的方向逃' },
    { key: 'territory', label: '围地小管家', short: '围地', color: '#6FA8D6', desc: '把空地围成自己的小房子' },
    { key: 'focus', label: '专心小棋手', short: '专心', color: '#C9A0DC', desc: '一盘棋下完，少悔棋、少分心' },
  ];

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function uniqueByFirstStone(groups) {
    const out = [];
    const seen = new Set();
    for (const g of groups) {
      if (!seen.has(g.stones[0])) {
        seen.add(g.stones[0]);
        out.push(g);
      }
    }
    return out;
  }

  /** 分析一手棋：提子、叫吃、逃跑、连接、自紧气 */
  function analyze(before, after, idx, color) {
    const opp = opponent(color);
    const nei = neighborsFor(before.size);
    const captured = idx >= 0 ? after.captures[color] - before.captures[color] : 0;
    const played = idx >= 0 ? after.groupAt(idx) : null;
    const beforeAtari = uniqueByFirstStone(before.groups(color)).filter((g) => g.liberties.length === 1);
    const afterAtari = uniqueByFirstStone(after.groups(color)).filter((g) => g.liberties.length === 1);
    const oppAtari = uniqueByFirstStone(after.groups(opp)).filter(
      (g) => g.liberties.length === 1 && idx >= 0 && g.stones.some((s) => nei[idx].includes(s))
    );

    let savedStones = 0;
    if (played) {
      for (const g of beforeAtari) {
        if (g.stones.some((s) => played.stones.includes(s)) && played.liberties.length >= 2) {
          savedStones += g.stones.length;
        }
      }
    }

    let ownAdj = 0;
    const seenOwn = new Set();
    if (idx >= 0) {
      for (const q of nei[idx]) {
        if (before.board[q] === color && !seenOwn.has(q)) {
          const g = before.groupAt(q);
          if (g) {
            seenOwn.add(g.stones[0]);
            ownAdj += 1;
          }
        }
      }
    }

    const capturePoints = idx >= 0 ? before.captureMoves(color) : [];
    const missedCapture = captured === 0 && capturePoints.length > 0 ? capturePoints[0] : null;

    return {
      captured,
      selfAtari: !!played && played.liberties.length === 1,
      liberties: played ? played.liberties.length : 0,
      savedStones,
      saved: savedStones > 0,
      connected: ownAdj >= 2,
      oppAtari,
      atari: oppAtari.length > 0,
      wasInAtari: beforeAtari.length > 0,
      inAtariAfter: afterAtari,
      capturePoints,
      missedCapture,
      eyeFill: idx >= 0 ? before.isEyeLike(idx, color) : false,
      playedGroup: played,
    };
  }

  function noteFor(a, color) {
    if (a.captured > 0) return `吃掉 ${a.captured} 颗`;
    if (a.selfAtari) return '只剩 1 口气';
    if (a.saved) return `救回 ${a.savedStones} 颗`;
    if (a.atari) return '叫吃';
    if (a.connected) return '连接';
    return '';
  }

  function tagFor(a) {
    if (a.captured > 0) return 'capture';
    if (a.selfAtari) return 'self-atari';
    if (a.saved) return 'escape';
    if (a.atari) return 'atari';
    if (a.connected) return 'connect';
    return 'normal';
  }

  /** 小朋友落子后的即时点评 */
  function kidFeedback(a, moveNumber) {
    if (a.captured > 0) {
      return {
        tone: 'happy',
        text: `太棒了！一口吃掉 ${a.captured} 颗白棋！被围住、没有气的棋，就要拿走。`,
        speak: `太棒了！吃掉${a.captured}颗白棋！`,
        confetti: true,
      };
    }
    if (a.selfAtari) {
      return {
        tone: 'warn',
        text: '哎呀，这块黑棋只剩 1 口气了。要不要悔一步，换个地方？',
        speak: '哎呀，这块棋只剩一口气了，要不要悔一步？',
        undo: true,
      };
    }
    if (a.saved) {
      return {
        tone: 'happy',
        text: `逃出来啦！这块棋现在有 ${a.liberties} 口气，安全多了。`,
        speak: `逃出来啦！现在有${a.liberties}口气。`,
      };
    }
    if (a.atari) {
      return {
        tone: 'happy',
        text: '看！白棋这块只剩 1 口气，下一手可以吃掉它。这就叫「叫吃」。',
        speak: '白棋只剩一口气啦，下一手可以吃掉它！',
      };
    }
    if (a.connected) {
      return {
        tone: 'info',
        text: '两块黑棋手拉手，变成一个更大的棋块了，气也更多啦。',
        speak: '两块棋连起来啦，气更多了。',
      };
    }
    if (moveNumber <= 2) {
      return { tone: 'info', text: '好，轮到你啦。先看看：哪里能吃掉白棋？哪里会被白棋吃掉？', speak: '轮到你啦。' };
    }
    const prompts = [
      '轮到你了。落子前先数一数：我这块棋还有几口气？',
      '看看棋盘上，有没有白棋只剩一口气？那就是吃子的机会。',
      '不着急，找一个空点，把手里的黑棋放下去。',
    ];
    return { tone: 'info', text: prompts[moveNumber % prompts.length], speak: '' };
  }

  /** 小狐狸落子后的点评 */
  function aiFeedback(a, moveNumber) {
    if (a.captured > 0) {
      return {
        tone: 'sad',
        text: `小狐狸吃掉了你 ${a.captured} 颗棋。没关系，看看它是从哪边围过来的。`,
        speak: `小狐狸吃掉了你${a.captured}颗棋，没关系，我们看看它是怎么围的。`,
      };
    }
    if (a.selfAtari) {
      return {
        tone: 'happy',
        text: '咦，小狐狸这手棋只剩 1 口气！下一手你可以吃掉它。',
        speak: '小狐狸这手棋只剩一口气，你可以吃掉它！',
      };
    }
    if (a.atari) {
      return {
        tone: 'warn',
        text: '小心！小狐狸在叫吃，你这块棋只剩 1 口气了，快救它。',
        speak: '小心，你这块棋只剩一口气了，快救它！',
      };
    }
    if (a.saved) {
      return { tone: 'info', text: '小狐狸把自己的棋救出去了。下次也可以这样救自己的棋。', speak: '' };
    }
    if (moveNumber % 5 === 0) {
      return { tone: 'info', text: '小狐狸下了一手。轮到你了，先找找有没有可以吃掉的棋。', speak: '轮到你啦。' };
    }
    return { tone: 'info', text: '', speak: '' };
  }

  /** 给「提示」按钮找一手最适合教的棋 */
  function hintFor(game, color) {
    const captures = game.captureMoves(color);
    if (captures.length) {
      const best = captures.sort((a, b) => b.captures - a.captures)[0];
      return {
        index: best.index,
        text: `这里可以吃掉 ${best.captures} 颗白棋！`,
        speak: '这里可以吃掉白棋！',
        kind: 'capture',
      };
    }
    const ownAtari = uniqueByFirstStone(game.atariGroups(color));
    if (ownAtari.length) {
      const group = ownAtari[0];
      const lib = group.liberties[0];
      if (game.isLegal(lib, color)) {
        return {
          index: lib,
          text: '这块棋只剩 1 口气，点这里逃出去！',
          speak: '这块棋只剩一口气，点这里逃出去！',
          kind: 'escape',
        };
      }
    }
    // 没有紧急情况，推荐一个"长气/围地"的点：用 AI 的评估，但只取一个
    const aiMove = AI.choose(game, 5, 0);
    if (!aiMove.pass && game.isLegal(aiMove.index, color)) {
      return {
        index: aiMove.index,
        text: '试试这里：既能长气，又能围住一小块地方。',
        speak: '试试这里，可以长气，也能围地。',
        kind: 'shape',
      };
    }
    return null;
  }

  /** 计算技能分（0-100），没有数据时给一个温和的起点 */
  function computeSkills(games) {
    const recent = games.slice(-12);
    const out = {};
    if (!recent.length) {
      return {
        capture: { value: 12, games: 0 },
        escape: { value: 18, games: 0 },
        territory: { value: 15, games: 0 },
        focus: { value: 40, games: 0 },
      };
    }
    let capSum = 0;
    let atariEvents = 0;
    let escapes = 0;
    let terrSum = 0;
    let focusSum = 0;
    for (const g of recent) {
      const m = g.metrics || {};
      capSum += m.kidCaptures || 0;
      atariEvents += m.atariEvents || 0;
      escapes += m.atariEscapes || 0;
      const size = g.size || 5;
      const score = m.kidScore != null ? m.kidScore : size * size / 2;
      terrSum += score / (size * size);
      focusSum += clamp(100 - (m.hints || 0) * 6 - (m.undos || 0) * 5, 25, 100);
    }
    const n = recent.length;
    out.capture = { value: clamp(12 + (capSum / n) * 16, 12, 100), games: n, perGame: capSum / n };
    out.escape = {
      value: atariEvents ? clamp(20 + (escapes / atariEvents) * 85, 20, 100) : 45,
      games: n,
      rate: atariEvents ? escapes / atariEvents : null,
    };
    out.territory = { value: clamp(10 + (terrSum / n) * 95, 10, 100), games: n };
    out.focus = { value: focusSum / n, games: n };
    return out;
  }

  const BADGES = [
    { id: 'first_capture', name: '第一次吃子', desc: '吃掉第一颗白棋', icon: 'stone', test: (s) => s.games.some((g) => (g.metrics.kidCaptures || 0) > 0) },
    { id: 'capture3', name: '一口吃三颗', desc: '一手吃掉 3 颗棋', icon: 'spark', test: (s) => s.games.some((g) => (g.metrics.maxCapture || 0) >= 3) },
    { id: 'escape', name: '逃出叫吃', desc: '成功救回自己的棋', icon: 'run', test: (s) => s.games.some((g) => (g.metrics.atariEscapes || 0) > 0) },
    { id: 'first_win', name: '第一次赢棋', desc: '赢下第一盘棋', icon: 'trophy', test: (s) => s.games.some((g) => g.result && g.result.winner === 'kid') },
    { id: 'streak3', name: '三连胜', desc: '连续赢三盘', icon: 'flame', test: (s) => bestStreak(s.games) >= 3 },
    { id: 'stage3', name: '小刺猬关', desc: '来到第 3 关', icon: 'flag', test: (s) => (s.stage || 1) >= 3 },
    { id: 'stage5', name: '七路小勇士', desc: '来到第 5 关', icon: 'map', test: (s) => (s.stage || 1) >= 5 },
    { id: 'stage8', name: '九路小仙', desc: '走完九路大考', icon: 'crown', test: (s) => (s.stage || 1) >= 8 },
    { id: 'stage9', name: '十五路小棋士', desc: '走进 15 路大棋盘', icon: 'map', test: (s) => (s.stage || 1) >= 9 },
    { id: 'review', name: '复盘小达人', desc: '完整看一次复盘', icon: 'eye', test: (s) => (s.reviewed || 0) >= 1 },
    { id: 'drill10', name: '练习小能手', desc: '完成 10 道小挑战', icon: 'target', test: (s) => (s.drillCorrect || 0) >= 10 },
  ];

  function bestStreak(games) {
    let best = 0;
    let cur = 0;
    for (const g of games) {
      if (g.result && g.result.winner === 'kid') {
        cur += 1;
        best = Math.max(best, cur);
      } else {
        cur = 0;
      }
    }
    return best;
  }

  function evaluateBadges(state) {
    const unlocked = [];
    for (const b of BADGES) {
      if (!state.badges[b.id] && b.test(state)) {
        state.badges[b.id] = new Date().toISOString();
        unlocked.push(b);
      }
    }
    return unlocked;
  }

  /** 赛后小课堂：最好的一手、可以更好的一手、今天学什么 */
  function buildLesson(game) {
    const moves = game.moves || [];
    let best = null;
    let bestScore = -1;
    let improve = null;
    let captureTotal = 0;
    let escapeTotal = 0;
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      if (m.color !== BLACK) continue;
      captureTotal += m.captured || 0;
      if (m.tag === 'escape') escapeTotal += 1;
      const sc = (m.captured || 0) * 10 + (m.tag === 'escape' ? 5 : 0) + (m.tag === 'atari' ? 2 : 0);
      if (sc > bestScore && (m.captured > 0 || m.tag === 'escape' || m.tag === 'atari')) {
        bestScore = sc;
        best = { move: m, step: i };
      }
      if (!improve && m.tag === 'self-atari') improve = { move: m, step: i, kind: 'self-atari' };
      if (!improve && m.missedCapture) improve = { move: m, step: i, kind: 'missed-capture', point: m.missedCapture };
    }
    if (!improve) {
      for (let i = 0; i < moves.length; i++) {
        if (moves[i].color === WHITE && (moves[i].captured || 0) > 0) {
          improve = { move: moves[i - 1], step: i - 1, kind: 'got-captured' };
          break;
        }
      }
    }

    let concept = '';
    if (improve && improve.kind === 'self-atari') {
      concept = '数气：落子前先看看，我这块棋还有几口气。只剩一口气，就危险了。';
    } else if (improve && improve.kind === 'missed-capture') {
      concept = '找叫吃：对方只剩一口气的时候，就是吃子的最好机会。';
    } else if (best && best.move.tag === 'escape') {
      concept = '逃跑：被叫吃时，往空点多、气多的方向长一手。';
    } else if (best && best.move.captured > 0) {
      concept = '吃子：把对方棋子的气全部堵住，就能把它拿走。';
    } else {
      concept = AI.stageById(game.stage).tip;
    }

    return {
      best,
      improve,
      concept,
      captureTotal,
      escapeTotal,
      summary: `这盘你吃掉了 ${captureTotal} 颗白棋${escapeTotal ? `，还救回 ${escapeTotal} 次自己的棋` : ''}。`,
    };
  }

  // ---------- 日期与周报 ----------

  function startOfWeek(date, offset) {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    const day = (d.getDay() + 6) % 7; // 周一 = 0
    d.setDate(d.getDate() - day + (offset || 0) * 7);
    return d;
  }

  function endOfWeek(date, offset) {
    const s = startOfWeek(date, offset);
    const e = new Date(s);
    e.setDate(e.getDate() + 7);
    return e;
  }

  function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }

  function dateKey(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatRange(start, end) {
    const e = new Date(end);
    e.setDate(e.getDate() - 1);
    const f = (d) => `${d.getMonth() + 1}月${d.getDate()}日`;
    return `${f(start)} – ${f(e)}`;
  }

  function weekdayCN(d) {
    return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
  }

  function gamesInRange(games, start, end) {
    return games.filter((g) => {
      const d = new Date(g.date);
      return d >= start && d < end;
    });
  }

  function summarizeGames(games) {
    const out = {
      games: games.length,
      wins: 0,
      losses: 0,
      draws: 0,
      practice: 0,
      captures: 0,
      maxCapture: 0,
      escapes: 0,
      atariEvents: 0,
      seconds: 0,
      stars: 0,
      hints: 0,
      undos: 0,
      completed: 0,
    };
    for (const g of games) {
      const m = g.metrics || {};
      out.captures += m.kidCaptures || 0;
      out.maxCapture = Math.max(out.maxCapture, m.maxCapture || 0);
      out.escapes += m.atariEscapes || 0;
      out.atariEvents += m.atariEvents || 0;
      out.seconds += g.duration || 0;
      out.stars += g.stars || 0;
      out.hints += m.hints || 0;
      out.undos += m.undos || 0;
      const completed = !!(g.result && g.result.completed);
      if (completed && g.result.winner === 'kid') out.wins += 1;
      else if (completed && g.result.winner === 'ai') out.losses += 1;
      else if (completed && g.result.winner === 'draw') out.draws += 1;
      if (!completed) out.practice += 1;
      if (completed) out.completed += 1;
    }
    out.minutes = out.seconds ? Math.max(1, Math.round(out.seconds / 60)) : 0;
    return out;
  }

  function skillDelta(now, before) {
    const out = {};
    for (const s of SKILLS) {
      out[s.key] = Math.round(now[s.key].value - before[s.key].value);
    }
    return out;
  }

  function pickWeakest(skills) {
    let weakest = SKILLS[0];
    let v = 101;
    for (const s of SKILLS) {
      if (skills[s.key].value < v) {
        v = skills[s.key].value;
        weakest = s;
      }
    }
    return weakest;
  }

  function planFor(weakKey, stage) {
    const base = {
      capture: [
        '每天做 1 道「找叫吃」小练习，先找对方只剩一口气的棋。',
        '下棋时念一句：白棋哪里只剩一口气？',
        '吃子后数一数：这次吃掉了几颗？',
      ],
      escape: [
        '被叫吃时先停 3 秒，数一数自己的棋有几口气。',
        '每天做 1 道「逃跑」小练习，往气多的方向长。',
        '下棋时试试：不急着吃子，先把自己的棋救出来。',
      ],
      territory: [
        '在 7 路棋盘上，把棋下在离边线两格的地方。',
        '试着围出两个小角，每个角像一个「小房子」。',
        '数一数：棋盘下完时，谁占的交叉点多？',
      ],
      focus: [
        '一盘棋下完再离开，试试整盘只用 1 次悔棋。',
        '下棋前先深呼吸，看看整张棋盘再落子。',
        '每天只下 1 盘，但这 1 盘要认真下完。',
      ],
    };
    const list = (base[weakKey] || base.capture).slice();
    const st = AI.stageById(stage);
    list[0] = list[0].replace('7 路', `${st.size} 路`);
    const plan = [list[0], list[1]];
    plan.push(`在「${st.name}」这关再下 2 盘，熟练以后再升级。`);
    return plan;
  }

  function parentTips(stats, skills, weakKey) {
    const tips = [];
    if (stats.losses > stats.wins) {
      tips.push('这周输得多一点，先别急着讲道理：抱一抱，再一起看「这盘你吃掉了 X 颗」，把注意力放在具体进步上。');
    } else {
      tips.push('赢棋时夸具体的一手，比如「你刚才先数气再落子，很稳」，比「你真棒」更有用。');
    }
    if (stats.undos > 4) {
      tips.push('悔棋多说明她在意输赢，这是好事。可以约定「每盘 3 次悔棋」，用完就认真下完。');
    }
    if (weakKey === 'escape') {
      tips.push('陪她玩「叫吃」游戏：你指一块只剩一口气的棋，让她说出往哪边长。');
    } else if (weakKey === 'capture') {
      tips.push('吃子是 5 岁孩子最容易获得的成就感，多让她吃，吃够了再讲围地。');
    } else {
      tips.push('每次 10–15 分钟、一周 3–4 次，比一次下很久更有效。下完记得让她自己点「复盘」。');
    }
    return tips.slice(0, 3);
  }

  function weeklyReport(state, offset) {
    const now = new Date();
    const start = startOfWeek(now, offset || 0);
    const end = endOfWeek(now, offset || 0);
    const weekGames = gamesInRange(state.games || [], start, end);
    const beforeGames = (state.games || []).filter((g) => new Date(g.date) < start);
    const stats = summarizeGames(weekGames);
    let drills = 0;
    let drillCorrect = 0;
    for (let d = new Date(start); d < end; d.setDate(d.getDate() + 1)) {
      const day = state.drillDays && state.drillDays[dateKey(d)];
      if (day && day.results) {
        drills += day.results.filter((r) => r !== null && r !== undefined).length;
        drillCorrect += day.results.filter((r) => r === true).length;
      }
    }
    const skillsNow = computeSkills(state.games || []);
    const skillsBefore = computeSkills(beforeGames);
    const delta = skillDelta(skillsNow, skillsBefore);
    const weakest = pickWeakest(skillsNow);
    const daily = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(start);
      d.setDate(d.getDate() + i);
      const dayGames = weekGames.filter((g) => sameDay(new Date(g.date), d));
      const dayDrill = state.drillDays && state.drillDays[dateKey(d)];
      daily.push({
        label: ['一', '二', '三', '四', '五', '六', '日'][i],
        date: dateKey(d),
        games: dayGames.length,
        minutes: Math.round(dayGames.reduce((a, g) => a + (g.duration || 0), 0) / 60),
        drills: dayDrill && dayDrill.results ? dayDrill.results.filter((r) => r === true).length : 0,
      });
    }

    let highlight = null;
    let highlightGame = null;
    for (const g of weekGames) {
      const score = (g.stars || 0) * 10 + (g.metrics.kidCaptures || 0) + (g.metrics.atariEscapes || 0) * 2;
      if (!highlight || score > highlight.score) {
        const lesson = buildLesson(g);
        highlight = {
          score,
          game: g,
          text: lesson.best
            ? `第 ${highlightStep(g, lesson.best)} 手，${lesson.best.move.note || '下出了漂亮的一手'}`
            : '完整下完了一盘棋',
        };
        highlightGame = g;
      }
    }

    const report = {
      offset: offset || 0,
      start,
      end,
      range: formatRange(start, end),
      hasData: weekGames.length > 0,
      stats,
      drills,
      drillCorrect,
      skills: skillsNow,
      delta,
      weakest,
      daily,
      plan: planFor(weakest.key, state.stage || 1),
      tips: parentTips(stats, skillsNow, weakest.key),
      highlight,
      highlightGame,
      childName: state.childName || '小朋友',
      stage: AI.stageById(state.stage || 1),
    };
    report.text = reportText(report);
    return report;
  }

  function highlightStep(game, best) {
    if (!best) return 1;
    const moves = game.moves || [];
    for (let i = 0; i <= best.step && i < moves.length; i++) {
      if (moves[i] === best.move) return i + 1;
    }
    return best.step + 1;
  }

  function reportText(r) {
    const name = r.childName;
    const s = r.stats;
    if (!r.hasData) {
      return `小狐狸围棋 · 本周小报告\n${r.range}\n\n${name}这周还没有下棋。\n\n下周计划：\n${r.plan.map((p, i) => `${i + 1}. ${p}`).join('\n')}\n\n给家长：${r.tips[0]}`;
    }
    const lines = [];
    lines.push('小狐狸围棋 · 本周小报告');
    lines.push(r.range);
    lines.push('');
    lines.push(`${name}这周下了 ${s.games} 盘棋，完成 ${s.completed} 盘，共 ${s.minutes} 分钟，赢了 ${s.wins} 盘${s.losses ? `、输了 ${s.losses} 盘` : ''}${s.draws ? `、平了 ${s.draws} 盘` : ''}${s.practice ? `，另有 ${s.practice} 盘练习` : ''}。`);
    lines.push(`吃掉 ${s.captures} 颗白棋，救回 ${s.escapes} 次自己的棋，完成 ${r.drills} 道小挑战。`);
    if (r.highlight && r.highlight.text) lines.push(`最棒的一手：${r.highlight.text}。`);
    lines.push('');
    lines.push(`这周的重点：${r.weakest.label}。`);
    lines.push('下周计划：');
    r.plan.forEach((p, i) => lines.push(`${i + 1}. ${p}`));
    lines.push('');
    lines.push(`给家长：${r.tips.join(' ')}`);
    return lines.join('\n');
  }

  const api = {
    SKILLS,
    BADGES,
    analyze,
    noteFor,
    tagFor,
    kidFeedback,
    aiFeedback,
    hintFor,
    computeSkills,
    evaluateBadges,
    buildLesson,
    bestStreak,
    weeklyReport,
    summarizeGames,
    startOfWeek,
    endOfWeek,
    dateKey,
    formatRange,
    weekdayCN,
    sameDay,
    reportText,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Coach = api;
})(typeof window !== 'undefined' ? window : globalThis);
