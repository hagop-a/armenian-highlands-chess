// Standard chess check: counts every legal line to a fixed depth ("perft") and
// compares with published totals. Covers castling, en passant, pins and promotion.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../js/engine.js');

function perft(s, depth) {
  let n = 0;
  for (const a of E.turnActions(s)) {
    const next = E.apply(s, a, { sim: true });
    if (next) n += depth === 1 ? 1 : perft(next, depth - 1);
  }
  return n;
}
const CASES = [
  ['start', E.START, [20, 400, 8902, 197281]],
  ['castling and pins', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
  ['en passant pins', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
  ['promotions', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]],
];
for (const [label, fen, counts] of CASES) {
  test('perft: ' + label, () => {
    counts.forEach((n, i) => assert.equal(perft(E.fromFEN(fen), i + 1), n, 'depth ' + (i + 1)));
  });
}
