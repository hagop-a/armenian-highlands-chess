/*
 * Connects two devices for an online game. The site needs no server of its own:
 * the public PeerJS service introduces the two browsers using the game code, then
 * they talk to each other directly. This file only handles the connection; ui.js
 * decides what the messages mean.
 *
 * Phones drop connections whenever the screen locks or the player switches apps, so
 * a Link never gives up: the host keeps its code registered and the guest keeps
 * calling it until close(). Every new connection starts with a handshake (the guest's
 * hello, then the host's welcome) that brings both sides to the same position.
 */
(function (root) {
  'use strict';

  const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // none that look alike: 0 O 1 I L
  const CODE_LENGTH = 6;
  const PREFIX = 'armenian-highlands-chess-';
  const PING = 2000, SILENCE = 9000, RETRY = 3000, PATIENCE = 12000;

  const randomText = (length) => Array.from(crypto.getRandomValues(new Uint32Array(length)),
    (n) => LETTERS[n % LETTERS.length]).join('');
  const makeCode = () => randomText(CODE_LENGTH);
  // What the player typed as a code, or '' if it can't be one.
  function cleanCode(text) {
    const code = text.toUpperCase().replace(/[\s-]/g, '');
    return code.length === CODE_LENGTH && [...code].every((ch) => LETTERS.includes(ch)) ? code : '';
  }

  /*
   * options: role ('host' or 'guest'), code, key (keeps the host's claim to its code),
   *   hello()         guest: the first message to send
   *   welcome(hello)  host: returns { ok, reply }
   *   welcomed(reply) guest: returns true if the game can go on
   *   up(), down(), message(m), problem('service' | 'not-found' | 'ready')
   */
  class Link {
    constructor(options) {
      this.o = options;
      this.conn = null;    // the live connection, after the handshake
      this.calling = null; // guest: a connection still being set up
      this.hiddenAt = 0;
      this.onVisibility = () => this.visibility();
      document.addEventListener('visibilitychange', this.onVisibility);
      this.timer = setInterval(() => this.tick(), 1000);
      this.open();
    }

    open() {
      if (this.peer) this.peer.destroy();
      this.drop();
      this.calling = null;
      this.checkAt = 0;
      this.ready = false;
      this.openedAt = Date.now();
      this.retryAt = 0;
      const { role, code, key } = this.o;
      const peer = role === 'host' ? new root.Peer(PREFIX + code, { token: key }) : new root.Peer();
      this.peer = peer;
      const current = (f) => (x) => { if (this.peer === peer) f(x); };
      peer.on('open', current(() => { this.ready = true; this.o.problem('ready'); this.tick(); }));
      peer.on('connection', current((c) => this.answer(c)));
      peer.on('disconnected', current(() => { this.ready = false; this.openedAt = Date.now() - PATIENCE + RETRY; }));
      peer.on('error', current((e) => {
        this.calling = null;
        this.retryAt = Date.now() + RETRY;
        if (e.type === 'peer-unavailable') { this.o.problem('not-found'); return; }
        if (this.conn) return;
        this.ready = false;
        this.openedAt = Date.now() - PATIENCE + RETRY;
        this.o.problem('service');
      }));
    }

    tick() {
      const now = Date.now();
      if (this.conn && now - this.heard > SILENCE) this.drop();
      if (this.conn && now - this.pinged >= PING) { this.pinged = now; this.send({ k: 'ping' }); }
      // After a spell in the background the service may have forgotten us without saying so.
      if (this.checkAt && now > this.checkAt) {
        const alive = this.conn && this.heard > this.checkAt - RETRY;
        this.checkAt = 0;
        if (!alive) { this.open(); return; }
      }
      if (!this.ready && now - this.openedAt > PATIENCE) {
        // Losing the matchmaking service doesn't affect two devices already talking.
        if (!this.conn) this.open();
        else if (this.peer.disconnected && !this.peer.destroyed) { this.openedAt = now; this.peer.reconnect(); }
        return;
      }
      if (this.o.role === 'guest' && this.ready && !this.conn && now >= this.retryAt &&
          (!this.calling || now - this.calledAt > PATIENCE)) this.call();
    }

    visibility() {
      if (document.hidden) { this.hiddenAt = Date.now(); return; }
      if (this.hiddenAt && Date.now() - this.hiddenAt > 4000) this.checkAt = Date.now() + RETRY;
      this.hiddenAt = 0;
    }

    call() {
      if (this.calling) this.calling.close();
      const c = this.peer.connect(PREFIX + this.o.code, { reliable: true });
      this.calling = c;
      this.calledAt = Date.now();
      c.on('open', () => { if (this.calling === c) c.send(JSON.stringify(this.o.hello())); });
      this.listen(c, (reply) => {
        if (this.calling !== c) return;
        this.calling = null;
        if (this.o.welcomed(reply)) this.connected(c); else c.close();
      });
    }

    answer(c) {
      this.listen(c, (hello) => {
        const { ok, reply } = this.o.welcome(hello);
        c.send(JSON.stringify(reply));
        if (ok) this.connected(c); else setTimeout(() => c.close(), 1000);
      });
    }

    // The first message on a connection is the handshake; the rest go to the game.
    listen(c, handshake) {
      let greeted = false;
      c.on('data', (text) => {
        let m;
        try { m = JSON.parse(text); } catch (err) { return; }
        if (!m || typeof m !== 'object') return;
        if (!greeted) { greeted = true; handshake(m); return; }
        if (this.conn !== c) return;
        this.heard = Date.now();
        if (m.k !== 'ping') this.o.message(m);
      });
      const ended = () => {
        if (this.conn === c) this.drop();
        if (this.calling === c) { this.calling = null; this.retryAt = Date.now() + RETRY; }
      };
      c.on('close', ended);
      c.on('error', ended);
    }

    connected(c) {
      const old = this.conn;
      this.conn = c;
      this.heard = this.pinged = Date.now();
      if (old) old.close();
      this.o.up();
    }

    drop() {
      const c = this.conn;
      if (!c) return;
      this.conn = null;
      this.retryAt = 0;
      c.close();
      this.o.down();
    }

    send(m) { if (this.conn) this.conn.send(JSON.stringify(m)); }

    close() {
      clearInterval(this.timer);
      document.removeEventListener('visibilitychange', this.onVisibility);
      const peer = this.peer;
      if (!peer) return;
      this.peer = this.conn = this.calling = null;
      peer.destroy();
    }
  }

  root.PUC = root.PUC || {};
  root.PUC.online = { Link, makeCode, cleanCode, randomText };
  if (typeof module !== 'undefined') module.exports = root.PUC.online;
})(typeof window !== 'undefined' ? window : globalThis);
