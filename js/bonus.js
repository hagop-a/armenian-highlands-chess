/*
 * Dynamic bonus algorithm: gives the losing side something to fight for.
 *
 * At the end of each round:
 *   1. Evaluate the position (material, piece placement, held cards).
 *   2. If one side is clearly behind, measure how many moves each side needs to
 *      reach every open square (breadth-first search per piece).
 *   3. Score each square: far for the winner, about two moves for the loser,
 *      and lightly guarded by the winner.
 *   4. Put a small bonus on one of the best few squares.
 * The loser collects it by landing there. If the winner lands there it is destroyed.
 */
(function (root) {
  'use strict';
  const E = root.PUC.engine;

  const BONUS = {
    threshold: 200,      // behind by 2 pawns' worth before help appears
    largeThreshold: 500, // behind by 5 or more: two bonuses at once
    firstRound: 5,       // leave the opening alone
    lifetime: 8,         // plies a bonus stays on the board (4 rounds)
    cooldown: 10,        // plies between placements
    maxPerSide: 4,       // total per game, so games still end
    maxDistance: 5,      // "5" means five or more moves away
    types: ['vahan', 'seed', 'caravan'],
  };

  const VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
  const CARD_VALUE = {
    raid: 110, push: 50, convert: 110, shield: 80, march: 120, swap: 45, pass: 50, vishap: 60,
    step: 40, unknown: 70,
  };

  // Positive means White is better, in hundredths of a pawn.
  function evaluate(s) {
    let score = 0;
    for (let sq = 0; sq < 64; sq++) {
      const p = s.board[sq];
      if (!p) continue;
      const f = E.fileOf(sq), r = p.c === 'w' ? E.rankOf(sq) : 7 - E.rankOf(sq);
      const central = 3.5 - Math.max(Math.abs(f - 3.5), Math.abs(r - 3.5)); // 0 edge .. 3 center
      let v = VALUE[p.t];
      if (p.t === 'p') v += r * r * 1.5 + (f > 1 && f < 6 ? central * 6 : 0);
      else if (p.t === 'n') v += central * 14;
      else if (p.t === 'b') v += central * 8 + (r > 0 ? 8 : 0);
      else if (p.t === 'r') v += r === 6 ? 20 : 0;
      else if (p.t === 'q') v += central * 3;
      else v += r === 0 && (f < 3 || f > 5) ? 25 : 0;
      if (p.t !== 'p' && p.t !== 'n' && p.t !== 'k' && s.mountains.includes(sq)) v -= 25;
      if (p.hold !== undefined && s.pool > 0) v += 30;
      score += p.c === 'w' ? v : -v;
    }
    for (const card of s.hands.w) score += CARD_VALUE[card];
    for (const card of s.hands.b) score -= CARD_VALUE[card];
    for (const c of ['w', 'b']) if (E.ignoresMountains(s, c)) score += (c === 'w' ? 1 : -1) * passValue(s, c);
    for (const v of s.stones) {
      const nearKing = E.adjacent(v.sq, E.findKing(s, E.other(v.side)));
      score += (v.side === 'w' ? 1 : -1) * (nearKing ? 70 : 10);
    }
    return score;
  }

  // An active Ararat Pass is worth the extra squares it opens up.
  function passValue(s, c) {
    let extra = 0;
    s.board.forEach((p, sq) => {
      if (p && p.c === c && 'brq'.includes(p.t)) extra += E.reach(s, sq, p, true).length - E.reach(s, sq, p, false).length;
    });
    return Math.min(90, extra * 6);
  }

  // Fewest moves for any piece of colour c to reach each empty square.
  // Other pieces are treated as standing still and captures are ignored.
  function distances(s, c) {
    const best = new Array(64).fill(BONUS.maxDistance);
    for (let start = 0; start < 64; start++) {
      const p = s.board[start];
      if (!p || p.c !== c) continue;
      const seen = new Set([start]);
      let frontier = [start];
      for (let d = 1; d < BONUS.maxDistance && frontier.length; d++) {
        const next = [];
        for (const from of frontier) {
          for (const to of quietMoves(s, from, p)) {
            if (seen.has(to)) continue;
            seen.add(to);
            if (d < best[to]) best[to] = d;
            next.push(to);
          }
        }
        frontier = next;
      }
    }
    return best;
  }

  function quietMoves(s, from, p) {
    if (p.t === 'p') {
      const up = p.c === 'w' ? 8 : -8, one = from + up;
      if (one < 0 || one > 63 || s.board[one]) return [];
      const two = one + up;
      return E.rankOf(from) === (p.c === 'w' ? 1 : 6) && !s.board[two] ? [one, two] : [one];
    }
    return E.reach(s, from, p).filter((to) => !s.board[to] && !E.closedTo(s, to, p.c) &&
      !(p.t === 'k' && E.isAttacked(s, to, E.other(p.c))));
  }

  // Candidate squares for the losing side, best first.
  function rankSquares(s, loser) {
    const winner = E.other(loser);
    const near = distances(s, loser), far = distances(s, winner);
    const out = [];
    for (let sq = 16; sq < 48; sq++) { // ranks 3-6: never a free gift at home
      if (s.board[sq] || E.CENTER.includes(sq) || s.mountains.includes(sq)) continue;
      if (s.bonuses.some((b) => b.sq === sq) || s.stones.some((v) => v.sq === sq)) continue;
      if (near[sq] > 3 || far[sq] < 2 || far[sq] < near[sq]) continue;
      const score = 10 * far[sq] - 6 * Math.abs(near[sq] - 2) -
        (E.isAttacked(s, sq, winner) ? 12 : 0) + (E.isAttacked(s, sq, loser) ? 3 : 0);
      out.push({ sq, score, near: near[sq], far: far[sq] });
    }
    return out.sort((a, b) => b.score - a.score);
  }

  // Called by the engine at the end of each round, on a state it is still building.
  function update(s) {
    if (s.full <= BONUS.firstRound || s.ply < s.bonusReady || s.bonuses.length) return;
    const score = evaluate(s);
    if (Math.abs(score) < BONUS.threshold) return;
    const loser = score > 0 ? 'b' : 'w';
    const wanted = Math.abs(score) >= BONUS.largeThreshold ? 2 : 1;
    for (let i = 0; i < wanted && s.bonusCount[loser] < BONUS.maxPerSide; i++) {
      const top = rankSquares(s, loser).slice(0, 3);
      if (!top.length) break;
      const sq = E.pick(s, top).sq;
      const types = BONUS.types.filter((t) => t !== 'seed' || s.lost[loser].includes('p'));
      const type = E.pick(s, types);
      s.bonuses.push({ sq, type, side: loser, expires: s.ply + BONUS.lifetime });
      s.bonusCount[loser]++;
      s.bonusReady = s.ply + BONUS.cooldown;
      s.events.push({ e: 'spawn', c: loser, sq, type });
    }
  }

  root.PUC.bonus = { BONUS, VALUE, CARD_VALUE, evaluate, distances, rankSquares, update };
  if (typeof module !== 'undefined') module.exports = root.PUC.bonus;
})(typeof window !== 'undefined' ? window : globalThis);
