# The Armenian Highlands: A Chess Variant

A browser chess variant with an Armenian Highlands theme, in plain JavaScript with no dependencies or build step. `README.md` lists what each file does. `RULES.md` has the full rules.

## Commands

- Play: open `index.html` in a browser. `index.html#practice` opens the practice menu.
- Test: `npm test`. The tests cover the rules, computer player and practice positions, not the interface, so check UI changes in a browser.

## Working on the code

- Game states are never changed in place: `apply(state, action)` returns a new state, or `null` if the action is illegal.
- `apply(..., { sim: true })` is used for legality checks and the computer's look-ahead. It must not reveal which card will be drawn or which bonus is hidden.
- After a free action (Mountain Ram's Defense, Caravan) the same player still moves, so a free action must never give check.
- Rules are described in several places. When one changes, update `RULES.md`, the card text in `js/ui.js`, the rules dialog in `index.html`, the steps in `js/practice.js`, and the tests.
- A new card needs:
  - `js/engine.js`: `CARDS`, `CARD_STRENGTH`, `CARD_PIECE` if it needs a piece type, its legal actions, and `apply`
  - `js/bonus.js`: `CARD_VALUE` (a missing value breaks the evaluation)
  - `js/ai.js`: move ordering in `gain`
  - `js/ui.js`: `CARD`, `clickPath`, `describe`, and a higher `ONLINE_VERSION`, as for any rule change
  - `js/notation.js`: how it appears in the game record
  - a practice position, tests, and the odds and deck in `RULES.md`

## Design decisions made by the user

- **Strength ratings (1-10)** are judgment calls agreed in discussion, not playtest results. Don't change them without asking.
- **Draw odds depend on strength:** weight is 11 minus strength, so a 10 is the rarest.
- **Fedayi Raid** must retreat to an empty mountain directly or diagonally behind the captured piece, toward the raider's side. No open mountain there means no raid.
- **Mountain Ram's Defense** is played before the move, and protection ends if the piece moves, even on the same turn. A Caravan step counts as moving. Protection used to travel with the piece, which let a protected queen or rook give easy checkmates (34 of 40 test games had a chance for one), so don't bring that back.
- **Animations:** in a Fedayi Raid, the knight moves to the captured piece and then on to the mountain in one smooth motion. In a Mamikonian Push, the pawn charges through two squares and pawns disappear as it reaches them.
- **Bonuses are hidden:** the square shows "?" and the type is revealed only when a piece collects it.
- **Caravan** steps can't capture, and the rules must say so clearly.

- **Tigran's March:** the queen moves or captures like a knight, once.
- **Cilician Passage:** the king swaps places with one of its own rooks, anywhere. Not allowed while in check.
- **Ararat Pass:** all the player's bishops, rooks and queens ignore mountains for their next three turns. The user chose this over a weaker one-move version. It uses the turn, because it can give check.
- **Vishap Stone:** enemy pieces can't land on one chosen empty square for five of their turns. The user raised this from two and kept the rating at 5. Claude added that landing your own piece there removes the stone, because otherwise that piece could never be captured (the old Mountain Ram's Defense problem).

All eight cards are in the game:

| Card | Id in code | Strength |
|---|---|---|
| Illuminator | `convert` | 7 |
| Tigran's March | `march` | 7 |
| Fedayi Raid | `raid` | 6 |
| Mountain Ram's Defense | `shield` | 6 |
| Vishap Stone | `vishap` | 5 |
| Ararat Pass | `pass` | 4 |
| Cilician Passage | `swap` | 4 |
| Mamikonian Push | `push` | 3 |

## Ideas not adopted

Claude suggested these and the user has not taken them up: a Push pawn that survives if it destroys only one pawn, wider swaps or escaping check with Cilician Passage, and a Vahan that protects neighboring pieces.
