/*
 * Computer opponent: alpha-beta search with a capture-only extension at the leaves.
 * It sees only what a human sees; a claimed card is an average "unknown" card.
 */
(function (root) {
  'use strict';
  const E = root.PUC.engine, B = root.PUC.bonus;
  const MATE = 100000;

  const LEVELS = {
    easy: { depth: 1, ms: 300, noise: 90 },
    medium: { depth: 2, ms: 1000, noise: 15 },
    hard: { depth: 5, ms: 1800, noise: 0 },
  };
  const TIMEOUT = {};
  let deadline = 0, nodes = 0;

  const view = (s) => (s.turn === 'w' ? 1 : -1) * B.evaluate(s);

  function gain(s, a) {
    if (a.k === 'move') {
      const victim = a.ep ? { t: 'p' } : s.board[a.to];
      return (victim ? 10 * B.VALUE[victim.t] - B.VALUE[s.board[a.from].t] + 1000 : 0) +
        (a.promo ? B.VALUE[a.promo] : 0);
    }
    if (a.k === 'march') return s.board[a.to] ? 10 * B.VALUE[s.board[a.to].t] + 100 : 0;
    if (a.k === 'raid') return 10 * B.VALUE[s.board[a.to].t] + 900;
    return a.k === 'convert' ? 800 : a.k === 'claim' ? 500 : 0;
  }
  const ordered = (s, list) => list.map((a) => [gain(s, a), a]).sort((x, y) => y[0] - x[0]).map((x) => x[1]);

  function tick() {
    if ((++nodes & 127) === 0 && Date.now() > deadline) throw TIMEOUT;
  }

  function quiesce(s, alpha, beta, left) {
    tick();
    const stand = view(s);
    if (stand >= beta || left === 0) return stand;
    if (stand > alpha) alpha = stand;
    const loud = E.turnActions(s).filter((a) => a.k === 'move' && (a.ep || s.board[a.to] || a.promo === 'q'));
    for (const a of ordered(s, loud)) {
      const next = E.apply(s, a, { sim: true });
      if (!next) continue;
      const v = -quiesce(next, -beta, -alpha, left - 1);
      if (v >= beta) return v;
      if (v > alpha) alpha = v;
    }
    return alpha;
  }

  function search(s, depth, alpha, beta, height) {
    tick();
    if (depth <= 0) return quiesce(s, alpha, beta, 4);
    let best = -Infinity;
    // Placing a stone has dozens of options, so it's only considered for the current turn.
    for (const a of ordered(s, E.turnActions(s).filter((x) => x.k !== 'vishap'))) {
      const next = E.apply(s, a, { sim: true });
      if (!next) continue;
      const v = -search(next, depth - 1, -beta, -alpha, height + 1);
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    if (best === -Infinity) return E.inCheck(s, s.turn) ? -MATE + height : 0;
    return best;
  }

  // Free actions (Mountain Ram's Defense, Caravan) are only considered for the current turn.
  function choose(s, legal, levelName) {
    const level = LEVELS[levelName] || LEVELS.medium;
    deadline = Date.now() + level.ms;
    nodes = 0;
    let order = ordered(s, legal), best = order[0];
    const noise = new Map(order.map((a) => [a, (Math.random() - 0.5) * 2 * level.noise]));
    try {
      for (let depth = 1; depth <= level.depth; depth++) {
        const scored = [];
        let alpha = -Infinity;
        for (const a of order) {
          const next = E.apply(s, a, { sim: true });
          const bound = alpha - 2 * level.noise;
          const v = (next.turn === s.turn
            ? search(next, depth, bound, Infinity, 0)
            : -search(next, depth - 1, -Infinity, -bound, 1)) + noise.get(a);
          scored.push([v, a]);
          if (v > alpha) { alpha = v; best = a; }
        }
        order = scored.sort((x, y) => y[0] - x[0]).map((x) => x[1]);
        best = order[0];
        if (Math.abs(scored[0][0]) > MATE - 100) break;
      }
    } catch (err) {
      if (err !== TIMEOUT) throw err;
    }
    return best;
  }

  root.PUC.ai = { LEVELS, choose };
  if (typeof module !== 'undefined') module.exports = root.PUC.ai;
})(typeof window !== 'undefined' ? window : globalThis);
