/* 小狐狸围棋 · 应用层
 * 把规则引擎、陪练 AI、教练点评、成长记录串成一个给 5 岁小朋友用的 App。
 */
(function () {
  'use strict';

  const { Game, BLACK, WHITE } = Go;
  const MAX_STAGE = AI.STAGES.length;
  const PARAMS = new URLSearchParams(location.search);
  const DEMO = PARAMS.get('demo') === '1';
  const STORAGE_KEY = 'foxgo.state.v1';
  if (PARAMS.get('fresh') === '1') {
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* 忽略 */ }
  }

  // ---------- 小工具 ----------
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function icon(name, cls) {
    return `<svg${cls ? ` class="${cls}"` : ''} aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  }

  function delay(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

  function fmtDuration(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    if (sec < 60) return `${sec} 秒`;
    return `${Math.round(sec / 60)} 分钟`;
  }

  function dateLabel(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  }

  function todayKey() { return Coach.dateKey(new Date()); }

  let toastTimer = 0;
  function toast(msg, warn) {
    const t = $('#toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.toggle('warn', !!warn);
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
  }

  // ---------- 长期状态 ----------
  function defaultState() {
    return {
      version: 1,
      childName: '小朋友',
      stage: 1,
      stageWins: 0,
      maxStage: 1,
      mercyOffset: 0,
      winStreak: 0,
      lossStreak: 0,
      badges: {},
      games: [],
      drillDays: {},
      drillCorrect: 0,
      reviewed: 0,
      tutorialSeen: false,
      bigTutorialSeen: false,
      sound: true,
      voice: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }

  function normalizeState(raw) {
    const s = Object.assign(defaultState(), raw || {});
    s.stage = clamp(parseInt(s.stage, 10) || 1, 1, MAX_STAGE);
    s.stageWins = Math.max(0, parseInt(s.stageWins, 10) || 0);
    s.maxStage = clamp(Math.max(s.stage, parseInt(s.maxStage, 10) || 1), 1, MAX_STAGE);
    s.mercyOffset = clamp(parseInt(s.mercyOffset, 10) || 0, -1, 2);
    s.winStreak = Math.max(0, parseInt(s.winStreak, 10) || 0);
    s.lossStreak = Math.max(0, parseInt(s.lossStreak, 10) || 0);
    s.games = Array.isArray(s.games) ? s.games.filter((g) => g && g.date) : [];
    s.badges = (s.badges && typeof s.badges === 'object') ? s.badges : {};
    s.drillDays = (s.drillDays && typeof s.drillDays === 'object') ? s.drillDays : {};
    s.drillCorrect = Math.max(0, parseInt(s.drillCorrect, 10) || 0);
    s.reviewed = Math.max(0, parseInt(s.reviewed, 10) || 0);
    s.bigTutorialSeen = !!s.bigTutorialSeen;
    s.childName = String(s.childName || '小朋友').slice(0, 12);
    return s;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return normalizeState(JSON.parse(raw));
    } catch (e) { /* 隐私模式 / 文件协议下可能不可用 */ }
    return defaultState();
  }

  // GitHub Pages 等纯静态托管没有 /api/state：只用本机记录，不反复请求后端。
  const FORCE_SYNC = new URLSearchParams(location.search).get('sync') === '1';
  const SYNC_ENABLED = FORCE_SYNC || (
    /^https?:$/.test(location.protocol) &&
    (location.hostname === 'localhost' || location.hostname === '127.0.0.1' ||
     location.hostname === '[::1]' || /^10\./.test(location.hostname) ||
     /^192\.168\./.test(location.hostname) ||
     /^172\.(1[6-9]|2\d|3[01])\./.test(location.hostname))
  );

  let state = loadState();
  let syncStatus = SYNC_ENABLED ? 'local' : 'static';
  let syncTimer = 0;

  function saveState() {
    state.updatedAt = new Date().toISOString();
    if (DEMO) return; // 演示数据只放在内存里，不污染小朋友的真实记录
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* 忽略 */ }
    scheduleSync();
  }

  function scheduleSync() {
    if (!SYNC_ENABLED || DEMO) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(pushServer, 650);
  }

  async function pushServer() {
    if (!SYNC_ENABLED || DEMO) return;
    try {
      const res = await fetch('api/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state }),
      });
      syncStatus = res.ok ? 'synced' : 'offline';
    } catch (e) {
      syncStatus = 'offline';
    }
  }

  async function pullServer() {
    if (!SYNC_ENABLED || DEMO) return;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 1400);
      const res = await fetch('api/state', { cache: 'no-store', signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) return;
      const data = await res.json();
      if (!data || !data.state) return;
      const remote = normalizeState(data.state);
      const localEmpty = !state.games.length && !state.drillCorrect && !Object.keys(state.badges || {}).length && state.stage === 1 && state.maxStage === 1;
      const remoteHas = !!(remote.games.length || remote.drillCorrect || Object.keys(remote.badges || {}).length);
      const newer = new Date(remote.updatedAt || 0).getTime() > new Date(state.updatedAt || 0).getTime();
      if (remoteHas && (localEmpty || newer)) {
        state = remote;
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* 忽略 */ }
        refreshAll();
      }
      syncStatus = 'synced';
    } catch (e) {
      syncStatus = 'local';
    }
  }

  function totalStars() {
    return (state.games || []).reduce((sum, g) => sum + (g.stars || 0), 0);
  }

  function unlockedBadgeCount() {
    return Coach.BADGES.filter((b) => state.badges[b.id]).length;
  }

  function needWins(stage) {
    if (stage >= 9) return 2;
    return stage <= 4 ? 2 : 3;
  }

  // ---------- 声音与语音 ----------
  const Sound = (function () {
    let ctx = null;
    function ensure() {
      if (!state.sound) return null;
      try {
        if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
        if (ctx.state === 'suspended') ctx.resume();
        return ctx;
      } catch (e) { return null; }
    }
    function beep(freq, dur, type, gain, when) {
      const ac = ensure();
      if (!ac) return;
      try {
        const osc = ac.createOscillator();
        const g = ac.createGain();
        const t = ac.currentTime + (when || 0);
        osc.type = type || 'sine';
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(gain || 0.06, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(g).connect(ac.destination);
        osc.start(t);
        osc.stop(t + dur + 0.02);
      } catch (e) { /* 忽略 */ }
    }
    return {
      unlock() { ensure(); },
      tap() { beep(620, 0.06, 'triangle', 0.035); },
      stone() { beep(430, 0.05, 'triangle', 0.07); beep(210, 0.04, 'sine', 0.035, 0.01); },
      capture() { beep(660, 0.09, 'sine', 0.07); beep(880, 0.12, 'sine', 0.06, 0.08); },
      win() { [523, 659, 784, 1047].forEach((f, i) => beep(f, 0.16, 'triangle', 0.07, i * 0.12)); },
      lose() { beep(392, 0.16, 'sine', 0.06); beep(294, 0.22, 'sine', 0.05, 0.14); },
      wrong() { beep(180, 0.12, 'sawtooth', 0.035); beep(140, 0.14, 'sawtooth', 0.03, 0.1); },
    };
  })();

  const Voice = {
    say(text) {
      if (!state.voice || !state.sound || !text) return;
      if (!('speechSynthesis' in window)) return;
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'zh-CN';
        u.rate = 0.92;
        u.pitch = 1.08;
        const voices = window.speechSynthesis.getVoices();
        const zh = voices.find((v) => /zh|Chinese|中文/i.test(`${v.lang} ${v.name}`));
        if (zh) u.voice = zh;
        window.speechSynthesis.speak(u);
      } catch (e) { /* 忽略 */ }
    },
    stop() {
      try { window.speechSynthesis.cancel(); } catch (e) { /* 忽略 */ }
    },
  };

  // ---------- 路由 ----------
  const TITLES = {
    home: '小狐狸围棋',
    game: '对局中',
    review: '复盘',
    progress: '我的成长',
    report: '家长周报',
    drill: '每日小挑战',
  };
  let screen = 'home';

  function showScreen(name) {
    screen = name;
    $$('.screen').forEach((el) => el.classList.toggle('active', el.dataset.screen === name));
    const back = $('#btn-back');
    if (back) back.hidden = name === 'home';
    const home = $('#btn-home');
    if (home) home.hidden = true;
    const title = $('#top-title');
    if (title) title.textContent = TITLES[name] || '小狐狸围棋';
    const active = $(`.screen[data-screen="${name}"]`);
    if (active) active.scrollTop = 0;
    Voice.stop();
  }

  function goHome(force) {
    if (!force && G && !G.finished && screen === 'game') {
      openLeaveSheet();
      return;
    }
    G = null;
    closeOverlays();
    showScreen('home');
    renderHome();
  }

  function closeOverlays() {
    closeSheet();
    $('#result-root').classList.add('hidden');
    $('#result-root').innerHTML = '';
    $('#tutorial').classList.add('hidden');
  }

  // ---------- 首页 ----------
  function renderHome() {
    const stage = AI.stageById(state.stage);
    const need = needWins(state.stage);
    const last = state.stage >= MAX_STAGE;
    $('#stage-pill').textContent = `第 ${state.stage} 关`;
    $('#star-count').textContent = String(totalStars());
    $('#stage-orb').textContent = String(state.stage);
    $('#stage-orb').style.background = stage.color;
    $('#stage-title').textContent = `${stage.size} 路${stage.size >= 13 ? '大棋盘' : '小棋盘'}`;
    $('#stage-desc').textContent = `和${stage.name}下一盘 · ${stage.desc}`;
    $('#stage-tip').textContent = stage.tip;
    const pct = last ? 100 : clamp((state.stageWins / need) * 100, 0, 100);
    $('#stage-progress-fill').style.width = `${pct}%`;
    $('#stage-goal').textContent = last
      ? '最后一关，尽情下吧'
      : `再赢 ${Math.max(0, need - state.stageWins)} 盘升级`;

    renderStagePath();

    const today = state.drillDays[todayKey()];
    const done = today && today.results ? today.results.filter((r) => r === true).length : 0;
    $('#drill-status').textContent = done >= 3 ? '今天完成啦' : `${done} / 3 道题`;
    $('#progress-status').textContent = `${unlockedBadgeCount()} 枚徽章`;
    const week = Coach.weeklyReport(state, 0);
    $('#weekly-status').textContent = week.stats.games
      ? `本周 ${week.stats.games} 盘 · 点看报告`
      : '每周日看总结';
  }

  function renderStagePath() {
    const path = $('#stage-path');
    if (!path) return;
    path.classList.toggle('many', AI.STAGES.length > 10);
    path.innerHTML = AI.STAGES.map((s) => {
      const done = s.id < state.stage;
      const current = s.id === state.stage;
      const cls = done ? 'done' : current ? 'current' : 'locked';
      const inner = done ? icon('check') : String(s.id);
      return `<div class="stage-node ${cls}" title="第 ${s.id} 关 · ${esc(s.name)} · ${s.size} 路">${inner}</div>`;
    }).join('');
    requestAnimationFrame(() => {
      const cur = path.querySelector('.stage-node.current');
      if (!cur) return;
      path.scrollLeft = cur.offsetLeft - path.clientWidth / 2 + cur.offsetWidth / 2;
    });
  }

  // ---------- 棋盘渲染 ----------
  function starPoints(size) {
    if (size === 5) return [[2, 2]];
    if (size === 7) return [[2, 2], [4, 2], [2, 4], [4, 4]];
    if (size === 15) return [[3, 3], [11, 3], [3, 11], [11, 11], [7, 7]];
    return [[2, 2], [6, 2], [4, 4], [2, 6], [6, 6]];
  }

  function boardMarkup(game, opts) {
    opts = opts || {};
    const size = game.size;
    const cell = 100 / size;
    const pad = cell / 2;
    const end = 100 - pad;
    let svg = `<svg class="grid" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">`;
    for (let i = 0; i < size; i++) {
      const p = pad + i * cell;
      svg += `<line x1="${pad}" y1="${p}" x2="${end}" y2="${p}" stroke="var(--board-line)" stroke-width="0.55"/>`;
      svg += `<line x1="${p}" y1="${pad}" x2="${p}" y2="${end}" stroke="var(--board-line)" stroke-width="0.55"/>`;
    }
    for (const [sx, sy] of starPoints(size)) {
      const cx = (sx + 0.5) * cell;
      const cy = (sy + 0.5) * cell;
      svg += `<circle cx="${cx}" cy="${cy}" r="${size >= 9 ? 1.1 : 1.3}" fill="var(--board-line)"/>`;
    }
    svg += '</svg>';

    const atari = opts.atari || new Set();
    const territory = opts.territory || null;
    let points = '';
    for (let i = 0; i < game.board.length; i++) {
      const x = i % size;
      const y = (i / size) | 0;
      const v = game.board[i];
      const isAtari = atari.has(i);
      const cls = ['point'];
      if (isAtari) cls.push('atari');
      let inner = '';
      if (v) {
        const last = game.lastMove === i;
        inner += `<span class="stone ${v === BLACK ? 'black' : 'white'}">${last ? '<i class="last-dot"></i>' : ''}</span>`;
      } else if (territory && territory[i]) {
        inner += `<span class="territory-mark ${territory[i] === BLACK ? 'black' : 'white'}"></span>`;
      }
      if (opts.hint === i) inner += '<span class="hint-mark"></span>';
      const label = `${String.fromCharCode(65 + x)}${size - y}${v === BLACK ? ' 黑棋' : v === WHITE ? ' 白棋' : ' 空点'}`;
      points += `<button class="${cls.join(' ')}" style="left:${(x + 0.5) * cell}%;top:${(y + 0.5) * cell}%;width:${cell}%;height:${cell}%" data-index="${i}" aria-label="${label}">${inner}</button>`;
    }
    return svg + points;
  }

  function renderBoard(container, game, opts) {
    if (!container) return;
    opts = opts || {};
    container.innerHTML = boardMarkup(game, opts);
    container.classList.toggle('disabled', !!opts.disabled);
    container.classList.toggle('interactive', !opts.disabled);
  }

  function makeMini(container, stones, marks, caption, size, markMode) {
    if (!container) return;
    size = size || 5;
    const g = Game.fromSetup(size, stones, BLACK);
    const opts = { disabled: true };
    const cell = 100 / size;
    const cls = `mini-board${size === 15 ? ' mini-15' : ''}`;
    if (marks && marks.length) {
      // 只画标记，不画落子提示
      const atari = new Set();
      container.innerHTML = `<div class="${cls}">${boardMarkup(g, { disabled: true, atari })}${marks.map((i) => {
        const x = i % size;
        const y = (i / size) | 0;
        return `<span class="mini-mark${markMode === 'dot' ? ' mini-dot' : ''}" style="left:${(x + 0.5) * cell}%;top:${(y + 0.5) * cell}%"></span>`;
      }).join('')}</div><div class="mini-caption">${esc(caption || '')}</div>`;
      return;
    }
    container.innerHTML = `<div class="${cls}">${boardMarkup(g, opts)}</div><div class="mini-caption">${esc(caption || '')}</div>`;
  }

  // ---------- 对局 ----------
  let G = null;

  function newMetrics() {
    return {
      kidCaptures: 0,
      aiCaptures: 0,
      maxCapture: 0,
      atariEvents: 0,
      atariEscapes: 0,
      hints: 0,
      undos: 0,
      kidScore: 0,
      aiScore: 0,
    };
  }

  function startGame() {
    const stage = AI.stageById(state.stage);
    if (stage.size >= 13 && !state.bigTutorialSeen && PARAMS.get('tutorial') !== '0') {
      openTutorial(0, true, 'big');
      return;
    }
    closeOverlays();
    G = {
      game: new Game(stage.size),
      stageId: state.stage,
      stage,
      moves: [],
      metrics: newMetrics(),
      snapshots: [],
      activeSnapshot: -1,
      thinking: false,
      finished: false,
      startedAt: Date.now(),
      hintIndex: -1,
      coachText: '',
      coachTone: 'info',
      token: 0,
    };
    pushSnapshot();
    showScreen('game');
    setCoach(stage.size >= 13 ? '你执黑棋，先下。15 路棋盘大，先占一个角上的星位。' : '你执黑棋，先下。点一个空点试试。', 'info', true);
    renderGame();
  }

  function snapshot() {
    return {
      game: G.game.serialize(),
      movesLen: G.moves.length,
      metrics: Object.assign({}, G.metrics),
      coachText: G.coachText,
      coachTone: G.coachTone,
    };
  }

  function pushSnapshot() {
    if (!G) return;
    G.snapshots.push(snapshot());
    if (G.snapshots.length > 60) G.snapshots.shift();
  }

  function restoreSnapshot(s) {
    G.game = Game.deserialize(s.game);
    G.moves.length = s.movesLen;
    G.metrics = Object.assign(newMetrics(), s.metrics);
    G.coachText = s.coachText;
    G.coachTone = s.coachTone;
    G.hintIndex = -1;
    G.thinking = false;
    G.finished = false;
  }

  function setCoach(text, tone, speak) {
    if (!G) return;
    G.coachText = text;
    G.coachTone = tone || 'info';
    const p = $('#coach-text');
    if (p) p.textContent = text;
    const bubble = $('.coach-bubble');
    if (bubble) bubble.className = `coach-bubble${G.coachTone !== 'info' ? ` ${G.coachTone}` : ''}`;
    if (speak) Voice.say(text);
  }

  function atariSet(game) {
    const set = new Set();
    for (const color of [BLACK, WHITE]) {
      for (const g of game.groups(color)) {
        if (g.liberties.length === 1) for (const s of g.stones) set.add(s);
      }
    }
    return set;
  }

  function renderGame() {
    if (!G) return;
    const frame = $('#game-board') && $('#game-board').closest('.board-frame');
    if (frame) frame.classList.toggle('big-board', G.game.size >= 13);
    const turnChip = $('#turn-chip');
    const disabled = G.thinking || G.finished || G.game.turn !== BLACK;
    if (turnChip) {
      turnChip.classList.toggle('thinking', G.thinking);
      turnChip.textContent = G.finished ? '数子啦' : G.thinking ? '小狐狸在想…' : '轮到你';
    }
    $('#you-caps').textContent = String(G.game.captures[BLACK] || 0);
    $('#ai-caps').textContent = String(G.game.captures[WHITE] || 0);
    $('#ai-name').textContent = G.stage.name;
    renderBoard($('#game-board'), G.game, {
      lastMove: G.game.lastMove,
      atari: atariSet(G.game),
      hint: G.hintIndex,
      disabled,
    });
    setCoach(G.coachText || '轮到你了。', G.coachTone, false);
    const canUndo = !G.finished && (G.activeSnapshot >= 0 || G.snapshots.length >= 2);
    $('#btn-undo').disabled = !canUndo;
    $('#btn-hint').disabled = disabled;
    $('#btn-pass').disabled = disabled;
    $('#btn-hint').classList.toggle('highlight', G.hintIndex >= 0);
  }

  function makeKidNote(a, index, game) {
    const g = game || (G && G.game);
    if (a.captured > 0) return `你吃掉 ${a.captured} 颗白棋`;
    if (a.selfAtari) return '这块棋只剩 1 口气';
    if (a.saved) return `救回 ${a.savedStones} 颗棋`;
    if (a.atari) return '叫吃白棋';
    if (a.connected) return '两块棋连起来了';
    return g ? `下在 ${g.label(index)}` : '落子'; // demo 生成时显式传入 game
  }

  function makeAiNote(a, index, game) {
    const g = game || (G && G.game);
    if (a.captured > 0) return `小狐狸吃掉你 ${a.captured} 颗棋`;
    if (a.selfAtari) return '小狐狸这手只剩 1 口气';
    if (a.atari) return '小狐狸叫吃';
    if (a.saved) return '小狐狸救回自己的棋';
    return g ? `小狐狸下在 ${g.label(index)}` : '小狐狸落子';
  }

  function playerMove(index) {
    if (!G || G.finished) return;
    if (G.thinking) { toast('等小狐狸下完这一手～'); return; }
    if (G.game.turn !== BLACK) return;
    const before = G.game.clone();
    const res = G.game.play(index, BLACK);
    if (!res.ok) {
      Sound.wrong();
      toast(res.reason === 'ko' ? '这里刚被提过，换个地方吧' : res.reason === 'suicide' ? '这里放下去没有气，不能下' : '这里已经有棋啦', true);
      const b = $('#game-board');
      b.classList.remove('shake');
      void b.offsetWidth;
      b.classList.add('shake');
      return;
    }
    if (G.activeSnapshot < 0) G.activeSnapshot = G.snapshots.length - 1;

    const a = Coach.analyze(before, G.game, index, BLACK);
    const tag = Coach.tagFor(a);
    G.moves.push({
      index,
      color: BLACK,
      captured: a.captured,
      tag,
      note: makeKidNote(a, index),
      missedCapture: a.missedCapture,
      atari: a.atari,
      selfAtari: a.selfAtari,
    });
    G.metrics.kidCaptures += a.captured;
    G.metrics.maxCapture = Math.max(G.metrics.maxCapture, a.captured);
    if (before.groups(BLACK).some((g) => g.liberties.length === 1)) G.metrics.atariEvents += 1;
    if (a.saved) G.metrics.atariEscapes += 1;
    G.hintIndex = -1;

    Sound.stone();
    if (a.captured) setTimeout(() => Sound.capture(), 70);
    const fb = Coach.kidFeedback(a, G.game.moveNumber);
    setCoach(fb.text, fb.tone, fb.tone === 'happy' || fb.tone === 'warn');
    renderGame();
    if (G.game.ended) { finishGame('pass'); return; }
    aiTurn();
  }

  function aiTurn() {
    if (!G || G.finished) return;
    const token = ++G.token;
    G.thinking = true;
    renderGame();
    const wait = 480 + Math.random() * 520;
    setTimeout(() => {
      if (!G || G.token !== token || G.finished) return;
      G.thinking = false;
      const before = G.game.clone();
      const move = AI.choose(G.game, G.stageId, state.mercyOffset);
      let analysis = null;
      let note = '';
      if (move.pass || move.index < 0 || !G.game.isLegal(move.index, WHITE)) {
        G.game.pass(WHITE);
        note = '小狐狸停一手';
        G.moves.push({ index: -1, color: WHITE, pass: true, tag: 'pass', note, captured: 0 });
      } else {
        const res = G.game.play(move.index, WHITE);
        if (!res.ok) {
          G.game.pass(WHITE);
          note = '小狐狸停一手';
          G.moves.push({ index: -1, color: WHITE, pass: true, tag: 'pass', note, captured: 0 });
        } else {
          analysis = Coach.analyze(before, G.game, move.index, WHITE);
          note = makeAiNote(analysis, move.index);
          G.moves.push({
            index: move.index,
            color: WHITE,
            captured: analysis.captured,
            tag: Coach.tagFor(analysis),
            note,
            atari: analysis.atari,
            selfAtari: analysis.selfAtari,
          });
          G.metrics.aiCaptures += analysis.captured;
        }
      }

      Sound.stone();
      if (analysis && analysis.captured) setTimeout(() => Sound.capture(), 70);
      const fb = analysis
        ? Coach.aiFeedback(analysis, G.game.moveNumber)
        : { tone: 'info', text: '小狐狸停了一手，轮到你啦。', speak: '' };
      setCoach(fb.text || '轮到你了，先找找有没有可以吃掉的棋。', fb.tone, false);
      renderGame();
      if (G.game.ended) {
        setTimeout(() => { if (G && !G.finished) finishGame('pass'); }, 380);
        return;
      }
      pushSnapshot();
      G.activeSnapshot = -1;
      renderGame();
    }, wait);
  }

  function undoMove() {
    if (!G || G.finished) return;
    G.token += 1;
    G.thinking = false;
    if (G.activeSnapshot >= 0) {
      const s = G.snapshots[G.activeSnapshot];
      restoreSnapshot(s);
      G.snapshots.length = G.activeSnapshot + 1;
      G.activeSnapshot = -1;
    } else if (G.snapshots.length >= 2) {
      G.snapshots.pop();
      restoreSnapshot(G.snapshots[G.snapshots.length - 1]);
    } else {
      toast('还没有可以悔的棋');
      renderGame();
      return;
    }
    G.metrics.undos += 1;
    const top = G.snapshots[G.snapshots.length - 1];
    if (top) top.metrics = Object.assign({}, G.metrics);
    G.hintIndex = -1;
    Sound.tap();
    setCoach('悔一步，重新想想。先数数气，再落子。', 'info', false);
    renderGame();
  }

  function passMove() {
    if (!G || G.finished) return;
    if (G.thinking) { toast('等小狐狸下完这一手～'); return; }
    if (G.game.turn !== BLACK) return;
    if (G.activeSnapshot < 0) G.activeSnapshot = G.snapshots.length - 1;
    G.game.pass(BLACK);
    G.moves.push({ index: -1, color: BLACK, pass: true, tag: 'pass', note: '你停了一手', captured: 0 });
    Sound.tap();
    setCoach('你停了一手。小狐狸还在下，看看它下哪里。', 'info', false);
    renderGame();
    if (G.game.ended) { finishGame('pass'); return; }
    aiTurn();
  }

  function calcStars(result, metrics) {
    if (!result.completed) return 0;
    let stars = 1;
    if (result.winner === 'kid') stars += 1;
    if ((metrics.kidCaptures || 0) >= 2 || (metrics.atariEscapes || 0) >= 1) stars += 1;
    return clamp(stars, 0, 3);
  }

  function buildRecord(result, stars) {
    return {
      id: `g${Date.now()}${Math.floor(Math.random() * 1000)}`,
      date: new Date().toISOString(),
      stage: G.stageId,
      size: G.game.size,
      aiName: G.stage.name,
      moves: G.moves.slice(),
      metrics: Object.assign({}, G.metrics),
      duration: Math.max(1, Math.round((Date.now() - G.startedAt) / 1000)),
      stars,
      result,
      abandoned: !result.completed,
    };
  }

  function finishGame(reason) {
    if (!G || G.finished) return;
    G.finished = true;
    G.thinking = false;
    G.token += 1;
    const sc = G.game.score();
    G.metrics.kidScore = sc.black;
    G.metrics.aiScore = sc.white;
    const diff = sc.black - sc.white;
    const winner = diff > 0 ? 'kid' : diff < 0 ? 'ai' : 'draw';
    const completed = reason !== 'leave';
    const result = { winner, black: sc.black, white: sc.white, diff, completed, reason };
    const stars = calcStars(result, G.metrics);
    const rec = buildRecord(result, stars);
    const lesson = Coach.buildLesson(rec);
    rec.lesson = {
      summary: lesson.summary,
      concept: lesson.concept,
      bestStep: lesson.best ? lesson.best.step : null,
      improveKind: lesson.improve ? lesson.improve.kind : null,
    };

    let stageUp = null;
    const beforeStage = state.stage;
    if (completed && winner === 'kid') {
      state.winStreak += 1;
      state.lossStreak = 0;
      state.stageWins += 1;
      if (state.stageWins >= needWins(state.stage) && state.stage < MAX_STAGE) {
        state.stage += 1;
        state.maxStage = Math.max(state.maxStage, state.stage);
        state.stageWins = 0;
        state.mercyOffset = 0;
        state.winStreak = 0;
        stageUp = { from: beforeStage, to: state.stage, stage: AI.stageById(state.stage) };
      } else if (state.winStreak >= 3 && state.mercyOffset > -1) {
        state.mercyOffset -= 1;
        state.winStreak = 0;
      }
    } else if (completed && winner === 'ai') {
      state.lossStreak += 1;
      state.winStreak = 0;
      if (state.lossStreak >= 2 && state.mercyOffset < 2) {
        state.mercyOffset += 1;
        state.lossStreak = 0;
        toast('小狐狸放慢一点，下一盘轻松些～');
      }
    }

    state.games.push(rec);
    if (state.games.length > 150) state.games.splice(0, state.games.length - 150);
    const newBadges = Coach.evaluateBadges(state);
    saveState();
    renderHome();
    showResult(rec, newBadges, stageUp);
  }

  function showResult(rec, newBadges, stageUp) {
    const root = $('#result-root');
    const r = rec.result;
    const title = r.winner === 'kid' ? '你赢啦！' : r.winner === 'ai' ? '这盘小狐狸赢了' : '平局！';
    const sub = r.winner === 'kid'
      ? '小狐狸说：这盘下得真棒'
      : r.winner === 'ai'
        ? '没关系，看看复盘，下次就能赢回来'
        : '你们一样厉害';
    const stars = [0, 1, 2].map((i) => `<svg class="${i < rec.stars ? 'on' : ''}" aria-hidden="true"><use href="#i-star"></use></svg>`).join('');
    const badgeLine = newBadges.length
      ? `<div class="stageup">新徽章 · ${newBadges.map((b) => esc(b.name)).join('、')}</div>`
      : '';
    const upLine = stageUp
      ? `<div class="stageup">升到第 ${stageUp.to} 关：${esc(stageUp.stage.name)} · ${stageUp.stage.size} 路</div>`
      : '';
    root.innerHTML = `
      <div class="result-card" role="document">
        <div class="result-fox">${icon('fox')}</div>
        <div class="result-stars">${stars}</div>
        <h2>${title}</h2>
        <p class="result-sub">${sub}</p>
        ${upLine}${badgeLine}
        <div class="result-score">
          <span class="score-black">你 ${r.black}</span>
          <span class="score-vs">:</span>
          <span class="score-white">小狐狸 ${r.white}</span>
        </div>
        <div class="result-stats">
          <div class="result-stat"><b>${rec.metrics.kidCaptures}</b><span>吃掉白棋</span></div>
          <div class="result-stat"><b>${rec.metrics.atariEscapes}</b><span>救回自己</span></div>
          <div class="result-stat"><b>${Math.max(1, Math.round(rec.duration / 60))}</b><span>分钟</span></div>
        </div>
        <div class="result-lesson"><b>今天学到</b><p>${esc(rec.lesson.concept)}</p></div>
        <div class="result-actions">
          <button class="btn btn-primary" data-action="review">看复盘</button>
          <button class="btn btn-ghost" data-action="again">再来一盘</button>
          <button class="text-btn" data-action="home">先回首页</button>
        </div>
      </div>`;
    root.classList.remove('hidden');
    if (r.winner === 'kid') Sound.win();
    else if (r.winner === 'ai') Sound.lose();
    Voice.say(`${title}。${rec.lesson.summary}`);
    setTimeout(() => {
      const first = root.querySelector('button');
      if (first && root.offsetParent !== null) first.focus({ preventScroll: true });
    }, 120);
  }

  function leaveGame() {
    if (!G) { goHome(true); return; }
    if (G.moves.length) {
      G.finished = true;
      G.thinking = false;
      G.token += 1;
      const result = {
        winner: null,
        black: 0,
        white: 0,
        diff: 0,
        completed: false,
        reason: 'leave',
      };
      const rec = buildRecord(result, 0);
      rec.abandoned = true;
      state.games.push(rec);
      saveState();
      toast('这盘记成练习啦，不算输');
    }
    G = null;
    closeOverlays();
    showScreen('home');
    renderHome();
  }

  function refreshAll() {
    renderHome();
    if (screen === 'game' && G) renderGame();
    if (screen === 'progress') renderProgress();
    if (screen === 'report') renderReport();
    if (screen === 'drill' && D) renderDrill();
  }

  // ---------- 复盘 ----------
  let R = null;
  const TAG_LABEL = {
    capture: '吃掉啦',
    escape: '逃出来',
    atari: '叫吃',
    connect: '连接',
    'self-atari': '只剩一口气',
    pass: '停一手',
    normal: '落子',
  };

  function replayRecord(record, step) {
    const g = new Game(record.size);
    const moves = record.moves || [];
    const max = Math.min(step, moves.length);
    for (let i = 0; i < max; i++) {
      const m = moves[i];
      if (m.index < 0) g.pass(m.color);
      else g.play(m.index, m.color);
    }
    return g;
  }

  function openReview(record) {
    if (!record) return;
    R = { record, step: 0 };
    state.reviewed = (state.reviewed || 0) + 1;
    const newBadges = Coach.evaluateBadges(state);
    saveState();
    showScreen('review');
    renderReview();
    if (newBadges.length) setTimeout(() => toast(`新徽章：${newBadges.map((b) => b.name).join('、')}`), 220);
  }

  function reviewGo(step) {
    if (!R) return;
    R.step = clamp(step, 0, (R.record.moves || []).length);
    renderReview();
  }

  function renderReview() {
    if (!R) return;
    const rec = R.record;
    const moves = rec.moves || [];
    const total = moves.length;
    R.step = clamp(R.step, 0, total);
    const g = replayRecord(rec, R.step);
    const last = R.step > 0 ? moves[R.step - 1] : null;
    const completed = R.step === total && rec.result && rec.result.completed;
    const territory = completed ? g.score().map : null;

    $('#review-sub').textContent = `${rec.size} 路 · ${rec.aiName || '小狐狸'} · 共 ${total} 手 · ${dateLabel(rec.date)}`;
    renderBoard($('#review-board'), g, {
      disabled: true,
      lastMove: g.lastMove,
      atari: atariSet(g),
      territory,
    });
    $('#rev-step').textContent = `第 ${R.step} 手`;

    let tag = '开局';
    let text = '点「下一手」，一手一手看。';
    if (last) {
      const who = last.color === BLACK ? '你' : '小狐狸';
      tag = `${who} · ${TAG_LABEL[last.tag] || '落子'}`;
      text = last.note || `${who}下了一手。`;
      if (completed && R.step === total) text += ' 这盘下完啦，带点的地方是地盘。';
    }
    const tagEl = $('#review-tag');
    tagEl.textContent = tag;
    tagEl.className = `note-tag${last && last.color === BLACK && (last.tag === 'self-atari') ? ' warn' : last && (last.tag === 'capture' || last.tag === 'escape' || last.tag === 'atari') ? ' happy' : ''}`;
    $('#review-text').textContent = text;

    const moments = [];
    moves.forEach((m, i) => {
      if (m.color !== BLACK) return;
      if (['capture', 'escape', 'atari', 'self-atari'].includes(m.tag) || m.missedCapture != null) {
        moments.push({ i, m });
      }
    });
    $('#key-moments').innerHTML = moments.slice(0, 8).map(({ i, m }) => {
      let label = '落子';
      if (m.tag === 'capture') label = `吃 ${m.captured} 颗`;
      else if (m.tag === 'escape') label = '逃跑';
      else if (m.tag === 'atari') label = '叫吃';
      else if (m.tag === 'self-atari') label = '危险';
      else if (m.missedCapture != null) label = '错过机会';
      return `<button class="moment-chip${R.step === i + 1 ? ' active' : ''}" data-step="${i + 1}"><b>第${i + 1}手</b> ${label}</button>`;
    }).join('');

    const lesson = Coach.buildLesson(rec);
    const rows = [];
    if (lesson.best && lesson.best.move) {
      rows.push({
        ico: 'spark',
        tone: 'tone-green',
        title: '最好的一手',
        text: `第 ${lesson.best.step + 1} 手：${lesson.best.move.note || '下得很稳'}`,
      });
    }
    if (lesson.improve) {
      let t = '再看一看这一手。';
      if (lesson.improve.kind === 'self-atari') t = `第 ${lesson.improve.step + 1} 手让这块棋只剩 1 口气，下次先数气。`;
      else if (lesson.improve.kind === 'missed-capture') t = `第 ${lesson.improve.step + 1} 手错过了吃掉白棋的机会。`;
      else if (lesson.improve.kind === 'got-captured') t = `第 ${lesson.improve.step + 1} 手之后，白棋吃掉了你的棋，落子前先看看周围。`;
      rows.push({ ico: 'target', tone: 'tone-orange', title: '可以更好', text: t });
    }
    rows.push({ ico: 'bulb', tone: 'tone-blue', title: '今天学的', text: lesson.concept });
    $('#lesson-card').innerHTML = rows.map((r) => `
      <div class="lesson-row">
        <div class="lesson-ico ${r.tone}">${icon(r.ico)}</div>
        <div><b>${esc(r.title)}</b><p>${esc(r.text)}</p></div>
      </div>`).join('');

    $('#rev-first').disabled = R.step === 0;
    $('#rev-prev').disabled = R.step === 0;
    $('#rev-next').disabled = R.step >= total;
    $('#rev-last').disabled = R.step >= total;
  }

  // ---------- 成长 ----------
  function renderProgress() {
    const stage = AI.stageById(state.stage);
    const need = needWins(state.stage);
    const pct = state.stage >= MAX_STAGE ? 100 : clamp((state.stageWins / need) * 100, 0, 100);
    const stars = totalStars();
    $('#level-card').innerHTML = `
      <div class="level-top">
        <div>
          <div class="level-big">${state.stage}<small>关</small></div>
          <div class="level-name">${esc(stage.name)} · ${stage.size} 路</div>
        </div>
        <div class="level-stars">${icon('star')} ${stars}</div>
      </div>
      <div class="level-progress"><i style="width:${pct}%"></i></div>
      <div class="level-note">${state.stage >= MAX_STAGE ? '已经在最后一关啦，试着下完整盘棋。' : `再赢 ${Math.max(0, need - state.stageWins)} 盘，就能去见新的小动物。`}</div>`;

    const skills = Coach.computeSkills(state.games);
    $('#skills-note').textContent = state.games.length ? '最近 12 盘' : '先下几盘，就有数据啦';
    $('#skills-list').innerHTML = Coach.SKILLS.map((s) => {
      const v = Math.round(skills[s.key].value || 0);
      return `<div class="skill-row">
        <div class="skill-dot" style="background:${s.color}22;color:${s.color}">${icon('spark')}</div>
        <div class="skill-name">${esc(s.short)}</div>
        <div class="skill-bar"><i style="width:${v}%;background:${s.color}"></i></div>
        <div class="skill-val">${v}</div>
      </div>`;
    }).join('');

    const unlocked = unlockedBadgeCount();
    $('#badge-count').textContent = `${unlocked} / ${Coach.BADGES.length}`;
    $('#badge-grid').innerHTML = Coach.BADGES.map((b) => `
      <div class="badge ${state.badges[b.id] ? 'unlocked' : 'locked'}" title="${esc(b.desc)}">
        <div class="badge-ico">${icon(b.icon)}</div>
        <div class="badge-name">${esc(b.name)}</div>
      </div>`).join('');

    const recent = state.games.slice(-6).reverse();
    $('#recent-games').innerHTML = recent.length
      ? recent.map((rec) => {
        const r = rec.result;
        const cls = !r ? 'practice' : r.winner === 'kid' ? 'win' : r.winner === 'ai' ? 'lose' : 'draw';
        const txt = !r ? '练' : r.winner === 'kid' ? '胜' : r.winner === 'ai' ? '负' : '和';
        const starText = rec.stars ? '★'.repeat(rec.stars) : '';
        return `<button class="recent-row" data-id="${esc(rec.id)}">
          <span class="recent-res ${cls}">${txt}</span>
          <span class="recent-main"><b>第 ${rec.stage} 关 · ${esc(rec.aiName || '小狐狸')}</b><small>${dateLabel(rec.date)} · ${fmtDuration(rec.duration)}</small></span>
          <span class="recent-stars">${starText}</span>
        </button>`;
      }).join('')
      : '<p class="empty-note">还没有下过棋。点首页的「开始下棋」，小狐狸在等你。</p>';
  }

  // ---------- 家长周报 ----------
  let weekOffset = 0;
  let lastReport = null;

  function openReport(offset) {
    weekOffset = clamp(offset || 0, -12, 0);
    showScreen('report');
    renderReport();
  }

  function renderReport() {
    const r = Coach.weeklyReport(state, weekOffset);
    lastReport = r;
    const label = weekOffset === 0 ? '本周' : weekOffset === -1 ? '上周' : `${-weekOffset} 周前`;
    $('#report-title').textContent = weekOffset === 0 ? '本周小报告' : `${label}的小报告`;
    $('#report-range').textContent = `${r.range} · ${r.childName}`;
    $('#week-label').textContent = label;
    $('#week-next').disabled = weekOffset >= 0;
    $('#week-prev').disabled = weekOffset <= -12;

    const stats = r.stats;
    const heroTitle = r.hasData
      ? `${esc(r.childName)}这周下了 ${stats.games} 盘棋`
      : `${esc(r.childName)}这周还没有下棋`;
    const heroText = r.hasData
      ? `完成 ${stats.completed} 盘，共 ${stats.minutes} 分钟；赢 ${stats.wins} 盘${stats.losses ? `，输 ${stats.losses} 盘` : ''}${stats.draws ? `，平 ${stats.draws} 盘` : ''}${stats.practice ? `；另有 ${stats.practice} 盘练习` : ''}。吃掉 ${stats.captures} 颗白棋，完成 ${r.drills} 道小挑战。`
      : '先从每天 10 分钟开始吧。下完一盘，记得点「看复盘」，再让小朋友自己说说最喜欢哪一手。';

    const maxGames = Math.max(1, ...r.daily.map((d) => d.games));
    const chart = r.daily.map((d) => {
      const h = d.games ? 10 + Math.round((d.games / maxGames) * 56) : 4;
      return `<div class="chart-day" title="${d.date} · ${d.games} 盘 · ${d.minutes} 分钟">
        <div class="chart-bar ${d.games ? 'has' : ''}" style="height:${h}px">${d.games ? `<span>${d.games}</span>` : ''}</div>
        <small>${d.label}</small>
      </div>`;
    }).join('');

    const skillLines = Coach.SKILLS.map((s) => {
      const v = Math.round(r.skills[s.key].value || 0);
      const d = r.delta[s.key] || 0;
      const dTxt = d > 0 ? `+${d}` : d < 0 ? `${d}` : '持平';
      const dCls = d > 0 ? 'up' : d < 0 ? 'down' : '';
      return `<div class="skill-line">
        <span>${esc(s.short)}</span>
        <div class="bar"><i style="width:${v}%;background:${s.color}"></i></div>
        <b class="${dCls}">${v} · ${dTxt}</b>
      </div>`;
    }).join('');

    const highlight = r.highlight
      ? `<div class="report-section"><h3>${icon('spark')}本周高光</h3><p style="font-size:12px;line-height:1.65">${esc(r.highlight.text)}${r.highlightGame ? `（${dateLabel(r.highlightGame.date)}）` : ''}</p></div>`
      : '';

    $('#report-body').innerHTML = `
      <div class="report-hero">
        <h3>${heroTitle}</h3>
        <p>${heroText}</p>
      </div>
      <div class="stat-grid">
        <div class="stat-tile"><b>${stats.games}<small>盘</small></b><span>这周下棋</span></div>
        <div class="stat-tile"><b>${stats.wins}<small>盘</small></b><span>赢棋</span></div>
        <div class="stat-tile"><b>${stats.captures}<small>颗</small></b><span>吃掉白棋</span></div>
        <div class="stat-tile"><b>${r.drills}<small>道</small></b><span>小挑战</span></div>
      </div>
      <div class="report-section">
        <h3>${icon('calendar')}每天下棋</h3>
        <div class="chart">${chart}</div>
      </div>
      <div class="report-section">
        <h3>${icon('chart')}四项本领</h3>
        ${skillLines}
        <p class="panel-note" style="margin-top:6px">越靠右越熟练；右边的小数字是这周的变化。</p>
      </div>
      ${highlight}
      <div class="report-section">
        <h3>${icon('map')}下周这样练</h3>
        <ol class="plan-list">${r.plan.map((p, i) => `<li><i>${i + 1}</i><span>${esc(p)}</span></li>`).join('')}</ol>
      </div>
      <div class="report-section">
        <h3>${icon('bulb')}给家长的话</h3>
        <div class="tip-box">${r.tips.map((p) => `<p>${esc(p)}</p>`).join('')}</div>
      </div>`;
  }

  async function copyReport() {
    const text = lastReport ? lastReport.text : '';
    if (!text) return;
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch (e) { ok = false; }
    if (!ok) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
    }
    toast(ok ? '周报已复制，可以发给爸爸妈妈啦' : '复制没成功，试试点「打印 / 存 PDF」');
  }

  // ---------- 每日小挑战 ----------
  let D = null;

  function openDrills() {
    const key = todayKey();
    const puzzles = Drills.todayPuzzles(key);
    const saved = state.drillDays[key];
    const results = saved && Array.isArray(saved.results) ? saved.results.slice(0, 3) : [null, null, null];
    while (results.length < 3) results.push(null);
    const awarded = new Set();
    results.forEach((r, i) => { if (r === true) awarded.add(i); });
    const firstOpen = results.findIndex((r) => r !== true);
    D = {
      key,
      puzzles,
      results,
      awarded,
      i: firstOpen >= 0 ? firstOpen : 0,
      answered: results[firstOpen >= 0 ? firstOpen : 0] === true,
      wrong: false,
    };
    showScreen('drill');
    renderDrill();
  }

  function saveDrillDay() {
    if (!D) return;
    state.drillDays[D.key] = {
      results: D.results.slice(),
      updatedAt: new Date().toISOString(),
    };
    saveState();
  }

  function renderDrill() {
    if (!D) return;
    const p = D.puzzles[D.i];
    const solved = D.results.filter((r) => r === true).length;
    $('#drill-sub').textContent = `3 道题，练一练吃子、逃跑和连接 · 已完成 ${solved} 道`;
    $('#drill-progress').innerHTML = D.results.map((r, i) => {
      const cls = r === true ? 'done' : i === D.i ? 'current' : '';
      return `<div class="drill-seg ${cls}"><i></i></div>`;
    }).join('');
    $('#drill-label').textContent = `第 ${D.i + 1} 题`;
    $('#drill-star').textContent = '★'.repeat(solved) + '☆'.repeat(3 - solved);
    $('#drill-instruction').textContent = p.instruction;
    $('#drill-hint').textContent = D.wrong ? `小提示：${p.hint}` : '想一想，再点。';
    const game = Game.fromSetup(p.size, p.stones, BLACK);
    renderBoard($('#drill-board'), game, { disabled: D.answered, lastMove: -1 });
    const fb = $('#drill-feedback');
    if (D.answered) {
      fb.className = 'drill-feedback ok';
      fb.textContent = `答对啦！${p.answerText}。`;
    } else if (D.wrong) {
      fb.className = 'drill-feedback bad';
      fb.textContent = '再试一次：找一找，哪一块棋只剩最后一口气？';
    } else {
      fb.className = 'drill-feedback neutral';
      fb.textContent = '点棋盘上的一个空点。';
    }
    const next = $('#btn-drill-next');
    next.hidden = !D.answered;
    next.textContent = D.i >= 2 ? '完成啦' : '下一题';
    if (D.answered) {
      requestAnimationFrame(() => next.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    }
  }

  function answerDrill(index) {
    if (!D) return;
    if (D.answered) return;
    const p = D.puzzles[D.i];
    if (Drills.check(p, index)) {
      D.results[D.i] = true;
      if (!D.awarded.has(D.i)) {
        D.awarded.add(D.i);
        state.drillCorrect += 1;
      }
      D.answered = true;
      D.wrong = false;
      saveDrillDay();
      Sound.capture();
      const newBadges = Coach.evaluateBadges(state);
      saveState();
      renderDrill();
      if (newBadges.length) toast(`新徽章：${newBadges.map((b) => b.name).join('、')}`);
    } else {
      D.wrong = true;
      D.results[D.i] = false;
      saveDrillDay();
      Sound.wrong();
      const b = $('#drill-board');
      b.classList.remove('shake');
      void b.offsetWidth;
      b.classList.add('shake');
      renderDrill();
    }
  }

  function nextDrill() {
    if (!D) return;
    if (D.i < 2) {
      D.i += 1;
      D.answered = D.results[D.i] === true;
      D.wrong = false;
      renderDrill();
      return;
    }
    const solved = D.results.filter((r) => r === true).length;
    D = null;
    showScreen('home');
    renderHome();
    toast(solved >= 3 ? '今天的 3 道题全对，太棒啦！' : `今天完成了 ${solved} / 3 道题，明天再来～`);
  }

  // ---------- 新手教程 ----------
  const TUTORIAL = [
    {
      title: '气，就是棋子的呼吸',
      text: '棋子旁边连着的空点，就叫「气」。气被堵住，棋子就危险了。',
      stones: [{ index: 12, color: BLACK }],
      marks: [7, 11, 13, 17],
      caption: '这块棋有 4 口气',
    },
    {
      title: '没气啦，就要被吃掉',
      text: '把对方棋子的气全堵住，就能把它拿走。看，白棋只剩最后一口气。',
      stones: [
        { index: 12, color: WHITE },
        { index: 7, color: BLACK },
        { index: 11, color: BLACK },
        { index: 13, color: BLACK },
      ],
      marks: [17],
      caption: '点最后一个空点，就能吃掉白棋',
    },
    {
      title: '围起来，就是你的小房子',
      text: '把空地围在自己的棋中间，终局时这些空点都算你的。',
      stones: [6, 7, 8, 11, 13, 16, 18, 22, 23].map((index) => ({ index, color: BLACK })),
      marks: [12, 17],
      caption: '这 2 个空点，是黑棋的地',
    },
  ];

  const BIG_TUTORIAL = [
    {
      title: '大棋盘，先占角',
      text: '15 路棋盘很大。先占四个角的星位，角上最容易围出地，这叫「金角」。',
      stones: [
        { index: 48, color: BLACK }, { index: 56, color: BLACK },
        { index: 168, color: BLACK }, { index: 176, color: BLACK },
        { index: 112, color: WHITE },
      ],
      marks: [48, 56, 168, 176, 112],
      caption: '四个角 + 天元，都是星位',
      size: 15,
    },
    {
      title: '占住角，再守一手',
      text: '占到角以后，在角旁边再下一手，把角守住。不要急着跑到棋盘中间。',
      stones: [
        { index: 168, color: BLACK }, { index: 170, color: BLACK },
        { index: 56, color: WHITE },
      ],
      marks: [168, 170],
      caption: '黑棋先占 D4，再在 F4 守角',
      size: 15,
    },
    {
      title: '两块棋，手拉手',
      text: '自己的两块棋连起来，气更多，也不容易被吃。看到中间的空点了吗？',
      stones: [
        { index: 110, color: BLACK }, { index: 112, color: BLACK },
        { index: 96, color: WHITE }, { index: 126, color: WHITE },
      ],
      marks: [111],
      markMode: 'dot',
      caption: '点中间，把两块黑棋连起来',
      size: 15,
    },
  ];
  let tutStep = 0;
  let tutThenGame = false;
  let tutKind = 'basic';

  function tutorialList() {
    return tutKind === 'big' ? BIG_TUTORIAL : TUTORIAL;
  }

  function openTutorial(start, thenGame, kind) {
    tutKind = kind === 'big' ? 'big' : 'basic';
    const list = tutorialList();
    tutStep = clamp(start || 0, 0, list.length - 1);
    tutThenGame = !!thenGame;
    $('#tutorial').classList.remove('hidden');
    renderTutorial();
  }

  function renderTutorial() {
    const list = tutorialList();
    const t = list[tutStep];
    $('#tut-count').textContent = `${tutStep + 1} / ${list.length}`;
    $('#tut-title').textContent = t.title;
    $('#tut-text').textContent = t.text;
    $('#tut-demo').classList.toggle('tut-demo-big', tutKind === 'big');
    makeMini($('#tut-demo'), t.stones, t.marks, t.caption, t.size || 5, t.markMode);
    $('#tut-next').textContent = tutStep >= list.length - 1 ? (tutThenGame ? '开始下棋' : '知道啦') : '下一课';
  }

  function closeTutorial() {
    $('#tutorial').classList.add('hidden');
    if (tutKind === 'big') {
      state.bigTutorialSeen = true;
      state.tutorialSeen = true;
    } else {
      state.tutorialSeen = true;
    }
    saveState();
  }

  function tutorialNext() {
    const list = tutorialList();
    if (tutStep < list.length - 1) {
      tutStep += 1;
      renderTutorial();
      return;
    }
    const thenGame = tutThenGame;
    closeTutorial();
    if (thenGame) startGame();
    else { renderHome(); showScreen('home'); }
  }

  // ---------- 弹层与设置 ----------
  function openSheet(html) {
    const root = $('#sheet-root');
    root.innerHTML = `<div class="sheet-backdrop" data-action="close-sheet"></div>
      <div class="sheet" role="dialog" aria-modal="true" aria-label="设置">
        <div class="sheet-handle"></div>${html}
      </div>`;
    root.classList.remove('hidden');
  }

  function closeSheet() {
    const root = $('#sheet-root');
    root.classList.add('hidden');
    root.innerHTML = '';
  }

  function openLeaveSheet() {
    openSheet(`
      <h3>这盘还没下完</h3>
      <p>离开后，这盘会记成「练习」，不算输。下次再来找小狐狸下棋。</p>
      <div class="sheet-actions">
        <button class="btn btn-primary" data-action="close-sheet">继续下</button>
        <button class="btn btn-ghost" data-action="leave-confirm">离开</button>
      </div>`);
  }

  function openEndSheet() {
    if (!G || G.finished) return;
    openSheet(`
      <h3>现在数子吗？</h3>
      <p>棋盘上还有空点的话，数子会把围住的空地也算进去。小狐狸会和你一起数。</p>
      <div class="sheet-actions">
        <button class="btn btn-primary" data-action="close-sheet">再下几手</button>
        <button class="btn btn-ghost" data-action="end-confirm">数子结束</button>
      </div>`);
  }

  function syncText() {
    if (!SYNC_ENABLED) return '网页版：记录保存在这台设备';
    if (syncStatus === 'synced') return '已同步到家庭棋室';
    if (syncStatus === 'offline') return '服务器没连上，先存在本机';
    return '只保存在这台设备';
  }

  function exportState() {
    const payload = {
      app: '小狐狸围棋',
      version: 1,
      exportedAt: new Date().toISOString(),
      state,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `小狐狸围棋-记录-${Coach.dateKey(new Date())}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('已导出备份文件');
  }

  async function importStateFile(file) {
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const raw = data && data.state ? data.state : data;
      if (!raw || typeof raw !== 'object' || !Array.isArray(raw.games)) throw new Error('bad state');
      const next = normalizeState(raw);
      if (!confirm(`要导入这份记录吗？共 ${next.games.length} 盘棋，当前记录会被覆盖。`)) return;
      state = next;
      saveState();
      refreshAll();
      closeSheet();
      toast('记录已恢复');
    } catch (e) {
      toast('这个文件读不出来，请选导出的 JSON 备份');
    }
  }

  function openSettings() {
    const stage = AI.stageById(state.stage);
    openSheet(`
      <h3>家长设置</h3>
      <p>这里可以改名字、调难度，也可以清空记录。小朋友下棋时不用打开。</p>
      <label for="set-name">小朋友的名字</label>
      <input id="set-name" type="text" maxlength="12" value="${esc(state.childName)}" placeholder="小朋友" autocomplete="off">
      <div class="setting-row">
        <div><b>声音</b><small>落子声和鼓励音效</small></div>
        <button class="btn btn-ghost" data-action="toggle-sound">${state.sound ? '开着' : '关着'}</button>
      </div>
      <div class="setting-row">
        <div><b>语音讲解</b><small>小狐狸把点评念出来</small></div>
        <button class="btn btn-ghost" data-action="toggle-voice">${state.voice ? '开着' : '关着'}</button>
      </div>
      <div class="setting-row">
        <div><b>当前关卡</b><small>第 ${state.stage} 关 · ${esc(stage.name)} · ${stage.size} 路</small></div>
        <button class="btn btn-ghost" data-action="stage-picker">调整</button>
      </div>
      <div class="setting-row">
        <div><b>${SYNC_ENABLED ? '家庭棋室' : '记录保存'}</b><small>${esc(syncText())}</small></div>
        <span class="pill">${SYNC_ENABLED && syncStatus === 'synced' ? '已连接' : '本机'}</span>
      </div>
      <div class="setting-row">
        <div><b>备份记录</b><small>换 iPad 或清理浏览器前，先导出</small></div>
        <button class="btn btn-ghost" data-action="export-state">导出</button>
      </div>
      <div class="setting-row">
        <div><b>恢复记录</b><small>从备份文件把记录找回来</small></div>
        <label class="btn btn-ghost" for="import-file">选择文件</label>
        <input id="import-file" type="file" accept="application/json,.json" hidden>
      </div>
      <div class="setting-row">
        <div><b>清空记录</b><small>所有对局、徽章和练习</small></div>
        <button class="btn btn-ghost" data-action="reset-confirm">清空</button>
      </div>
      <div class="sheet-actions" style="margin-top:14px">
        <button class="btn btn-primary" data-action="close-sheet">好啦</button>
      </div>`);
  }

  function openStageSheet() {
    openSheet(`
      <h3>选择关卡</h3>
      <p>关卡越高，小狐狸越会吃子和围地。建议一次只调一关，让小朋友慢慢适应。</p>
      <div class="stage-options">
        ${AI.STAGES.map((s) => `<button class="stage-option${s.id === state.stage ? ' active' : ''}" data-action="set-stage" data-stage="${s.id}">
          <b>${s.id}</b><span>${esc(s.name)}</span><small>${s.size} 路</small>
        </button>`).join('')}
      </div>
      <div class="sheet-actions" style="margin-top:12px">
        <button class="btn btn-ghost" data-action="close-sheet">取消</button>
      </div>`);
  }

  function openResetSheet() {
    openSheet(`
      <h3>真的要清空吗？</h3>
      <p>所有对局、徽章、练习记录都会消失，不能撤销。小朋友的名字和声音设置会保留。</p>
      <div class="sheet-actions">
        <button class="btn btn-primary" data-action="close-sheet">先不清空</button>
        <button class="btn btn-ghost" data-action="do-reset" style="color:var(--danger);border-color:#e9a798">确认清空</button>
      </div>`);
  }

  function resetProgress() {
    const keepName = state.childName;
    const keepSound = state.sound;
    const keepVoice = state.voice;
    state = defaultState();
    state.childName = keepName;
    state.sound = keepSound;
    state.voice = keepVoice;
    state.tutorialSeen = true;
    state.bigTutorialSeen = false;
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* 忽略 */ }
    saveState();
    closeOverlays();
    showScreen('home');
    renderHome();
    toast('记录清空啦，可以重新开始');
  }

  function updateSoundIcon() {
    const use = $('#btn-sound use');
    if (use) use.setAttribute('href', state.sound ? '#i-sound' : '#i-mute');
    $('#btn-sound').setAttribute('aria-label', state.sound ? '关闭声音' : '打开声音');
  }

  // ---------- 事件绑定 ----------
  function bind() {
    $('#btn-back').addEventListener('click', () => {
      if (screen === 'game' && G && !G.finished) openLeaveSheet();
      else goHome(true);
    });
    $('#btn-sound').addEventListener('click', () => {
      state.sound = !state.sound;
      saveState();
      updateSoundIcon();
      if (state.sound) Sound.tap();
      toast(state.sound ? '声音打开啦' : '声音关掉啦');
    });
    $('#btn-play').addEventListener('click', () => { Sound.tap(); startGame(); });
    $('#btn-drills').addEventListener('click', openDrills);
    $('#btn-progress').addEventListener('click', () => { showScreen('progress'); renderProgress(); });
    $('#btn-report').addEventListener('click', () => openReport(0));
    $('#btn-howto').addEventListener('click', () => openTutorial(0, false));
    $('#btn-parent').addEventListener('click', openSettings);

    $('#game-board').addEventListener('click', (e) => {
      const pt = e.target.closest('.point');
      if (!pt || !G || G.thinking || G.finished) return;
      playerMove(parseInt(pt.dataset.index, 10));
    });
    $('#btn-hint').addEventListener('click', () => {
      if (!G || G.finished || G.thinking || G.game.turn !== BLACK) return;
      const hint = Coach.hintFor(G.game, BLACK);
      if (!hint) { toast('现在没有特别好的提示，试着自己找找'); return; }
      G.hintIndex = hint.index;
      G.metrics.hints += 1;
      G.metricsSnapshotDirty = true;
      Sound.tap();
      setCoach(hint.text, 'info', true);
      renderGame();
    });
    $('#btn-undo').addEventListener('click', undoMove);
    $('#btn-pass').addEventListener('click', passMove);
    $('#btn-end').addEventListener('click', openEndSheet);
    $('#btn-speak').addEventListener('click', () => {
      if (G) Voice.say(G.coachText);
    });

    $('#rev-first').addEventListener('click', () => reviewGo(0));
    $('#rev-prev').addEventListener('click', () => reviewGo((R ? R.step : 0) - 1));
    $('#rev-next').addEventListener('click', () => reviewGo((R ? R.step : 0) + 1));
    $('#rev-last').addEventListener('click', () => reviewGo(R ? R.record.moves.length : 0));
    $('#key-moments').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-step]');
      if (chip) reviewGo(parseInt(chip.dataset.step, 10));
    });
    $('#rev-again').addEventListener('click', () => startGame());
    $('#rev-home').addEventListener('click', () => goHome(true));

    $('#btn-report2').addEventListener('click', () => openReport(0));
    $('#btn-settings').addEventListener('click', openSettings);
    $('#recent-games').addEventListener('click', (e) => {
      const row = e.target.closest('[data-id]');
      if (!row) return;
      const rec = state.games.find((g) => g.id === row.dataset.id);
      if (rec) openReview(rec);
    });

    $('#week-prev').addEventListener('click', () => { weekOffset = clamp(weekOffset - 1, -12, 0); renderReport(); });
    $('#week-next').addEventListener('click', () => { weekOffset = clamp(weekOffset + 1, -12, 0); renderReport(); });
    $('#btn-copy-report').addEventListener('click', copyReport);
    $('#btn-print-report').addEventListener('click', () => window.print());

    $('#drill-board').addEventListener('click', (e) => {
      const pt = e.target.closest('.point');
      if (!pt || !D) return;
      answerDrill(parseInt(pt.dataset.index, 10));
    });
    $('#btn-drill-next').addEventListener('click', nextDrill);

    $('#tut-next').addEventListener('click', tutorialNext);
    $('#tut-skip').addEventListener('click', () => {
      const thenGame = tutThenGame;
      closeTutorial();
      if (thenGame) startGame();
    });

    $('#result-root').addEventListener('click', (e) => {
      const action = e.target.closest('[data-action]');
      if (!action) return;
      const act = action.dataset.action;
      if (act === 'review') {
        const rec = state.games[state.games.length - 1];
        $('#result-root').classList.add('hidden');
        $('#result-root').innerHTML = '';
        G = null;
        openReview(rec);
      } else if (act === 'again') {
        $('#result-root').classList.add('hidden');
        $('#result-root').innerHTML = '';
        startGame();
      } else if (act === 'home') {
        goHome(true);
      }
    });

    $('#sheet-root').addEventListener('click', (e) => {
      const action = e.target.closest('[data-action]');
      if (!action) return;
      const act = action.dataset.action;
      if (act === 'close-sheet') closeSheet();
      else if (act === 'leave-confirm') { closeSheet(); leaveGame(); }
      else if (act === 'end-confirm') { closeSheet(); finishGame('end'); }
      else if (act === 'toggle-sound') {
        state.sound = !state.sound;
        saveState();
        updateSoundIcon();
        openSettings();
        if (state.sound) Sound.tap();
      } else if (act === 'toggle-voice') {
        state.voice = !state.voice;
        saveState();
        openSettings();
      } else if (act === 'stage-picker') {
        openStageSheet();
      } else if (act === 'set-stage') {
        const id = clamp(parseInt(action.dataset.stage, 10) || 1, 1, MAX_STAGE);
        state.stage = id;
        state.maxStage = Math.max(state.maxStage, id);
        state.stageWins = 0;
        state.mercyOffset = 0;
        state.winStreak = 0;
        state.lossStreak = 0;
        saveState();
        closeSheet();
        renderHome();
        toast(`现在练第 ${id} 关：${AI.stageById(id).name}`);
      } else if (act === 'reset-confirm') {
        openResetSheet();
      } else if (act === 'do-reset') {
        resetProgress();
      } else if (act === 'export-state') {
        exportState();
      }
    });
    $('#sheet-root').addEventListener('change', (e) => {
      if (e.target.id !== 'import-file') return;
      importStateFile(e.target.files && e.target.files[0]);
    });
    $('#sheet-root').addEventListener('input', (e) => {
      if (e.target.id !== 'set-name') return;
      state.childName = e.target.value.trim().slice(0, 12) || '小朋友';
      saveState();
      renderHome();
    });

    document.addEventListener('pointerdown', () => Sound.unlock(), { once: true });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!$('#sheet-root').classList.contains('hidden')) { closeSheet(); return; }
        if (!$('#tutorial').classList.contains('hidden')) { closeTutorial(); return; }
      }
      if (screen !== 'review' || !R) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); reviewGo(R.step - 1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); reviewGo(R.step + 1); }
      else if (e.key === 'Home') { e.preventDefault(); reviewGo(0); }
      else if (e.key === 'End') { e.preventDefault(); reviewGo(R.record.moves.length); }
    });
  }

  // ---------- 示例数据（?demo=1，只用于预览和测试） ----------
  function randomMove(game, color) {
    const captures = game.captureMoves(color);
    if (captures.length && Math.random() < 0.6) return captures[0].index;
    const legal = game.legalMoves(color);
    if (!legal.length) return -1;
    return legal[(Math.random() * legal.length) | 0];
  }

  function makeDemoGame(stageId, daysAgo, wantWinner) {
    const stage = AI.stageById(stageId);
    const g = new Game(stage.size);
    const moves = [];
    let kidCaptures = 0;
    let aiCaptures = 0;
    let maxCapture = 0;
    let atariEscapes = 0;
    let atariEvents = 0;
    const color = BLACK;
    const limit = stage.size * stage.size + 2;
    for (let i = 0; i < limit && !g.ended; i++) {
      const turn = g.turn;
      const before = g.clone();
      const idx = randomMove(g, turn);
      if (idx < 0) {
        g.pass(turn);
        moves.push({ index: -1, color: turn, pass: true, tag: 'pass', note: turn === BLACK ? '你停了一手' : '小狐狸停一手', captured: 0 });
        continue;
      }
      const res = g.play(idx, turn);
      if (!res.ok) { g.pass(turn); continue; }
      const a = Coach.analyze(before, g, idx, turn);
      if (turn === BLACK) {
        kidCaptures += a.captured;
        maxCapture = Math.max(maxCapture, a.captured);
        if (before.groups(BLACK).some((x) => x.liberties.length === 1)) atariEvents += 1;
        if (a.saved) atariEscapes += 1;
      } else {
        aiCaptures += a.captured;
      }
      moves.push({
        index: idx,
        color: turn,
        captured: a.captured,
        tag: Coach.tagFor(a),
        note: turn === BLACK ? makeKidNote(a, idx, g) : makeAiNote(a, idx, g),
        missedCapture: a.missedCapture,
        atari: a.atari,
        selfAtari: a.selfAtari,
      });
      if (Math.random() < 0.04) g.pass(g.turn);
    }
    if (!g.ended) {
      // 让示例棋有个终局分数
      g.pass(g.turn);
      if (!g.ended) g.pass(g.turn);
    }
    const sc = g.score();
    const winner = wantWinner || (sc.black >= sc.white ? 'kid' : 'ai');
    const result = {
      winner,
      black: sc.black,
      white: sc.white,
      diff: sc.black - sc.white,
      completed: true,
      reason: 'pass',
    };
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    d.setHours(17, 20, 0, 0);
    return {
      id: `demo${daysAgo}${Math.floor(Math.random() * 1000)}`,
      date: d.toISOString(),
      stage: stageId,
      size: stage.size,
      aiName: stage.name,
      moves,
      metrics: {
        kidCaptures,
        aiCaptures,
        maxCapture,
        atariEvents,
        atariEscapes,
        hints: daysAgo % 2,
        undos: daysAgo === 1 ? 2 : 0,
        kidScore: sc.black,
        aiScore: sc.white,
      },
      duration: 240 + daysAgo * 40,
      stars: winner === 'kid' ? (kidCaptures >= 2 ? 3 : 2) : 1,
      result,
      abandoned: false,
    };
  }

  function seedDemo() {
    state.childName = state.childName === '小朋友' ? '朵朵' : state.childName;
    state.stage = 2;
    state.stageWins = 1;
    state.maxStage = 2;
    state.games = [
      makeDemoGame(1, 4, 'kid'),
      makeDemoGame(1, 3, 'kid'),
      makeDemoGame(2, 1, 'ai'),
      makeDemoGame(2, 0, 'kid'),
    ];
    state.reviewed = 2;
    state.drillCorrect = 7;
    state.drillDays[todayKey()] = { results: [true, true, false], updatedAt: new Date().toISOString() };
    state.badges = {};
    Coach.evaluateBadges(state);
    saveState();
  }

  // ---------- 启动 ----------
  function init() {
    bind();
    updateSoundIcon();
    if (DEMO && !state.games.length) seedDemo();
    renderHome();
    const target = PARAMS.get('screen');
    const week = parseInt(PARAMS.get('week') || '0', 10) || 0;
    if (target && TITLES[target]) {
      showScreen(target);
      if (target === 'report') { weekOffset = clamp(week, -12, 0); renderReport(); }
      else if (target === 'progress') renderProgress();
      else if (target === 'drill') openDrills();
      else if (target === 'game') startGame();
      else if (target === 'review') {
        if (state.games.length) openReview(state.games[state.games.length - 1]);
        else { showScreen('home'); toast('还没有可以复盘的棋，先下一盘吧'); }
      }
    } else {
      showScreen('home');
    }
    const firstStage = AI.stageById(state.stage);
    if (!state.tutorialSeen && firstStage.size < 13 && !target && PARAMS.get('tutorial') !== '0') {
      setTimeout(() => openTutorial(0, true), 500);
    }
    pullServer();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
