const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const P = require('../js/practice.js');

const q = E.square;
const load = (id) => new E.Game(P.build(P.POSITIONS.find((p) => p.id === id)));
const find = (g, k, ...sqs) => g.legal.find((a) => a.k === k &&
  sqs.every((n, i) => [a.from ?? a.sq, a.to ?? a.target, a.retreat][i] === q(n)));
const go = (g, k, ...sqs) => {
  const a = find(g, k, ...sqs);
  assert.ok(a, `${k} ${sqs} should be legal`);
  g.play(a);
};
const line = (g, text) => text.split(' ').forEach((m) => go(g, 'move', m.slice(0, 2), m.slice(2)));

// Each test follows the instructions shown to the player.
test('practice: Fedayi Raid', () => {
  const g = load('raid');
  assert.deepEqual(g.legal.filter((a) => a.k === 'raid').map((a) => E.name(a.to) + E.name(a.retreat)).sort(), ['b6a5', 'b6c5']);
  assert.ok(find(g, 'move', 'd5', 'c7'));
  go(g, 'raid', 'd5', 'b6', 'c5');
});

test('practice: Mamikonian Push', () => {
  const g = load('push');
  assert.ok(!find(g, 'push', 'a4'));
  go(g, 'push', 'd4');
  line(g, 'a6b4 d1d8');
  assert.equal(g.result.why, 'checkmate');
});

test('practice: Illuminator', () => {
  for (const [pawn, to] of [['a7', 'a8'], ['c7', 'c8']]) {
    const g = load('convert');
    go(g, 'convert', 'b7', pawn);
    line(g, 'h7h6 ' + pawn + to);
  }
});

test('practice: Mountain Ram’s Defense', () => {
  const g = load('shield');
  go(g, 'shield', 'e5');
  for (const moves of ['h2h3 g8h7', 'h3h4 h7g8']) {
    line(g, moves.slice(0, 4));
    assert.ok(!find(g, 'move', 'd6', 'e5'));
    line(g, moves.slice(5));
  }
  line(g, 'g2g3 d6e5');

  const moved = load('shield');
  go(moved, 'shield', 'e5');
  line(moved, 'e5g6 f7g6');
});

test('practice: Tigran’s March', () => {
  const g = load('march');
  assert.ok(!find(g, 'move', 'f5', 'd6'));
  go(g, 'march', 'f5', 'd6');
  assert.deepEqual(g.state.lost.b, ['r']);
});

test('practice: Cilician Passage', () => {
  const g = load('swap');
  go(g, 'swap', 'g1', 'b7');
  line(g, 'g7f6 b7a8');
});

test('practice: Ararat Pass', () => {
  const g = load('pass');
  assert.ok(find(g, 'move', 'a1', 'a4') && !find(g, 'move', 'a1', 'a5'));
  go(g, 'pass');
  line(g, 'h7h6 a1a7');
});

test('practice: Vishap Stone', () => {
  const g = load('vishap');
  go(g, 'vishap', 'h7');
  line(g, 'a7a6 d1d8');
  assert.equal(g.result.why, 'checkmate');
  for (const reply of ['f7f6', 'g7g6']) {
    const other = load('vishap');
    go(other, 'vishap', 'h7');
    line(other, reply + ' d1d8');
    assert.equal(other.result, null);
  }
});

test('practice: bonuses', () => {
  const vahan = load('vahan');
  line(vahan, 'c3b5');
  assert.ok(!find(vahan, 'move', 'a6', 'b5'));
  line(vahan, 'g8f8 h3h4 a6b5');

  const seed = load('seed');
  line(seed, 'c3b5');
  assert.equal(seed.state.board[q('e2')].t, 'p');

  const caravan = load('caravan');
  line(caravan, 'c3b5 g8f8');
  go(caravan, 'step', 'b5', 'b6');
  line(caravan, 'h3h4');
});
