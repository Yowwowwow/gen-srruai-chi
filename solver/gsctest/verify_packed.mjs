// Checks a packed table directory against the original solved table file, with no web server needed.
//   node verify_packed.mjs full.tb packed_dir [samples] [--all] [--dump vectors.jsonl]
//   samples   number of random ranks to compare (default 1,000,000), plus all chunk boundaries
//   --all     exhaustive: decode every chunk and compare every position (reads the whole 3.9 GB file; several minutes)
//   --dump f  also compare full analyses against vectors made by:  ./tb --query full.tb --dump 20000 | grep '^{' > f
import fs from 'node:fs';
import path from 'node:path';
import * as tb from './tb.mjs';

const args = process.argv.slice(2), flag = (n) => args.includes(n);
const dumpFile = flag('--dump') ? args[args.indexOf('--dump') + 1] : null;
const pos = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--dump');
const [tbFile, dir] = pos, samples = Number(pos[2] ?? 1000000);
if (!tbFile || !dir) { console.log('usage: node verify_packed.mjs full.tb packed_dir [samples] [--all] [--dump vectors.jsonl]'); process.exit(2); }

const fd = fs.openSync(tbFile, 'r'), head = Buffer.alloc(32); fs.readSync(fd, head, 0, 32, 0);
if (head.toString('latin1', 0, 4) !== 'G4TB' || head.readUInt32LE(4) !== 1) { console.log('not a finished table file'); process.exit(2); }
const mask = head.toString('latin1', 8, 16).replace(/\0.*$/, ''), total = Number(head.readBigUInt64LE(16));

// A fetch replacement that reads local files, so the real ChunkedTable code path is what gets tested.
const localFetch = async (p) => {
  try { const b = fs.readFileSync(p); return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; }
  catch { return { ok: false, status: 404 }; }
};
const table = await new tb.ChunkedTable(dir.replace(/\/?$/, '/'), { fetchFn: localFetch, cacheChunks: 64 }).init();
const m = table.manifest;
console.log(`table file: mask ${mask}, ${total} positions | packed: ${m.format}, ${m.chunks} chunks of ${table.perChunk}, ${(m.compressedBytes / 1e6).toFixed(1)} MB`);
let bad = 0; const fail = (msg) => { if (bad++ < 10) console.log('FAIL:', msg); };
if (m.mask !== mask || m.total !== total) fail('manifest does not match the table file');
const expectRaw = (v) => (m.format === 'dtm8' ? v : v === 0 ? 0 : (v & 1) ? 1 : 2);   // table byte -> stored value
const one = Buffer.alloc(1);
const fileByte = (r) => { fs.readSync(fd, one, 0, 1, 32 + r); return one[0]; };

// 1. boundaries + random samples
const ranks = [0, total - 1]; for (let i = 1; i < m.chunks; i++) ranks.push(i * table.perChunk - 1, i * table.perChunk);
let seed = 12345; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed; };
for (let i = 0; i < samples; i++) ranks.push((rnd() * 2147483648 + rnd()) % total);
for (let i = 0; i < ranks.length; i += 20000) {
  const part = ranks.slice(i, i + 20000), raws = await table.getMany(part);
  part.forEach((r, k) => { if (raws[k] !== expectRaw(fileByte(r))) fail(`rank ${r}: packed ${raws[k]} != table ${expectRaw(fileByte(r))}`); });
}
console.log(`compared ${ranks.length} positions (all chunk boundaries + random): ${bad} mismatches`);

// 2. exhaustive
if (flag('--all')) {
  const buf = Buffer.alloc(table.perChunk); const t0 = Date.now();
  for (let i = 0; i < m.chunks; i++) {
    const n = Math.min(table.perChunk, total - i * table.perChunk); fs.readSync(fd, buf, 0, n, 32 + i * table.perChunk);
    const c = await table.getChunk(i); let diff = 0;
    for (let k = 0; k < n; k++) if (table.rawAt(c, i * table.perChunk + k) !== expectRaw(buf[k])) { diff++; break; }
    if (diff) fail(`chunk ${i} differs`);
    if (i % 2000 === 0) console.log(`  chunk ${i}/${m.chunks} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
  console.log(`exhaustive comparison of all ${total} positions: ${bad} mismatches`);
}

// 3. analyses against C++ vectors
if (dumpFile) {
  const cases = fs.readFileSync(dumpFile, 'utf8').split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l)); let abad = 0;
  for (const c of cases) {
    const p = tb.posFromArrays(c.b, c.h), res = await tb.analyze(table, p);
    const kind = c.v === 0 ? 0 : (c.v & 1 ? 1 : -1); let ok = res.value.kind === kind && res.moves.length === c.moves.length;
    if (ok && m.format === 'dtm8') ok = res.value.plies === (c.v || null) && c.moves.every(([f, t, ty, cap, k, pl], i) => { const x = res.moves[i]; return x.from === f && x.to === t && x.type === ty && x.cap === cap && x.kind === k && x.plies === (k === 0 ? null : pl); });
    if (ok && m.format === 'wdl2') ok = c.moves.every(([f, t, ty, cap, k]) => res.moves.find((x) => x.from === f && x.to === t && x.type === ty && x.cap === cap)?.kind === k);
    if (!ok) { abad++; fail(`analysis mismatch at rank ${c.rank}`); }
  }
  console.log(`analysis of ${cases.length} C++ vectors: ${abad} mismatches`);
}
console.log(bad ? `FAILED (${bad})` : 'OK: packed table matches the solved table'); process.exit(bad ? 1 : 0);
