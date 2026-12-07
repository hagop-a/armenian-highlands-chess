/*
 * Short chess notation for the game record: exd5, Nbd2, O-O, e8=Q#.
 * The piece is returned separately so the interface can draw it as a figure.
 */
(function (root) {
  'use strict';
  const E = root.PUC.engine;

  // Which of several identical pieces moved: file if that's enough, then rank, then both.
  function which(s, a, t) {
    if (s.board.filter((p) => p && p.c === s.turn && p.t === t).length < 2) return '';
    const rivals = E.legalActions(s).filter((x) => x.k === a.k && x.to === a.to && x.from !== a.from && s.board[x.from].t === t);
    if (!rivals.length) return '';
    const from = E.name(a.from);
    if (rivals.every((x) => E.fileOf(x.from) !== E.fileOf(a.from))) return from[0];
    return rivals.every((x) => E.rankOf(x.from) !== E.rankOf(a.from)) ? from[1] : from;
  }

  // Returns { piece, text, promo, check }. Pawns have no piece letter.
  function notation(s, a, after) {
    const at = a.from === undefined ? a.sq : a.from;
    const t = a.k === 'pass' || a.k === 'vishap' ? 'p' : s.board[at].t; // these two don't use a piece
    const out = { piece: t === 'p' ? '' : t, text: a.k === 'pass' ? '' : E.name(at), promo: a.promo || '', check: '' };
    if (a.k === 'move' && a.castle) Object.assign(out, { piece: '', text: a.to > a.from ? 'O-O' : 'O-O-O' });
    else if (a.k === 'move' || a.k === 'raid' || a.k === 'march') {
      const takes = a.ep || s.board[a.to];
      out.text = (t === 'p' ? (takes ? E.name(a.from)[0] : '') : which(s, a, t)) + (takes ? 'x' : '') + E.name(a.to);
      if (a.k === 'raid') out.text += ' → ' + E.name(a.retreat);
    } else if (a.k === 'step') out.text += ' → ' + E.name(a.to);
    else if (a.k === 'swap') out.text += ' ↔ ' + E.name(a.to);
    else if (a.k === 'convert') out.text += ' → ' + E.name(a.target);
    if (after.turn !== s.turn && E.inCheck(after, after.turn)) out.check = E.legalActions(after).length ? '+' : '#';
    return out;
  }

  root.PUC.notation = notation;
  if (typeof module !== 'undefined') module.exports = notation;
})(typeof window !== 'undefined' ? window : globalThis);
