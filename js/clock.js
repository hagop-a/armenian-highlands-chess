/*
 * Chess clock for two people on one screen. Times are in milliseconds, and the
 * caller passes in the current time, so this has no timers of its own.
 */
(function (root) {
  'use strict';

  class Clock {
    // `control` is minutes plus seconds gained per turn, e.g. '3+2'.
    constructor(control) {
      const [minutes, seconds] = control.split('+').map(Number);
      this.gain = seconds * 1000;
      this.banked = { w: minutes * 60000, b: minutes * 60000 };
      this.running = null; // whose time is going down
      this.since = 0;
    }
    left(c, now) {
      return Math.max(0, this.banked[c] - (this.running === c ? now - this.since : 0));
    }
    stop(now) {
      if (this.running) this.banked[this.running] = this.left(this.running, now);
      this.running = null;
    }
    run(c, now) {
      this.stop(now);
      this.running = c;
      this.since = now;
    }
    // c has finished a turn: they gain their seconds and the other side's time starts.
    endTurn(c, now) {
      this.stop(now);
      this.banked[c] += this.gain;
      this.run(c === 'w' ? 'b' : 'w', now);
    }
    times(now) { return { w: this.left('w', now), b: this.left('b', now) }; }
    restore(times) { this.running = null; this.banked = { w: times.w, b: times.b }; }
  }

  // 3:00, or 0:09.4 in the last ten seconds.
  function format(ms) {
    if (ms < 10000) return '0:0' + (Math.floor(ms / 100) / 10).toFixed(1);
    const s = Math.ceil(ms / 1000);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  root.PUC = root.PUC || {};
  root.PUC.clock = { Clock, format };
  if (typeof module !== 'undefined') module.exports = root.PUC.clock;
})(typeof window !== 'undefined' ? window : globalThis);
