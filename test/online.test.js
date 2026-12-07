const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
require('../js/bonus.js');
const O = require('../js/online.js');

test('game codes are easy to type, and typing mistakes are caught', () => {
  for (let i = 0; i < 200; i++) assert.match(O.makeCode(), /^[A-HJKMNP-Z2-9]{6}$/);
  assert.equal(O.cleanCode(' abc-d23 '), 'ABCD23');
  for (const bad of ['', 'ABC', 'ABCD234', 'ABCD2O', 'ABCD2!']) assert.equal(O.cleanCode(bad), '');
});

// Online play sends only the seed and the actions, so both devices must agree on
// everything random: mountains, drawn cards and bonuses.
test('two devices with the same seed and actions reach the same position', () => {
  for (let seed = 1; seed <= 15; seed++) {
    const a = new E.Game(E.newGame({ seed, pool: 6 })), b = new E.Game(E.newGame({ seed, pool: 6 }));
    const rnd = { rng: seed };
    for (let i = 0; i < 150 && !a.result; i++) {
      const special = a.legal.filter((x) => x.k !== 'move');
      const action = E.pick(rnd, special.length && E.random(rnd) < 0.5 ? special : a.legal);
      a.play(action);
      b.play(JSON.parse(JSON.stringify(action)));
    }
    assert.deepEqual(a.state, b.state);
    assert.deepEqual(a.result, b.result);
  }
});
