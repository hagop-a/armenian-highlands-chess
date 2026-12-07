const test = require('node:test');
const assert = require('node:assert/strict');
const { Clock, format } = require('../js/clock.js');

test('clock counts down one side at a time and adds seconds after each turn', () => {
  const k = new Clock('3+2');
  assert.deepEqual(k.times(5000), { w: 180000, b: 180000 }, 'nothing runs before the first move');
  k.endTurn('w', 10000);
  assert.deepEqual(k.times(14000), { w: 182000, b: 176000 });
  k.endTurn('b', 14000);
  assert.deepEqual(k.times(15000), { w: 181000, b: 178000 });
  k.stop(15000);
  assert.deepEqual(k.times(99000), { w: 181000, b: 178000 });
});

test('clock never goes below zero, and can be put back for undo', () => {
  const k = new Clock('10+0');
  k.run('b', 0);
  const before = k.times(1000);
  assert.equal(k.left('b', 1e9), 0);
  k.restore(before);
  assert.deepEqual(k.times(1e9), { w: 600000, b: 599000 });
});

test('clock display', () => {
  assert.deepEqual([900000, 61000, 10000, 9999, 450, 0].map(format),
    ['15:00', '1:01', '0:10', '0:09.9', '0:00.4', '0:00.0']);
});
