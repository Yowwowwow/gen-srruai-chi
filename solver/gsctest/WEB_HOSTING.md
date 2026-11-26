# Putting the tablebase on a GitHub Pages site

## Constraints (GitHub docs, checked Nov 2026)
- Published Pages site: **max 1 GB**; source repo recommended max 1 GB; a single file over **100 MB** is rejected
  (50 MB warns); soft bandwidth limit 100 GB/month; a deployment times out after 10 minutes.
- Git LFS / Release assets cannot be used: release downloads redirect to a host with no CORS headers, so a browser cannot read them.
- Pages does serve HTTP Range requests, but its CDN has had bugs with them on large binary files (gzip applied to partial
  responses). So this design avoids Range requests entirely.

## Design: many small chunk files, fetched whole
`tools/pack_tb.py` cuts the solved table (in rank order) into chunks, compresses each chunk separately (raw deflate) and
writes one file per chunk (`<i/1000>/<i>.bin`) plus `manifest.json`. The browser computes the rank of a position,
works out which chunk holds it, fetches that one small file, inflates it with the built-in `DecompressionStream('deflate-raw')`
(Chrome/Edge 103+, Firefox 113+, Safari 16.4+) and caches it. Analysing one position touches one chunk per legal move.

Two formats (same library, chosen by the manifest):

| format | holds | positions/chunk | files (full game) | est. size (full game) |
|---|---|---|---|---|
| `wdl2` | win / draw / loss, 2 bits per position | 2^19 | ~7,400 | **~210-290 MB** |
| `dtm8` | exact plies to the end, 1 byte per position | 2^17 | ~29,700 | **~930-1000 MB** |

The estimates are extrapolated from the G+J+P, G+D+P and G+J+D tables (the three-piece-type reductions), measured with the same packer:
`wdl2` 0.9 MB and `dtm8` 3.9 MB per 16.4M positions, times 238. The real full-game ratio may differ: **run the packer
on the real table and read the printed total before deciding.**

With `wdl2` the page still shows exact depth where it is free to compute (win in 1, and moves that lose in 2); otherwise
it says win/loss without a number. Exact depth everywhere needs `dtm8`, which at ~1 GB does not fit safely on Pages next
to the page itself. Options: (a) `wdl2` on Pages, `dtm8` on a second host with CORS (Cloudflare R2 public bucket, Hugging Face
dataset...) loaded only when the user asks for exact depths; the chunk files need only plain GET, so any static host works;
(b) `wdl2` only.

## Steps
```
python3 tools/pack_tb.py full.tb site/tb_wdl --format wdl2          # prints total size and file count
python3 tools/pack_tb.py full.tb site/tb_dtm --format dtm8          # only if it fits where you host it
cp web/tb.mjs site/ ; touch site/.nojekyll
```
Deploy with a GitHub Actions Pages workflow (the 10-builds/hour soft limit does not apply to custom workflows). Keep the
deployed site under 1 GB and watch the 10-minute deploy timeout. In the page:
```js
import { ChunkedTable, analyze, parsePosition, startPos, moveText } from './tb.mjs';
const table = await new ChunkedTable('./tb_wdl/').init();
const { value, moves } = await analyze(table, startPos());      // best moves first
```
`tests`: `node web/test_tb.mjs <dir>` compares the library with C++ output (see the script header).
