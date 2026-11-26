// Tests the JavaScript port against vectors produced by the C++ tool, using real packed chunk files over HTTP.
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import * as tb from './tb.mjs';

const ROOT = process.argv[2] || '.';
const readLines = (f) => readFileSync(path.join(ROOT, f), 'utf8').split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
let failures = 0;
const check = (cond, msg) => { if (!cond) { if (failures++ < 10) console.log('FAIL:', msg); } };

// 1. ranking vs C++ (full game and a reduced game; no table needed)
for (const [mask, file] of [['GJDP', 'rt_gjdp.jsonl'], ['GJP', 'rt_gjp.jsonl']]) {
  const R = tb.makeRanker(mask), cases = readLines(file); let bad = 0;
  for (const c of cases) {
    const p = tb.posFromArrays(c.b, c.h);
    const r = R.rankCanon(p); if (r !== c.rank) { bad++; check(false, `${mask}: rank ${r} != ${c.rank}`); continue; }
    const u = R.unrank(c.rank), canon = R.needsMirror(p) ? tb.mirrorPos(p) : p;
    if (!(u.b.every((v, i) => v === canon.b[i]) && [0, 1].every((o) => u.h[o].every((v, i) => v === canon.h[o][i])))) { bad++; check(false, `${mask}: unrank mismatch at ${c.rank}`); }
  }
  console.log(`ranking ${mask}: ${cases.length} positions from C++, ${bad} mismatches (total ${R.total})`);
}

// 2. analysis vs C++ over HTTP with both table formats (static file server with no Range support at all)
const server = http.createServer((req, res) => {
  const f = path.resolve(ROOT, '.' + decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(path.resolve(ROOT)) || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': 'application/octet-stream' }); createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}/`;
const cases = readLines('tt_gjp.jsonl');
for (const dir of ['web_gjp_dtm8', 'web_gjp_wdl2', 'web_gjp_wdl2_19']) {
  const table = await new tb.ChunkedTable(base + dir + '/').init(); const fmt = table.fmt;
  let bad = 0, moves = 0, t0 = Date.now(), unknownDepths = 0;
  for (const c of cases) {
    const p = tb.posFromArrays(c.b, c.h);
    const res = await tb.analyze(table, p);
    const expKind = c.v === 0 ? 0 : (c.v & 1 ? 1 : -1), expPl = c.v === 0 ? null : c.v;
    let ok = res.value.kind === expKind && (fmt === 'wdl2' ? (res.value.plies === null || res.value.plies === expPl) : res.value.plies === expPl);
    ok = ok && res.moves.length === c.moves.length;
    if (ok) for (let i = 0; i < c.moves.length && ok; i++) {
      const [from, to, type, cap, kind, plies] = c.moves[i], m = res.moves[i]; moves++;
      const sameMove = m.from === from && m.to === to && m.type === type && m.cap === cap;
      const expPlies = kind === 0 ? null : plies;
      if (fmt === 'dtm8') ok = sameMove && m.kind === kind && m.plies === expPlies;
      else {                                          // wdl2: order may differ among moves of equal kind; compare by move identity
        const mm = res.moves.find((x) => x.from === from && x.to === to && x.type === type && x.cap === cap);
        if (mm && mm.plies === null && kind !== 0) unknownDepths++;
        ok = !!mm && mm.kind === kind && (mm.plies === null || mm.plies === expPlies) && m.kind === res.moves[i].kind;
      }
    }
    if (!ok) { bad++; check(false, `${fmt}: analysis mismatch at rank ${c.rank} (expected value ${c.v})`); }
  }
  console.log(`analysis ${dir} (${fmt}, ${table.perChunk} positions/chunk): ${cases.length} positions, ${moves} moves checked, ${bad} mismatches; ` +
    `${table.chunksFetched} chunk fetches, ${(table.bytesFetched / 1e6).toFixed(2)} MB downloaded, ${((Date.now() - t0) / cases.length).toFixed(2)} ms/position` + (fmt === 'wdl2' ? `; depth unknown for ${unknownDepths} of ${moves} moves` : ''));
}
// 3. text parsing round trip against the standard start position and a tactical position
{
  const { pos, side } = tb.parsePosition('start', 'GJP');
  const R = tb.makeRanker('GJP');
  check(side === 'f' && R.rankCanon(pos) >= 0, 'start parse');
  const t = await new tb.ChunkedTable(base + 'web_gjp_dtm8/').init();
  const a = await tb.analyze(t, tb.parsePosition('Go Po . .\nPf . Jo .\n. . . Jf\n. . . Gf', 'GJP').pos);
  check(a.value.kind === 1 && a.value.plies === 1 && a.moves[0].kind === 1 && a.moves[0].plies === 1, 'tactical position: f captures the General');
  console.log('tactical position value:', tb.outcomeText(a.value, 'f'), '| best move:', tb.moveText(a.moves[0], 'f'));
  let threw = false; try { tb.parsePosition('Go . . .\n. . . .\n. . . .\n. . . .', 'GJP'); } catch { threw = true; } check(threw, 'bad position rejected');
}
server.close();
console.log(failures ? `FAILED (${failures})` : 'ALL TESTS PASSED');
process.exit(failures ? 1 : 0);
