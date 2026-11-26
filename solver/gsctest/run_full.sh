#!/bin/sh
# Full-game solve of the 4x4 drop-chess variant. Needs: g++ with OpenMP, >= 8 GB RAM, ~12 GB free disk.
# Usage: sh run_full.sh            (set THREADS to limit cores, e.g. THREADS=16 sh run_full.sh)
set -e
export OMP_NUM_THREADS=${THREADS:-$(nproc)}
g++ -O3 -march=native -std=c++17 -fopenmp -o tb tb.cpp

echo "== 1. correctness gates on reduced games (a few minutes)"
for m in GP GD GJ; do ./tb $m --both --verify --check 300 7 >/dev/null; done      # forward vs retrograde vs graph vs brute force
for m in GP GD GJ; do ./tb $m --predtest; done                                   # unmoves == forward-move predecessors
for m in GDP GJP GJD; do
  ./tb $m --save $m.tb >/dev/null 2>&1; ./tb --query $m.tb --verifytable          # every entry satisfies the defining equations
done
echo "== 2. unmove/rank tests on the full game (no table needed)"
./tb GJDP --ranktest --rankcheck 5000000
./tb GJDP --predsample 200000

echo "== 3. cost model for this machine"
./tb GJDP --bench 300000 --rankcheck 10

echo "== 4. the solve (checkpoint every 10 levels; if interrupted, re-run step 4b)"
./tb GJDP --ckpt full.ckpt --ckpt-every 10 --save full.tb 2>&1 | tee full.log
[ -f full.tb ] || { echo "solve did not finish (see full.log); resume with step 4b"; exit 1; }
# 4b. resume after an interruption (or after a depth-limit stop with an older build):
#     ./tb --resume full.ckpt --ckpt full.ckpt --ckpt-every 10 --save full.tb 2>&1 | tee -a full.log

echo "== 5. verification of the finished table"
./tb --query full.tb --verifytable --sample 20000000      # quick: 2e7 random positions
# ./tb --query full.tb --verifytable                      # exhaustive: every position (several core-hours)
echo "start position:"; echo start | ./tb --query full.tb --pv 60
