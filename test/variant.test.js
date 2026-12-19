const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const B = require('../js/bonus.js');
const AI = require('../js/ai.js');

const q = E.square;
const start = (extra) => new E.Game(E.fromFEN(E.START, { pool: 6, ...extra }));
const pos = (fen, extra) => new E.Game(E.fromFEN(fen + ' - - 0 1', extra));
const find = (g, k, ...sqs) => g.legal.find((a) => a.k === k &&
  sqs.every((n, i) => [a.from ?? a.sq, a.to ?? a.target, a.retreat][i] === q(n)));
const go = (g, k, ...sqs) => {
  const a = find(g, k, ...sqs);
  assert.ok(a, `${k} ${sqs} should be legal`);
  return g.play(a);
};
const at = (g, n) => g.state.board[q(n)];
const line = (g, text) => text.split(' ').forEach((m) => go(g, 'move', m.slice(0, 2), m.slice(2)));

test('pawns earn nothing on their own half of the center', () => {
  const g = start();
  line(g, 'e2e4 e7e5 a2a3 a7a6');
  assert.ok(!g.legal.some((a) => a.k === 'claim'));
  line(g, 'h2h3 d7d5 e4d5 a6a5');
  assert.ok(find(g, 'claim', 'd5'), 'a pawn that crossed may claim');
});

test('a knight claims after one full round, and claiming uses the turn', () => {
  const g = start();
  line(g, 'g1f3 a7a6 f3e5');
  assert.ok(!find(g, 'claim', 'e5'));
  line(g, 'a6a5');
  go(g, 'claim', 'e5');
  assert.equal(g.state.turn, 'b');
  assert.equal(g.state.pool, 5);
  assert.equal(g.state.hands.w.length, 1);
  line(g, 'a5a4');
  assert.ok(!find(g, 'claim', 'e5'), 'no second claim without leaving');
});

test('long-range pieces never earn a power-up', () => {
  const g = start();
  line(g, 'e2e3 a7a6 d1g4 a6a5 g4e4 a5a4');
  assert.equal(at(g, 'e4').hold, undefined);
});

test('a piece that overstays two turns is lost; leaving in time is safe', () => {
  const play = (last) => {
    const g = start();
    line(g, 'g1f3 a7a6 f3e5 a6a5');
    go(g, 'claim', 'e5');
    line(g, 'a5a4 h2h3 h7h6');
    assert.ok(at(g, 'e5'), 'still there after one turn');
    line(g, last);
    return g;
  };
  const stayed = play('h3h4');
  assert.equal(at(stayed, 'e5'), null);
  assert.deepEqual(stayed.state.lost.w, ['n']);
  assert.equal(at(play('e5f3'), 'f3').leaveBy, undefined);
});

test('an overstaying piece is spared while it shields its king from check', () => {
  const g = pos('4r2k/8/8/4N3/8/8/7P/4K3 w');
  g.state.board[q('e5')].leaveBy = 0;
  go(g, 'move', 'h2', 'h3');
  assert.ok(at(g, 'e5'));
});

test('an overstaying king forfeits a card instead', () => {
  const g = pos('7k/8/8/3K4/8/8/7P/8 w', { hands: { w: ['raid'], b: [] } });
  g.state.board[q('d5')].leaveBy = 0;
  go(g, 'move', 'h2', 'h3');
  assert.ok(at(g, 'd5'));
  assert.deepEqual(g.state.hands.w, []);
});

test('no claiming while in check, or once the pool is empty', () => {
  const fen = '4r2k/8/8/3N4/8/8/8/4K3 w';
  const g = pos(fen, { pool: 3, ply: 10 });
  g.state.board[q('d5')].hold = 8;
  g.refresh();
  assert.ok(!find(g, 'claim', 'd5'));
  const empty = pos('r6k/8/8/3N4/8/8/8/4K3 w', { pool: 0, ply: 10 });
  empty.state.board[q('d5')].hold = 8;
  empty.refresh();
  assert.ok(!find(empty, 'claim', 'd5'));
});

test('mountains stop sliders and limit them to one step', () => {
  const g = pos('7k/8/8/8/R7/8/8/7K w', { mountains: [q('c4')] });
  assert.ok(find(g, 'move', 'a4', 'c4'));
  assert.ok(!find(g, 'move', 'a4', 'd4'));
  const on = pos('7k/8/8/8/2R5/8/8/7K w', { mountains: [q('c4')] });
  assert.deepEqual(on.legal.filter((a) => a.from === q('c4')).map((a) => E.name(a.to)).sort(),
    ['b4', 'c3', 'c5', 'd4']);
  assert.ok(!E.isAttacked(on.state, q('c8'), 'w'));
});

test('new boards get four mirrored mountains outside the center', () => {
  for (let seed = 0; seed < 200; seed++) {
    const { mountains } = E.newGame({ seed });
    assert.equal(new Set(mountains).size, 4);
    for (const m of mountains) {
      assert.ok(!E.CENTER.includes(m) && E.rankOf(m) >= 2 && E.rankOf(m) <= 5);
      assert.ok(mountains.includes((7 - E.rankOf(m)) * 8 + E.fileOf(m)));
    }
  }
});

test('Fedayi Raid captures, then retreats to an open mountain behind the capture', () => {
  const raid = (fen, c, mountains) => pos(fen, {
    hands: { w: [], b: [], [c]: ['raid'] }, mountains: mountains.split(' ').filter(Boolean).map(q),
  });
  const options = (g) => g.legal.filter((a) => a.k === 'raid').map((a) => E.name(a.retreat)).sort().join(' ');
  const white = '7k/8/3p4/8/4N3/8/8/K7 w', black = '7k/8/8/4n3/8/3P4/8/K7 b';

  // Mountains beside or beyond the captured piece don't count, for either side.
  assert.equal(options(raid(white, 'w', 'c5 d5 e5 c6 e6 c7 d7 e7')), 'c5 d5 e5');
  assert.equal(options(raid(black, 'b', 'c4 d4 e4 c3 e3 c2 d2 e2')), 'c4 d4 e4');
  assert.equal(options(raid(white, 'w', '')), '', 'no mountain, no raid');
  assert.equal(options(raid('7k/8/3p4/3P4/4N3/8/8/K7 w', 'w', 'd5')), '', 'an occupied mountain is closed');
  assert.equal(options(raid('7k/8/p7/8/1N6/8/8/K7 w', 'w', 'h4 h5')), '', 'no wrapping around the board edge');

  const g = raid(white, 'w', 'c5');
  go(g, 'raid', 'e4', 'd6', 'c5');
  assert.equal(at(g, 'd6'), null);
  assert.equal(at(g, 'e4'), null);
  assert.equal(at(g, 'c5').t, 'n');
  assert.deepEqual(g.state.hands.w, []);
});

test('Mamikonian Push clears pawns and the pusher, but is blocked by pieces', () => {
  const g = pos('7k/8/8/4p3/4p3/4P3/8/K7 w', { hands: { w: ['push'], b: [] } });
  go(g, 'push', 'e3');
  assert.equal(g.state.board.filter(Boolean).length, 2);
  const blocked = pos('7k/8/8/4n3/4p3/4P3/8/K7 w', { hands: { w: ['push'], b: [] } });
  assert.ok(!find(blocked, 'push', 'e3'));
});

test('Illuminator needs the bishop in place for a turn, then flips the pawn', () => {
  const g = pos('7k/p7/8/4p3/8/8/5B2/K7 w', { hands: { w: ['convert'], b: [] } });
  line(g, 'f2g3 a7a6');
  assert.ok(!g.legal.some((a) => a.k === 'convert'));
  line(g, 'g3f4 a6a5');
  go(g, 'convert', 'f4', 'e5');
  assert.equal(at(g, 'e5').c, 'w');
  line(g, 'h8g8 e5e6');
});

test('Illuminator does not work on a pawn that has only just arrived', () => {
  const g = pos('7k/4p3/8/8/5B2/8/8/K7 w', { hands: { w: ['convert'], b: [] } });
  go(g, 'move', 'a1', 'a2');
  go(g, 'move', 'e7', 'e5');
  assert.ok(!g.legal.some((a) => a.k === 'convert'));
});

test("Mountain Ram's Defense is free and protects for exactly two enemy turns", () => {
  const g = pos('r6k/8/8/8/R7/8/8/7K w', { hands: { w: ['shield'], b: [] } });
  go(g, 'shield', 'a4');
  assert.equal(g.state.turn, 'w');
  line(g, 'h1h2');
  assert.ok(!find(g, 'move', 'a8', 'a4'));
  line(g, 'h8h7 h2h1');
  assert.ok(!find(g, 'move', 'a8', 'a4'));
  line(g, 'h7h8 h1h2');
  assert.ok(find(g, 'move', 'a8', 'a4'));
});

test("Mountain Ram's Defense ends when the piece moves, by a move or a Caravan step", () => {
  const hands = { w: ['shield', 'step'], b: [] };
  const sameTurn = pos('r6k/8/8/8/R7/8/8/7K w', { hands });
  go(sameTurn, 'shield', 'a4');
  line(sameTurn, 'a4a5');
  assert.ok(find(sameTurn, 'move', 'a8', 'a5'));
  const later = pos('r6k/8/8/8/R7/8/8/7K w', { hands });
  go(later, 'shield', 'a4');
  line(later, 'h1h2 h8h7 a4a5');
  assert.ok(find(later, 'move', 'a8', 'a5'));
  const step = pos('r6k/8/8/8/R7/8/8/7K w', { hands });
  go(step, 'shield', 'a4');
  go(step, 'step', 'a4', 'a5');
  line(step, 'h1h2');
  assert.ok(find(step, 'move', 'a8', 'a5'));
});

test('a card that answers the threat prevents checkmate; a shield does not', () => {
  const mate = '6k1/8/8/8/8/8/4NPPP/3r2K1 w';
  const holding = (...w) => pos(mate, { hands: { w, b: [] } });
  assert.equal(pos(mate).result.why, 'checkmate');
  assert.equal(holding('shield').result.why, 'checkmate');
  const saved = holding('step'); // the knight steps in front of the rook
  assert.equal(saved.result, null);
  assert.ok(saved.legal.every((a) => a.k === 'step'));
});

test('Caravan gives an extra step, then a normal move, and may not give check', () => {
  const g = pos('4k3/8/8/8/8/8/3R4/K7 w', { hands: { w: ['step'], b: [] } });
  assert.ok(!find(g, 'step', 'd2', 'e2'), 'would give check');
  const near = pos('7k/8/8/8/8/2p5/3R4/K7 w', { hands: { w: ['step'], b: [] } });
  assert.ok(find(near, 'step', 'd2', 'd3') && !find(near, 'step', 'd2', 'c3'), 'a step never captures');
  go(g, 'step', 'd2', 'c3');
  assert.equal(g.state.turn, 'w');
  line(g, 'c3c8');
  assert.equal(g.state.turn, 'b');
});

test('bonuses: collected by the loser, destroyed by the winner', () => {
  const bonus = (side, type) => ({ bonuses: [{ sq: q('b3'), type, side, expires: 99 }], lost: { w: ['p'], b: [] } });
  const fen = '3q3k/8/8/8/8/8/R6P/1R5K w';
  const seed = pos(fen, bonus('w', 'seed'));
  go(seed, 'move', 'b1', 'b3');
  assert.equal(seed.state.board.filter((p) => p && p.t === 'p' && p.c === 'w').length, 2);
  const vahan = pos(fen, bonus('w', 'vahan'));
  go(vahan, 'move', 'b1', 'b3');
  assert.ok(E.isShielded(vahan.state, at(vahan, 'b3')));
  const caravan = pos(fen, bonus('w', 'caravan'));
  go(caravan, 'move', 'b1', 'b3');
  assert.deepEqual(caravan.state.hands.w, ['step']);
  const denied = pos(fen, bonus('b', 'caravan'));
  go(denied, 'move', 'b1', 'b3');
  assert.deepEqual(denied.state.hands, { w: [], b: [] });
  assert.equal(denied.state.bonuses.length, 0);
});

test('look-ahead cannot tell which bonus is hidden on a square', () => {
  const peek = (type) => {
    const g = pos('3q3k/8/8/8/8/8/R6P/1R5K w', {
      bonuses: [{ sq: q('b3'), type, side: 'w', expires: 99 }], lost: { w: ['p'], b: [] },
    });
    const { board, hands } = E.apply(g.state, find(g, 'move', 'b1', 'b3'), { sim: true });
    return JSON.stringify([board, hands]);
  };
  assert.equal(peek('vahan'), peek('caravan'));
  assert.equal(peek('seed'), peek('caravan'));
});

test('a Caravan step onto a hidden Seed never returns a pawn that gives check', () => {
  const g = pos('8/8/8/8/8/N3k3/8/7K w', {
    hands: { w: ['step'], b: [] }, lost: { w: ['p'], b: [] },
    bonuses: [{ sq: q('a4'), type: 'seed', side: 'w', expires: 99 }],
  });
  for (const f of 'abceg') g.state.board[q(f + '2')] = { id: 90 + f.charCodeAt(0), t: 'n', c: 'b' };
  g.state.board[q('h2')] = { id: 80, t: 'p', c: 'w' };
  g.refresh();
  go(g, 'step', 'a3', 'a4'); // d2 and f2 are the only open squares, and both would give check
  assert.ok(!E.inCheck(g.state, 'b'));
  assert.deepEqual(g.state.hands.w, ['step']);
});

const holding = (...cards) => ({ w: cards, b: [] });

test("Tigran's March moves the queen like a knight, once", () => {
  const g = pos('7k/8/2p1P3/1r6/3Q4/8/8/K7 w', { hands: holding('march') });
  const to = g.legal.filter((a) => a.k === 'march').map((a) => E.name(a.to)).sort().join(' ');
  assert.equal(to, 'b3 b5 c2 c6 e2 f3 f5', 'not onto its own pawn on e6');
  go(g, 'march', 'd4', 'b5');
  assert.equal(at(g, 'b5').t, 'q');
  assert.deepEqual(g.state.lost.b, ['r']);
  assert.deepEqual(g.state.hands.w, []);
});

test('Cilician Passage swaps king and rook, but not in check or into check', () => {
  const g = new E.Game(E.fromFEN('7k/1R6/8/8/8/8/8/4K2R w K - 0 1', { hands: holding('swap') }));
  go(g, 'swap', 'e1', 'b7');
  assert.equal(at(g, 'b7').t, 'k');
  assert.equal(at(g, 'e1').t, 'r');
  assert.equal(g.state.castle, 0);
  assert.equal(g.state.turn, 'b');
  const swaps = (fen) => pos(fen, { hands: holding('swap') }).legal.some((a) => a.k === 'swap');
  assert.ok(!swaps('4r2k/1R6/8/8/8/8/8/4K3 w'), 'in check');
  assert.ok(!swaps('1r5k/1R6/8/8/8/8/8/4K3 w'), 'into check');
});

test('Ararat Pass ignores mountains for three more turns, for its owner only', () => {
  const g = pos('r6k/8/8/8/8/8/7P/1R5K w', { hands: holding('pass'), mountains: [q('a5'), q('b4')] });
  assert.ok(!find(g, 'move', 'b1', 'b7'));
  go(g, 'pass');
  assert.ok(!find(g, 'move', 'a8', 'a2'));
  line(g, 'h8g8');
  for (const moves of ['h2h3 g8h8', 'h3h4 h8g8', 'h4h5 g8h8']) {
    assert.ok(find(g, 'move', 'b1', 'b7'));
    line(g, moves);
  }
  assert.ok(!find(g, 'move', 'b1', 'b7'));

  const check = pos('k7/8/8/8/8/8/8/R6K w', { hands: holding('pass'), mountains: [q('a4')] });
  go(check, 'pass');
  assert.ok(E.inCheck(check.state, 'b'));
  assert.ok(check.legal.every((a) => E.fileOf(a.to) !== 0), 'the king must leave the file');

  const on = pos('7k/8/8/8/R7/8/8/7K w', { hands: holding('pass'), mountains: [q('a4')] });
  assert.ok(!find(on, 'move', 'a4', 'a7'));
  go(on, 'pass');
  line(on, 'h8g8');
  assert.ok(find(on, 'move', 'a4', 'a7'), 'also when starting on a mountain');
});

test('Vishap Stone closes a square for five enemy turns', () => {
  const g = pos('4r2k/8/8/8/8/8/8/K7 w', { hands: holding('vishap') });
  assert.ok(!find(g, 'vishap', 'e8'), 'only on empty squares');
  go(g, 'vishap', 'e5');
  for (const moves of ['h8g8 a1b1', 'g8h8 b1a1', 'h8g8 a1b1', 'g8h8 b1a1', 'h8g8 a1b1']) {
    assert.ok(!find(g, 'move', 'e8', 'e5'));
    assert.ok(find(g, 'move', 'e8', 'e4'), 'sliding past is fine');
    line(g, moves);
  }
  assert.ok(find(g, 'move', 'e8', 'e5'));
});

test('a Vishap Stone never protects a piece, and also stops castling, raids and steps', () => {
  const g = pos('4r2k/8/8/8/8/8/8/K3R3 w', { hands: holding('vishap') });
  go(g, 'vishap', 'e5');
  line(g, 'h8g8 e1e5');
  assert.equal(g.state.stones.length, 0);
  assert.ok(find(g, 'move', 'e8', 'e5'));

  const stone = (sq) => [{ sq: q(sq), side: 'b', expires: 10 }];
  for (const sq of ['f1', 'g1']) {
    const castle = new E.Game(E.fromFEN('7k/8/8/8/8/8/8/4K2R w K - 0 1', { stones: stone(sq) }));
    assert.ok(!castle.legal.some((a) => a.castle), sq);
  }
  const raid = pos('7k/8/3p4/8/4N3/8/8/K7 w', { hands: holding('raid', 'step'), mountains: [q('c5')], stones: stone('c5') });
  assert.ok(!raid.legal.some((a) => a.k === 'raid'));
  const step = pos('7k/8/8/8/4N3/8/7P/K7 w', { hands: holding('step'), stones: stone('e5') });
  assert.ok(find(step, 'step', 'e4', 'd5') && !find(step, 'step', 'e4', 'e5'));
});

test('stronger cards are drawn less often', () => {
  const counts = Object.fromEntries(E.CARDS.map((card) => [card, 0])), n = 20000;
  const g = pos('7k/8/8/3N4/8/8/P7/K1BQR3 w', { pool: 1, ply: 10 });
  g.state.board[q('d5')].hold = 8;
  g.refresh();
  const claim = find(g, 'claim', 'd5');
  for (let rng = 0; rng < n; rng++) counts[E.apply({ ...g.state, rng: rng * 7919 }, claim).hands.w[0]]++;
  for (const [card, weight] of Object.entries({ shield: 5, convert: 4, raid: 5, push: 8, march: 4, swap: 7, pass: 7, vishap: 6 })) {
    assert.ok(Math.abs(E.drawChance(card) - weight / 46) < 1e-9);
    assert.ok(Math.abs(counts[card] / n - weight / 46) < 0.015, `${card}: ${counts[card]}`);
  }
});

test('bonus algorithm helps only a side that is behind, on squares it reaches first', () => {
  const even = E.fromFEN(E.START, { full: 10, ply: 20 });
  B.update(even);
  assert.equal(even.bonuses.length, 0);
  const s = E.fromFEN('rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 10', { ply: 20 });
  B.update(s);
  assert.ok(s.bonuses.length > 0 && s.bonuses.every((b) => b.side === 'b'));
  for (const r of B.rankSquares(s, 'b')) assert.ok(r.far >= r.near && r.far >= 2);
});

test('random games keep every invariant', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 60; seed++) {
    const g = new E.Game(E.newGame({ seed }));
    const rnd = { rng: seed };
    for (let i = 0; i < 160 && !g.result; i++) {
      // Prefer variant actions so they are exercised often.
      const special = g.legal.filter((a) => a.k !== 'move');
      const a = E.pick(rnd, special.length && E.random(rnd) < 0.5 ? special : g.legal);
      const before = g.state, mover = before.turn;
      g.play(a);
      seen.add(a.k);
      const s = g.state;
      s.events.forEach((e) => seen.add(e.e));
      assert.ok(E.findKing(s, 'w') >= 0 && E.findKing(s, 'b') >= 0);
      assert.ok(!E.inCheck(s, E.other(s.turn)), 'side not to move is never in check');
      assert.ok(s.pool >= 0 && !s.hands.w.concat(s.hands.b).includes('unknown'));
      assert.ok(s.board.every((p, sq) => !p || p.t !== 'p' || (sq > 7 && sq < 56)));
      assert.equal(s.turn, a.k === 'shield' || a.k === 'step' ? mover : E.other(mover));
    }
  }
  for (const k of ['move', 'claim', 'raid', 'push', 'convert', 'shield', 'step', 'march', 'swap', 'pass', 'vishap',
    'overstay', 'spawn', 'bonus', 'denied']) assert.ok(seen.has(k), 'never exercised: ' + k);
});

test('undo restores the game and cannot re-roll a drawn card', () => {
  const g = new E.Game(E.newGame({ seed: 5 }));
  g.state.mountains.length = 0;
  g.refresh();
  line(g, 'g1f3 a7a6 f3e5 a6a5');
  const first = go(g, 'claim', 'e5').hands.w[0];
  g.undo();
  assert.equal(g.state.pool, 6);
  assert.equal(go(g, 'claim', 'e5').hands.w[0], first);
});

test('computer finds mate in one, takes a free queen, and plays full games legally', () => {
  const mate = pos('6k1/5ppp/8/8/8/8/8/K3R3 w');
  assert.equal(AI.choose(mate.state, mate.legal, 'medium').to, q('e8'));
  const queen = pos('3q3k/8/8/8/8/8/8/K2R4 w');
  assert.equal(AI.choose(queen.state, queen.legal, 'medium').to, q('d8'));
  for (let seed = 1; seed <= 2; seed++) {
    const g = new E.Game(E.newGame({ seed }));
    for (let i = 0; i < 80 && !g.result; i++) g.play(AI.choose(g.state, g.legal, 'easy'));
  }
});
