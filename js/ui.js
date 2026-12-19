/*
 * Browser interface. Every action is a short path of clicks (from, to, ...), so
 * moves and cards share one selection system: see clickPath().
 */
(function () {
  'use strict';
  const { engine: E, ai: AI, clock: C, online: O, notation } = window.PUC;
  const $ = (id) => document.getElementById(id);

  const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
  const PIECE = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
  const SIDE = { w: 'White', b: 'Black' };
  const OUTLINE = { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' };
  const glyph = (t) => GLYPH[t] + '︎'; // force text style, not emoji

  const CARD = {
    raid: {
      name: 'Fedayi Raid',
      text: 'A knight captures a piece, then retreats to an empty mountain one square behind it, straight or diagonally, toward your side. Without one, you can’t raid. Uses your turn.',
      lore: 'The fedayi were Armenian irregular fighters of the late 19th and early 20th centuries who often sheltered in the mountains.',
      steps: ['Choose a knight that can raid.', 'Choose the piece to capture.', 'Choose the mountain to retreat to.'],
    },
    push: {
      name: 'Mamikonian Push',
      text: 'A pawn charges two squares forward, destroying any pawns in its path, and is sacrificed. Other pieces block it. Uses your turn.',
      lore: 'Vardan Mamikonian, commander of the Armenian forces, died at the Battle of Avarayr in 451.',
      steps: ['Choose the pawn to sacrifice.'],
    },
    convert: {
      name: 'Illuminator',
      text: 'A bishop that has stood next to an enemy pawn since your last turn converts it to your side. Uses your turn.',
      lore: 'Gregory the Illuminator converted King Tiridates III in the early 4th century, and Armenia adopted Christianity as its state religion.',
      steps: ['Choose a bishop that has been next to an enemy pawn for a turn.', 'Choose the pawn to convert.'],
    },
    shield: {
      name: 'Mountain Ram’s Defense',
      text: 'Before your move, choose one of your pieces, not the king. It can’t be captured, converted or destroyed by a Push for your opponent’s next two turns. Protection ends if the piece moves, even this turn. Free: you still move.',
      lore: 'The Armenian mouflon, a wild mountain ram, still roams the rocky slopes of the Armenian Highlands.',
      steps: ['Choose the piece to protect, then move a different one.'],
    },
    march: {
      name: 'Tigran’s March',
      text: 'Your queen moves or captures like a knight, once. Uses your turn.',
      lore: 'Under Tigranes the Great, who ruled from 95 to 55 BC, Armenia was briefly the strongest state in the Roman East.',
      steps: ['Choose your queen.', 'Choose a square a knight’s jump away.'],
    },
    swap: {
      name: 'Cilician Passage',
      text: 'Your king swaps places with one of your rooks, anywhere on the board. You can’t use it while in check, or to move into check. Uses your turn.',
      lore: 'Armenians displaced by invasions built a new state in Cilicia, on the Mediterranean coast. It became a kingdom around 1198.',
      steps: ['Choose your king.', 'Choose the rook to swap with.'],
    },
    pass: {
      name: 'Ararat Pass',
      text: 'Your bishops, rooks and queens ignore mountains until the end of your third turn after this one. They can also give check across mountains. Uses your turn.',
      lore: 'Mount Ararat is sacred to Armenians and traditionally linked to Noah’s Ark.',
      steps: ['Press “Play Ararat Pass” to use it.'],
    },
    vishap: {
      name: 'Vishap Stone',
      text: 'Place a stone on any empty square. Enemy pieces can’t land there for their next five turns, but can slide or jump past. If one of your own pieces lands there, the stone is removed. Uses your turn.',
      lore: 'Vishaps, or “dragon stones”, are prehistoric carved monuments found in the high pastures of the Armenian Highlands.',
      steps: ['Choose an empty square.'],
    },
    step: {
      name: 'Caravan',
      text: 'One of your pieces, not the king, takes an extra step to an empty neighboring square. The step can’t capture or give check. Free: you still make your normal move, which can.',
      steps: ['Choose a piece to step with.', 'Choose an empty square next to it.'],
    },
  };
  const BONUS = {
    vahan: { name: 'Vahan', text: 'The piece that landed on it can’t be captured on your opponent’s next turn. Vahan means “shield”.' },
    seed: { name: 'Seed', text: 'One of your lost pawns returns on your second rank, like a pomegranate seed.' },
    caravan: { name: 'Caravan', text: 'You keep a card for one extra step: ' + CARD.step.text },
  };

  let game, opponent = 'human', human = 'w', totalPool = 6;
  let clock = null, clockHistory = []; // times just before each action, for undo
  let settleAt = 0; // when the current card animation ends
  let flipped = false, mode = 'move', picks = [], info = '', thinking = 0, log = [];

  const clickPath = (a) => {
    switch (a.k) {
      case 'raid': return [a.from, a.to, a.retreat];
      case 'convert': return [a.from, a.target];
      case 'push': return [a.from];
      case 'shield': case 'vishap': return [a.sq];
      case 'pass': return []; // played with a button instead
      default: return [a.from, a.to];
    }
  };
  const myTurn = () => !game.result && (opponent === 'human' || game.state.turn === human) &&
    (opponent !== 'online' || net.up);
  const candidates = (prefix) => (myTurn() ? game.legal : []).filter((a) =>
    a.k === mode && prefix.every((sq, i) => clickPath(a)[i] === sq));

  /* ---------- playing ---------- */

  function start(options) {
    thinking++;
    closeOnline();
    opponent = options.opponent;
    human = options.side || 'w';
    totalPool = Number(options.pool);
    game = new E.Game(E.newGame({ pool: totalPool }));
    clock = opponent === 'human' && options.time ? new C.Clock(options.time) : null;
    clockHistory = [];
    flipped = opponent !== 'human' && human === 'b';
    log = [];
    reset();
    next();
  }

  function reset() { mode = 'move'; picks = []; info = ''; }

  // `times` is set when the action came from the other device, along with its clock.
  function play(action, times) {
    if (!times && checkTime()) return;
    const before = game.state, now = Date.now();
    game.play(action);
    if (clock && times && times.w !== undefined) {
      clock.restore(times);
      if (!game.result) clock.run(game.state.turn, now);
    } else if (clock) {
      clockHistory.push(clock.times(now));
      // Free actions don't end the turn, so the same clock keeps running.
      if (game.state.turn !== before.turn) clock.endTurn(before.turn, now);
      if (game.result) clock.stop(now);
    }
    log.push(describe(before, action, game.state));
    if (opponent === 'online') {
      if (!times) net.link.send({ k: 'move', n: game.actions.length, action, times: clock ? clock.times(now) : {}, key: E.positionKey(game.state) });
      saveOnline();
    }
    reset();
    next(() => animate(before, action));
  }

  function next(afterRender) {
    render();
    if (afterRender) afterRender();
    if (game.result || opponent === 'online' || myTurn()) return;
    const ticket = ++thinking;
    setTimeout(() => {
      if (ticket === thinking) play(AI.choose(game.state, game.legal, opponent));
    }, 350 + Math.max(0, settleAt - Date.now()));
  }

  function undo() {
    thinking++;
    // Against the computer, go back to the start of your own previous turn.
    do { if (!game.undo()) break; log.pop(); } while (opponent !== 'human' && game.state.turn !== human);
    if (clock && clockHistory.length) {
      clock.restore(clockHistory.pop());
      if (game.actions.length) clock.run(game.state.turn, Date.now());
    }
    reset();
    next();
  }

  // Ends the game if the running clock has reached zero.
  function checkTime() {
    const c = clock && clock.running, now = Date.now();
    if (!c || clock.left(c, now) > 0) return false;
    if (opponent === 'online' && c !== human) return false; // their device decides
    concede('time', c);
    return true;
  }

  // The game ends because `loser` ran out of time or resigned.
  function concede(why, loser) {
    if (opponent === 'online') {
      net.end = { why, loser };
      if (loser === human && net.link) net.link.send({ k: 'end', why }); // no link yet when resuming
      saveOnline();
    }
    if (clock) clock.stop(Date.now());
    if (clock && why === 'time') clock.banked[loser] = 0;
    const winner = E.other(loser);
    const canWin = why === 'resign' || game.state.board.some((p) => p && p.c === winner && p.t !== 'k');
    game.result = { winner: canWin ? winner : null, why };
    game.legal = [];
    reset();
    if ($('dlg-promo').open) $('dlg-promo').close();
    render();
  }

  function drawClocks() {
    if (!clock) return;
    for (const n of document.querySelectorAll('.clock')) {
      const left = clock.left(n.dataset.side, Date.now());
      n.textContent = C.format(left);
      n.classList.toggle('low', left < 20000);
      n.classList.toggle('running', clock.running === n.dataset.side);
    }
  }

  function clickSquare(sq) {
    if (!myTurn()) return;
    info = '';
    let matches = candidates(picks.concat(sq)), path = picks.concat(sq);
    if (!matches.length) {
      const again = picks[0] === sq; // clicking the selected piece drops it
      path = [sq];
      matches = again ? [] : candidates(path);
      if (!matches.length) {
        const bonus = game.state.bonuses.find((x) => x.sq === sq);
        const stone = game.state.stones.find((x) => x.sq === sq);
        if (bonus) info = bonusText(bonus);
        if (stone) info = stoneText(stone);
        picks = [];
        render();
        return;
      }
    }
    picks = path;
    if (picks.length < clickPath(matches[0]).length) render();
    else if (matches.length === 1) play(matches[0]);
    else askPromotion(matches);
  }

  function askPromotion(actions) {
    const box = $('promo-options');
    box.replaceChildren(...actions.map((a) => {
      const b = el('button', '', PIECE[a.promo]);
      b.onclick = () => { $('dlg-promo').close(); if (myTurn()) play(a); };
      return b;
    }));
    $('dlg-promo').showModal();
  }

  /* ---------- playing on two devices ---------- */

  /*
   * Both devices run the whole game themselves from the same seed, and only send each
   * other actions. `net` is the current online game:
   *   role, code, key, token  who we are; the token lets only the same guest back in
   *   setup                   { seed, pool, time, hostSide }, chosen by the host
   *   end                     { why, loser } if someone resigned or ran out of time
   *   up                      whether the other device is connected right now
   * It's kept in sessionStorage so that reloading the page doesn't lose the game.
   */
  let net = null;
  const ONLINE_VERSION = 2, STORE = 'highlands-online'; // raise the version if rules change
  const onlineActive = () => opponent === 'online' && !!net && !game.result;

  function saveOnline() {
    const { role, code, key, token, setup, started } = net;
    try {
      sessionStorage.setItem(STORE, JSON.stringify({ role, code, key, token, setup, started, record: started ? record() : null }));
    } catch (err) { /* private browsing: play on without it */ }
  }

  function closeOnline() {
    if (!net) return;
    if (net.link) net.link.close();
    net = null;
    try { sessionStorage.removeItem(STORE); } catch (err) { /* as above */ }
  }

  const record = () => ({ setup: net.setup, actions: game.actions, times: clock ? clock.times(Date.now()) : null, end: net.end || null });

  // Replays a game from its record. Throws if the record isn't a legal game.
  function rebuild(r) {
    const { seed, pool, time, hostSide } = r.setup;
    const fresh = new E.Game(E.newGame({ seed: Number(seed), pool: Number(pool) })), lines = [];
    for (const a of r.actions) {
      const before = fresh.state;
      fresh.play(a);
      lines.push(describe(before, a, fresh.state));
    }
    thinking++;
    if (!net.seated) { // first time on this page: your own pieces at the bottom
      net.seated = true;
      flipped = (net.role === 'host' ? hostSide : E.other(hostSide)) === 'b';
      $('practice').hidden = true;
    }
    Object.assign(net, { setup: r.setup, started: true, end: null });
    opponent = 'online';
    human = net.role === 'host' ? hostSide : E.other(hostSide);
    totalPool = Number(pool);
    game = fresh;
    log = lines;
    clock = time ? new C.Clock(time) : null;
    if (clock && r.times) clock.restore(r.times);
    clockHistory = [];
    reset();
    if (r.end) concede(r.end.why, r.end.loser);
  }

  function openOnline(saved) {
    closeOnline();
    net = Object.assign({ up: false, end: null }, saved);
    if (saved.record) rebuild(saved.record);
    const giveUp = (text) => {
      net.link.close();
      net.up = false;
      if (clock) clock.stop(Date.now());
      render();
      $('online-note').textContent = text;
      showOnline();
    };
    net.link = new O.Link({
      role: net.role, code: net.code, key: net.key,
      hello: () => ({ v: ONLINE_VERSION, token: net.token, record: net.started ? record() : null }),
      welcome(hello) {
        if (hello.v !== ONLINE_VERSION) return { ok: false, reply: { k: 'old' } };
        if (net.token && hello.token !== net.token) return { ok: false, reply: { k: 'full' } };
        net.token = hello.token;
        const theirs = hello.record;
        // A move can be lost as the connection drops, so the longer record wins.
        try {
          if (!net.started) rebuild({ setup: net.setup, actions: [], times: null, end: null });
          if (theirs && theirs.setup.seed === net.setup.seed && (theirs.actions.length > game.actions.length ||
              (theirs.end && !net.end && theirs.actions.length === game.actions.length))) rebuild(theirs);
        } catch (err) { return { ok: false, reply: { k: 'old' } }; }
        return { ok: true, reply: { k: 'sync', record: record() } };
      },
      welcomed(reply) {
        if (reply.k === 'full') { giveUp('Two people are already playing with this code.'); return false; }
        try {
          if (reply.k !== 'sync') throw new Error(reply.k);
          rebuild(reply.record);
          return true;
        } catch (err) {
          giveUp('The two devices have different versions of the game. Refresh the page on both and start again.');
          return false;
        }
      },
      up() {
        net.up = true;
        if (clock && game.actions.length && !game.result) clock.run(game.state.turn, Date.now());
        saveOnline();
        if ($('dlg-online').open) $('dlg-online').close();
        render();
      },
      down() {
        net.up = false;
        if (clock) clock.stop(Date.now());
        if ($('dlg-promo').open) $('dlg-promo').close();
        reset();
        saveOnline();
        render();
      },
      message(m) {
        if (game.result) return;
        if (m.k === 'end' && (m.why === 'time' || m.why === 'resign')) concede(m.why, E.other(human));
        if (m.k !== 'move') return;
        try {
          if (game.state.turn === human || m.n !== game.actions.length + 1) throw new Error('out of step');
          play(m.action, m.times || {});
          if (E.positionKey(game.state) !== m.key) throw new Error('different position');
        } catch (err) {
          giveUp('The two devices got out of step. Refresh the page on both to continue.');
        }
      },
      problem(what) {
        if (net.started) return;
        $('online-note').textContent = {
          ready: net.role === 'host' ? 'Waiting for the other player…' : 'Connecting…',
          service: 'Can’t reach the matchmaking service. Check your internet connection. Still trying…',
          'not-found': 'No game found with this code yet. Check the code, and that the other device is still showing it. Still trying…',
        }[what];
      },
    });
    saveOnline();
    if (net.started) render(); else showOnline();
  }

  function showOnline() {
    const host = net.role === 'host' && !net.started;
    $('online-title').textContent = host ? 'Your game code' : net.started ? 'Connection problem' : 'Joining game';
    $('online-code').textContent = net.code;
    $('online-how').hidden = !host;
    if (!$('dlg-online').open) $('dlg-online').showModal();
  }

  function hostOnline(o) {
    $('online-note').textContent = 'Getting your code ready…';
    openOnline({
      role: 'host', code: O.makeCode(), key: O.randomText(16), token: null,
      setup: { seed: Math.floor(Math.random() * 2 ** 31), pool: Number(o.pool), time: o.time || '', hostSide: o.side },
    });
  }

  function joinOnline() {
    const code = O.cleanCode($('join-code').value);
    $('join-error').textContent = code ? '' : 'Enter the 6 letters and numbers shown on the other device.';
    if (!code) { $('join-code').focus(); return; }
    $('dlg-new').close('join');
    $('online-note').textContent = 'Connecting…';
    openOnline({ role: 'guest', code, key: '', token: O.randomText(16), setup: null });
  }

  function cancelOnline() {
    const started = net && net.started;
    $('dlg-online').close();
    if (started) return; // out of step: the board stays up until the page is refreshed
    closeOnline();
    openNew();
  }

  function resignOrLeave() {
    if (net.up) {
      if (confirm('Resign this game?') && onlineActive()) concede('resign', human);
    } else if (confirm('The other device isn’t connected. Leave this game for good?') && onlineActive()) {
      closeOnline();
      game.result = { winner: null, why: 'left' };
      game.legal = [];
      render();
    }
  }

  /* ---------- words ---------- */

  function describe(s, a, after) {
    const at = (sq) => PIECE[s.board[sq].t] + ' ' + E.name(sq);
    const text = {
      move: () => a.castle ? (a.to > a.from ? 'castles kingside' : 'castles queenside')
        : at(a.from) + (a.ep || s.board[a.to] ? ' takes ' : ' to ') + E.name(a.to) + (a.promo ? ', promotes to ' + PIECE[a.promo] : ''),
      claim: () => at(a.sq) + ' claims a power-up',
      raid: () => `Fedayi Raid: ${at(a.from)} takes ${E.name(a.to)}, retreats to ${E.name(a.retreat)}`,
      push: () => 'Mamikonian Push from ' + E.name(a.from),
      convert: () => 'Illuminator converts the pawn on ' + E.name(a.target),
      shield: () => 'Mountain Ram’s Defense on ' + at(a.sq),
      march: () => `Tigran’s March: ${at(a.from)}${s.board[a.to] ? ' takes ' : ' to '}${E.name(a.to)}`,
      swap: () => `Cilician Passage: ${at(a.from)} swaps with ${at(a.to)}`,
      pass: () => 'Ararat Pass',
      vishap: () => 'Vishap Stone on ' + E.name(a.sq),
      step: () => `Caravan: ${at(a.from)} steps to ${E.name(a.to)}`,
    }[a.k]();
    const drawn = after.events.find((e) => e.e === 'claimed');
    return {
      round: s.full, side: s.turn, text: `${SIDE[s.turn]}: ${text}`, short: notation(s, a, after),
      label: drawn ? 'Claims ' + CARD[drawn.card].name : CARD[a.k] ? CARD[a.k].name : '',
      notes: after.events.filter((e) => e !== drawn).map(eventText).filter(Boolean),
    };
  }

  function eventText(e) {
    const who = SIDE[e.c], where = e.sq === undefined ? '' : E.name(e.sq);
    switch (e.e) {
      case 'overstay': return `${who} loses the ${PIECE[e.t]} on ${where} for staying too long`;
      case 'forfeit': return e.card ? `${who}’s king stayed too long: ${CARD[e.card].name} is lost` : '';
      case 'spawn': return `A hidden bonus appears for ${who} on ${where}`;
      case 'denied': return `${who} destroys the bonus on ${where}`;
      case 'bonus': return `${who} collects ${BONUS[e.type].name}` + (e.to === undefined ? '' : `: a pawn returns on ${E.name(e.to)}`);
      default: return '';
    }
  }

  function statusText() {
    const s = game.state, r = game.result;
    if (r && r.why === 'time') return r.winner ? `${SIDE[r.winner]} wins on time` : 'Draw: time ran out, but the other side has only a king';
    if (r && r.why === 'resign') return `${SIDE[r.winner]} wins by resignation`;
    if (r && r.why === 'left') return 'You left the game';
    if (r) return r.winner ? `${SIDE[r.winner]} wins by checkmate` : `Draw by ${r.why}`;
    if (opponent === 'online' && !net.up) return 'Reconnecting…';
    if (!myTurn()) return opponent === 'online' ? `Waiting for ${SIDE[s.turn]}` : 'Computer is thinking…';
    return SIDE[s.turn] + ' to move' + (E.inCheck(s, s.turn) ? ', in check' : '');
  }

  function bonusText(bonus) {
    const rounds = Math.ceil((bonus.expires - game.state.ply) / 2);
    return `Hidden bonus for ${SIDE[bonus.side]}. Land a piece here to find out what it is. Rounds left: ${rounds}.`;
  }

  const turnsLeft = (until) => Math.ceil((until - game.state.ply) / 2);
  const stoneText = (v) => `${SIDE[v.side]}’s Vishap Stone. ${SIDE[E.other(v.side)]} can’t land here. Turns left: ${turnsLeft(v.expires)}.`;

  function hintText() {
    if (info) return info;
    if (game.result) return opponent === 'online' ? 'To play again, start a new game and share a new code.' : 'Start a new game, or undo to try another line.';
    if (opponent === 'online' && !net.up) return 'The other device isn’t connected. Keep this page open and the game will continue when it’s back.' + (clock ? ' Both timers are paused.' : '');
    if (!myTurn()) return foundBonus();
    if (mode !== 'move') {
      const about = picks.length ? '' : CARD[mode].text + ' ';
      return `${CARD[mode].name}: ${about}${CARD[mode].steps[picks.length]} Choose the card again to cancel.`;
    }
    if (game.legal.every((a) => a.k !== 'move' && a.k !== 'claim')) return 'Only a card can help you now.';
    const s = game.state;
    const overdue = E.CENTER.find((sq) => s.board[sq] && s.board[sq].c === s.turn && s.board[sq].leaveBy <= s.ply);
    if (overdue !== undefined) return `Last chance to move the ${PIECE[s.board[overdue].t]} off ${E.name(overdue)}.`;
    return foundBonus();
  }

  // Says what a hidden bonus turned out to be, until the finder's next turn is over.
  function foundBonus() {
    for (const s of game.states.slice(-2).reverse()) {
      const e = s.events.find((x) => x.e === 'bonus');
      if (e) return `${SIDE[e.c]} found ${BONUS[e.type].name}. ${BONUS[e.type].text}`;
    }
    return '';
  }

  /* ---------- drawing ---------- */

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function icon(id, cls) {
    const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', cls);
    svg.setAttribute('aria-hidden', 'true');
    svg.appendChild(document.createElementNS(ns, 'use')).setAttribute('href', '#' + id);
    return svg;
  }

  function drawSquare(sq, ctx) {
    const s = game.state, p = s.board[sq], f = E.fileOf(sq), r = E.rankOf(sq);
    const b = el('button', 'sq' + ((f + r) % 2 ? '' : ' dark'));
    const label = [E.name(sq)];
    b.dataset.sq = E.name(sq);
    if (ctx.last.includes(sq)) b.classList.add('last');
    if (p && p.t === 'k' && E.inCheck(s, p.c)) b.classList.add('check');
    if (picks.includes(sq)) b.classList.add('sel');
    if (s.mountains.includes(sq)) { b.append(icon('mountain', 'terrain')); label.push('mountain'); }
    if (E.CENTER.includes(sq)) { b.append(icon('eternity', 'terrain sun')); label.push('power-up square'); }
    if (r === (flipped ? 7 : 0)) b.append(el('span', 'coord f', 'abcdefgh'[f]));
    if (f === (flipped ? 7 : 0)) b.append(el('span', 'coord r', String(r + 1)));

    const bonus = s.bonuses.find((x) => x.sq === sq);
    if (bonus) {
      b.append(el('span', 'bonus', '?'));
      b.title = bonusText(bonus);
      label.push(b.title);
    }
    const stone = s.stones.find((x) => x.sq === sq);
    if (stone) {
      b.append(icon('vishap', 'terrain'), el('span', 'tag ' + stone.side, String(turnsLeft(stone.expires))));
      b.title = stoneText(stone);
      label.push(b.title);
    }
    if (p) {
      label.push(SIDE[p.c] + ' ' + PIECE[p.t]);
      if (E.isShielded(s, p)) { b.append(el('span', 'shielded')); label.push('protected'); }
      b.append(el('span', 'piece ' + p.c, glyph(p.t)));
      if (p.leaveBy !== undefined) {
        // Own turns left to move away, counting the current one.
        const left = Math.max(1, Math.floor((p.leaveBy - s.ply) / 2) + 1);
        b.append(el('span', 'tag leave', 'Leave: ' + left));
        label.push(`must leave within ${left} turns`);
      } else if (p.hold !== undefined && s.pool > 0) {
        const ready = E.canClaim(s, sq);
        b.append(el('span', 'tag' + (ready ? ' ready' : ''), ready ? 'Ready' : 'Holding'));
        label.push(ready ? 'ready to claim' : 'holding');
      }
    }
    if (ctx.targets.has(sq)) { b.append(el('span', p ? 'dot hit' : 'dot')); label.push('available'); }
    b.setAttribute('aria-label', label.join(', '));
    b.onclick = () => clickSquare(sq);
    return b;
  }

  function drawPlayer(box, c) {
    const s = game.state, active = !game.result && s.turn === c;
    box.className = 'player' + (active ? ' active' : '');
    const role = opponent === 'human' ? '' : c === human ? ' (you)' : opponent === 'online' ? ' (opponent)' : ' (computer)';
    const lost = el('span', 'lost', s.lost[c].slice().sort((x, y) => 'qrbnp'.indexOf(x) - 'qrbnp'.indexOf(y)).map(glyph).join(''));
    lost.title = 'Pieces lost';
    const hand = el('div', 'hand');
    for (const card of s.hands[c]) {
      const b = el('button', 'card', CARD[card].name);
      const usable = active && myTurn() && game.legal.some((a) => a.k === card);
      b.title = CARD[card].text;
      // Cards that can't be used yet can still be read: touch screens have no hover.
      b.setAttribute('aria-disabled', String(!usable));
      if (usable) b.classList.add('playable');
      if (usable && mode === card) b.classList.add('on');
      b.onclick = () => {
        const on = mode === card, about = `${CARD[card].name}: ${CARD[card].text} It can’t be used right now.`;
        const open = info === about;
        reset();
        if (usable && !on) mode = card;
        if (!usable && !open) info = about;
        render();
      };
      hand.append(b);
    }
    box.replaceChildren(el('span', 'who', SIDE[c] + role), lost, hand);
    if (E.ignoresMountains(s, c)) {
      const left = turnsLeft(s.pass[c]), active = el('span', 'effect', `Ararat Pass: ${left} ${left === 1 ? 'turn' : 'turns'} left`);
      active.title = 'Bishops, rooks and queens ignore mountains.';
      lost.after(active);
    }
    if (clock) {
      const time = el('span', 'clock');
      time.dataset.side = c;
      time.setAttribute('role', 'timer');
      time.setAttribute('aria-label', SIDE[c] + '’s time');
      box.append(time);
    }
  }

  /* ---------- card animations ---------- */

  /*
   * The board already shows the result; copies of the pieces act out the move in a
   * layer above it. Any render() clears the layer, so undo or a click skips ahead.
   */
  function animate(before, a) {
    if (a.k !== 'raid' && a.k !== 'push') return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const layer = $('effects'), origin = layer.getBoundingClientRect();
    const square = (sq) => $('board').querySelector(`[data-sq="${E.name(sq)}"]`);
    const ghost = (sq) => {
      const r = square(sq).getBoundingClientRect(), p = before.board[sq], g = el('div', 'ghost');
      Object.assign(g.style, { left: r.left - origin.left + 'px', top: r.top - origin.top + 'px', width: r.width + 'px', height: r.height + 'px' });
      g.append(el('span', 'piece ' + p.c, glyph(p.t)));
      layer.append(g);
      return g;
    };
    // Uses `translate`, not `transform`, so shrinking a piece doesn't pull it back.
    const shift = (from, to) => {
      const x = square(from).getBoundingClientRect(), y = square(to).getBoundingClientRect();
      return `${y.left - x.left}px ${y.top - x.top}px`;
    };
    const vanish = (g, delay) => g.animate(
      [{ opacity: 1, scale: 1 }, { opacity: 0, scale: 0.4 }], { duration: 20, delay, fill: 'forwards', easing: 'ease-out' });

    let total;
    if (a.k === 'raid') {
      const strike = 50, retreat = 50;
      total = strike + retreat;
      vanish(ghost(a.to), strike - 15);
      ghost(a.from).animate([
        { translate: '0px 0px', easing: 'ease-in-out' },
        { translate: shift(a.from, a.to), offset: strike / total, easing: 'ease-in-out' },
        { translate: shift(a.from, a.retreat) },
      ], { duration: total, fill: 'forwards' });
      square(a.retreat).classList.add('arriving');
    } else {
      const up = before.turn === 'w' ? 8 : -8, charge = 80;
      total = charge + 20;
      // The charge is symmetrical, so it crosses the first square at half time.
      if (before.board[a.from + up]) vanish(ghost(a.from + up), charge / 2 - 10);
      if (before.board[a.from + 2 * up]) vanish(ghost(a.from + 2 * up), charge - 20);
      const pawn = ghost(a.from);
      pawn.animate([{ translate: '0px 0px' }, { translate: shift(a.from, a.from + 2 * up) }],
        { duration: charge, fill: 'forwards', easing: 'ease-in-out' });
      vanish(pawn, charge);
    }
    settleAt = Date.now() + total;
    const ghosts = [...layer.children];
    setTimeout(() => {
      if (ghosts[0].parentNode !== layer) return; // already skipped
      clearEffects();
    }, total);
  }

  function clearEffects() {
    settleAt = 0;
    $('effects').replaceChildren();
    for (const b of $('board').querySelectorAll('.arriving')) b.classList.remove('arriving');
  }

  /* ---------- game record ---------- */

  // White's pieces are solid and Black's are outlined.
  function drawEntry(x) {
    const box = el('div', 'entry'), move = el('span', 'san'), { piece, text, promo, check } = x.short;
    const figure = (t) => el('span', 'figure', (x.side === 'w' ? GLYPH : OUTLINE)[t] + '\uFE0E');
    if (piece) move.append(figure(piece));
    move.append(text);
    if (promo) move.append('=', figure(promo));
    move.append(check);
    move.setAttribute('aria-hidden', 'true');
    box.append(move, el('span', 'spoken', x.text));
    if (x.label) box.append(el('span', 'used-card', x.label));
    return box;
  }

  // One row per round. A turn can hold several entries, because some cards are free.
  function drawLog() {
    const rows = [];
    for (let i = 0; i < log.length;) {
      const round = log[i].round, entries = [];
      while (i < log.length && log[i].round === round) entries.push(log[i++]);
      const row = el('tr', rows.length % 2 ? 'round odd' : 'round'), number = el('th', '', round + '.');
      number.scope = 'row';
      row.append(number, ...['w', 'b'].map((c) => {
        const cell = el('td');
        cell.append(...entries.filter((x) => x.side === c).map(drawEntry));
        return cell;
      }));
      const notes = entries.flatMap((x) => x.notes);
      if (notes.length) {
        const cell = el('td', 'notes');
        cell.colSpan = 3;
        cell.append(...notes.map((n) => el('div', '', n)));
        const extra = el('tr', row.className);
        extra.append(cell);
        rows.push([row, extra]);
      } else rows.push([row]);
    }
    $('log-rows').replaceChildren(...rows.flat());
  }

  function render() {
    clearEffects();
    const s = game.state, focused = document.activeElement && document.activeElement.dataset.sq;
    const lastAction = game.actions[game.actions.length - 1];
    const ctx = {
      last: lastAction ? (lastAction.k === 'claim' ? [lastAction.sq] : clickPath(lastAction)) : [],
      // In card mode, also mark which pieces can use the card.
      targets: new Set(picks.length || mode !== 'move' ? candidates(picks).map((a) => clickPath(a)[picks.length]) : []),
    };
    const order = Array.from({ length: 64 }, (_, i) => (flipped ? (i >> 3) * 8 + 7 - (i & 7) : (7 - (i >> 3)) * 8 + (i & 7)));
    $('board').replaceChildren(...order.map((sq) => drawSquare(sq, ctx)));
    if (focused) $('board').querySelector(`[data-sq="${focused}"]`).focus({ preventScroll: true });
    drawPlayer($('player-top'), flipped ? 'w' : 'b');
    drawPlayer($('player-bottom'), flipped ? 'b' : 'w');
    drawClocks();

    $('status').textContent = statusText();
    $('hint').textContent = hintText();
    $('claims').replaceChildren(...(myTurn() ? game.legal : []).filter((a) => a.k === 'claim' || (a.k === 'pass' && mode === 'pass')).map((a) => {
      const b = el('button', 'primary', a.k === 'pass' ? 'Play Ararat Pass' : `Claim power-up with ${PIECE[s.board[a.sq].t]} on ${E.name(a.sq)}`);
      b.onclick = () => play(a);
      return b;
    }));
    $('pool').replaceChildren(
      ...Array.from({ length: totalPool }, (_, i) => icon('eternity', i < s.pool ? '' : 'used')),
      el('span', '', `${s.pool} of ${totalPool} power-ups left`));
    drawLog();
    $('log').scrollTop = $('log').scrollHeight;
    $('btn-new').disabled = $('btn-practice').disabled = onlineActive(); // resign first
    $('btn-undo').textContent = opponent !== 'online' ? 'Undo' : net && !net.up && !game.result ? 'Leave' : 'Resign';
    $('btn-undo').disabled = opponent === 'online' ? !onlineActive() : !game.actions.some((_, i) => opponent === 'human' || game.states[i].turn === human);
  }

  /* ---------- setup ---------- */

  // Arevakhach, the Armenian eternity sign: eight curved arms.
  $('eternity-arms').innerHTML = Array.from({ length: 8 }, (_, i) =>
    `<path transform="rotate(${i * 45})" d="M0 0 C 16 -8 18 -30 0 -44 A 14 14 0 0 1 24.6 -36.5 C 31.7 -14.8 17.7 2.3 0 0 Z" fill="currentColor"/>`).join('');

  const describeList = (items) => items.flatMap((c) =>
    [el('dt', '', c.name), el('dd', '', c.text)].concat(c.odds ? [el('dd', 'odds', c.odds)] : [], c.lore ? [el('dd', 'lore', c.lore)] : []));
  $('rules-cards').append(...describeList(E.CARDS.map((k) => Object.assign({
    odds: `Strength ${E.CARD_STRENGTH[k]} of 10. Drawn about ${Math.round(100 * E.drawChance(k))}% of the time.`,
  }, CARD[k]))));
  $('rules-bonuses').append(...describeList(Object.values(BONUS)));

  // Only offer the choices that apply to the chosen opponent.
  function syncForm() {
    const { opponent: who, time, side } = $('form-new').elements;
    time.disabled = who.value !== 'human' && who.value !== 'online';
    side.disabled = who.value === 'human';
    $('join').hidden = who.value !== 'online';
    $('btn-start').textContent = who.value === 'online' ? 'Create a code' : 'Start game';
  }
  function openNew() {
    syncForm();
    $('join-error').textContent = '';
    $('dlg-new').returnValue = '';
    $('dlg-new').showModal();
  }
  $('form-new').elements.opponent.addEventListener('change', syncForm);
  $('btn-join').onclick = joinOnline;
  $('join-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); joinOnline(); } });
  $('btn-online-cancel').onclick = cancelOnline;
  $('dlg-online').addEventListener('cancel', (e) => { e.preventDefault(); cancelOnline(); });
  setInterval(() => { if (!checkTime()) drawClocks(); }, 100);

  $('btn-new').onclick = openNew;
  $('dlg-new').addEventListener('close', () => {
    if ($('dlg-new').returnValue !== 'start') return;
    const options = Object.fromEntries(new FormData($('form-new')));
    if (options.opponent === 'online') hostOnline(options); else start(options);
  });
  $('dlg-promo').addEventListener('close', () => { if (picks.length) { picks = []; render(); } });
  $('btn-undo').onclick = () => (opponent === 'online' ? resignOrLeave() : undo());
  $('btn-flip').onclick = () => { flipped = !flipped; render(); };
  $('btn-rules').onclick = () => { $('dlg-rules').showModal(); $('dlg-rules').scrollTop = 0; };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (picks.length || mode !== 'move') && !document.querySelector('dialog[open]')) { reset(); render(); }
  });

  start({ opponent: 'human', side: 'w', pool: 6 });
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(STORE)); } catch (err) { /* nothing to resume */ }
  if (saved) {
    try { openOnline(saved); } catch (err) { closeOnline(); saved = null; }
  }
  if (!saved) openNew();

  // For demos and browser tests: load any position, e.g. PUC.load(PUC.engine.fromFEN(...)).
  window.PUC.load = (state) => { thinking++; closeOnline(); game = new E.Game(state); clock = null; clockHistory = []; opponent = 'human'; log = []; reset(); render(); };
  window.PUC.current = () => game;
})();
