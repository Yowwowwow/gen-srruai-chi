import { readFileSync } from 'node:fs';
import * as tb from './tb.mjs';
let fails = 0; const check = (c, m) => { if (!c) { if (fails++ < 10) console.log('FAIL:', m); } };
const same = (x, y) => x.b.every((v, k) => v === y.b[k]) && [0, 1].every((o) => x.h[o].every((v, k) => v === y.h[o][k]));
const R = tb.makeRanker('GJDP');
// Test positions: from a vector file made by the C++ tool (this also cross-checks ranks against C++), or, if no file is
// given, 100,000 random positions generated here (round trips only).
//   ./tb GJDP --dump 300000 > rt_gjdp.jsonl ; node test_code.mjs rt_gjdp.jsonl
let cases;
if (process.argv[2]) {
  cases = readFileSync(process.argv[2], 'utf8').split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
  console.log(`using ${cases.length} position vectors from ${process.argv[2]} (ranks are compared with the C++ tool)`);
} else {
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648);
  cases = [];
  for (let i = 0; i < 100000; i++) {
    const rank = (rnd() * 2147483648 + rnd()) % R.total; let p = R.unrank(rank); if (rnd() & 1) p = tb.mirrorPos(p);
    cases.push({ b: [...p.b], h: [[...p.h[0]], [...p.h[1]]], rank });
  }
  console.log('no vector file given: using 100000 locally generated positions (rank comparison is against this library itself)');
}

// start position
check(tb.encodeCode(tb.startPos(), 'f') === '43210000000056780000', 'start position code');
check(tb.codeToText('43210000000056780000').startsWith('Go Jo Do Po'), 'start text');
console.log('start position code:', tb.encodeCode(tb.startPos(), 'f'));

// round trips on random full-game positions, both sides to move
let n = 0;
for (const [i, c] of cases.entries()) {
  const p = tb.posFromArrays(c.b, c.h);
  for (const side of ['f', 'o']) {
    const code = tb.encodeCode(p, side), r = tb.checkCode(code);
    check(r.legal && r.side === side && same(r.pos, p), `code round trip (${code})`);
    check(tb.codeToRank(code, R) === c.rank, `rank of code ${code}: ${tb.codeToRank(code, R)} != ${c.rank}`);
    check(tb.textToCode(tb.codeToText(code)) === code, `text round trip ${code}`);
    n++;
  }
  // rank -> code -> rank, and canonical codes agree for mirrored/colour-swapped versions
  const rc = tb.rankToCode(c.rank, R, i % 2 ? 'o' : 'f');
  check(tb.codeToRank(rc, R) === c.rank, `rank -> code -> rank at ${c.rank}`);
  const mirrored = tb.encodeCode(tb.mirrorPos(p), 'f'), plain = tb.encodeCode(p, 'f');
  check(tb.sameUpToSymmetry(mirrored, plain, R) && tb.canonicalCode(mirrored, R) === tb.canonicalCode(plain, R), 'mirror equivalence');
}
console.log(`round trips: ${n} (position, side) pairs from ${cases.length} random positions`);

// illegal codes must be rejected with a useful message
const bad = {
  'too short': '4321000000005678000', 'too long': '435210000000056780000', 'letters': '4321000000005678000x', 'empty': '',
  'digit 9 on a square': '93210000000056780000',
  'two first-player Generals': '43210000000056180000',
  'no second-player General': '43210000000006780000',
  'hand digit 3': '43210000000056780300',
  'turn digit 2': '43210000000056780002',
  'four J on the board': '43212200000056780000',
  'two J on the board + one J in the first player hand': '43210000000056781000',
  'both Generals missing': '04200000000006780000',
};
for (const [name, code] of Object.entries(bad)) { const r = tb.checkCode(code); check(!r.legal && r.error, `should be illegal: ${name}`); console.log(`  rejected (${name}): ${r.error}`); }
// legal codes with hands and the second player to move; the second player's hand is whatever is left
{
  const r = tb.checkCode('40010000000056780101');            // f: P a1, G d1, D in hand; o: G J D P on rank 4, so o holds the one remaining J; o to move
  check(r.legal && r.side === 'o', 'legal code with hand piece and second player to move');
  if (r.legal) {
    const f = r.side === 'f' ? r.pos : tb.flipPos(r.pos);
    check(f.h[0][3] === 1 && f.h[1][2] === 1 && f.h[1][3] === 0 && f.h[1][4] === 0, `implied hands wrong: f=${[...f.h[0]]} o=${[...f.h[1]]}`);
    check(tb.encodeCode(r.pos, r.side) === '40010000000056780101', 'encode(decode(code)) is the code');
    console.log('example: hands of the second player filled in as', [...f.h[1]].slice(2).join(','), '(J,D,P)');
  }
}
check(tb.checkCode('43010000000056780100').legal === false, 'D at b1 + enemy D + D in hand = 3 D: illegal');

// ---------------------------------------------------------------- end positions (captured General under a piece)
{
  let nOpp = 0, nSuicide = 0, bad = 0;
  const seen = new Set();
  for (const [i, c] of cases.entries()) {
    const p = tb.posFromArrays(c.b, c.h), side = i % 2 ? 'o' : 'f';
    for (const m of tb.legalMoves(p)) {
      if (!tb.capturesGeneral(m)) continue;
      const r = tb.playMove(p, side, m, 'GJDP'); const e = r.end;
      const key = r.end?.code; 
      const okEnd = r.ended && e && e.code && tb.checkCode(e.code).legal && tb.checkCode(e.code).ended;
      if (!okEnd) { bad++; check(false, `captured-General end position not accepted: ${e && (e.code ?? e.codeError)}`); continue; }
      const dec = tb.decodeEnd(e.code);
      const sameCells = JSON.stringify(dec.cells) === JSON.stringify(e.cells) && dec.handF.join() === e.handF.join() && dec.handO.join() === e.handO.join();
      check(sameCells && dec.loser === e.loser && dec.winner === e.winner && dec.suicide === e.suicide && dec.capturer.square === e.underSq, `end round trip ${e.code}`);
      check(tb.encodeEnd(dec) === e.code, `encodeEnd(decodeEnd) ${e.code}`);
      check(dec.capturer.owner === side, 'capturer is the player who moved');
      check(dec.loser === (tb.capturesOpposingGeneral(m) ? (side === 'f' ? 'o' : 'f') : side), 'loser is the owner of the captured General');
      let threw = false; try { tb.decodeCode(e.code); } catch { threw = true; } check(threw, 'decodeCode must refuse end positions');
      check(tb.checkCode(e.code).pos === null, 'no pos for end positions');
      if (tb.capturesOpposingGeneral(m)) nOpp++; else nSuicide++;
    }
  }
  console.log(`end positions from real captures: ${nOpp} captures of the opposing General, ${nSuicide} suicidal captures; ${bad} rejected or inconsistent`);
  check(nOpp > 1000 && nSuicide > 10, 'enough end positions tested');
}
// hand-made end positions
{
  const legal = '20010030004006780000';        // f J on a1 captured o's General coming from the empty b2 (silver steps back diagonally)
  const r = tb.checkCode(legal);
  check(r.legal && r.ended && r.end.loser === 'o' && r.end.winner === 'f' && !r.end.suicide && r.end.capturer.squareName === 'a1' && r.end.capturer.type === 'J', 'legal end position');
  console.log('end position example:', r.end.text);
  const impossible = '20010300004006780000';   // same, but b2 is occupied: the J on a1 had no square to come from
  const r2 = tb.checkCode(impossible); check(!r2.legal, 'impossible capture rejected'); console.log('  rejected (impossible capture):', r2.error);
  check(tb.checkCode(impossible, 'GJDP', { checkCapture: false }).legal, 'capture check can be switched off');
  const badLast = { 'last digit 7 (only 7 pieces: 0-6)': '20010030004006780007', 'last digit beyond the piece count': '40010000000006700004' };
  for (const [n, c] of Object.entries(badLast)) { const x = tb.checkCode(c); check(!x.legal, `should be illegal: ${n}`); console.log(`  rejected (${n}): ${x.error}`); }
  check(tb.isEndCode(legal) && !tb.isEndCode('43210000000056780000'), 'isEndCode');
  // both Generals present and last digit 2..6 is still an error for an ordinary position
  check(!tb.checkCode('43210000000056780005').legal, 'ordinary position with last digit 5 is illegal');
  // suicide: f's General (d1) under an f piece? f P at c1 takes f G at... square d1 holds the capturer.
  const suic = tb.checkCode('43200000000056780010'.replace('4320', '4302'));   // just a sanity parse, must not throw
  check(typeof suic.legal === 'boolean', 'checkCode never throws');
}
check(!tb.checkCode(12345678901234567890).legal, 'a number is rejected');
check(!tb.checkCode('43210000000056780000', 'GJP').legal, 'D present in a GJP game is rejected');
check(tb.checkCode('43210000000056780000').legal, 'the start position is legal');
let threw = false; try { tb.decodeCode('1234'); } catch (e) { threw = true; } check(threw, 'decodeCode throws on illegal codes');
console.log(fails ? `FAILED (${fails})` : 'ALL CODE TESTS PASSED'); process.exit(fails ? 1 : 0);
