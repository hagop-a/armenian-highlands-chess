# The Armenian Highlands: A Chess Variant

Chess with power-ups, mountains and comeback bonuses, inspired by Armenian history. Open `index.html` in a browser to play; there is nothing to install. Play against someone on the same screen, someone on another device, or the computer.

The full rules, including how to play with a real board and cards, are in [RULES.md](RULES.md).

## Code

| File | Purpose |
|---|---|
| `js/engine.js` | Chess rules, the center, cards and mountains. Adjustable rules are in `RULES` at the top. |
| `js/bonus.js` | The dynamic bonus algorithm. Its settings are in `BONUS` at the top. |
| `js/ai.js` | The computer opponent |
| `js/clock.js` | The timer for two-person games |
| `js/online.js` | Connects two devices with a game code, using the public PeerJS service (`js/vendor/`) |
| `js/notation.js` | Short chess notation for the game record |
| `js/ui.js`, `index.html`, `style.css` | The interface |
| `img/` | The carved border around the board, with a thinner version for phones |
| `js/practice.js` | Practice positions for each power-up and bonus |
| `test/` | Run with `npm test` (needs Node.js) |
