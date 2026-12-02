// Generated from tb.mjs by make_global.py - do not edit. Defines the global `tb`.
(function (global) {
"use strict";
// tb.mjs - browser/Node library for querying the 4x4 drop-chess tablebase from static files.
// Mirrors tb.cpp exactly (ranking, move generation, value conventions). No dependencies.
//
// Conventions: a position is always stored from the MOVER's point of view: board index = y*4+x, rank 0 is the mover's
// back rank, the mover moves "up" (+y). Cell code: 0 empty, else type | (owner<<3); owner 0 = mover, 1 = opponent.
// Types: G=1 J=2 D=3 P=4. Hands: h[owner][type] counts (J,D,P only). "side" ('f' = bottom player, 'o' = top player)
// is only needed to print moves/boards in the fixed frame.

const G = 1, J = 2, D = 3, P = 4;
const typeOf = (c) => c & 7, ownerOf = (c) => c >> 3;
const inb = (x, y) => x >= 0 && x < 4 && y >= 0 && y < 4;
const popcount = (v) => { v >>>= 0; let c = 0; while (v) { v &= v - 1; c++; } return c; };

// ---------------------------------------------------------------- positions
function newPos() { return { b: new Uint8Array(16), h: [new Uint8Array(5), new Uint8Array(5)] }; }
function clonePos(p) { return { b: Uint8Array.from(p.b), h: [Uint8Array.from(p.h[0]), Uint8Array.from(p.h[1])] }; }
function posFromArrays(b, h) { return { b: Uint8Array.from(b), h: [Uint8Array.from(h[0]), Uint8Array.from(h[1])] }; }
function flipPos(p) {                       // the same position seen by the other player
  const q = newPos();
  for (let i = 0; i < 16; i++) { let c = p.b[i]; if (c) c ^= 8; q.b[15 - i] = c; }
  for (let t = 0; t < 5; t++) { q.h[0][t] = p.h[1][t]; q.h[1][t] = p.h[0][t]; }
  return q;
}
function mirrorPos(p) {                     // left-right reflection
  const q = clonePos(p);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) q.b[y * 4 + 3 - x] = p.b[y * 4 + x];
  return q;
}
function startPos(mask = 'GJDP') {
  const p = newPos(), has = (t) => mask.includes('GJDP'[t - 1]);
  const bottom = [P, D, J, G], top = [G, J, D, P];
  for (let x = 0; x < 4; x++) { if (has(bottom[x])) p.b[x] = bottom[x]; if (has(top[x])) p.b[12 + x] = top[x] | 8; }
  return p;
}

// ---------------------------------------------------------------- ranking (canonical, mirror-reduced)
function makeRanker(mask) {
  const types = []; for (const t of [J, D, P]) if (mask.includes('GJDP'[t - 1])) types.push(t);
  const K = types.length, cnt = [];
  for (let k = 0; k <= K; k++) cnt.push(new Array(17).fill(0));
  for (let m = 0; m <= 16; m++) cnt[K][m] = 1;
  for (let k = K - 1; k >= 0; k--) for (let m = 0; m <= 16; m++) {
    let v = 3 * cnt[k + 1][m];
    if (m >= 1) v += 4 * m * cnt[k + 1][m - 1];
    if (m >= 2) v += 4 * (m * (m - 1) / 2) * cnt[k + 1][m - 2];
    cnt[k][m] = v;
  }
  const total = 120 * cnt[0][14];
  const needsMirror = (p) => { for (let i = 0; i < 16; i++) if (p.b[i] === G) return (i & 3) >= 2; return false; };
  const selectFree = (used, idx) => { for (let s = 0; s < 16; s++) if (!((used >> s) & 1)) { if (idx-- === 0) return s; } return -1; };
  function rankPos(p) {                            // p must be canonical (mover's General on file 0/1)
    let g0 = -1, g1 = -1;
    for (let i = 0; i < 16; i++) { const c = p.b[i]; if (c && typeOf(c) === G) { if (ownerOf(c) === 0) g0 = i; else g1 = i; } }
    let R = (((g0 >> 2) * 2 + (g0 & 3)) * 15 + g1 - (g1 > g0 ? 1 : 0)) * cnt[0][14];
    let used = (1 << g0) | (1 << g1);
    for (let k = 0; k < K; k++) {
      const t = types[k]; let a = 0; const sq = [0, 0], ow = [0, 0];
      for (let i = 0; i < 16; i++) { const c = p.b[i]; if (c && typeOf(c) === t) { sq[a] = i; ow[a] = ownerOf(c); a++; } }
      const m = 16 - popcount(used);
      const fidx = (s) => popcount(~used & ((1 << s) - 1) & 0xFFFF);
      if (a === 0) R += p.h[0][t] * cnt[k + 1][m];
      else if (a === 1) {
        const ho = p.h[0][t] === 1 ? 0 : 1, opt = (fidx(sq[0]) * 2 + ow[0]) * 2 + ho;
        R += 3 * cnt[k + 1][m] + opt * cnt[k + 1][m - 1]; used |= 1 << sq[0];
      } else {
        const i = fidx(sq[0]), j = fidx(sq[1]), opt = (j * (j - 1) / 2 + i) * 4 + ow[0] * 2 + ow[1];
        R += 3 * cnt[k + 1][m] + 4 * m * cnt[k + 1][m - 1] + opt * cnt[k + 1][m - 2]; used |= (1 << sq[0]) | (1 << sq[1]);
      }
    }
    return R;
  }
  function unrank(R) {
    const p = newPos(); const gi = Math.floor(R / cnt[0][14]); let rem = R % cnt[0][14];
    const g0m = Math.floor(gi / 15), r = gi % 15, g0 = (g0m >> 1) * 4 + (g0m & 1), g1 = r + (r >= g0 ? 1 : 0);
    p.b[g0] = G; p.b[g1] = G | 8; let used = (1 << g0) | (1 << g1);
    for (let k = 0; k < K; k++) {
      const t = types[k], m = 16 - popcount(used);
      const base1 = 3 * cnt[k + 1][m], base2 = base1 + (m >= 1 ? 4 * m * cnt[k + 1][m - 1] : 0);
      if (rem < base1) { const c = cnt[k + 1][m], h0 = Math.floor(rem / c); rem %= c; p.h[0][t] = h0; p.h[1][t] = 2 - h0; }
      else if (rem < base2) {
        rem -= base1; const c = cnt[k + 1][m - 1], opt = Math.floor(rem / c); rem %= c;
        const ho = opt & 1, o = (opt >> 1) & 1, sqi = Math.floor(opt / 4), s = selectFree(used, sqi);
        p.b[s] = t | (o << 3); p.h[ho][t] = 1; used |= 1 << s;
      } else {
        rem -= base2; const c = cnt[k + 1][m - 2], opt = Math.floor(rem / c); rem %= c;
        const oo = opt & 3, pr = Math.floor(opt / 4); let j = 1; while ((j + 1) * j / 2 <= pr) j++;
        const i = pr - j * (j - 1) / 2, si = selectFree(used, i), sj = selectFree(used, j);
        p.b[si] = t | ((oo >> 1) << 3); p.b[sj] = t | ((oo & 1) << 3); used |= (1 << si) | (1 << sj);
      }
    }
    return p;
  }
  const rankCanon = (p) => (needsMirror(p) ? rankPos(mirrorPos(p)) : rankPos(p));
  return { mask, total, rankPos, rankCanon, unrank, needsMirror };
}

// ---------------------------------------------------------------- move generation
function targetMask(b, s, type) {           // squares reachable by a piece of 'type' standing on s
  const x = s & 3, y = s >> 2; let m = 0;
  const add = (tx, ty) => { m |= 1 << (ty * 4 + tx); };
  const emp = (tx, ty) => b[ty * 4 + tx] === 0;
  if (type === G) {
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      if (!dx && !dy) continue;
      const tx = x + dx, ty = y + dy; if (!inb(tx, ty)) continue;
      if (dx && dy && !(emp(x + dx, y) || emp(x, y + dy))) continue;   // diagonal needs one empty orthogonal square
      add(tx, ty);
    }
  } else if (type === J) {
    if (inb(x, y + 1)) add(x, y + 1);
    for (const dx of [-1, 1]) for (const dy of [-1, 1]) if (inb(x + dx, y + dy)) add(x + dx, y + dy);
  } else if (type === D) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (inb(x + dx, y + dy)) add(x + dx, y + dy);
  } else {
    if (inb(x, y + 1)) add(x, y + 1);
    for (const dx of [-1, 1]) for (let tx = x + dx; inb(tx, y); tx += dx) { add(tx, y); if (!emp(tx, y)) break; }
  }
  return m;
}
// Every legal move for the player to move (including captures of the opposing General and suicidal captures of
// their own), in the same order as tb.cpp: pieces by square, targets ascending, then drops by type and square.
function legalMoves(p) {
  const out = [];
  for (let i = 0; i < 16; i++) {
    const pc = p.b[i]; if (!pc || ownerOf(pc) !== 0) continue;
    const m = targetMask(p.b, i, typeOf(pc));
    for (let t = 0; t < 16; t++) if ((m >> t) & 1) out.push({ from: i, to: t, type: typeOf(pc), cap: p.b[t] });
  }
  for (let t = J; t <= P; t++) if (p.h[0][t]) for (let s = 0; s < 16; s++) if (!p.b[s]) out.push({ from: -1, to: s, type: t, cap: 0 });
  return out;
}
const capturesGeneral = (m) => m.cap !== 0 && typeOf(m.cap) === G;
const capturesOpposingGeneral = (m) => m.cap === (G | 8);
function canCaptureGeneral(p) { return legalMoves(p).some(capturesOpposingGeneral); }
function applyMove(p, m) {                  // child position, seen by the next mover (not for General captures)
  const q = clonePos(p);
  if (m.from >= 0) { q.b[m.to] = p.b[m.from]; q.b[m.from] = 0; if (m.cap) q.h[0][typeOf(m.cap)]++; }
  else { q.b[m.to] = m.type; q.h[0][m.type]--; }
  return flipPos(q);
}

// ---------------------------------------------------------------- notation
const NAMES = ' GJDP';
const otherSide = (s) => (s === 'f' ? 'o' : 'f');
function squareName(sq, side) { const a = side === 'f' ? sq : 15 - sq; return String.fromCharCode(97 + (a & 3)) + String(1 + (a >> 2)); }
function moveShort(m, side) {
  if (m.from < 0) return NAMES[m.type] + '@' + squareName(m.to, side);
  return NAMES[m.type] + squareName(m.from, side) + (m.cap ? 'x' : '-') + squareName(m.to, side);
}
function moveText(m, side) {
  let s = moveShort(m, side);
  if (m.cap && typeOf(m.cap) !== G) s += ' (takes ' + (ownerOf(m.cap) ? 'enemy ' : 'own ') + NAMES[typeOf(m.cap)] + ')';
  return s;
}
// Fixed-frame view for a UI: 16 cells (index = (rank-1)*4 + file) of {type, owner:'f'|'o'} or null, plus hands.
function toAbsolute(p, side) {
  const f = side === 'f' ? p : flipPos(p);
  const cells = [];
  for (let i = 0; i < 16; i++) { const c = f.b[i]; cells.push(c ? { type: NAMES[typeOf(c)], owner: ownerOf(c) ? 'o' : 'f' } : null); }
  const hand = (o) => { const a = []; for (let t = J; t <= P; t++) for (let k = 0; k < f.h[o][t]; k++) a.push(NAMES[t]); return a; };
  return { cells, handF: hand(0), handO: hand(1) };
}
function validateCounts(f, mask) {                 // f = position in the fixed frame (owner 0 = f); throws with a readable message
  const c = [0, 1, 2, 3, 4].map(() => [0, 0]);
  for (let i = 0; i < 16; i++) if (f.b[i]) c[typeOf(f.b[i])][ownerOf(f.b[i])]++;
  for (let o = 0; o < 2; o++) for (let t = J; t <= P; t++) c[t][o] += f.h[o][t];
  if (c[G][0] !== 1 || c[G][1] !== 1) throw new Error('each side needs exactly one General on the board');
  for (let t = J; t <= P; t++) {
    const present = mask.includes('GJDP'[t - 1]);
    if (c[t][0] + c[t][1] !== (present ? 2 : 0)) throw new Error(`this table has ${present ? 'exactly two' : 'no'} ${NAMES[t]} pieces in total (board + hands)`);
  }
}
// Build a position from your own UI state. cells: 16 entries, index = (rank-1)*4 + file (a1 = 0, b1 = 1, ..., d4 = 15),
// each null or {type: 'G'|'J'|'D'|'P', owner: 'f'|'o'}; handF / handO: arrays of 'J'|'D'|'P'. side = who moves.
// Throws an Error with a readable message if the position is not valid for this table.
function fromAbsolute({ cells, handF = [], handO = [] }, side = 'f', mask = 'GJDP') {
  if (!cells || cells.length !== 16) throw new Error('cells must have 16 entries');
  const f = newPos(), TY = { G, J, D, P };
  cells.forEach((c, i) => {
    if (!c) return;
    const ty = TY[c.type]; if (!ty || (c.owner !== 'f' && c.owner !== 'o')) throw new Error(`bad piece on square ${squareName(i, 'f')}`);
    f.b[i] = ty | (c.owner === 'o' ? 8 : 0);
  });
  for (const [o, hand] of [[0, handF], [1, handO]]) for (const l of hand) {
    const ty = TY[l]; if (!ty || ty === G) throw new Error(`bad hand piece '${l}' (only J, D, P can be in hand)`); f.h[o][ty]++;
  }
  if (side !== 'f' && side !== 'o') throw new Error("side must be 'f' or 'o'");
  validateCounts(f, mask);
  return { pos: side === 'f' ? f : flipPos(f), side };
}
// The text format below, for sharing / permalinks. parsePosition(positionToText(p, s)) gives p back.
function positionToText(pos, side) {
  const f = side === 'f' ? pos : flipPos(pos), rows = [];
  for (let y = 3; y >= 0; y--) {
    const r = []; for (let x = 0; x < 4; x++) { const c = f.b[y * 4 + x]; r.push(c ? NAMES[typeOf(c)] + (ownerOf(c) ? 'o' : 'f') : '.'); }
    rows.push(r.join(' '));
  }
  const hand = (o) => { const a = []; for (let t = J; t <= P; t++) for (let k = 0; k < f.h[o][t]; k++) a.push(NAMES[t]); return a.join(' '); };
  return `${rows.join('\n')}\nhand f: ${hand(0)}\nhand o: ${hand(1)}\nturn ${side}\n`;
}

// Text format shared with tb.cpp: 4 rows top first, tokens like Gf Jo . ; optional "hand f: J D", "turn o", or "start".
function parsePosition(text, mask = 'GJDP') {
  const f = newPos(); let side = 'f'; const rows = []; let isStart = false;
  const split = (l) => l.replace(/[:,]/g, ' ').trim().toLowerCase().split(/\s+/).filter(Boolean);
  for (let line of text.split(/\r?\n/)) {
    const hash = line.indexOf('#'); if (hash >= 0) line = line.slice(0, hash);
    const t = split(line); if (!t.length) continue;
    if (t[0] === 'start') { const s = startPos(mask); f.b.set(s.b); isStart = true; continue; }
    if (t[0] === 'turn') { if (t.length < 2 || (t[1] !== 'f' && t[1] !== 'o')) throw new Error('turn must be f or o'); side = t[1]; continue; }
    if (t[0] === 'hand') {
      if (t.length < 2 || (t[1] !== 'f' && t[1] !== 'o')) throw new Error("hand line must look like 'hand f: J D'");
      const o = t[1] === 'o' ? 1 : 0;
      for (const w of t.slice(2)) { const ty = { j: J, d: D, p: P }[w]; if (!ty) throw new Error(`bad hand piece '${w}' (only J, D, P can be in hand)`); f.h[o][ty]++; }
      continue;
    }
    rows.push(t);
  }
  if (!isStart) {
    if (rows.length !== 4) throw new Error("need exactly 4 board rows (top row first) or the word 'start'");
    rows.forEach((row, r) => {
      if (row.length !== 4) throw new Error('each board row needs 4 squares');
      row.forEach((tok, x) => {
        const w = tok.replace(/_/g, ''); if (['.', 'e', '-', 'empty'].includes(w)) return;
        const ty = { g: G, j: J, d: D, p: P }[w[0]];
        if (w.length !== 2 || !ty || (w[1] !== 'f' && w[1] !== 'o')) throw new Error(`bad square '${tok}'`);
        f.b[(3 - r) * 4 + x] = ty | (w[1] === 'o' ? 8 : 0);
      });
    });
  }
  validateCounts(f, mask);
  return { pos: side === 'f' ? f : flipPos(f), side };
}


// ---------------------------------------------------------------- 20-digit position code
// Digits 1-16: squares a1,b1,c1,d1, a2,...,d4 (index = (rank-1)*4+file): 0 empty, 1-4 = G/J/D/P of the player who moves
// first ('f', bottom), 5-8 = G/J/D/P of the player who moves second ('o', top). Digits 17-19: number of J, D, P in the
// hand of the first player (0-2). Digit 20: 0 = the first player is to move, 1 = the second player is to move.
// The second player's hand is not written: it is whatever is left of the two pieces of each type. Example, the start:
// "43210000000056780000". The code is a string (leading zeros matter, and 20 digits exceed exact JS numbers).

// END POSITIONS: if exactly one General (digit 1 or 5) is missing from the 16 squares, the game is over: that General
// was captured and lies under another piece. The last digit is then NOT the side to move but the number i (0-6) of the
// piece the General lies under, counting the pieces on the board in the order a1-d1, a2-d2, a3-d3, a4-d4 from 0. The
// owner of the missing General loses (whoever captured it); the owner of the piece it is under made the last move.
//
// Checks a code without throwing. Returns {legal, error (first problem or null), errors (all problems), ended, pos, side, end}.
//   normal position: ended false, pos/side = what analyze() takes, end null
//   end position:    ended true,  pos/side null (nothing to analyse), end = {loser, winner, suicide, capturer:{index, square,
//                    squareName, type, owner}, cells, handF, handO, underSq, text}
// 'legal' means the table covers it: well-formed, one General per side (or exactly one missing, see above), no more than
// two of each of J, D, P in total once the second player's hand is filled in (types absent from 'mask' must be 0).
// For an end position it is also checked that the piece could really have captured a General on that square (it must have
// an empty square to come from, by its movement rule); pass {checkCapture: false} to skip that. Positions the players could
// never reach in an ordinary game are NOT rejected (the table solves every arrangement).
function checkCode(code, mask = 'GJDP', { checkCapture = true } = {}) {
  const fail = (...errors) => ({ legal: false, error: errors[0], errors, ended: false, pos: null, side: null, end: null });
  if (typeof code !== 'string') return fail('the code must be a string of 20 digits (not a number: leading zeros matter)');
  const s = code.trim();
  if (!/^[0-9]{20}$/.test(s)) return fail(`the code must be exactly 20 digits (got ${s.length} characters${/^[0-9]*$/.test(s) ? '' : ', and some are not digits'})`);
  const d = [...s].map(Number), has = (t) => mask.includes('GJDP'[t - 1]), errors = [];
  const f = newPos(), cnt = [0, 1, 2, 3, 4].map(() => [0, 0]); let pieces = 0;
  for (let i = 0; i < 16; i++) {
    const v = d[i], sq = squareName(i, 'f'); if (v === 0) continue;
    if (v > 8) { errors.push(`square ${sq}: digit ${v} is not in 0-8`); continue; }
    const owner = v > 4 ? 1 : 0, ty = v - 4 * owner;
    if (!has(ty)) { errors.push(`square ${sq}: there is no ${NAMES[ty]} in a ${mask} game`); continue; }
    f.b[i] = ty | (owner << 3); cnt[ty][owner]++; pieces++;
  }
  for (let t = J; t <= P; t++) {
    const h = d[14 + t];                                   // digits 17, 18, 19 for J, D, P
    if (h > 2) { errors.push(`hand digit for ${NAMES[t]} is ${h}; it must be 0, 1 or 2`); continue; }
    if (h && !has(t)) { errors.push(`the first player's hand holds a ${NAMES[t]}, which does not exist in a ${mask} game`); continue; }
    f.h[0][t] = h;
  }
  const generals = cnt[G][0] + cnt[G][1], ended = generals === 1 && cnt[G][0] <= 1 && cnt[G][1] <= 1;
  for (const o of [0, 1]) if (cnt[G][o] > 1) errors.push(`the ${o ? 'second' : 'first'} player has ${cnt[G][o]} Generals (digit ${o ? 5 : 1}); at most one is allowed`);
  if (generals === 0) errors.push('both Generals are missing: only one can have been captured (the game ends at the first capture)');
  const last = d[19];
  if (!ended) {
    if (generals === 2 && last > 1) errors.push(`the last digit is ${last}; it must be 0 (first player to move) or 1 (second player to move)`);
  } else if (last >= pieces) {
    errors.push(`the last digit is ${last}: an end position needs the number (counting from 0) of the piece the captured General lies under, but only ${pieces} pieces are on the board`);
  }
  for (let t = J; t <= P; t++) {
    const total = has(t) ? 2 : 0, used = cnt[t][0] + cnt[t][1] + f.h[0][t];
    if (used > total) errors.push(`too many ${NAMES[t]}: ${cnt[t][0] + cnt[t][1]} on the board plus ${f.h[0][t]} in the first player's hand is more than ${total}`);
    else f.h[1][t] = total - used;                          // the rest is in the second player's hand
  }
  if (errors.length) return fail(...errors);
  if (!ended) {
    const side = last === 0 ? 'f' : 'o';
    return { legal: true, error: null, errors: [], ended: false, pos: side === 'f' ? f : flipPos(f), side, end: null };
  }
  // ---- end position
  let t = -1, k = last; for (let i = 0; i < 16; i++) if (f.b[i] && k-- === 0) { t = i; break; }
  const cap = f.b[t], capType = typeOf(cap), capOwner = ownerOf(cap) ? 'o' : 'f', loser = cnt[G][0] === 0 ? 'f' : 'o', winner = otherSide(loser);
  if (checkCapture) {                                       // could this piece have captured a General on square t?
    const mv = capOwner === 'f' ? f : flipPos(f), tt = capOwner === 'f' ? t : 15 - t; let possible = false;
    for (let s0 = 0; s0 < 16 && !possible; s0++) {
      if (mv.b[s0]) continue;                               // it came from a square that is empty now
      const bp = Uint8Array.from(mv.b); bp[s0] = capType; bp[tt] = 9;      // piece back on s0, a General (any) on its target
      if ((targetMask(bp, s0, capType) >> tt) & 1) possible = true;
    }
    if (!possible) return fail(`the ${NAMES[capType]} on ${squareName(t, 'f')} could not have captured a General there: it has no empty square to come from`);
  }
  const abs = toAbsolute(f, 'f');
  const end = { loser, winner, suicide: capOwner === loser, capturer: { index: last, square: t, squareName: squareName(t, 'f'), type: NAMES[capType], owner: capOwner },
                cells: abs.cells, handF: abs.handF, handO: abs.handO, underSq: t };
  end.text = `${winner} wins: ${loser}'s General was captured by ${capOwner === loser ? 'its own' : "the opponent's"} ${NAMES[capType]} on ${end.capturer.squareName}`;
  return { legal: true, error: null, errors: [], ended: true, pos: null, side: null, end };
}
function decodeCode(code, mask = 'GJDP') {            // -> { pos, side }; throws an Error describing the problem
  const r = checkCode(code, mask); if (!r.legal) throw new Error(r.error);
  if (r.ended) throw new Error(`this code is an end position (game over): ${r.end.text}. Use decodeEnd() for those.`);
  return { pos: r.pos, side: r.side };
}
function decodeEnd(code, mask = 'GJDP') {             // end position -> the 'end' object described above
  const r = checkCode(code, mask); if (!r.legal) throw new Error(r.error);
  if (!r.ended) throw new Error('this code is an ordinary position, not an end position'); return r.end;
}
const isEndCode = (code, mask = 'GJDP') => { const r = checkCode(code, mask); return r.legal && r.ended; };
const parseSquare = (q) => { if (Number.isInteger(q) && q >= 0 && q < 16) return q; const m = /^([a-d])([1-4])$/i.exec(String(q)); if (!m) throw new Error(`bad square '${q}'`); return (m[2] - 1) * 4 + m[1].toLowerCase().charCodeAt(0) - 97; };
// Build the code of an end position. 'end' = { cells, handF, handO, underSq } (underSq: 0-15 or 'c3'; the square of the
// capturing piece) as returned by decodeEnd() or by playMove(); the captured General is simply absent from 'cells'.
function encodeEnd(end, mask = 'GJDP') {
  const t = parseSquare(end.underSq ?? end.capturer?.square);
  if (!end.cells || end.cells.length !== 16) throw new Error('cells must have 16 entries');
  if (!end.cells[t]) throw new Error('there is no piece on the square the General is under');
  const TY = { G: 1, J: 2, D: 3, P: 4 }; let s = '', before = 0, gens = 0;
  end.cells.forEach((c, i) => {
    if (!c) { s += '0'; return; }
    if (c.type === 'G') gens++;
    s += TY[c.type] + 4 * (c.owner === 'o' ? 1 : 0); if (i < t) before++;
  });
  if (gens !== 1) throw new Error('an end position has exactly one General on the board (the captured one is under another piece)');
  const cntH = (hand, ty) => hand.filter((x) => x === ty).length;
  s += cntH(end.handF ?? [], 'J') + '' + cntH(end.handF ?? [], 'D') + cntH(end.handF ?? [], 'P') + before;
  const r = checkCode(s, mask); if (!r.legal) throw new Error('this end position cannot be encoded: ' + r.error);
  return s;
}
function encodeCode(pos, side, mask = 'GJDP') {       // (pos, side) -> 20-digit string
  const f = side === 'f' ? pos : flipPos(pos); let s = '';
  for (let i = 0; i < 16; i++) { const c = f.b[i]; s += c ? typeOf(c) + 4 * ownerOf(c) : 0; }
  for (let t = J; t <= P; t++) s += f.h[0][t];
  s += side === 'f' ? '0' : '1';
  const r = checkCode(s, mask); if (!r.legal) throw new Error('this position cannot be encoded: ' + r.error);
  return s;
}
const codeToText = (code, mask = 'GJDP') => { const { pos, side } = decodeCode(code, mask); return positionToText(pos, side); };
const textToCode = (text, mask = 'GJDP') => { const { pos, side } = parsePosition(text, mask); return encodeCode(pos, side, mask); };
// Rank = the table index (canonical: it ignores left-right mirroring and which player is which). 'table' is a ChunkedTable
// or a ranker from makeRanker(). All codes of equivalent positions (mirror images, colour-swapped) give the same rank.
function codeToRank(code, table) {
  const R = table.ranker || table, { pos } = decodeCode(code, R.mask); return R.rankCanon(pos);
}
// The inverse is not unique (a rank stands for a whole family of equivalent positions); this returns the canonical
// representative: the mover's General on file a or b, and 'side' (default 'f') is the player to move.
function rankToCode(rank, table, side = 'f') {
  const R = table.ranker || table;
  if (!Number.isInteger(rank) || rank < 0 || rank >= R.total) throw new Error(`rank must be an integer in 0..${R.total - 1}`);
  return encodeCode(R.unrank(rank), side, R.mask);
}
const canonicalCode = (code, table) => rankToCode(codeToRank(code, table), table, 'f');
const sameUpToSymmetry = (a, b, table) => codeToRank(a, table) === codeToRank(b, table);


// ---------------------------------------------------------------- moving a piece on a code
// Move the piece on square 'from' to square 'to' (both 0-15, the same numbering as the first 16 digits of the code:
// a1 = 0, b1 = 1, ..., d4 = 15) in the position described by 'code', and report the result. Piece moves and captures only
// (no drops). Returns {legal, code, reason, ...}: legal false -> code null and 'reason' says why (invalid code, game already
// over, empty square, the piece is not of the player to move, or the piece cannot move there). When legal:
//   code      the 20-digit code after the move (an end-position code if a General was captured)
//   mover     'f' | 'o', the player who moved; nextSide the player to move next (null if the game ended)
//   captured  null, or {type, owner:'f'|'o', own:boolean} for a captured piece (it goes to the mover's hand)
//   ended     true if a General was captured; then winner, loser, suicide and end (see checkCode) are set too
function tryMoveCode(code, from, to, mask = 'GJDP') {
  const fail = (reason) => ({ legal: false, code: null, reason });
  for (const [n, v] of [['start', from], ['destination', to]]) if (!Number.isInteger(v) || v < 0 || v > 15) return fail(`the ${n} square must be an integer from 0 to 15`);
  const r = checkCode(code, mask);
  if (!r.legal) return fail('invalid position code: ' + r.error);
  if (r.ended) return fail('the game is already over: ' + r.end.text);
  const { pos, side } = r, other = otherSide(side);
  const f2 = side === 'f' ? from : 15 - from, t2 = side === 'f' ? to : 15 - to;       // squares in the mover's view
  const pc = pos.b[f2], fn = squareName(from, 'f'), tn = squareName(to, 'f');
  if (!pc) return fail(`there is no piece on ${fn}`);
  if (ownerOf(pc) !== 0) return fail(`the piece on ${fn} belongs to the player who is not to move (${side} is to move)`);
  if (from === to) return fail('the destination must differ from the start square');
  const ty = typeOf(pc);
  if (!((targetMask(pos.b, f2, ty) >> t2) & 1)) {
    let hint = '';
    const dx = (t2 & 3) - (f2 & 3), dy = (t2 >> 2) - (f2 >> 2);
    if (ty === G && Math.abs(dx) === 1 && Math.abs(dy) === 1) hint = ': a General can move diagonally only if one of the two orthogonal squares in between is empty';
    else if (ty === P && dy === 0) hint = ': a Pye cannot slide past an occupied square';
    return fail(`a ${NAMES[ty]} on ${fn} cannot move to ${tn}${hint}`);
  }
  return resultOfMove(pos, side, { from: f2, to: t2, type: ty, cap: pos.b[t2] }, mask);
}

// Shared by tryMoveCode and tryCodeAfterMove: apply a (known legal) move to (pos, side) and describe the result.
function resultOfMove(pos, side, move, mask) {
  const other = otherSide(side);
  const captured = move.cap && typeOf(move.cap) !== G ? { type: NAMES[typeOf(move.cap)], owner: ownerOf(move.cap) ? other : side, own: ownerOf(move.cap) === 0 } : null;
  const res = playMove(pos, side, move, mask);
  if (res.ended) {
    if (!res.end.code) return { legal: false, code: null, reason: 'internal error: ' + res.end.codeError };
    return { legal: true, code: res.end.code, reason: null, mover: side, nextSide: null, captured: null, ended: true,
             winner: res.end.winner, loser: res.end.loser, suicide: res.end.suicide, end: res.end };
  }
  return { legal: true, code: encodeCode(res.pos, res.side, mask), reason: null, mover: side, nextSide: res.side, captured, ended: false };
}
// The code after playing 'move', where 'move' is one of the entries of analyze(...).moves (or analyzeCode(...).moves) obtained
// for THIS code, drops included. Returns the same kind of object as tryMoveCode; codeAfterMove returns just the code or null.
function tryCodeAfterMove(code, move, mask = 'GJDP') {
  const fail = (reason) => ({ legal: false, code: null, reason });
  const r = checkCode(code, mask);
  if (!r.legal) return fail('invalid position code: ' + r.error);
  if (r.ended) return fail('the game is already over: ' + r.end.text);
  if (!move || !Number.isInteger(move.from) || !Number.isInteger(move.to)) return fail("'move' must be one of the entries of analyze(...).moves");
  const m = legalMoves(r.pos).find((x) => x.from === move.from && x.to === move.to && x.type === move.type && x.cap === move.cap);
  if (!m) return fail('this move is not legal in this position (was it taken from the analysis of a different position?)');
  return resultOfMove(r.pos, r.side, m, mask);
}
const codeAfterMove = (code, move, mask = 'GJDP') => tryCodeAfterMove(code, move, mask).code;
// Shorthand: the resulting code, or null if the move is not possible.
const moveByCode = (code, from, to, mask = 'GJDP') => tryMoveCode(code, from, to, mask).code;

// ---------------------------------------------------------------- the chunked table
async function inflateRaw(u8) {
  if (typeof DecompressionStream !== 'undefined') {
    const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const zlib = await import(/* @vite-ignore */ 'node:zlib');       // very old Node only
  return new Uint8Array(zlib.inflateRawSync(u8));
}

// Reads a table packed by pack_tb.py: manifest.json + one small deflate-raw file per chunk, fetched whole (no Range
// requests), cached in memory. 'fmt' is 'dtm8' (byte per position: 0 draw, odd = win in n plies, even = loss in n
// plies) or 'wdl2' (2 bits per position: 0 draw, 1 win, 2 loss).
class ChunkedTable {
  constructor(baseUrl, { fetchFn = (u) => fetch(u), cacheChunks = 512 } = {}) {
    this.base = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';
    this.fetchFn = fetchFn; this.cacheLimit = cacheChunks; this.cache = new Map(); this.inflight = new Map();
    this.bytesFetched = 0; this.chunksFetched = 0;
  }
  async init() {
    const r = await this.fetchFn(this.base + 'manifest.json');
    if (!r.ok) throw new Error(`cannot load manifest (${r.status})`);
    const m = (this.manifest = await r.json());
    if (m.magic !== 'G4TB-web' || m.version !== 1) throw new Error('unsupported table manifest');
    this.fmt = m.format; this.mask = m.mask; this.ranker = makeRanker(m.mask);
    if (this.ranker.total !== m.total) throw new Error('manifest total does not match this build of the ranking');
    this.perChunk = 2 ** m.chunkLog2; return this;
  }
  chunkUrl(i) { const m = this.manifest; return `${this.base}${String(Math.floor(i / m.filesPerDir)).padStart(3, '0')}/${i}${m.ext}`; }
  async getChunk(i) {
    const hit = this.cache.get(i); if (hit) { this.cache.delete(i); this.cache.set(i, hit); return hit; }
    let pend = this.inflight.get(i);
    if (!pend) {
      pend = (async () => {
        const r = await this.fetchFn(this.chunkUrl(i));
        if (!r.ok) throw new Error(`chunk ${i} failed (${r.status})`);
        const buf = new Uint8Array(await r.arrayBuffer()); this.bytesFetched += buf.length; this.chunksFetched++;
        const data = await inflateRaw(buf);
        this.cache.set(i, data); while (this.cache.size > this.cacheLimit) this.cache.delete(this.cache.keys().next().value);
        return data;
      })().finally(() => this.inflight.delete(i));
      this.inflight.set(i, pend);
    }
    return pend;
  }
  rawAt(chunk, rank) {
    const idx = rank % this.perChunk;
    return this.fmt === 'dtm8' ? chunk[idx] : (chunk[idx >> 2] >> ((idx & 3) * 2)) & 3;
  }
  // Raw table values for many ranks; fetches each needed chunk once, in parallel.
  async getMany(ranks) {
    const ids = [...new Set(ranks.map((r) => Math.floor(r / this.perChunk)))];
    const chunks = new Map(await Promise.all(ids.map(async (i) => [i, await this.getChunk(i)])));
    return ranks.map((r) => this.rawAt(chunks.get(Math.floor(r / this.perChunk)), r));
  }
}

// ---------------------------------------------------------------- analysis
// An outcome is {kind: +1 win / 0 draw / -1 loss for the side to move, plies: number | null (unknown or draw)}.
function outcomeOf(fmt, raw) {
  if (fmt === 'dtm8') return raw === 0 ? { kind: 0, plies: null } : (raw & 1) ? { kind: 1, plies: raw } : { kind: -1, plies: raw };
  return raw === 0 ? { kind: 0, plies: null } : raw === 1 ? { kind: 1, plies: null } : { kind: -1, plies: null };
}
function moveOutcome(child) {                      // outcome of a move, from the mover's side, given the child's outcome
  const pl = child.plies === null ? null : child.plies + 1;
  return child.kind === 1 ? { kind: -1, plies: pl } : child.kind === -1 ? { kind: 1, plies: pl } : { kind: 0, plies: null };
}
const key = (o) => (o.plies === null ? Infinity : o.plies);
function compareMoves(a, b) {                      // wins (fastest first), draws, losses (slowest first)
  if (a.kind !== b.kind) return b.kind - a.kind;
  if (a.kind === 0) return 0;
  const x = key(a), y = key(b); if (x === y) return 0;
  return a.kind === 1 ? (x < y ? -1 : 1) : (x > y ? -1 : 1);
}

function requireArgs(fn, table, pos, side) {
  if (table !== null) {
    if (!table || !table.ranker || !table.manifest) throw new Error(`${fn}: the first argument must be a loaded table: const table = await new tb.ChunkedTable(url).init()`);
  }
  if (typeof pos === 'string') throw new Error(`${fn}: 'pos' is a string. If it is a 20-digit code, use tb.analyzeCode(table, code), or call tb.checkCode(code) and pass its .pos`);
  if (pos && typeof pos === 'object' && !pos.b && ('legal' in pos || 'ended' in pos)) throw new Error(`${fn}: you passed the whole result of checkCode(); pass its .pos (and .side) instead`);
  if (!pos || !(pos.b instanceof Uint8Array) || !Array.isArray(pos.h)) throw new Error(`${fn}: 'pos' is ${pos === undefined ? 'undefined' : pos === null ? 'null (an end position has no pos: check r.ended)' : 'not a position object'}; pass the .pos from tb.checkCode(code), tb.decodeCode(code), tb.startPos() or tb.fromAbsolute(...)`);
  if (side !== 'f' && side !== 'o') throw new Error(`${fn}: 'side' must be 'f' or 'o' (got ${JSON.stringify(side)}); pass the .side that goes with pos`);
}
// Value of 'pos' (mover's view) and all its legal moves with outcomes, best first. 'side' ('f' or 'o') says who is to
// move and is only used for naming squares. With a 'wdl2' table the depth is only known where it can be derived directly
// (immediate wins and moves into them); plies is null where unknown.
async function analyze(table, pos, side = 'f') {
  requireArgs('analyze', table, pos, side);
  const moves = legalMoves(pos), R = table.ranker, other = otherSide(side);
  const selfWin = moves.some(capturesOpposingGeneral);
  const items = moves.map((m) => ({ ...m, child: null, kind: 0, plies: null, rank: -1, fixed: null }));
  for (const it of items) {
    if (capturesGeneral(it)) { it.fixed = { kind: capturesOpposingGeneral(it) ? 1 : -1, plies: 1 }; continue; }
    it.child = applyMove(pos, it);
    if (canCaptureGeneral(it.child)) it.fixed = { kind: -1, plies: 2 };    // child wins at once, so this move loses in 2
    else it.rank = R.rankCanon(it.child);
  }
  const need = items.filter((it) => it.rank >= 0).map((it) => it.rank), selfRank = selfWin ? -1 : R.rankCanon(pos);
  if (selfRank >= 0) need.push(selfRank);
  const raws = need.length ? await table.getMany(need) : [];
  let q = 0;
  for (const it of items) {
    const o = it.fixed ?? moveOutcome(outcomeOf(table.fmt, raws[q++]));
    it.kind = o.kind; it.plies = o.plies;
  }
  const value = selfWin ? { kind: 1, plies: 1 } : outcomeOf(table.fmt, raws[q]);
  value.text = outcomeText(value, side);
  items.sort(compareMoves);                        // Array.prototype.sort is stable
  const best = items.length ? items[0] : null;
  return {
    side, value, rank: selfRank >= 0 ? selfRank : null,
    moves: items.map((it, i) => {
      const isDrop = it.from < 0, cap = it.cap && typeOf(it.cap) !== G ? { type: NAMES[typeOf(it.cap)], owner: ownerOf(it.cap) ? other : side, own: ownerOf(it.cap) === 0 } : null;
      const o = { kind: it.kind, plies: it.plies };
      return {
        index: i + 1, from: it.from, to: it.to, type: it.type, cap: it.cap, kind: it.kind, plies: it.plies,   // raw (mover's view)
        piece: NAMES[it.type], isDrop, fromSq: isDrop ? null : squareName(it.from, side), toSq: squareName(it.to, side),
        captured: cap, terminal: capturesGeneral(it) ? (capturesOpposingGeneral(it) ? 'wins' : 'loses') : null,
        text: moveText(it, side), short: moveShort(it, side), outcome: moveOutcomeText(o), best: compareMoves(it, best) === 0,
        resultCode: capturesGeneral(it) ? playMove(pos, side, it, table.mask).end.code : encodeCode(it.child, other, table.mask),
      };
    }),
  };
}
function moveOutcomeText(o) {
  if (o.kind === 0) return 'draw';
  return (o.kind === 1 ? 'wins' : 'loses') + (o.plies === null ? '' : ` in ${o.plies}`);
}
// Play one of the moves returned by analyze(). Returns {ended:false, pos, side} for the next position, or
// {ended:true, winner:'f'|'o', reason} when a General was captured.
function playMove(pos, side, move, mask = 'GJDP') {
  requireArgs('playMove', null, pos, side);
  if (!move || typeof move.to !== 'number') throw new Error("playMove: 'move' must be one of the entries of analyze(...).moves");
  const other = otherSide(side);
  if (capturesGeneral(move)) {
    const wins = capturesOpposingGeneral(move);
    const q = clonePos(pos); q.b[move.to] = q.b[move.from]; q.b[move.from] = 0;     // the General stays under the capturing piece
    const abs = toAbsolute(q, side);
    const end = { cells: abs.cells, handF: abs.handF, handO: abs.handO, underSq: side === 'f' ? move.to : 15 - move.to,
                  loser: wins ? other : side, winner: wins ? side : other, suicide: !wins };
    let full = end;                                                    // same fields as checkCode(...).end, plus the code
    try { const code = encodeEnd(end, mask); full = { ...decodeEnd(code, mask), code }; } catch (e) { end.code = null; end.codeError = e.message; }
    return { ended: true, winner: full.winner, reason: wins ? `${side} captures the opposing General` : `${side} captured its own General`, end: full };
  }
  return { ended: false, pos: applyMove(pos, move), side: other };
}
// Line of best play (a draw shuffles forever, so it is cut at maxPlies): [{side, move (the analyze() entry)}...]
async function bestLine(table, pos, side, maxPlies = 60) {
  requireArgs('bestLine', table, pos, side);
  const line = []; let ended = null;
  for (let i = 0; i < maxPlies; i++) {
    const a = await analyze(table, pos, side), m = a.moves[0];
    line.push({ side, move: m });
    const r = playMove(pos, side, m, table.mask);
    if (r.ended) { ended = { winner: r.winner, reason: r.reason, end: r.end }; break; }
    pos = r.pos; side = r.side;
  }
  return { line, ended };
}

// One call from a 20-digit code to everything: 
//   {legal:false, error}                         invalid code
//   {legal:true, ended:true, end}                end position (a General was captured); nothing to analyse
//   {legal:true, ended:false, code, ...}         plus everything analyze() returns: side, value, rank, moves
async function analyzeCode(table, code) {
  const r = checkCode(code, table.mask);
  if (!r.legal) return { legal: false, ended: false, error: r.error, errors: r.errors };
  if (r.ended) return { legal: true, ended: true, code, end: r.end };
  return { legal: true, ended: false, code, ...(await analyze(table, r.pos, r.side)) };
}
function outcomeText(o, side) {
  const other = otherSide(side);
  if (o.kind === 0) return 'draw (neither side can force a win)';
  const who = o.kind === 1 ? side : other;
  return `${who} wins` + (o.plies === null ? '' : ` in ${o.plies} plies`);
}

global.tb = {ChunkedTable, D, G, J, P, analyze, analyzeCode, applyMove, bestLine, canCaptureGeneral, canonicalCode, capturesGeneral, capturesOpposingGeneral, checkCode, clonePos, codeAfterMove, codeToRank, codeToText, decodeCode, decodeEnd, encodeCode, encodeEnd, flipPos, fromAbsolute, isEndCode, legalMoves, makeRanker, mirrorPos, moveByCode, moveShort, moveText, newPos, otherSide, outcomeText, parsePosition, playMove, posFromArrays, positionToText, rankToCode, sameUpToSymmetry, squareName, startPos, targetMask, textToCode, toAbsolute, tryCodeAfterMove, tryMoveCode};
})(typeof window !== "undefined" ? window : globalThis);
