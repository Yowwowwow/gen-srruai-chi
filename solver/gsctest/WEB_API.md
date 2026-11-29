# Querying the tablebase from your own interface (`web/tb.mjs`)

No dependencies; works in browsers (ES module) and Node 18+. All functions below are exports of `tb.mjs`.

## 1. Load a table
```js
import { ChunkedTable, analyze, playMove, bestLine, startPos, parsePosition, fromAbsolute,
         positionToText, toAbsolute } from './tb.mjs';

const table = await new ChunkedTable('./tb_dtm/', { cacheChunks: 256 }).init();   // reads manifest.json
table.fmt;            // 'dtm8' (exact depths) or 'wdl2' (win/draw/loss only)
table.mask;           // 'GJDP' for the full game
table.bytesFetched, table.chunksFetched;   // running download statistics
```
`init()` and `analyze()` throw an `Error` if the network fails or a chunk is missing; show your own message and retry.
A decoded chunk is 128 KB (`dtm8`) or 128 KB of packed bits (`wdl2`, 512K positions); `cacheChunks` bounds memory
(256 is about 32 MB; lower it on phones).

## 2. Make a position
A position plus whose turn it is. Every function takes `(pos, side)` where `side` is `'f'` (the player at the bottom, moves
up, starts on a1..d1) or `'o'` (the player at the top, moves down). `pos` is an opaque object (internally the mover's view);
build it with one of:
```js
startPos()                                                    // standard start, f to move -> pos (side 'f')
parsePosition(text)                      // -> { pos, side }   text format: 4 rows top first, "Gf Jo ." , "hand f: J D", "turn o"
fromAbsolute({ cells, handF, handO }, side)   // -> { pos, side }   from your own UI state (below)
```
`cells` is an array of 16: index = (rank-1)*4 + file, so a1 = 0, b1 = 1, c1 = 2, d1 = 3, a2 = 4 ... d4 = 15;
each entry `null` or `{ type: 'G'|'J'|'D'|'P', owner: 'f'|'o' }`. `handF` / `handO` are arrays like `['J','P']`.
Invalid positions (wrong piece counts: each side needs one General and the table needs exactly two each of J, D, P in
total, board plus hands) throw an `Error` with a readable message. Convert back for drawing:
```js
toAbsolute(pos, side)          // -> { cells (same layout as above), handF: ['J',...], handO: [...] }
positionToText(pos, side)      // string for permalinks / clipboard; parsePosition() reads it back
```

## 3. Analyse a position
```js
const r = await analyze(table, pos, side);
r.value      // { kind: 1|0|-1, plies: number|null, text }   outcome for the player to move
r.moves      // every legal move, best first
```
`kind` is +1 win / 0 draw / -1 loss for the side to move. `plies` is the number of plies until the game ends under best
play from both sides (the winner plays the fastest win, the loser the slowest loss); `null` for draws and, in a `wdl2`
table, wherever depth is not stored. `value.text` is e.g. `"f wins in 7 plies"`.

Each entry of `r.moves`:
```
index      1-based position in the list (best first; ties keep generator order)
piece      'G' | 'J' | 'D' | 'P'
isDrop     true for a drop from hand (then fromSq is null)
fromSq     'b1'  (absolute square, 'a'-'d' left to right, '1'-'4' bottom to top)   toSq 'c2'
captured   null, or { type: 'J', owner: 'f'|'o', own: true|false } - the piece taken (it goes into the mover's hand)
terminal   'wins' (captures the opposing General) | 'loses' (captures its own General) | null
kind, plies   outcome of this move for the player making it (same meaning as above); outcome: 'wins in 7' | 'loses in 8' | 'draw'
best       true for every move that ties with the first one
text, short   'Jc1x b2 (takes enemy P)' style and compact 'Jc1xb2'
```
Different moves can tie (all drawing moves are `best`). A drawn position shows `draw` for every non-losing move.
Moves that lose are listed last, slowest loss first. `r.rank` is the table index (or `null` if the position is an
immediate win and was never looked up).

## 4. Play and navigate
```js
const m = r.moves[0];                         // or whatever the user clicked
const next = playMove(pos, side, m);
// { ended: false, pos, side }                 -> the next position (the other player to move)
// { ended: true, winner: 'f'|'o', reason }    -> a General was captured
```
Keep your own array of `(pos, side)` for undo: positions are immutable values, so undo is just popping the stack.
Line of best play (cut at `maxPlies`, since a draw can shuffle forever):
```js
const { line, ended } = await bestLine(table, pos, side, 60);   // line: [{ side, move }...]; ended: null | { winner, reason }
```

## 5. Cost
`analyze` fetches one chunk per distinct chunk touched by the position and its children (typically 5-20, up to ~50), all in
parallel; about 30 KB each for `dtm8`. First view of a position is therefore roughly 0.3-1.5 MB; chunks are cached in memory
and by the browser, so neighbouring positions are mostly free. Everything else (ranking, move generation) is under a
millisecond. Wins in 1 and moves into them are computed without any download.

## 6. Rules in this implementation (so your UI matches the table)
- Moves: G one step any direction, diagonal only if one of the two orthogonal squares between is empty; J one step forward
  or diagonally any direction; D one step orthogonally; P any distance sideways (stops at, and may capture, the first piece)
  or one step forward. Forward is up for f and down for o. Any piece may capture any non-General piece, including your own;
  captured pieces go to the capturer's hand and can be dropped on any empty square. Capturing a General ends the game
  (capturing your own General loses). There is no promotion and no check rule.

## 7. The 20-digit position code, including end positions
`checkCode(code, mask)` never throws and returns `{legal, error, errors, ended, pos, side, end}`; `decodeCode` / `encodeCode`
convert ordinary positions to and from `(pos, side)`.

Digits 1-16: squares a1-d1, a2-d2, a3-d3, a4-d4 (0 empty, 1-4 = G/J/D/P of the first player, 5-8 = G/J/D/P of the second);
17-19: number of J/D/P in the first player's hand; 20: who moves (0 first, 1 second). The second player's hand is implied.

End positions: if exactly one General (digit 1 or 5) is missing from the 16 squares, the game is over and the last digit is the
number (0-6, counted from 0 over the pieces on the board in the order a1-d1, a2-d2, ...) of the piece the captured General lies under.
- `checkCode(code)` then returns `ended: true`, `pos: null`, `side: null` (there is nothing to analyse; **check `r.ended` before
  passing `r.pos` to `analyze`**) and `r.end = { loser, winner, suicide, capturer: {index, square, squareName, type, owner}, cells,
  handF, handO, underSq, text }`. The owner of the missing General loses, whoever captured it; `capturer.owner` made the last move;
  `suicide` is true if a player captured their own General.
- It is checked that the capturing piece could really have captured there (it needs an empty square to come from under its movement rule);
  `checkCode(code, mask, { checkCapture: false })` skips that check.
- `decodeCode` throws for end codes (with a message saying so); use `decodeEnd(code)` (throws if the code is not an end position),
  `isEndCode(code)`, and `encodeEnd({cells, handF, handO, underSq}, mask)` (`underSq` = 0-15 or 'c3'; the captured General is simply absent from `cells`).
- `playMove(pos, side, move, table.mask)` returns, for a General capture, `{ended: true, winner, reason, end}` where `end` has the same fields
  as above plus `end.code`, the 20-digit code of the final position. `bestLine(...).ended.end` has it too.

## 8. Moving a piece on a code: `moveByCode` / `tryMoveCode`
```js
tb.moveByCode(code, from, to)        // -> the new 20-digit code, or null if the move is not possible
tb.tryMoveCode(code, from, to)       // -> { legal, code, reason, mover, nextSide, captured, ended, ... }
```
`from` and `to` are integers 0-15 numbered like the first 16 digits of the code (a1 = 0, b1 = 1, ..., d4 = 15), whoever is to move.
Piece moves and captures only; drops are not handled by these functions. Returns `null` / `legal: false` (with a readable `reason`)
when: a square is not an integer 0-15; the code is invalid; the game is already over (end-position code); `from` is empty or holds
a piece of the player who is not to move; `from === to`; or the piece cannot reach `to` by its movement rule (including a General's
blocked diagonal and a Pye's blocked slide). A capture of a non-General piece puts that piece into the mover's hand (it shows in
the hand digits only when the first player captured, since the second player's hand is implied). Capturing a General returns an
end-position code (`ended: true`, with `winner`, `loser`, `suicide`, `end`).
