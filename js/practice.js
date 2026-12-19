/*
 * Practice positions: one small setup per power-up and bonus, with you playing both sides.
 * Open index.html#practice to go straight to the list.
 */
(function (root) {
  'use strict';
  const E = root.PUC.engine;

  // `adjacent` lists bishop/pawn squares that already count as a turn spent side by side.
  const POSITIONS = [
    {
      id: 'raid', name: 'Fedayi Raid', fen: '6k1/p1p2ppp/1b6/3N4/8/8/5PPP/6K1',
      card: 'raid', mountains: 'a4 a5 c4 c5',
      steps: [
        'Click the Fedayi Raid card, then the knight on d5, then the bishop on b6.',
        'Choose a mountain to retreat to: a5 or c5. You win the bishop even though pawns defend it.',
        'Undo and look at the pawn on c7. The knight can take it normally, but can’t raid it, because no mountain is behind it.',
      ],
    },
    {
      id: 'push', name: 'Mamikonian Push', fen: '6k1/5ppp/n2p4/p2p4/P2P4/8/5PPP/3R2K1',
      card: 'push',
      steps: [
        'Click the Mamikonian Push card, then the pawn on d4. It destroys the pawns on d5 and d6 and is removed.',
        'The d-file is now open, so your rook threatens checkmate on d8.',
        'Undo and look at the pawn on a4. It can’t push, because the knight on a6 blocks it.',
      ],
    },
    {
      id: 'convert', name: 'Illuminator', fen: '6k1/pBp2ppp/8/8/8/8/5PPP/6K1',
      card: 'convert', adjacent: [['b7', 'a7'], ['b7', 'c7']],
      steps: [
        'The bishop has already spent a turn next to both pawns, so the card is ready.',
        'Click the Illuminator card, then the bishop on b7, then the pawn on a7 or c7. It becomes yours.',
        'Make any move for Black, then promote your new pawn.',
      ],
    },
    {
      id: 'shield', name: 'Mountain Ram’s Defense', fen: '6k1/5pp1/3p3p/4N3/8/8/5PPP/6K1',
      card: 'shield',
      steps: [
        'The pawn on d6 is attacking your knight. Click the Mountain Ram’s Defense card, then the knight on e5.',
        'It’s still your turn. Leave the knight there and move a pawn.',
        'Now play Black and try to take the knight with the d6 pawn. You can’t for two Black turns, but you can on the third.',
        'Reset the position and protect the knight again, but this time move it to g6. Moving ends the protection, so the f7 pawn can take it.',
      ],
    },
    {
      id: 'march', name: 'Tigran’s March', fen: '6k1/5pp1/3r3p/5Q2/8/8/5PPP/6K1',
      card: 'march',
      steps: [
        'Your queen on f5 can’t normally reach the rook on d6.',
        'Click the Tigran’s March card, then the queen, then the rook. The queen jumps like a knight and captures it.',
      ],
    },
    {
      id: 'swap', name: 'Cilician Passage', fen: 'r7/PR3pk1/6p1/7p/8/8/5PPP/6K1',
      card: 'swap',
      steps: [
        'Your king is far from the pawn on a7, which needs help to promote.',
        'Click the Cilician Passage card, then the king on g1, then the rook on b7. They swap places.',
        'Your king now protects the pawn and attacks the rook on a8.',
      ],
    },
    {
      id: 'pass', name: 'Ararat Pass', fen: '6k1/n4ppp/8/8/8/8/5PPP/R5K1',
      card: 'pass', mountains: 'a4 a5 f3 f6',
      steps: [
        'Click the rook on a1. The mountain on a4 stops it from going any farther.',
        'Click the Ararat Pass card, then “Play Ararat Pass”. That uses your turn.',
        'Move Black’s h7 pawn to h6, then take the knight on a7 with your rook, straight across the mountains.',
        'The label next to your name counts down the turns left.',
      ],
    },
    {
      id: 'vishap', name: 'Vishap Stone', fen: '6k1/p4pp1/7p/8/8/8/5PPP/3R2K1',
      card: 'vishap',
      steps: [
        'A check on d8 wouldn’t be checkmate, because Black’s king could escape to h7.',
        'Click the Vishap Stone card, then h7, to close that square for five Black turns.',
        'Move Black’s a7 pawn to a6, then move your rook to d8. It’s checkmate.',
        'Undo to try a different reply. Black has one turn to see it coming, and moving the f7 or g7 pawn gives the king another way out.',
      ],
    },
    {
      id: 'vahan', name: 'Vahan (bonus)', fen: '3r2k1/5ppp/p7/8/8/2N4P/5PP1/6K1',
      bonus: 'vahan',
      steps: [
        'Move the knight from c3 to the hidden bonus, marked “?”, on b5. It turns out to be Vahan.',
        'Now play Black and try to take it with the a6 pawn. You can’t this turn.',
        'Move something else for each side, leaving the knight there. Black can now take it.',
      ],
    },
    {
      id: 'seed', name: 'Seed (bonus)', fen: '3r2k1/5ppp/8/8/8/2N4P/5PP1/6K1',
      bonus: 'seed', lost: ['p'],
      steps: ['Move the knight from c3 to the hidden bonus, marked “?”, on b5. It turns out to be Seed: a lost pawn returns on e2.'],
    },
    {
      id: 'caravan', name: 'Caravan (bonus)', fen: '3r2k1/5ppp/8/8/8/2N4P/5PP1/6K1',
      bonus: 'caravan',
      steps: [
        'Move the knight from c3 to the hidden bonus, marked “?”, on b5. You get a Caravan card.',
        'Make any move for Black.',
        'Click the Caravan card, then one of your pieces, then an empty square next to it. The step can’t capture, so occupied squares aren’t offered.',
        'You still get your normal move, and that one can capture.',
      ],
    },
  ];

  function build(p) {
    const s = E.fromFEN(p.fen + ' w - - 0 1', {
      hands: { w: p.card ? [p.card] : [], b: [] },
      lost: { w: (p.lost || []).slice(), b: [] },
      mountains: p.mountains ? p.mountains.split(' ').map(E.square) : [],
      bonuses: p.bonus ? [{ sq: E.square('b5'), type: p.bonus, side: 'w', expires: 8 }] : [],
    });
    s.vigil.w = (p.adjacent || []).map((pair) => pair.map((n) => s.board[E.square(n)].id).join(':'));
    return s;
  }

  root.PUC.practice = { POSITIONS, build };
  if (typeof module !== 'undefined') module.exports = root.PUC.practice;
  if (typeof document === 'undefined') return;

  /* ---------- menu and instructions ---------- */

  const $ = (id) => document.getElementById(id);
  const add = (parent, tag, text) => {
    const n = document.createElement(tag);
    n.textContent = text;
    parent.append(n);
    return n;
  };

  function load(p) {
    $('dlg-practice').close();
    root.PUC.load(build(p));
    const box = $('practice');
    box.replaceChildren();
    add(box, 'h2', 'Practice: ' + p.name);
    const list = add(box, 'ol', '');
    p.steps.forEach((step) => add(list, 'li', step));
    add(box, 'button', 'Reset position').onclick = () => load(p);
    box.hidden = false;
    window.scrollTo(0, 0); // on a phone, the reset button is below the board
  }
  function openMenu() {
    if ($('dlg-new').open) $('dlg-new').close();
    $('dlg-practice').showModal();
  }

  for (const p of POSITIONS) add($('practice-list'), 'button', p.name).onclick = () => load(p);
  $('btn-practice').onclick = openMenu;
  $('btn-new-practice').onclick = openMenu;
  $('dlg-new').addEventListener('close', () => {
    if ($('dlg-new').returnValue === 'start') $('practice').hidden = true;
  });
  if (location.hash === '#practice') openMenu();
})(typeof window !== 'undefined' ? window : globalThis);
