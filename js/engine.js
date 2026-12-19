/*
 * Rules engine: standard chess plus the variant rules. No UI code here.
 *
 * Squares are 0..63 with a1 = 0, h1 = 7, a8 = 56.
 * States are never mutated from outside: apply(state, action) returns a new
 * state, or null if the action would be illegal (e.g. leaves your king in check).
 * A "ply" is one player's turn. A "round" is two plies.
 */
(function (root) {
  'use strict';

  // Every debatable rule lives here, so balancing means editing one place.
  const RULES = {
    powerUpsPerGame: 6,         // shared pool; once empty, the center gives nothing
    holdPlies: 2,               // enter on your turn, survive the reply, then claim
    leaveWithinTurns: 2,        // own turns to leave the square after claiming
    shieldTurns: 2,             // enemy turns Mountain Ram's Defense protects a piece for, if it stays put
    vahanTurns: 1,              // same, for the small shield bonus
    araratTurns: 3,             // own turns your sliders ignore mountains for, after playing it
    vishapTurns: 5,             // enemy turns a Vishap Stone keeps its square closed for
    mountainPairs: 2,           // each pair is mirrored, so 2 pairs = 4 mountains
    mountainsStopSliders: true, // bishops/rooks/queens cannot slide past a mountain
    redrawDeadCards: true,      // never draw a card for a piece type you don't own
  };

  const CENTER = [27, 28, 35, 36]; // d4 e4 d5 e5
  const CARDS = ['raid', 'push', 'convert', 'shield', 'march', 'swap', 'pass', 'vishap'];
  // Strength out of 10. Stronger cards are drawn less often: see drawWeight().
  const CARD_STRENGTH = { raid: 6, push: 3, convert: 7, shield: 6, march: 7, swap: 4, pass: 4, vishap: 5 };
  // Piece types a card needs: any one of them is enough.
  const CARD_PIECE = { raid: 'n', push: 'p', convert: 'b', march: 'q', swap: 'r', pass: 'brq' };

  const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const ALL8 = DIAG.concat(ORTH);
  const JUMPS = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];

  const fileOf = (s) => s & 7;
  const rankOf = (s) => s >> 3;
  const other = (c) => (c === 'w' ? 'b' : 'w');
  const name = (s) => 'abcdefgh'[fileOf(s)] + (rankOf(s) + 1);
  const square = (n) => (n.charCodeAt(0) - 97) + (Number(n[1]) - 1) * 8;

  function offset(s, df, dr) {
    const f = fileOf(s) + df, r = rankOf(s) + dr;
    return f < 0 || f > 7 || r < 0 || r > 7 ? -1 : r * 8 + f;
  }
  const table = (dirs) => Array.from({ length: 64 }, (_, s) =>
    dirs.map(([f, r]) => offset(s, f, r)).filter((t) => t >= 0));
  const KNIGHT = table(JUMPS);
  const KING = table(ALL8);
  // RAYS[sq] = eight lists of squares walking outward; the first four are diagonal.
  const RAYS = Array.from({ length: 64 }, (_, s) => ALL8.map(([f, r]) => {
    const ray = [];
    for (let t = offset(s, f, r); t >= 0; t = offset(t, f, r)) ray.push(t);
    return ray;
  }));
  const adjacent = (a, b) => KING[a].includes(b);

  // Castling rights bitmask: 1 = K, 2 = Q, 4 = k, 8 = q.
  const CASTLE_LOSS = { 0: 2, 4: 3, 7: 1, 56: 8, 60: 12, 63: 4 };

  /* ---------- randomness (stored in the state, so undo can't re-roll) ---------- */

  function random(s) {
    s.rng = (s.rng + 0x6d2b79f5) | 0;
    let t = Math.imul(s.rng ^ (s.rng >>> 15), 1 | s.rng);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const pick = (s, list) => list[Math.floor(random(s) * list.length)];

  /* ---------- creating states ---------- */

  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  function fromFEN(fen, extra) {
    const [rows, turn, castle, ep, half, full] = fen.split(' ');
    const board = new Array(64).fill(null);
    let nextId = 1;
    rows.split('/').forEach((row, i) => {
      let f = 0;
      for (const ch of row) {
        if (ch >= '1' && ch <= '8') { f += Number(ch); continue; }
        const t = ch.toLowerCase();
        board[(7 - i) * 8 + f++] = { id: nextId++, t, c: ch === t ? 'b' : 'w' };
      }
    });
    const s = {
      board, turn, nextId,
      castle: 'KQkq'.split('').reduce((m, ch, i) => m | (castle.includes(ch) ? 1 << i : 0), 0),
      ep: ep && ep !== '-' ? square(ep) : -1,
      half: Number(half || 0), full: Number(full || 1),
      ply: 0,
      rng: 1,
      pool: 0,                       // power-ups left in the center
      hands: { w: [], b: [] },       // held cards: any of CARDS, or step
      lost: { w: [], b: [] },        // piece letters each side has lost
      mountains: [],
      vigil: { w: [], b: [] },       // "bishopId:pawnId" pairs, adjacent at end of own turn
      stepped: false,                // Caravan step already used this turn
      pass: { w: 0, b: 0 },          // Ararat Pass: active while this is above ply
      stones: [],                    // Vishap Stones: { sq, side, expires }, closed to the other side
      bonuses: [],                   // { sq, type, side, expires }
      bonusCount: { w: 0, b: 0 }, bonusReady: 0,
      events: [],                    // what the last action caused, for the UI
    };
    return Object.assign(s, extra);
  }

  function newGame(opts) {
    const o = opts || {};
    const s = fromFEN(START, {
      pool: o.pool === undefined ? RULES.powerUpsPerGame : o.pool,
      rng: (o.seed === undefined ? Math.floor(Math.random() * 2 ** 31) : o.seed) | 0,
    });
    // Mirrored pairs on ranks 3-6 in different files, never on the center squares.
    const files = new Set();
    while (files.size < RULES.mountainPairs) {
      const f = Math.floor(random(s) * 8), r = 2 + Math.floor(random(s) * 2);
      const sq = r * 8 + f;
      if (files.has(f) || CENTER.includes(sq)) continue;
      files.add(f);
      s.mountains.push(sq, (7 - r) * 8 + f);
    }
    return s;
  }

  function clone(s) {
    return Object.assign({}, s, {
      board: s.board.slice(),
      hands: { w: s.hands.w.slice(), b: s.hands.b.slice() },
      lost: { w: s.lost.w.slice(), b: s.lost.b.slice() },
      vigil: { w: s.vigil.w, b: s.vigil.b },
      pass: { w: s.pass.w, b: s.pass.b },
      stones: s.stones.slice(),
      bonuses: s.bonuses.slice(),
      bonusCount: { w: s.bonusCount.w, b: s.bonusCount.b },
      events: [],
    });
  }

  /* ---------- queries ---------- */

  const isShielded = (s, p) => p.shield > s.ply;
  const ignoresMountains = (s, c) => s.pass[c] > s.ply;
  const closedTo = (s, sq, c) => s.stones.some((v) => v.sq === sq && v.side !== c);
  const findKing = (s, c) => s.board.findIndex((p) => p && p.t === 'k' && p.c === c);

  function isAttacked(s, sq, by) {
    const b = s.board, free = ignoresMountains(s, by);
    for (const t of KNIGHT[sq]) if (b[t] && b[t].t === 'n' && b[t].c === by) return true;
    const back = by === 'w' ? -1 : 1;
    for (const df of [-1, 1]) {
      const t = offset(sq, df, back);
      if (t >= 0 && b[t] && b[t].t === 'p' && b[t].c === by) return true;
    }
    for (let d = 0; d < 8; d++) {
      const ray = RAYS[sq][d];
      for (let i = 0; i < ray.length; i++) {
        const p = b[ray[i]];
        const mountain = !free && s.mountains.includes(ray[i]);
        if (p) {
          if (p.c !== by) break;
          if (i === 0 && p.t === 'k') return true;
          const slides = p.t === 'q' || p.t === (d < 4 ? 'b' : 'r');
          if (slides && (i === 0 || !mountain)) return true;
          break;
        }
        if (mountain && RULES.mountainsStopSliders) break;
      }
    }
    return false;
  }

  function inCheck(s, c) {
    const k = findKing(s, c);
    return k >= 0 && isAttacked(s, k, other(c));
  }

  // Pawns only count once they have crossed into the enemy half of the center.
  function earnsPowerUp(p, sq) {
    if (!CENTER.includes(sq)) return false;
    if (p.t === 'p') return rankOf(sq) === (p.c === 'w' ? 4 : 3);
    return p.t === 'n' || p.t === 'k';
  }

  const canClaim = (s, sq) => {
    const p = s.board[sq];
    return !!p && s.pool > 0 && p.hold !== undefined && s.ply >= p.hold + RULES.holdPlies;
  };

  /* ---------- generating actions ---------- */

  // Squares a piece can slide/jump/step to, ignoring pawns and castling.
  function reach(s, from, p, free = ignoresMountains(s, p.c)) {
    if (p.t === 'n') return KNIGHT[from];
    if (p.t === 'k') return KING[from];
    const out = [];
    const short = !free && s.mountains.includes(from);
    for (let d = p.t === 'r' ? 4 : 0; d < (p.t === 'b' ? 4 : 8); d++) {
      for (const t of RAYS[from][d]) {
        out.push(t);
        if (short || s.board[t]) break;
        if (!free && RULES.mountainsStopSliders && s.mountains.includes(t)) break;
      }
    }
    return out;
  }

  function pawnMoves(s, from, p, out) {
    const up = p.c === 'w' ? 8 : -8;
    const add = (to, more) => {
      if (rankOf(to) === 0 || rankOf(to) === 7) {
        for (const promo of 'qrbn') out.push({ k: 'move', from, to, promo });
      } else out.push(Object.assign({ k: 'move', from, to }, more));
    };
    if (from + up >= 0 && from + up < 64 && !s.board[from + up]) {
      add(from + up);
      const home = p.c === 'w' ? 1 : 6;
      if (rankOf(from) === home && !s.board[from + 2 * up]) add(from + 2 * up, { double: true });
    }
    for (const df of [-1, 1]) {
      const to = offset(from, df, up / 8);
      if (to < 0) continue;
      const q = s.board[to];
      if (q) {
        if (q.c !== p.c && q.t !== 'k' && !isShielded(s, q)) add(to);
      } else if (to === s.ep) {
        const victim = s.board[to - up];
        if (victim && victim.c !== p.c && !isShielded(s, victim)) add(to, { ep: true });
      }
    }
  }

  function castles(s, c, out) {
    const k = c === 'w' ? 4 : 60;
    const rights = c === 'w' ? s.castle & 3 : s.castle >> 2;
    const isRook = (sq) => s.board[sq] && s.board[sq].t === 'r' && s.board[sq].c === c;
    if (!rights || isAttacked(s, k, other(c))) return;
    if (rights & 1 && isRook(k + 3) && !s.board[k + 1] && !s.board[k + 2] &&
        !isAttacked(s, k + 1, other(c))) out.push({ k: 'move', from: k, to: k + 2, castle: true });
    if (rights & 2 && isRook(k - 4) && !s.board[k - 1] && !s.board[k - 2] && !s.board[k - 3] &&
        !isAttacked(s, k - 1, other(c))) out.push({ k: 'move', from: k, to: k - 2, castle: true });
  }

  // Squares a Fedayi may fall back to: empty mountains one rank behind the capture,
  // straight or diagonally, toward the raider's own side.
  function retreats(s, hit, c) {
    const back = c === 'w' ? -1 : 1;
    return [-1, 0, 1].map((df) => offset(hit, df, back))
      .filter((t) => t >= 0 && s.mountains.includes(t) && !s.board[t]);
  }

  // Pawns swept by a Mamikonian Push from this square, or null if it isn't possible.
  function pushPath(s, from, c) {
    const up = c === 'w' ? 8 : -8;
    const path = [from + up, from + 2 * up];
    if (path[1] < 0 || path[1] > 63) return null;
    for (const sq of path) {
      const q = s.board[sq];
      if (q && (q.t !== 'p' || isShielded(s, q))) return null;
    }
    return path;
  }

  // An enemy Vishap Stone closes its square to anything that would land there.
  function landsOnStone(s, a) {
    if (!s.stones.length) return false;
    const c = s.turn;
    return closedTo(s, a.k === 'raid' ? a.retreat : a.to, c) ||
      (!!a.castle && closedTo(s, (a.from + a.to) / 2, c)); // where the rook lands
  }

  // Actions that end the turn. They may still leave the king in check; apply() decides.
  function turnActions(s) {
    const c = s.turn, hand = s.hands[c], out = [];
    const raid = hand.includes('raid'), push = hand.includes('push'), convert = hand.includes('convert');
    const march = hand.includes('march'), vishap = hand.includes('vishap');
    const swap = hand.includes('swap') && !inCheck(s, c);
    if (hand.includes('pass') && !ignoresMountains(s, c)) out.push({ k: 'pass' });
    for (let from = 0; from < 64; from++) {
      const p = s.board[from];
      if (!p && vishap && !s.stones.some((v) => v.sq === from)) out.push({ k: 'vishap', sq: from });
      if (!p || p.c !== c) continue;
      if (p.t === 'p') {
        pawnMoves(s, from, p, out);
        if (push && pushPath(s, from, c)) out.push({ k: 'push', from });
      } else {
        for (const to of reach(s, from, p)) {
          const q = s.board[to];
          if (q && (q.c === c || q.t === 'k' || isShielded(s, q))) continue;
          out.push({ k: 'move', from, to });
          if (q && raid && p.t === 'n') {
            for (const retreat of retreats(s, to, c)) out.push({ k: 'raid', from, to, retreat });
          }
        }
        if (p.t === 'k') castles(s, c, out);
        if (swap && p.t === 'r') out.push({ k: 'swap', from: findKing(s, c), to: from });
        if (march && p.t === 'q') {
          for (const to of KNIGHT[from]) {
            const q = s.board[to];
            if (!q || (q.c !== c && q.t !== 'k' && !isShielded(s, q))) out.push({ k: 'march', from, to });
          }
        }
        if (convert && p.t === 'b') {
          for (const target of KING[from]) {
            const q = s.board[target];
            if (q && q.t === 'p' && q.c !== c && !isShielded(s, q) &&
                s.vigil[c].includes(p.id + ':' + q.id)) out.push({ k: 'convert', from, target });
          }
        }
      }
      if (canClaim(s, from)) out.push({ k: 'claim', sq: from });
    }
    return out.filter((a) => !landsOnStone(s, a));
  }

  // Free actions: you still take your normal turn afterwards.
  function freeActions(s) {
    const c = s.turn, out = [];
    const shield = s.hands[c].includes('shield');
    const step = s.hands[c].includes('step') && !s.stepped;
    if (!shield && !step) return out;
    for (let sq = 0; sq < 64; sq++) {
      const p = s.board[sq];
      if (!p || p.c !== c || p.t === 'k') continue;
      if (shield && !isShielded(s, p)) out.push({ k: 'shield', sq });
      if (!step) continue;
      for (const to of KING[sq]) {
        if (s.board[to] || closedTo(s, to, c)) continue;
        if (p.t === 'p' && (rankOf(to) === 0 || rankOf(to) === 7)) continue;
        out.push({ k: 'step', from: sq, to });
      }
    }
    return out;
  }

  const hasTurn = (s) => turnActions(s).some((a) => apply(s, a, { sim: true }));

  function legalActions(s) {
    const turns = turnActions(s).filter((a) => apply(s, a, { sim: true }));
    const free = freeActions(s);
    const steps = free.filter((a) => {
      if (a.k !== 'step') return false;
      const next = apply(s, a, { sim: true });
      return next && hasTurn(next);
    });
    // A shield alone never rescues you from mate, so it needs some real turn to follow.
    const shields = turns.length || steps.length ? free.filter((a) => a.k === 'shield') : [];
    return turns.concat(steps, shields);
  }

  /* ---------- applying actions ---------- */

  function removePiece(s, sq) {
    const p = s.board[sq];
    s.lost[p.c].push(p.t);
    s.board[sq] = null;
    if (sq in CASTLE_LOSS) s.castle &= ~CASTLE_LOSS[sq];
    return p;
  }

  // Moving always resets the center timers and ends any protection. If protection moved
  // with the piece, a protected queen could give checkmate next to the king.
  function relocate(s, from, to, type) {
    const p = s.board[from];
    s.board[from] = null;
    s.board[to] = { id: p.id, t: type || p.t, c: p.c };
    // Landing on your own stone removes it. Otherwise your piece there could never be captured.
    if (s.stones.length) s.stones = s.stones.filter((v) => v.sq !== to);
    if (from in CASTLE_LOSS) s.castle &= ~CASTLE_LOSS[from];
  }

  function spend(s, c, card) {
    s.hands[c].splice(s.hands[c].indexOf(card), 1);
    s.events.push({ e: 'played', c, card });
  }

  // A 10 has weight 1, a 9 has weight 2, and so on down to a 1 with weight 10.
  const drawWeight = (card) => 11 - CARD_STRENGTH[card];
  const drawChance = (card) => drawWeight(card) / CARDS.reduce((sum, x) => sum + drawWeight(x), 0);

  function drawCard(s, c) {
    const usable = CARDS.filter((card) => !RULES.redrawDeadCards || !CARD_PIECE[card] ||
      s.board.some((p) => p && p.c === c && CARD_PIECE[card].includes(p.t)));
    let roll = random(s) * usable.reduce((sum, card) => sum + drawWeight(card), 0);
    return usable.find((card) => (roll -= drawWeight(card)) < 0) || usable[usable.length - 1];
  }

  function land(s, sq, c, sim) {
    const p = s.board[sq];
    if (s.pool > 0 && earnsPowerUp(p, sq)) {
      s.board[sq] = Object.assign({}, p, { hold: s.ply });
      s.events.push({ e: 'hold', c, sq });
    }
    const i = s.bonuses.findIndex((b) => b.sq === sq);
    if (i < 0) return;
    const bonus = s.bonuses.splice(i, 1)[0];
    if (bonus.side !== c) { s.events.push({ e: 'denied', c, sq }); return; }
    // Bonuses are hidden until collected, so look-ahead assumes the plainest one.
    grantBonus(s, sq, c, sim ? 'caravan' : bonus.type);
  }

  function grantBonus(s, sq, c, type) {
    if (type === 'vahan' && s.board[sq].t !== 'k') {
      const p = s.board[sq];
      const until = s.ply + 2 * RULES.vahanTurns;
      s.board[sq] = Object.assign({}, p, { shield: Math.max(p.shield || 0, until) });
      s.events.push({ e: 'bonus', c, sq, type });
      return;
    }
    if (type === 'seed' && s.lost[c].includes('p')) {
      const to = pawnReturnSquare(s, c);
      if (to >= 0) {
        s.lost[c].splice(s.lost[c].indexOf('p'), 1);
        s.board[to] = { id: s.nextId++, t: 'p', c };
        s.events.push({ e: 'bonus', c, sq, type, to });
        return;
      }
    }
    // Caravan, and the fallback when a Vahan or Seed has nothing to act on.
    s.hands[c].push('step');
    s.events.push({ e: 'bonus', c, sq, type: 'caravan' });
  }

  // Emptiest file first, then closest to the king. The pawn never arrives giving check,
  // because after a Caravan step the same player is still to move.
  function pawnReturnSquare(s, c) {
    const rank = c === 'w' ? 1 : 6, kf = fileOf(findKing(s, c));
    const enemyKing = findKing(s, other(c)), up = c === 'w' ? 1 : -1;
    let best = -1, bestScore = Infinity;
    for (let f = 0; f < 8; f++) {
      if (s.board[rank * 8 + f] || s.stones.some((v) => v.sq === rank * 8 + f)) continue;
      if ([-1, 1].some((df) => offset(rank * 8 + f, df, up) === enemyKing)) continue;
      let pawns = 0;
      for (let r = 0; r < 8; r++) {
        const p = s.board[r * 8 + f];
        if (p && p.t === 'p' && p.c === c) pawns++;
      }
      const score = pawns * 10 + Math.abs(f - kf);
      if (score < bestScore) { bestScore = score; best = rank * 8 + f; }
    }
    return best;
  }

  // Pieces that claimed and then overstayed are lost.
  function overstayPenalty(s, c) {
    for (const sq of CENTER) {
      const p = s.board[sq];
      if (!p || p.c !== c || p.leaveBy === undefined || s.ply < p.leaveBy) continue;
      if (p.t === 'k') {
        const card = s.hands[c].pop();
        s.board[sq] = { id: p.id, t: 'k', c };
        s.events.push({ e: 'forfeit', c, sq, card });
        continue;
      }
      // A piece shielding its own king from check is spared until that changes.
      s.board[sq] = null;
      const exposesKing = inCheck(s, c);
      s.board[sq] = p;
      if (exposesKing) continue;
      removePiece(s, sq);
      s.events.push({ e: 'overstay', c, sq, t: p.t });
    }
  }

  function bishopVigil(s, c) {
    const pairs = [];
    for (let sq = 0; sq < 64; sq++) {
      const p = s.board[sq];
      if (!p || p.t !== 'b' || p.c !== c) continue;
      for (const t of KING[sq]) {
        const q = s.board[t];
        if (q && q.t === 'p' && q.c !== c) pairs.push(p.id + ':' + q.id);
      }
    }
    return pairs;
  }

  /*
   * opts.sim: used for legality tests and the computer's look-ahead. Claims yield
   * an 'unknown' card, bonuses stay hidden and none spawn, so nobody can peek at the randomness.
   */
  function apply(s0, a, opts) {
    const sim = !!(opts && opts.sim);
    const s = clone(s0), c = s.turn, o = other(c);
    let landed = -1, ep = -1, endsTurn = true, irreversible = true;

    switch (a.k) {
      case 'move': {
        const p = s.board[a.from];
        irreversible = p.t === 'p' || !!s.board[a.to];
        if (a.ep) removePiece(s, a.to + (c === 'w' ? -8 : 8));
        else if (s.board[a.to]) removePiece(s, a.to);
        relocate(s, a.from, a.to, a.promo);
        if (a.castle) relocate(s, a.to > a.from ? a.to + 1 : a.to - 2, a.to > a.from ? a.to - 1 : a.to + 1);
        if (a.double) ep = (a.from + a.to) / 2;
        landed = a.to;
        break;
      }
      case 'raid':
        spend(s, c, 'raid');
        removePiece(s, a.to);
        relocate(s, a.from, a.retreat);
        landed = a.retreat;
        break;
      case 'push':
        spend(s, c, 'push');
        for (const sq of pushPath(s, a.from, c)) if (s.board[sq]) removePiece(s, sq);
        removePiece(s, a.from);
        break;
      case 'convert': {
        spend(s, c, 'convert');
        const pawn = s.board[a.target];
        s.lost[o].push('p');
        s.board[a.target] = { id: pawn.id, t: 'p', c };
        break;
      }
      case 'march':
        spend(s, c, 'march');
        if (s.board[a.to]) removePiece(s, a.to);
        relocate(s, a.from, a.to);
        landed = a.to;
        break;
      case 'swap': {
        spend(s, c, 'swap');
        const rook = s.board[a.to];
        relocate(s, a.from, a.to);
        s.board[a.from] = { id: rook.id, t: 'r', c };
        s.castle &= c === 'w' ? 12 : 3;
        landed = a.to;
        break;
      }
      case 'pass':
        spend(s, c, 'pass');
        s.pass[c] = s.ply + 2 * RULES.araratTurns + 1;
        break;
      case 'vishap':
        spend(s, c, 'vishap');
        s.stones.push({ sq: a.sq, side: c, expires: s.ply + 2 * RULES.vishapTurns });
        break;
      case 'claim': {
        s.pool--;
        const { hold, ...p } = s.board[a.sq];
        s.board[a.sq] = Object.assign(p, { leaveBy: s.ply + 2 * RULES.leaveWithinTurns });
        const card = sim ? 'unknown' : drawCard(s, c);
        s.hands[c].push(card);
        s.events.push({ e: 'claimed', c, sq: a.sq, card });
        break;
      }
      case 'shield':
        spend(s, c, 'shield');
        s.board[a.sq] = Object.assign({}, s.board[a.sq], { shield: s.ply + 2 * RULES.shieldTurns });
        return s;
      case 'step':
        spend(s, c, 'step');
        relocate(s, a.from, a.to);
        s.stepped = true;
        landed = a.to;
        endsTurn = false;
        break;
      default:
        throw new Error('Unknown action ' + a.k);
    }

    if (inCheck(s, c)) return null;
    if (landed >= 0) land(s, landed, c, sim);
    // The same player moves again after a step, so a step may not give check.
    if (!endsTurn) return inCheck(s, o) ? null : s;

    overstayPenalty(s, c);
    s.vigil[c] = bishopVigil(s, c);
    s.ep = ep;
    s.stepped = false;
    s.half = irreversible || s.events.some((e) => e.e === 'overstay' || e.e === 'bonus') ? 0 : s.half + 1;
    if (c === 'b') s.full++;
    s.ply++;
    s.turn = o;
    s.stones = s.stones.filter((v) => v.expires > s.ply);
    s.bonuses = s.bonuses.filter((b) => b.expires > s.ply);
    if (!sim && c === 'b' && root.PUC.bonus) root.PUC.bonus.update(s);
    return s;
  }

  /* ---------- game wrapper: history, undo, result ---------- */

  function positionKey(s) {
    const cells = s.board.map((p, sq) => {
      if (!p) return '.';
      let k = p.c === 'w' ? p.t.toUpperCase() : p.t;
      if (isShielded(s, p)) k += '+' + (p.shield - s.ply);
      if (p.leaveBy !== undefined) k += '!' + Math.max(0, p.leaveBy - s.ply);
      if (p.hold !== undefined && s.pool > 0) k += canClaim(s, sq) ? '*' : '~';
      return k;
    }).join('');
    const bonuses = s.bonuses.map((b) => b.sq + b.type + b.side).join();
    const stones = s.stones.map((v) => v.sq + v.side + (v.expires - s.ply)).join();
    const passes = ['w', 'b'].map((c) => Math.max(0, s.pass[c] - s.ply)).join();
    return [cells, s.turn, s.castle, s.ep, s.pool, s.hands.w.join(), s.hands.b.join(), bonuses, stones, passes].join('|');
  }

  function deadPosition(s) {
    const rest = s.board.filter((p) => p && p.t !== 'k');
    return rest.length === 0 || (rest.length === 1 && 'bn'.includes(rest[0].t));
  }

  class Game {
    constructor(state) { this.states = [state]; this.actions = []; this.refresh(); }
    get state() { return this.states[this.states.length - 1]; }
    refresh() {
      const s = this.state;
      this.legal = legalActions(s);
      this.result = null;
      if (!this.legal.length) {
        this.result = inCheck(s, s.turn)
          ? { winner: other(s.turn), why: 'checkmate' } : { winner: null, why: 'stalemate' };
      } else if (deadPosition(s)) this.result = { winner: null, why: 'insufficient material' };
      else if (s.half >= 100) this.result = { winner: null, why: 'the fifty-move rule' };
      else {
        const key = positionKey(s);
        if (this.states.filter((x) => positionKey(x) === key).length >= 3) {
          this.result = { winner: null, why: 'threefold repetition' };
        }
      }
      if (this.result) this.legal = [];
    }
    play(action) {
      const key = JSON.stringify(action);
      const match = this.legal.find((a) => JSON.stringify(a) === key);
      if (!match) throw new Error('Illegal action ' + key);
      this.states.push(apply(this.state, match));
      this.actions.push(match);
      this.refresh();
      return this.state;
    }
    undo() {
      if (!this.actions.length) return false;
      this.states.pop(); this.actions.pop(); this.refresh();
      return true;
    }
  }

  root.PUC = root.PUC || {};
  root.PUC.engine = {
    RULES, CENTER, CARDS, CARD_STRENGTH, drawChance, KNIGHT, KING, START, fileOf, rankOf, other, name, square, offset, adjacent,
    random, pick, fromFEN, newGame, isShielded, ignoresMountains, closedTo, findKing, isAttacked, inCheck, canClaim, reach,
    turnActions, freeActions, legalActions, apply, positionKey, Game,
  };
  if (typeof module !== 'undefined') module.exports = root.PUC.engine;
})(typeof window !== 'undefined' ? window : globalThis);
