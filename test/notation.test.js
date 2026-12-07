const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const notation = require('../js/notation.js');

const q = E.square;
function write(fen, k, squares, extra, promo) {
  const s = E.fromFEN(fen, extra), want = squares.split(' ').map(q);
  const a = E.legalActions(s).find((x) => x.k === k && (!promo || x.promo === promo) &&
    want.every((sq, i) => [x.from ?? x.sq, x.to ?? x.target, x.retreat][i] === sq));
  assert.ok(a, `${k} ${squares} should be legal`);
  const n = notation(s, a, E.apply(s, a));
  return n.piece.toUpperCase() + n.text + (n.promo && '=' + n.promo.toUpperCase()) + n.check;
}

test('notation for normal moves', () => {
  assert.equal(write(E.START, 'move', 'e2 e4'), 'e4');
  assert.equal(write(E.START, 'move', 'g1 f3'), 'Nf3');
  assert.equal(write('4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1', 'move', 'e4 d5'), 'exd5');
  assert.equal(write('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', 'move', 'e5 d6'), 'exd6');
  assert.equal(write('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1', 'move', 'e1 g1'), 'O-O');
  assert.equal(write('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1', 'move', 'e1 c1'), 'O-O-O');
  assert.equal(write('k7/4P3/8/8/8/8/8/4K3 w - - 0 1', 'move', 'e7 e8', {}, 'q'), 'e8=Q+');
  assert.equal(write('6k1/5ppp/8/8/8/8/8/K3R3 w - - 0 1', 'move', 'e1 e8'), 'Re8#');
});

test('notation says which piece moved when two could', () => {
  assert.equal(write('4k3/8/8/8/8/8/3P4/1N2K1N1 w - - 0 1', 'move', 'g1 f3'), 'Nf3');
  assert.equal(write('4k3/8/8/8/8/5N2/8/1N2K3 w - - 0 1', 'move', 'b1 d2'), 'Nbd2');
  assert.equal(write('7k/8/8/R7/8/8/8/R3K3 w - - 0 1', 'move', 'a1 a3'), 'R1a3');
  assert.equal(write('4r2k/8/8/8/8/5N2/4N3/4K3 w - - 0 1', 'move', 'f3 d4'), 'Nd4', 'a pinned knight is no rival');
});

test('notation for power-ups', () => {
  const hand = (card) => ({ hands: { w: [card], b: [] } });
  assert.equal(write('7k/8/3p4/8/4N3/8/8/K7 w - - 0 1', 'raid', 'e4 d6 c5', { ...hand('raid'), mountains: [q('c5')] }), 'Nxd6 → c5');
  assert.equal(write('7k/8/8/4p3/8/4P3/8/K7 w - - 0 1', 'push', 'e3', hand('push')), 'e3');
  assert.equal(write('7k/8/2p5/8/3Q4/8/8/K7 w - - 0 1', 'march', 'd4 c6', hand('march')), 'Qxc6');
  assert.equal(write('7k/1R6/8/8/8/8/8/4K3 w - - 0 1', 'swap', 'e1 b7', hand('swap')), 'Ke1 ↔ b7');
  assert.equal(write('7k/8/8/8/8/8/7P/K7 w - - 0 1', 'vishap', 'e5', hand('vishap')), 'e5');
  assert.equal(write('7k/8/8/8/4N3/8/8/K7 w - - 0 1', 'shield', 'e4', hand('shield')), 'Ne4');
  assert.equal(write('7k/8/8/8/4N3/8/8/K7 w - - 0 1', 'step', 'e4 e5', hand('step')), 'Ne4 → e5');
});
