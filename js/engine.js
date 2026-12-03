/* 小狐狸围棋 · 规则引擎
 * 5/7/9 路小棋盘，中国规则（数子法），禁止自杀，简单劫。
 * 不依赖 DOM，可在浏览器和 Node 里跑。
 */
(function (global) {
  'use strict';

  const EMPTY = 0;
  const BLACK = 1;
  const WHITE = 2;

  const neighborCache = new Map();

  function neighborsFor(size) {
    if (neighborCache.has(size)) return neighborCache.get(size);
    const n = size * size;
    const table = new Array(n);
    for (let i = 0; i < n; i++) {
      const x = i % size;
      const y = (i / size) | 0;
      const list = [];
      if (x > 0) list.push(i - 1);
      if (x < size - 1) list.push(i + 1);
      if (y > 0) list.push(i - size);
      if (y < size - 1) list.push(i + size);
      table[i] = list;
    }
    neighborCache.set(size, table);
    return table;
  }

  function opponent(color) {
    return color === BLACK ? WHITE : BLACK;
  }

  function groupOn(board, start, size, nei) {
    const color = board[start];
    if (!color) return null;
    const stones = [];
    const liberties = [];
    const seen = new Set([start]);
    const libSeen = new Set();
    const stack = [start];
    while (stack.length) {
      const p = stack.pop();
      stones.push(p);
      const ns = nei[p];
      for (let k = 0; k < ns.length; k++) {
        const q = ns[k];
        if (board[q] === EMPTY) {
          if (!libSeen.has(q)) {
            libSeen.add(q);
            liberties.push(q);
          }
        } else if (board[q] === color && !seen.has(q)) {
          seen.add(q);
          stack.push(q);
        }
      }
    }
    return { color, stones, liberties };
  }

  function groupsOf(board, size, color) {
    const nei = neighborsFor(size);
    const seen = new Uint8Array(board.length);
    const out = [];
    for (let i = 0; i < board.length; i++) {
      if (board[i] === color && !seen[i]) {
        const g = groupOn(board, i, size, nei);
        for (const s of g.stones) seen[s] = 1;
        out.push(g);
      }
    }
    return out;
  }

  class Game {
    constructor(size, options) {
      options = options || {};
      this.size = size;
      this.board = new Int8Array(size * size);
      this.turn = BLACK;
      this.ko = -1;
      this.passes = 0;
      this.captures = [0, 0, 0]; // captures[color] = 该方提掉对方的子数
      this.moveNumber = 0;
      this.lastMove = -1;
      this.komi = options.komi || 0;
      this.ended = false;
    }

    clone() {
      const g = new Game(this.size, { komi: this.komi });
      g.board = this.board.slice();
      g.turn = this.turn;
      g.ko = this.ko;
      g.passes = this.passes;
      g.captures = this.captures.slice();
      g.moveNumber = this.moveNumber;
      g.lastMove = this.lastMove;
      g.ended = this.ended;
      return g;
    }

    index(x, y) {
      return y * this.size + x;
    }

    coord(i) {
      return { x: i % this.size, y: (i / this.size) | 0 };
    }

    label(i) {
      if (i < 0 || i >= this.board.length) return '停一手';
      const c = this.coord(i);
      return String.fromCharCode(65 + c.x) + (this.size - c.y);
    }

    groupAt(i, board) {
      return groupOn(board || this.board, i, this.size, neighborsFor(this.size));
    }

    groups(color, board) {
      return groupsOf(board || this.board, this.size, color);
    }

    /** 当前局面下，某颜色在 i 落子是否合法；只判断，不改局面 */
    isLegal(i, color) {
      color = color || this.turn;
      if (i < 0 || i >= this.board.length) return false;
      if (this.board[i] !== EMPTY) return false;
      if (i === this.ko) return false;
      const b = this.board.slice();
      b[i] = color;
      const opp = opponent(color);
      const nei = neighborsFor(this.size);
      const removed = new Uint8Array(b.length);
      let captured = 0;
      for (const q of nei[i]) {
        if (b[q] === opp && !removed[q]) {
          const g = groupOn(b, q, this.size, nei);
          if (g.liberties.length === 0) {
            for (const s of g.stones) {
              removed[s] = 1;
              b[s] = EMPTY;
              captured++;
            }
          }
        }
      }
      const own = groupOn(b, i, this.size, nei);
      if (own.liberties.length === 0) return false;
      return true;
    }

    /** 落子；返回 {ok, captured, liberties, group, ko} */
    play(i, color) {
      color = color || this.turn;
      if (i === -1 || i === null) return this.pass(color);
      if (i < 0 || i >= this.board.length) return { ok: false, reason: 'outside' };
      if (this.board[i] !== EMPTY) return { ok: false, reason: 'occupied' };
      if (i === this.ko) return { ok: false, reason: 'ko' };

      const b = this.board.slice();
      b[i] = color;
      const opp = opponent(color);
      const nei = neighborsFor(this.size);
      const captured = [];
      const removed = new Uint8Array(b.length);
      for (const q of nei[i]) {
        if (b[q] === opp && !removed[q]) {
          const g = groupOn(b, q, this.size, nei);
          if (g.liberties.length === 0) {
            for (const s of g.stones) {
              removed[s] = 1;
              b[s] = EMPTY;
              captured.push(s);
            }
          }
        }
      }
      const own = groupOn(b, i, this.size, nei);
      if (own.liberties.length === 0) return { ok: false, reason: 'suicide' };

      this.board = b;
      this.captures[color] += captured.length;
      this.ko =
        captured.length === 1 && own.stones.length === 1 && own.liberties.length === 1
          ? captured[0]
          : -1;
      this.turn = opp;
      this.passes = 0;
      this.lastMove = i;
      this.moveNumber += 1;
      return {
        ok: true,
        captured,
        liberties: own.liberties.length,
        group: own,
        ko: this.ko,
      };
    }

    pass(color) {
      color = color || this.turn;
      this.turn = opponent(color);
      this.passes += 1;
      this.ko = -1;
      this.lastMove = -1;
      this.moveNumber += 1;
      if (this.passes >= 2) this.ended = true;
      return { ok: true, pass: true, ended: this.ended };
    }

    legalMoves(color) {
      color = color || this.turn;
      const out = [];
      for (let i = 0; i < this.board.length; i++) {
        if (this.board[i] === EMPTY && this.isLegal(i, color)) out.push(i);
      }
      return out;
    }

    /** 中国规则数子：子 + 围住的空点；单官（双方都邻接）不算 */
    score() {
      const n = this.board.length;
      const visited = new Uint8Array(n);
      const map = new Int8Array(n); // 0 单官/棋子, 1 黑地, 2 白地
      let blackStones = 0;
      let whiteStones = 0;
      let blackTerritory = 0;
      let whiteTerritory = 0;
      const nei = neighborsFor(this.size);

      for (let i = 0; i < n; i++) {
        if (this.board[i] === BLACK) blackStones++;
        else if (this.board[i] === WHITE) whiteStones++;
      }

      for (let i = 0; i < n; i++) {
        if (this.board[i] !== EMPTY || visited[i]) continue;
        const region = [];
        const stack = [i];
        visited[i] = 1;
        let touchBlack = false;
        let touchWhite = false;
        while (stack.length) {
          const p = stack.pop();
          region.push(p);
          for (const q of nei[p]) {
            if (this.board[q] === EMPTY) {
              if (!visited[q]) {
                visited[q] = 1;
                stack.push(q);
              }
            } else if (this.board[q] === BLACK) touchBlack = true;
            else if (this.board[q] === WHITE) touchWhite = true;
          }
        }
        if (touchBlack && !touchWhite) {
          blackTerritory += region.length;
          for (const p of region) map[p] = BLACK;
        } else if (touchWhite && !touchBlack) {
          whiteTerritory += region.length;
          for (const p of region) map[p] = WHITE;
        }
      }

      const black = blackStones + blackTerritory;
      const white = whiteStones + whiteTerritory + this.komi;
      return {
        black,
        white,
        blackStones,
        whiteStones,
        blackTerritory,
        whiteTerritory,
        map,
        diff: black - white,
      };
    }

    /** 棋盘填满比例，用于 AI 判断收关 */
    fillRatio() {
      let empty = 0;
      for (let i = 0; i < this.board.length; i++) if (this.board[i] === EMPTY) empty++;
      return 1 - empty / this.board.length;
    }

    /** 眼位判断：四邻都是自己的棋（边角也适用），用于防止 AI 填自己的眼 */
    isEyeLike(i, color) {
      const c = this.coord(i);
      const nei = neighborsFor(this.size);
      if (this.board[i] !== EMPTY) return false;
      for (const q of nei[i]) {
        if (this.board[q] !== color) return false;
      }
      // 边上的点至少要有两个自己的邻子；中间要有三个以上
      return nei[i].length >= 2;
    }

    /** 当前所有能提子的点 */
    captureMoves(color) {
      color = color || this.turn;
      const out = [];
      const nei = neighborsFor(this.size);
      const opp = opponent(color);
      const checked = new Uint8Array(this.board.length);
      for (let i = 0; i < this.board.length; i++) {
        if (this.board[i] !== EMPTY || i === this.ko) continue;
        let captures = 0;
        for (const q of nei[i]) {
          if (this.board[q] === opp && !checked[q]) {
            const g = groupOn(this.board, q, this.size, nei);
            for (const s of g.stones) checked[s] = 1;
            if (g.liberties.length === 1 && g.liberties[0] === i) captures += g.stones.length;
          }
        }
        if (captures > 0 && this.isLegal(i, color)) out.push({ index: i, captures });
        checked.fill(0);
      }
      return out;
    }

    /** 叫吃（只剩一口气）的棋块 */
    atariGroups(color) {
      return this.groups(color).filter((g) => g.liberties.length === 1);
    }

    serialize() {
      return {
        size: this.size,
        board: Array.from(this.board),
        turn: this.turn,
        ko: this.ko,
        passes: this.passes,
        captures: this.captures.slice(),
        moveNumber: this.moveNumber,
        lastMove: this.lastMove,
        komi: this.komi,
        ended: this.ended,
      };
    }

    static deserialize(data) {
      const g = new Game(data.size, { komi: data.komi });
      g.board = Int8Array.from(data.board);
      g.turn = data.turn;
      g.ko = data.ko;
      g.passes = data.passes;
      g.captures = data.captures.slice();
      g.moveNumber = data.moveNumber;
      g.lastMove = data.lastMove;
      g.ended = data.ended;
      return g;
    }

    /** 直接摆子，用于练习题（不做合法性检查） */
    static fromSetup(size, stones, turn) {
      const g = new Game(size);
      for (const s of stones) g.board[s.index] = s.color;
      g.turn = turn || BLACK;
      return g;
    }
  }

  const api = { Game, EMPTY, BLACK, WHITE, opponent, neighborsFor, groupOn, groupsOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Go = api;
})(typeof window !== 'undefined' ? window : globalThis);
