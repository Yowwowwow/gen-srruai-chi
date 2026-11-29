// Tests moveByCode / tryMoveCode.
//   node test_move.mjs [vectors_with_moves.jsonl (from: ./tb --query gjp.tb --dump N)] [vectors.jsonl (from: ./tb GJDP --dump N)]
import { readFileSync, existsSync } from 'node:fs';
import * as tb from './tb.mjs';
let fails = 0; const check = (c, m) => { if (!c) { if (fails++ < 10) console.log('FAIL:', m); } };
const load = (f) => readFileSync(f, 'utf8').split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// 1. legality against the C++ move generator (reduced game GJP, both sides to move)
const f1 = process.argv[2];
if (f1 && existsSync(f1)) {
  const cases = load(f1); let pairs = 0, legal = 0;
  for (const c of cases) {
    const p = tb.posFromArrays(c.b, c.h);
    for (const side of ['f', 'o']) {
      const code = tb.encodeCode(p, side, 'GJP'), exp = new Set();
      for (const [from, to, , , ,] of c.moves) if (from >= 0) exp.add((side === 'f' ? from : 15 - from) * 16 + (side === 'f' ? to : 15 - to));
      for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) {
        const r = tb.tryMoveCode(code, a, b, 'GJP'), want = exp.has(a * 16 + b); pairs++;
        if (r.legal !== want) check(false, `legality differs from C++ for ${code} ${a}->${b}: js ${r.legal} (${r.reason}), C++ ${want}`);
        if (r.legal) legal++; else check(r.code === null && typeof r.reason === 'string' && r.reason.length > 0, 'illegal result must carry null code and a reason');
        check(tb.moveByCode(code, a, b, 'GJP') === r.code, 'moveByCode agrees with tryMoveCode');
      }
    }
  }
  console.log(`legality vs C++: ${cases.length * 2} (position, side) pairs, ${pairs} (from, to) pairs, ${legal} legal moves, ${fails} mismatches`);
} else console.log('(skipping the C++ legality comparison: pass a vector file made with --query ... --dump)');

// 2. result invariants on full-game positions
const f2 = process.argv[3];
if (f2 && existsSync(f2)) {
  const cases = load(f2).slice(0, 20000); let moves = 0, ends = 0, caps = 0;
  for (const [i, c] of cases.entries()) {
    const p = tb.posFromArrays(c.b, c.h), side = i % 2 ? 'o' : 'f', code = tb.encodeCode(p, side);
    const before = [...code].map(Number), me = side === 'f' ? 0 : 1;           // owner offset of the mover's digits
    for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) {
      const r = tb.tryMoveCode(code, a, b); if (!r.legal) continue; moves++;
      const after = [...r.code].map(Number), piece = before[a], taken = before[b];
      check(piece !== 0 && (piece > 4 ? 1 : 0) === me, 'only the mover\'s pieces move');
      check(r.mover === side, 'mover');
      if (r.ended) {
        ends++; check(tb.checkCode(r.code).ended && r.nextSide === null, 'end code is an end position');
        check(taken !== 0 && (taken % 4 === 1 || taken === 5 || taken === 1), 'ended only by capturing a General (digit 1 or 5)');
        check(r.loser === (taken === 1 ? 'f' : 'o') && r.winner !== r.loser, 'loser is the owner of the captured General');
        check(after[b] === piece && after[a] === 0, 'capturing piece sits on the General\'s square');
        continue;
      }
      // ordinary move: board, hand and turn digits
      const exp = before.slice(0, 16); exp[b] = piece; exp[a] = 0;
      check(same(after.slice(0, 16), exp), `board after ${code} ${a}->${b}`);
      const hand = before.slice(16, 19).slice(), capType = taken ? ((taken - 1) % 4) + 1 : 0;
      if (taken) { caps++; check(r.captured && r.captured.type === 'GJDP'[capType - 1] && capType !== 1, 'captured piece reported'); }
      // the piece goes to the MOVER's hand; the code only stores the first player's hand digits
      if (taken && side === 'f') hand[capType - 2]++;
      if (taken && side === 'o') { /* second player's hand is implied; first player's digits unchanged */ }
      check(same(after.slice(16, 19), hand), `hand digits after ${code} ${a}->${b} (expected ${hand}, got ${after.slice(16, 19)})`);
      check(after[19] === (side === 'f' ? 1 : 0) && r.nextSide === tb.otherSide(side), 'turn flips');
    }
  }
  console.log(`invariants on full-game positions: ${cases.length} positions, ${moves} legal moves (${caps} captures, ${ends} General captures), ${fails} failures`);
}

// 3. examples and error handling
const start = '43210000000056780000';
check(tb.moveByCode(start, 0, 4) === '03214000000056780001', 'Pye a1-a2');
check(tb.moveByCode(start, 1, 6) === null, 'a Di cannot move diagonally');
check(tb.moveByCode(start, 12, 8) === null, 'cannot move the opponent\'s piece');
check(tb.moveByCode(start, 4, 5) === null, 'empty start square');
check(tb.moveByCode(start, 0, 0) === null, 'same square');
check(tb.moveByCode(start, 0, 16) === null && tb.moveByCode(start, -1, 4) === null && tb.moveByCode(start, 0.5, 4) === null && tb.moveByCode(start, '0', 4) === null, 'bad squares');
check(tb.moveByCode('1234', 0, 4) === null, 'invalid code');
const endCode = '20010030004006780000';
check(tb.moveByCode(endCode, 0, 4) === null && /already over/.test(tb.tryMoveCode(endCode, 0, 4).reason), 'no moves after the game ended');
// a General capture ends the game: f Pye a3 takes o's General on a4 (code made from the earlier tactical position)
{
  const { pos, side } = tb.parsePosition('Go Po . .\nPf . Jo .\n. . . Jf\n. . . Gf', 'GJP'); const code = tb.encodeCode(pos, side, 'GJP');
  const r = tb.tryMoveCode(code, 8, 12, 'GJP');
  check(r.legal && r.ended && r.winner === 'f' && r.loser === 'o' && !r.suicide && tb.checkCode(r.code, 'GJP').ended, 'Pye takes the General');
  console.log('example: a3xa4 captures the General ->', r.code, '|', r.end.text);
}
console.log(fails ? `FAILED (${fails})` : 'ALL MOVE TESTS PASSED'); process.exit(fails ? 1 : 0);
