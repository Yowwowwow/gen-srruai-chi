import { readFileSync } from 'node:fs';
import * as tb from './tb.mjs';
let fails = 0; const check = (c, m) => { if (!c) { if (fails++ < 10) console.log('FAIL:', m); } };
const same = (x, y) => x.b.every((v, k) => v === y.b[k]) && [0, 1].every((o) => x.h[o].every((v, k) => v === y.h[o][k]));
const R = tb.makeRanker('GJDP');
const cases = readFileSync(process.argv[2] || 'rt_gjdp.jsonl', 'utf8').split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));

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
  'both Generals missing': '04210000000006780000',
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
check(!tb.checkCode(12345678901234567890).legal, 'a number is rejected');
check(!tb.checkCode('43210000000056780000', 'GJP').legal, 'D present in a GJP game is rejected');
check(tb.checkCode('43210000000056780000').legal, 'the start position is legal');
let threw = false; try { tb.decodeCode('1234'); } catch (e) { threw = true; } check(threw, 'decodeCode throws on illegal codes');
console.log(fails ? `FAILED (${fails})` : 'ALL CODE TESTS PASSED'); process.exit(fails ? 1 : 0);
