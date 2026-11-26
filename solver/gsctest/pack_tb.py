#!/usr/bin/env python3
"""Pack a solved table (.tb, from `tb --save`) into many small static files for GitHub Pages / any static host.

  python3 pack_tb.py full.tb out_dir --format wdl2     # win/draw/loss only, 2 bits per position (smaller)
  python3 pack_tb.py full.tb out_dir --format dtm8     # exact distance to the end, 1 byte per position

Each chunk (2**chunk_log2 positions) is compressed on its own with raw deflate and written to its own file, so a
browser fetches whole small files (no HTTP Range requests, no server logic). Chunks are numbered in rank order:
file = out_dir/<i // 1000, 3 digits>/<i>.bin. A manifest.json describes the layout. Needs numpy.
"""
import argparse, json, os, struct, sys, zlib, mmap, time
from concurrent.futures import ThreadPoolExecutor
import numpy as np

HEADER = struct.Struct('<4sI8sQQ')   # magic, version, mask, total, reserved  (32 bytes)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('table'); ap.add_argument('out')
    ap.add_argument('--format', choices=['dtm8', 'wdl2'], required=True)
    ap.add_argument('--chunk-log2', type=int, default=None, help='positions per chunk = 2**N (default 17 for dtm8, 19 for wdl2)')
    ap.add_argument('--level', type=int, default=9)
    ap.add_argument('--jobs', type=int, default=os.cpu_count() or 1)
    ap.add_argument('--files-per-dir', type=int, default=1000)
    a = ap.parse_args()
    L = a.chunk_log2 or (17 if a.format == 'dtm8' else 19)
    per = 1 << L

    f = open(a.table, 'rb')
    magic, ver, mask, total, _ = HEADER.unpack(f.read(HEADER.size))
    if magic != b'G4TB' or ver != 1:
        sys.exit('not a finished table (expected header G4TB version 1; checkpoints are not accepted)')
    mask = mask.rstrip(b'\0').decode()
    mm = mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)
    data = np.frombuffer(mm, dtype=np.uint8, offset=HEADER.size, count=total)
    chunks = (total + per - 1) // per
    lut = np.zeros(256, np.uint8)
    for v in range(1, 256): lut[v] = 1 if v & 1 else 2           # win = 1, loss = 2, draw = 0
    os.makedirs(a.out, exist_ok=True)
    sizes = np.zeros(chunks, np.int64)

    def work(i):
        raw = data[i * per:(i + 1) * per]
        if a.format == 'wdl2':
            c = lut[raw]
            pad = (-len(c)) % 4
            if pad: c = np.concatenate([c, np.zeros(pad, np.uint8)])
            c = c.reshape(-1, 4)
            raw = (c[:, 0] | (c[:, 1] << 2) | (c[:, 2] << 4) | (c[:, 3] << 6)).astype(np.uint8)
        co = zlib.compressobj(a.level, zlib.DEFLATED, -15)
        blob = co.compress(raw.tobytes()) + co.flush()
        d = os.path.join(a.out, '%03d' % (i // a.files_per_dir)); os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, '%d.bin' % i), 'wb') as g: g.write(blob)
        sizes[i] = len(blob)

    t0 = time.time()
    with ThreadPoolExecutor(a.jobs) as ex:
        for k, _ in enumerate(ex.map(work, range(chunks))):
            if k % 500 == 0: print(f'  chunk {k}/{chunks}  ({time.time() - t0:.0f}s)', file=sys.stderr)
    manifest = dict(magic='G4TB-web', version=1, mask=mask, total=int(total), format=a.format, chunkLog2=L, chunks=chunks,
                    filesPerDir=a.files_per_dir, ext='.bin', codec='deflate-raw',
                    compressedBytes=int(sizes.sum()), largestChunk=int(sizes.max()))
    with open(os.path.join(a.out, 'manifest.json'), 'w') as g: json.dump(manifest, g, indent=1)
    print(f'{a.format}: {chunks} files, {sizes.sum() / 1e6:.1f} MB total (largest file {sizes.max() / 1024:.1f} KB, '
          f'average {sizes.mean() / 1024:.1f} KB); ratio {total * (1 if a.format == "dtm8" else 0.25) / sizes.sum():.2f}x vs packed raw')

if __name__ == '__main__':
    main()
