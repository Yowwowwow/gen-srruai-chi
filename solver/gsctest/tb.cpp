// 4x4 drop-chess variant: perfect ranking + array-based (tablebase-style) solver.
// Usage: ./tb [pieces=GP] [--verify] [--check N D] [--rankcheck N] [--save file]
//   pieces     subset of "GJDP" (G required); "GJDP" is the full game (~7.8e9 positions = 7.8 GB table)
//   --verify   enumerate reachable positions from the start, solve them with an explicit graph and compare
//   --check    compare N random positions with the independent depth-limited brute force (depth cap D)
//   --rankcheck N   round-trip tests of rank/unrank
//   --save f   write the table (1 byte/position) to file f
// Table byte: 0 = draw/unknown, odd d = win in d plies for side to move, even d = loss in d plies.
#include <bits/stdc++.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
using namespace std;
typedef uint64_t u64;

enum { G = 1, J = 2, D = 3, P = 4 };           // piece types
// cell code: 0 = empty, else type | (owner << 3); owner 0 = side to move ("mine"), 1 = opponent.
// Positions are ALWAYS stored from the mover's view: mover moves "up" (+y). Rank 0 is the mover's back rank.
struct Pos {
    uint8_t b[16];       // index = y*4 + x
    uint8_t h[2][5];     // h[owner][type]: pieces in hand (types J,D,P only); h[0] = mover's hand
};
struct Key { u64 a; uint16_t h; bool operator==(const Key& o) const { return a == o.a && h == o.h; } };
struct KeyHash { size_t operator()(const Key& k) const { return (k.a * 0x9E3779B97F4A7C15ULL) ^ (k.h * 0xC2B2AE3D27D4EB4FULL); } };

static inline int ownerOf(int c) { return c >> 3; }
static inline int typeOf(int c) { return c & 7; }
static inline bool inb(int x, int y) { return x >= 0 && x < 4 && y >= 0 && y < 4; }

Key keyOf(const Pos& p) {
    Key k{0, 0};
    for (int i = 0; i < 16; i++) k.a |= (u64)p.b[i] << (4 * i);
    int s = 0;
    for (int o = 0; o < 2; o++) for (int t = J; t <= P; t++) { k.h |= (uint16_t)(p.h[o][t] << s); s += 2; }
    return k;
}
// Switch to the opponent's point of view: rotate board 180 degrees, swap owners and hands.
Pos flipPos(const Pos& p) {
    Pos q; memset(&q, 0, sizeof q);
    for (int i = 0; i < 16; i++) { int c = p.b[i]; if (c) c ^= 8; q.b[15 - i] = (uint8_t)c; }
    for (int t = 0; t < 5; t++) { q.h[0][t] = p.h[1][t]; q.h[1][t] = p.h[0][t]; }
    return q;
}

// Generates successors (in the next mover's view). If the mover can capture the opponent's General,
// sets win=true (children not needed). Moves capturing the mover's own General are skipped (always losing).
void gen(const Pos& p, bool& win, vector<Pos>& out) {
    win = false; out.clear();
    auto empty = [&](int x, int y) { return p.b[y * 4 + x] == 0; };
    for (int i = 0; i < 16; i++) {
        int pc = p.b[i];
        if (!pc || ownerOf(pc) != 0) continue;
        int x = i % 4, y = i / 4, t = typeOf(pc);
        int tg[8]; int n = 0;
        auto add = [&](int tx, int ty) { tg[n++] = ty * 4 + tx; };
        if (t == G) {
            for (int dx = -1; dx <= 1; dx++) for (int dy = -1; dy <= 1; dy++) {
                if (!dx && !dy) continue;
                int tx = x + dx, ty = y + dy; if (!inb(tx, ty)) continue;
                if (dx && dy && !(empty(x + dx, y) || empty(x, y + dy))) continue;
                add(tx, ty);
            }
        } else if (t == J) {
            if (inb(x, y + 1)) add(x, y + 1);
            for (int dx = -1; dx <= 1; dx += 2) for (int dy = -1; dy <= 1; dy += 2)
                if (inb(x + dx, y + dy)) add(x + dx, y + dy);
        } else if (t == D) {
            static const int ox[4] = {1, -1, 0, 0}, oy[4] = {0, 0, 1, -1};
            for (int k = 0; k < 4; k++) if (inb(x + ox[k], y + oy[k])) add(x + ox[k], y + oy[k]);
        } else { // P
            if (inb(x, y + 1)) add(x, y + 1);
            for (int dx = -1; dx <= 1; dx += 2)
                for (int tx = x + dx; inb(tx, y); tx += dx) { add(tx, y); if (!empty(tx, y)) break; }
        }
        for (int k = 0; k < n; k++) {
            int to = tg[k], c = p.b[to];
            if (c && typeOf(c) == G) { if (ownerOf(c) == 1) { win = true; out.clear(); return; } continue; }
            Pos q = p; q.b[to] = (uint8_t)pc; q.b[i] = 0;
            if (c) q.h[0][typeOf(c)]++;               // captured piece (either owner) goes to mover's hand
            out.push_back(flipPos(q));
        }
    }
    for (int t = J; t <= P; t++) if (p.h[0][t])
        for (int s = 0; s < 16; s++) if (!p.b[s]) {
            Pos q = p; q.b[s] = (uint8_t)t; q.h[0][t]--;
            out.push_back(flipPos(q));
        }
}

Pos startPos(const string& mask) {
    Pos p; memset(&p, 0, sizeof p);
    auto in = [&](int t) { return mask.find("GJDP"[t - 1]) != string::npos; };
    int bottom[4] = {P, D, J, G};                     // Pf Df Jf Gf
    int top[4] = {G, J, D, P};                        // Go Jo Do Po
    for (int x = 0; x < 4; x++) {
        if (in(bottom[x])) p.b[0 * 4 + x] = (uint8_t)bottom[x];
        if (in(top[x])) p.b[3 * 4 + x] = (uint8_t)(top[x] | 8);
    }
    return p;
}
void printPos(const Pos& p) {
    const char* nm = " GJDP";
    for (int y = 3; y >= 0; y--) {
        for (int x = 0; x < 4; x++) {
            int c = p.b[y * 4 + x];
            if (!c) printf(" . "); else printf(" %c%c", nm[typeOf(c)], ownerOf(c) ? 'o' : 'f');
        }
        puts("");
    }
    printf("hand mover:"); for (int t = J; t <= P; t++) for (int k = 0; k < p.h[0][t]; k++) printf(" %c", nm[t]);
    printf("  opp:"); for (int t = J; t <= P; t++) for (int k = 0; k < p.h[1][t]; k++) printf(" %c", nm[t]);
    puts("\n");
}

// ---------------- independent brute-force: depth-limited, memoised ----------------
unordered_map<u64, char> memoW[40], memoL[40];
static u64 mix(const Key& k) { return KeyHash()(k); }
bool mustLose(const Pos& p, int n);
bool canWin(const Pos& p, int n) {                    // mover can force a win within n plies
    if (n < 1) return false;
    Key k = keyOf(p); u64 hk = mix(k);
    auto it = memoW[n].find(hk); if (it != memoW[n].end()) return it->second;
    bool win; vector<Pos> ch; gen(p, win, ch);
    bool r = win;
    if (!r && n >= 3) for (auto& c : ch) if (mustLose(c, n - 1)) { r = true; break; }
    return memoW[n][hk] = r;
}
bool mustLose(const Pos& p, int n) {                  // mover is forced to lose within n plies
    if (n < 1) return false;
    Key k = keyOf(p); u64 hk = mix(k);
    auto it = memoL[n].find(hk); if (it != memoL[n].end()) return it->second;
    bool win; vector<Pos> ch; gen(p, win, ch);
    bool r;
    if (win) r = false;
    else if (ch.empty()) r = true;                    // only suicidal moves exist
    else { r = true; for (auto& c : ch) if (!canWin(c, n - 1)) { r = false; break; } }
    return memoL[n][hk] = r;
}


// ======================= ranking =======================
// A position (mover's view) = [2 Generals] + for each present type t in {J,D,P} a pair of identical copies,
// each on a free square (with an owner) or in a hand (with an owner).
// rank = gi * cnt[0][14] + sum over types of local_k, where for type k with m free squares:
//   a=0 on board : option = number in mover's hand (0..2)                          -> 3 options
//   a=1 on board : option = (freeIndex*2 + boardOwner)*2 + handOwner                -> 4m options
//   a=2 on board : option = (j(j-1)/2 + i)*4 + owner(lower sq)*2 + owner(upper sq)  -> 4*C(m,2) options
// and cnt[k][m] = number of arrangements of types k.. with m free squares.
static int Ktypes = 0, typesPresent[3];
static u64 cnt[4][17];
static u64 TOTAL = 0;
static inline u64 C2(u64 m) { return m * (m - 1) / 2; }
static inline u64 CNT(int k, int m) { return m < 0 ? 0 : cnt[k][m]; }

void initRanking(const string& mask) {
    Ktypes = 0;
    for (int t = J; t <= P; t++) if (mask.find("GJDP"[t - 1]) != string::npos) typesPresent[Ktypes++] = t;
    for (int m = 0; m <= 16; m++) cnt[Ktypes][m] = 1;
    for (int k = Ktypes - 1; k >= 0; k--)
        for (int m = 0; m <= 16; m++) {
            u64 v = 3 * cnt[k + 1][m];
            if (m >= 1) v += 4ULL * m * cnt[k + 1][m - 1];
            if (m >= 2) v += 4ULL * C2(m) * cnt[k + 1][m - 2];
            cnt[k][m] = v;
        }
    TOTAL = 120ULL * cnt[0][14];          // mover's General restricted to files 0/1 (mirror symmetry): half of 240
}
static inline int selectFree(unsigned used, int idx) {      // idx-th (0-based) square not in 'used'
    for (int s = 0; s < 16; s++) if (!(used >> s & 1)) { if (idx-- == 0) return s; }
    return -1;
}
// Mirror symmetry (file x -> 3-x): all four pieces move symmetrically, so a position and its mirror image have the
// same value. The canonical representative has the mover's General on file 0 or 1; the two are never equal.
static inline bool needsMirror(const Pos& p) { for (int i = 0; i < 16; i++) if (p.b[i] == G) return (i & 3) >= 2; return false; }
Pos mirrorPos(const Pos& p) {
    Pos q = p;
    for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) q.b[y * 4 + 3 - x] = p.b[y * 4 + x];
    return q;
}
u64 rankPos(const Pos& p);
u64 rankCanon(const Pos& p) { return needsMirror(p) ? rankPos(mirrorPos(p)) : rankPos(p); }
u64 rankPos(const Pos& p) {
    int g0 = -1, g1 = -1;
    for (int i = 0; i < 16; i++) { int c = p.b[i]; if (c && typeOf(c) == G) (ownerOf(c) == 0 ? g0 : g1) = i; }
    u64 R = (u64)(((g0 >> 2) * 2 + (g0 & 3)) * 15 + g1 - (g1 > g0)) * cnt[0][14];   // requires g0 on file 0/1
    unsigned used = (1u << g0) | (1u << g1);
    for (int k = 0; k < Ktypes; k++) {
        int t = typesPresent[k], a = 0, sq[2] = {0, 0}, ow[2] = {0, 0};
        for (int i = 0; i < 16; i++) { int c = p.b[i]; if (c && typeOf(c) == t) { sq[a] = i; ow[a] = ownerOf(c); a++; } }
        int m = 16 - __builtin_popcount(used);
        auto fidx = [&](int s) { return __builtin_popcount(~used & ((1u << s) - 1) & 0xFFFFu); };
        if (a == 0) R += (u64)p.h[0][t] * cnt[k + 1][m];
        else if (a == 1) {
            int ho = p.h[0][t] == 1 ? 0 : 1;
            u64 opt = (u64)((fidx(sq[0]) * 2 + ow[0]) * 2 + ho);
            R += 3 * cnt[k + 1][m] + opt * cnt[k + 1][m - 1];
            used |= 1u << sq[0];
        } else {
            u64 i = fidx(sq[0]), j = fidx(sq[1]);
            u64 opt = (j * (j - 1) / 2 + i) * 4 + ow[0] * 2 + ow[1];
            R += 3 * cnt[k + 1][m] + 4ULL * m * cnt[k + 1][m - 1] + opt * cnt[k + 1][m - 2];
            used |= (1u << sq[0]) | (1u << sq[1]);
        }
    }
    return R;
}
Pos unrankPos(u64 R) {
    Pos p; memset(&p, 0, sizeof p);
    u64 gi = R / cnt[0][14], rem = R % cnt[0][14];
    int g0m = gi / 15, r = gi % 15, g0 = (g0m >> 1) * 4 + (g0m & 1), g1 = r + (r >= g0);
    p.b[g0] = G; p.b[g1] = G | 8;
    unsigned used = (1u << g0) | (1u << g1);
    for (int k = 0; k < Ktypes; k++) {
        int t = typesPresent[k], m = 16 - __builtin_popcount(used);
        u64 base1 = 3 * cnt[k + 1][m];
        u64 base2 = base1 + (m >= 1 ? 4ULL * m * cnt[k + 1][m - 1] : 0);
        if (rem < base1) {
            u64 c = cnt[k + 1][m]; int h0 = rem / c; rem %= c;
            p.h[0][t] = h0; p.h[1][t] = 2 - h0;
        } else if (rem < base2) {
            rem -= base1; u64 c = cnt[k + 1][m - 1]; u64 opt = rem / c; rem %= c;
            int ho = opt & 1, o = (opt >> 1) & 1, sqi = opt >> 2;
            int s = selectFree(used, sqi);
            p.b[s] = (uint8_t)(t | (o << 3)); p.h[ho][t] = 1; used |= 1u << s;
        } else {
            rem -= base2; u64 c = cnt[k + 1][m - 2]; u64 opt = rem / c; rem %= c;
            int oo = opt & 3; u64 pr = opt >> 2;
            u64 j = 1; while ((j + 1) * j / 2 <= pr) j++;        // largest j with j(j-1)/2 <= pr
            u64 i = pr - j * (j - 1) / 2;
            int si = selectFree(used, i), sj = selectFree(used, j);
            p.b[si] = (uint8_t)(t | ((oo >> 1) << 3)); p.b[sj] = (uint8_t)(t | ((oo & 1) << 3));
            used |= (1u << si) | (1u << sj);
        }
    }
    return p;
}

// ======================= array solver =======================
static inline uint8_t ld(const uint8_t* t, u64 i) { return __atomic_load_n(&t[i], __ATOMIC_RELAXED); }
static inline void st(uint8_t* t, u64 i, uint8_t v) { __atomic_store_n(&t[i], v, __ATOMIC_RELAXED); }

bool solveTable(uint8_t* tb) {
    for (int d = 1; d <= 254; d++) {
        u64 labelled = 0;
        #pragma omp parallel
        {
            vector<Pos> ch;
            #pragma omp for schedule(dynamic, 4096) reduction(+:labelled)
            for (long long ii = 0; ii < (long long)TOTAL; ii++) {
                u64 i = (u64)ii;
                if (ld(tb, i)) continue;
                Pos p = unrankPos(i);
                bool win; gen(p, win, ch);
                if (d & 1) {                                   // looking for "win in d"
                    bool w = false;
                    if (win) w = (d == 1);
                    else if (d >= 3) for (auto& c : ch) { uint8_t v = ld(tb, rankCanon(c)); if (v && !(v & 1)) { w = true; break; } }
                    if (w) { st(tb, i, (uint8_t)d); labelled++; }
                } else {                                       // looking for "loss in d": every move leads to a known win
                    if (win) continue;
                    if (ch.empty()) { fprintf(stderr, "unexpected: no non-suicidal move\n"); abort(); }
                    bool l = true;
                    for (auto& c : ch) { uint8_t v = ld(tb, rankCanon(c)); if (!(v & 1)) { l = false; break; } }
                    if (l) { st(tb, i, (uint8_t)d); labelled++; }
                }
            }
        }
        fprintf(stderr, "  ply %3d: %llu new positions\n", d, (unsigned long long)labelled);
        if (labelled == 0) return true;
    }
    fprintf(stderr, "depth exceeded 254 plies: need a wider table\n");
    return false;
}


// ======================= unmove generation =======================
// Squares a piece of 'type' standing on square s can reach on board b (mover's view, forward = +y).
static unsigned targetMask(const uint8_t* b, int s, int type) {
    int x = s & 3, y = s >> 2; unsigned m = 0;
    auto add = [&](int tx, int ty) { m |= 1u << (ty * 4 + tx); };
    auto emp = [&](int tx, int ty) { return b[ty * 4 + tx] == 0; };
    if (type == G) {
        for (int dx = -1; dx <= 1; dx++) for (int dy = -1; dy <= 1; dy++) {
            if (!dx && !dy) continue;
            int tx = x + dx, ty = y + dy; if (!inb(tx, ty)) continue;
            if (dx && dy && !(emp(x + dx, y) || emp(x, y + dy))) continue;
            add(tx, ty);
        }
    } else if (type == J) {
        if (inb(x, y + 1)) add(x, y + 1);
        for (int dx = -1; dx <= 1; dx += 2) for (int dy = -1; dy <= 1; dy += 2) if (inb(x + dx, y + dy)) add(x + dx, y + dy);
    } else if (type == D) {
        static const int ox[4] = {1, -1, 0, 0}, oy[4] = {0, 0, 1, -1};
        for (int k = 0; k < 4; k++) if (inb(x + ox[k], y + oy[k])) add(x + ox[k], y + oy[k]);
    } else {
        if (inb(x, y + 1)) add(x, y + 1);
        for (int dx = -1; dx <= 1; dx += 2) for (int tx = x + dx; inb(tx, y); tx += dx) { add(tx, y); if (!emp(tx, y)) break; }
    }
    return m;
}
// All (predecessor, move) pairs whose move leads exactly to position c. For each one, f(p) is called with the
// predecessor in the view of the player who made the move. One call per distinct forward move, no duplicates.
template <class F> void forEachUnmove(const Pos& c, F&& f) {
    Pos q = flipPos(c);                       // the position right after the move, from the mover's own view
    for (int t = 0; t < 16; t++) {
        int pc = q.b[t];
        if (!pc || ownerOf(pc) != 0) continue;
        int T = typeOf(pc);
        if (T != G) { Pos p = q; p.b[t] = 0; p.h[0][T]++; f(p); }                     // the piece was just dropped
        for (int s = 0; s < 16; s++) {
            if (q.b[s]) continue;                                                      // the piece came from an empty square
            uint8_t bp[16]; memcpy(bp, q.b, 16); bp[s] = (uint8_t)pc; bp[t] = 0;
            if (!(targetMask(bp, s, T) >> t & 1)) continue;
            Pos p = q; p.b[s] = (uint8_t)pc; p.b[t] = 0; f(p);                         // quiet move s -> t
            for (int U = J; U <= P; U++) if (q.h[0][U])                                // capture of a U owned by either side
                for (int o = 0; o < 2; o++) { Pos p2 = q; p2.b[s] = (uint8_t)pc; p2.b[t] = (uint8_t)(U | (o << 3)); p2.h[0][U]--; f(p2); }
        }
    }
}

struct TBHeader { char magic[4]; uint32_t version; char mask[8]; u64 total; u64 reserved; };
// ======================= counter-based retrograde solver =======================
// Table byte: 1..190 = resolved at that depth (odd = win, even = loss); 191..254 = unresolved, 190 + (number of moves
// whose child is not yet known to be a win). Level d is processed after level d-1 is complete, by scanning for byte==d.
#ifndef MAXD
#define MAXD 190
#endif
static const int MAXDEPTH = MAXD;      // depths 1..MAXDEPTH live in the table byte; deeper ones go to a sparse tail map
static string gCkpt, gMask; static int gCkptEvery = 0, gStopAfter = 0, gStartLevel = 0; static bool gResumed = false, gStopped = false;

// Checkpoint = header (version 2, reserved = last completed level) + raw table in the working encoding.
// Level boundaries are the only consistent states (counter decrements are not idempotent), so we only save there.
static bool writeCheckpoint(const uint8_t* tb, int level) {
    string tmp = gCkpt + ".tmp";
    FILE* f = fopen(tmp.c_str(), "wb"); if (!f) { perror("checkpoint"); return false; }
    TBHeader hd; memset(&hd, 0, sizeof hd); memcpy(hd.magic, "G4TB", 4); hd.version = 2; strncpy(hd.mask, gMask.c_str(), 8); hd.total = TOTAL; hd.reserved = level;
    bool ok = fwrite(&hd, sizeof hd, 1, f) == 1 && fwrite(tb, 1, TOTAL, f) == TOTAL;
    ok = (fclose(f) == 0) && ok;
    if (ok) ok = rename(tmp.c_str(), gCkpt.c_str()) == 0;
    fprintf(stderr, "  checkpoint at level %d %s\n", level, ok ? "written" : "FAILED");
    return ok;
}
bool solveRetro(uint8_t* tb) {
    auto T0 = chrono::steady_clock::now();
    auto el = [&]() { return chrono::duration<double>(chrono::steady_clock::now() - T0).count(); };
    if (!gResumed) {
        u64 nmax = 0;
        #pragma omp parallel
        {
            vector<Pos> ch; u64 lm = 0;
            #pragma omp for schedule(dynamic, 4096)
            for (long long ii = 0; ii < (long long)TOTAL; ii++) {
                Pos p = unrankPos((u64)ii); bool win; gen(p, win, ch);
                if (win) { st(tb, ii, 1); continue; }
                if (ch.empty() || ch.size() > 64) { fprintf(stderr, "unexpected move count %zu\n", ch.size()); abort(); }
                st(tb, ii, (uint8_t)(MAXDEPTH + ch.size())); lm = max<u64>(lm, ch.size());
            }
            #pragma omp critical
            nmax = max(nmax, lm);
        }
        fprintf(stderr, "  [%7.1fs] initialised (max moves in a position: %llu)\n", el(), (unsigned long long)nmax);
        if (!gCkpt.empty()) writeCheckpoint(tb, 0);
    }
    for (int d = gStartLevel + 1; d < MAXDEPTH; d++) {
        u64 processed = 0;
        #pragma omp parallel reduction(+:processed)
        {
            vector<u64> buf;
            #pragma omp for schedule(dynamic, 8192)
            for (long long ii = 0; ii < (long long)TOTAL; ii++) {
                if (ld(tb, ii) != d) continue;
                processed++;
                buf.clear();
                forEachUnmove(unrankPos((u64)ii), [&](const Pos& p) { u64 pi = rankCanon(p); buf.push_back(pi); __builtin_prefetch(&tb[pi], 1); });
                for (u64 pi : buf) {
                    uint8_t b = ld(tb, pi);
                    for (;;) {
                        if (b <= MAXDEPTH) break;                                           // already resolved
                        uint8_t nb;
                        if (!(d & 1)) nb = (uint8_t)(d + 1);                                // child is lost for its mover: we win
                        else nb = (b == MAXDEPTH + 1) ? (uint8_t)(d + 1) : (uint8_t)(b - 1); // one more move refuted; none left: we lose
                        if (__atomic_compare_exchange_n(&tb[pi], &b, nb, false, __ATOMIC_RELAXED, __ATOMIC_RELAXED)) break;
                    }
                }
            }
        }
        fprintf(stderr, "  [%7.1fs] depth %3d: %llu positions\n", el(), d, (unsigned long long)processed);
        if (processed == 0) {
            #pragma omp parallel for
            for (long long ii = 0; ii < (long long)TOTAL; ii++) if (tb[ii] > MAXDEPTH) tb[ii] = 0;   // unresolved = draw
            return true;
        }
        bool last = (gStopAfter && d == gStopAfter);
        if (!gCkpt.empty() && ((gCkptEvery && d % gCkptEvery == 0) || last)) writeCheckpoint(tb, d);
        if (last) { gStopped = true; return true; }
    }
    // ---- tail: levels beyond MAXDEPTH have very few positions, so they are kept in a sparse map. ----
    // A tail position gets table byte 255 ("resolved, depth in the map"); counters never reach 255 (max 64 moves).
    if (!gCkpt.empty() && gStartLevel < MAXDEPTH - 1) writeCheckpoint(tb, MAXDEPTH - 1);   // not needed when resuming from it
    fprintf(stderr, "  [%7.1fs] continuing beyond %d plies with the sparse tail\n", el(), MAXDEPTH);
    unordered_map<u64, int> tail;
    vector<u64> cur, next;
    for (u64 i = 0; i < TOTAL; i++) if (tb[i] == MAXDEPTH) cur.push_back(i);        // level MAXDEPTH, created by level MAXDEPTH-1
    int d = MAXDEPTH;
    while (!cur.empty()) {
        if (d + 1 > 254) { fprintf(stderr, "depth exceeds 254 plies: the table needs 16-bit entries\n"); return false; }
        next.clear();
        for (u64 i : cur) {
            forEachUnmove(unrankPos(i), [&](const Pos& p) {
                u64 pi = rankCanon(p); uint8_t b = tb[pi];
                if (b <= MAXDEPTH || b == 255) return;                                  // already resolved
                if (!(d & 1) || b == MAXDEPTH + 1) { tb[pi] = 255; tail[pi] = d + 1; next.push_back(pi); }
                else tb[pi] = (uint8_t)(b - 1);
            });
        }
        fprintf(stderr, "  [%7.1fs] depth %3d: %zu positions\n", el(), d, cur.size());
        d++; cur.swap(next);
    }
    #pragma omp parallel for
    for (long long ii = 0; ii < (long long)TOTAL; ii++) if (tb[ii] > MAXDEPTH) tb[ii] = 0;   // unresolved = draw (also clears 255)
    for (auto& kv : tail) tb[kv.first] = (uint8_t)kv.second;                                   // final byte = depth, up to 254
    fprintf(stderr, "  deepest level reached: %d plies\n", d - 1);
    return true;
}

// Test: for every position c, the unmove list must equal the predecessor list obtained from forward move generation.
int predTest() {
    vector<vector<uint32_t>> pred(TOTAL);
    vector<Pos> ch; vector<char> isWin(TOTAL);
    for (u64 i = 0; i < TOTAL; i++) {
        Pos p = unrankPos(i); bool win; gen(p, win, ch); isWin[i] = win;
        for (auto& c : ch) pred[rankCanon(c)].push_back((uint32_t)i);
    }
    u64 bad = 0, edges = 0;
    for (u64 i = 0; i < TOTAL; i++) {
        vector<uint32_t> got;
        forEachUnmove(unrankPos(i), [&](const Pos& p) { u64 pi = rankCanon(p); if (!isWin[pi]) got.push_back((uint32_t)pi); });
        vector<uint32_t> want = pred[i];
        sort(got.begin(), got.end()); sort(want.begin(), want.end());
        edges += want.size();
        if (got != want && bad++ < 5) { printf("UNMOVE MISMATCH at %llu: got %zu want %zu\n", (unsigned long long)i, got.size(), want.size()); printPos(unrankPos(i)); }
    }
    printf("unmove test: %llu positions, %llu edges, %llu mismatching positions\n", (unsigned long long)TOTAL, (unsigned long long)edges, (unsigned long long)bad);
    return bad != 0;
}


// Sampled version of the same test for tables too big to enumerate: checks both directions on random positions.
int predSample(int n) {
    mt19937_64 rng(777); u64 bad = 0; vector<Pos> ch, ch2;
    for (int it = 0; it < n; it++) {
        // direction 1: forward moves of random p must all be found by unmoves of their children, with equal multiplicity
        u64 pi = rng() % TOTAL; Pos p = unrankPos(pi); bool win; gen(p, win, ch);
        map<u64, int> m1; for (auto& c : ch) m1[rankCanon(c)]++;
        for (auto& kv : m1) {
            int found = 0; forEachUnmove(unrankPos(kv.first), [&](const Pos& q) { if (rankCanon(q) == pi) found++; });
            if (found != kv.second && bad++ < 5) printf("dir1 mismatch: p=%llu child=%llu forward=%d unmove=%d\n", (unsigned long long)pi, (unsigned long long)kv.first, kv.second, found);
        }
        // direction 2: unmoves of random c must be real forward moves, with equal multiplicity
        u64 ci = rng() % TOTAL; Pos c = unrankPos(ci);
        map<u64, int> m2; forEachUnmove(c, [&](const Pos& q) { m2[rankCanon(q)]++; });
        for (auto& kv : m2) {
            Pos q = unrankPos(kv.first); bool w2; gen(q, w2, ch2);
            if (w2) continue;                                   // positions that win at once have no counted edges
            int fw = 0; for (auto& x : ch2) if (rankCanon(x) == ci) fw++;
            if (fw != kv.second && bad++ < 5) printf("dir2 mismatch: c=%llu pred=%llu unmove=%d forward=%d\n", (unsigned long long)ci, (unsigned long long)kv.first, kv.second, fw);
        }
    }
    printf("sampled unmove test (%d samples each way): %llu mismatches\n", n, (unsigned long long)bad);
    return bad != 0;
}

// ======================= verification against the explicit-graph solver =======================
int verifyGraph(const string& mask, const uint8_t* tb) {
    vector<Pos> nodes; unordered_map<Key, int, KeyHash> id; vector<vector<int>> ch; vector<char> immWin;
    Pos s = startPos(mask); id[keyOf(s)] = 0; nodes.push_back(s);
    vector<Pos> tmp;
    for (size_t i = 0; i < nodes.size(); i++) {
        bool win; gen(nodes[i], win, tmp); immWin.push_back(win); ch.emplace_back();
        if (win) continue;
        vector<int> c;
        for (auto& q : tmp) {
            Key k = keyOf(q); auto it = id.find(k); int j;
            if (it == id.end()) { j = nodes.size(); id[k] = j; nodes.push_back(q); } else j = it->second;
            c.push_back(j);
        }
        sort(c.begin(), c.end()); c.erase(unique(c.begin(), c.end()), c.end()); ch[i] = c;
    }
    size_t N = nodes.size();
    vector<vector<int>> pred(N);
    for (size_t i = 0; i < N; i++) for (int j : ch[i]) pred[j].push_back(i);
    vector<char> val(N, 0); vector<int> dep(N, 0), cnt2(N); deque<int> q;
    for (size_t i = 0; i < N; i++) {
        cnt2[i] = ch[i].size();
        if (immWin[i]) { val[i] = 1; dep[i] = 1; q.push_back(i); }
        else if (ch[i].empty()) { fprintf(stderr, "no children?!\n"); return 1; }
    }
    while (!q.empty()) {
        int u = q.front(); q.pop_front();
        for (int p : pred[u]) {
            if (val[p]) continue;
            if (val[u] == 2) { val[p] = 1; dep[p] = dep[u] + 1; q.push_back(p); }
            else if (--cnt2[p] == 0) { val[p] = 2; dep[p] = dep[u] + 1; q.push_back(p); }
        }
    }
    int bad = 0;
    for (size_t i = 0; i < N; i++) {
        u64 r = rankCanon(nodes[i]);
        if (r >= TOTAL) { printf("rank out of range\n"); return 1; }
        Pos u = unrankPos(r);
        Pos cn = needsMirror(nodes[i]) ? mirrorPos(nodes[i]) : nodes[i];
        if (memcmp(&u, &cn, sizeof(Pos)) != 0) { if (bad++ < 5) printf("round-trip failure at node %zu\n", i); }
        int exp = val[i] ? dep[i] : 0;
        if (tb[r] != exp) { if (bad++ < 5) { printf("MISMATCH table=%d graph=%d\n", tb[r], exp); printPos(nodes[i]); } }
    }
    printf("graph verification: %zu reachable positions compared, %d problems\n", N, bad);
    return bad != 0;
}


// ======================= table file + query tool =======================
// File layout: 32-byte header {"G4TB", version, mask, total} followed by TOTAL bytes (0 = draw, odd = win, even = loss).
static const uint8_t* QT = nullptr;                       // table, indexed by canonical rank
static inline int qval(const Pos& p) { return QT[rankCanon(p)]; }   // p in the mover's view

struct Mv { int from, to, type, cap; };                   // from = -1 for a drop; cap = captured piece code or 0
struct MvEval { Mv m; int kind, plies; };                 // kind: +1 wins, 0 draws, -1 loses (for the mover)
static Pos applyMv(const Pos& p, const Mv& m) {           // child in the next mover's view (not for General captures)
    Pos q = p;
    if (m.from >= 0) { q.b[m.to] = p.b[m.from]; q.b[m.from] = 0; if (m.cap) q.h[0][typeOf(m.cap)]++; }
    else { q.b[m.to] = (uint8_t)m.type; q.h[0][m.type]--; }
    return flipPos(q);
}
static void listMoves(const Pos& p, vector<MvEval>& out) {
    out.clear();
    auto push = [&](Mv m) {
        MvEval e{m, 0, 0};
        if (m.cap && typeOf(m.cap) == G) { e.kind = ownerOf(m.cap) == 1 ? 1 : -1; e.plies = 1; }
        else { int v = qval(applyMv(p, m)); if (!v) e.kind = 0; else { e.kind = (v & 1) ? -1 : 1; e.plies = v + 1; } }
        out.push_back(e);
    };
    for (int i = 0; i < 16; i++) {
        int pc = p.b[i]; if (!pc || ownerOf(pc) != 0) continue;
        unsigned m = targetMask(p.b, i, typeOf(pc));
        for (int t = 0; t < 16; t++) if (m >> t & 1) push(Mv{i, t, typeOf(pc), p.b[t]});
    }
    for (int t = J; t <= P; t++) if (p.h[0][t]) for (int s = 0; s < 16; s++) if (!p.b[s]) push(Mv{-1, s, t, 0});
    stable_sort(out.begin(), out.end(), [](const MvEval& a, const MvEval& b) {
        if (a.kind != b.kind) return a.kind > b.kind;                       // wins, then draws, then losses
        if (a.kind == 1) return a.plies < b.plies;                          // win as fast as possible
        return a.plies > b.plies;                                           // lose as slowly as possible
    });
}
static string sqName(int sq, char side) { int a = side == 'f' ? sq : 15 - sq; return string(1, 'a' + (a & 3)) + string(1, '1' + (a >> 2)); }
static string mvShort(const Mv& m, char side) {
    const char* nm = " GJDP";
    if (m.from < 0) return string(1, nm[m.type]) + "@" + sqName(m.to, side);
    return string(1, nm[m.type]) + sqName(m.from, side) + (m.cap ? "x" : "-") + sqName(m.to, side);
}
static string mvText(const Mv& m, char side) {
    string s = mvShort(m, side);
    if (m.cap && typeOf(m.cap) != G) { s += string(" (takes ") + (ownerOf(m.cap) ? "enemy " : "own ") + " GJDP"[typeOf(m.cap)] + ")"; }
    return s;
}
static string valText(int v, char side) {
    char other = side == 'f' ? 'o' : 'f';
    if (!v) return "draw (neither side can force a win)";
    return string(1, (v & 1) ? side : other) + " wins in " + to_string(v) + " plies";
}
static void printAbs(const Pos& mv, char side) {          // print in the fixed frame: f at the bottom, moving up
    Pos f = side == 'f' ? mv : flipPos(mv);
    for (int y = 3; y >= 0; y--) {
        printf(" %d ", y + 1);
        for (int x = 0; x < 4; x++) { int c = f.b[y * 4 + x]; if (!c) printf(" . "); else printf(" %c%c", " GJDP"[typeOf(c)], ownerOf(c) ? 'o' : 'f'); }
        puts("");
    }
    printf("    a  b  c  d\n");
    for (int o = 0; o < 2; o++) { printf(" hand %c:", o ? 'o' : 'f'); for (int t = J; t <= P; t++) for (int k = 0; k < f.h[o][t]; k++) printf(" %c", " GJDP"[t]); puts(""); }
}
static bool parsePosition(const vector<string>& lines, const string& mask, Pos& mover, char& side, string& err) {
    Pos f; memset(&f, 0, sizeof f); side = 'f';
    vector<vector<string>> rows;
    auto split = [](string l) { for (char& c : l) if (c == ':' || c == ',') c = ' '; vector<string> t; stringstream ss(l); string w; while (ss >> w) { for (char& c : w) c = tolower(c); t.push_back(w); } return t; };
    for (auto& l : lines) {
        auto t = split(l); if (t.empty()) continue;
        if (t[0] == "start") { f = startPos(mask); rows.clear(); rows.push_back({"START"}); continue; }
        if (t[0] == "turn") { if (t.size() < 2 || (t[1] != "f" && t[1] != "o")) { err = "turn must be f or o"; return false; } side = t[1][0]; continue; }
        if (t[0] == "hand") {
            if (t.size() < 2 || (t[1] != "f" && t[1] != "o")) { err = "hand line must look like 'hand f: J D'"; return false; }
            int o = t[1] == "o";
            for (size_t k = 2; k < t.size(); k++) {
                int ty = t[k] == "j" ? J : t[k] == "d" ? D : t[k] == "p" ? P : 0;
                if (!ty) { err = "bad hand piece '" + t[k] + "' (only J, D, P can be in hand)"; return false; }
                f.h[o][ty]++;
            }
            continue;
        }
        rows.push_back(t);
    }
    if (!(rows.size() == 1 && rows[0][0] == "START")) {
        if (rows.size() != 4) { err = "need exactly 4 board rows (top row first) or the word 'start'"; return false; }
        for (int r = 0; r < 4; r++) {
            if (rows[r].size() != 4) { err = "each board row needs 4 squares"; return false; }
            for (int x = 0; x < 4; x++) {
                string w; for (char c : rows[r][x]) if (c != '_') w += c;
                if (w == "." || w == "e" || w == "-" || w == "empty") continue;
                if (w.size() != 2) { err = "bad square '" + rows[r][x] + "' (use e.g. Gf, Jo, or .)"; return false; }
                int ty = w[0] == 'g' ? G : w[0] == 'j' ? J : w[0] == 'd' ? D : w[0] == 'p' ? P : 0;
                if (!ty || (w[1] != 'f' && w[1] != 'o')) { err = "bad square '" + rows[r][x] + "'"; return false; }
                f.b[(3 - r) * 4 + x] = (uint8_t)(ty | ((w[1] == 'o') << 3));
            }
        }
    }
    int cntT[5][2] = {}; for (int i = 0; i < 16; i++) if (f.b[i]) cntT[typeOf(f.b[i])][ownerOf(f.b[i])]++;
    for (int o = 0; o < 2; o++) for (int t = J; t <= P; t++) cntT[t][o] += f.h[o][t];
    if (cntT[G][0] != 1 || cntT[G][1] != 1) { err = "each side needs exactly one General on the board"; return false; }
    for (int t = J; t <= P; t++) {
        bool present = mask.find("GJDP"[t - 1]) != string::npos;
        if (cntT[t][0] + cntT[t][1] != (present ? 2 : 0)) { err = string("this table has ") + (present ? "exactly two " : "no ") + "GJDP"[t - 1] + " pieces in total (board + hands)"; return false; }
    }
    mover = side == 'f' ? f : flipPos(f);
    return true;
}
static void printBestLine(const Pos& p, char side, int pvLen) {
    printf("Line with best play:");
    Pos cur = p; char sd = side;
    for (int ply = 1; ply <= pvLen; ply++) {
        vector<MvEval> l; listMoves(cur, l); const MvEval& b = l[0];
        printf(" %d.%c %s", ply, sd, mvShort(b.m, sd).c_str());
        if (b.m.cap && typeOf(b.m.cap) == G) { printf("  [General captured, game over]"); break; }
        cur = applyMv(cur, b.m); sd = sd == 'f' ? 'o' : 'f';
        if (ply == pvLen) printf(" ...");
    }
    puts("");
}
static void answer(const Pos& p, char side, int pvLen) {
    printf("Position, %c to move:\n", side); printAbs(p, side);
    int v = qval(p);
    printf("Value: %s\n", valText(v, side).c_str());
    vector<MvEval> mv; listMoves(p, mv);
    // consistency check of the move generators
    { vector<Pos> ch; bool w; gen(p, w, ch); size_t n = 0; for (auto& e : mv) if (!(e.m.cap && typeOf(e.m.cap) == G)) n++;
      if (!w && ch.size() != n) printf("WARNING: move list (%zu) disagrees with generator (%zu)\n", n, ch.size()); }
    printf("Moves (best first):\n");
    int bestKind = mv[0].kind, bestPl = mv[0].plies;
    int idx = 0;
    for (auto& e : mv) {
        idx++;
        string r = e.kind == 1 ? "wins in " + to_string(e.plies) : e.kind == -1 ? "loses in " + to_string(e.plies) : "draw";
        if (e.m.cap && typeOf(e.m.cap) == G) r += ownerOf(e.m.cap) == 1 ? "  (captures the opposing General)" : "  (captures its own General)";
        printf("  %c %2d. %-22s %s\n", (e.kind == bestKind && e.plies == bestPl) ? '*' : ' ', idx, mvText(e.m, side).c_str(), r.c_str());
    }
    if (pvLen > 0) printBestLine(p, side, pvLen);
    puts("");
}
// Check every table entry against the equations that define the values; proves the table is exactly right.
static u64 gSample = 0;
static int verifyTable() {
    u64 bad = 0;
    if (gSample) {                                           // random sample (parallel loop below is the exhaustive version)
        mt19937_64 rng(99); vector<Pos> ch;
        for (u64 it = 0; it < gSample; it++) {
            u64 ii = rng() % TOTAL; Pos p = unrankPos(ii); bool win; gen(p, win, ch); int v = QT[ii], exp;
            if (win) exp = 1;
            else { int minLoss = 1000, maxWin = 0; bool allWin = true;
                   for (auto& c : ch) { int cv = qval(c); if (cv && !(cv & 1)) minLoss = min(minLoss, cv); if (cv & 1) maxWin = max(maxWin, cv); else allWin = false; }
                   exp = minLoss < 1000 ? minLoss + 1 : (allWin ? maxWin + 1 : 0); }
            if (v != exp && bad++ < 3) fprintf(stderr, "table entry %llu is %d, equations say %d\n", (unsigned long long)ii, v, exp);
        }
        printf("table verification (random sample): %llu positions checked, %llu violations\n", (unsigned long long)gSample, (unsigned long long)bad);
        return bad != 0;
    }
    #pragma omp parallel
    {
        vector<Pos> ch; u64 lb = 0;
        #pragma omp for schedule(dynamic, 4096)
        for (long long ii = 0; ii < (long long)TOTAL; ii++) {
            Pos p = unrankPos((u64)ii); bool win; gen(p, win, ch); int v = QT[ii], exp;
            if (win) exp = 1;
            else {
                int minLoss = 1000, maxWin = 0; bool allWin = true;
                for (auto& c : ch) { int cv = qval(c); if (cv && !(cv & 1)) minLoss = min(minLoss, cv); if (cv & 1) maxWin = max(maxWin, cv); else allWin = false; }
                exp = minLoss < 1000 ? minLoss + 1 : (allWin ? maxWin + 1 : 0);
            }
            if (v != exp) { lb++; if (lb < 3) fprintf(stderr, "table entry %lld is %d, equations say %d\n", ii, v, exp); }
        }
        #pragma omp atomic
        bad += lb;
    }
    printf("table verification: %llu positions checked against the defining equations, %llu violations\n", (unsigned long long)TOTAL, (unsigned long long)bad);
    return bad != 0;
}

// Interactive play: type a move number to play it, -1 to undo, etc.
static int interactiveLoop(const Pos& start, char startSide, int pvLen) {
    struct St { Pos p; char side; string mv; bool term; string res; };
    vector<St> hist; hist.push_back(St{start, startSide, "", false, ""});
    puts("Commands: a move number plays that move; -1 undoes the last move (-2 undoes two, ...);");
    puts("          l shows the line of best play; h shows this help; q quits.\n");
    string line;
    for (;;) {
        const St cur = hist.back();
        if (hist.size() > 1) {
            printf("Moves played:");
            for (size_t i = 1; i < hist.size(); i++) printf(" %zu.%c %s", i, hist[i - 1].side, hist[i].mv.c_str());
            puts("");
        }
        if (cur.term) printf("*** Game over: %s ***\n(type -1 to undo, q to quit)\n\n", cur.res.c_str());
        else answer(cur.p, cur.side, 0);
        printf("> "); fflush(stdout);
        if (!getline(cin, line)) break;
        size_t a = line.find_first_not_of(" \t\r"), b = line.find_last_not_of(" \t\r");
        if (a == string::npos) continue;
        line = line.substr(a, b - a + 1);
        if (line == "q" || line == "quit" || line == "exit") break;
        if (line == "h" || line == "help" || line == "?") { puts("number = play that move, -1 = undo, l = best line, q = quit\n"); continue; }
        if (line == "l") { if (cur.term) puts("The game is over.\n"); else { printBestLine(cur.p, cur.side, pvLen > 0 ? pvLen : 40); puts(""); } continue; }
        char* end; long k = strtol(line.c_str(), &end, 10);
        if (*end || end == line.c_str()) { puts("Not understood (type h for help).\n"); continue; }
        if (k == 0) { puts("Moves are numbered from 1; use -1 to undo.\n"); continue; }
        if (k < 0) {
            if (hist.size() == 1) { puts("Nothing to undo: this is the starting position.\n"); continue; }
            size_t n = min<size_t>((size_t)(-k), hist.size() - 1);
            hist.resize(hist.size() - n);
            continue;
        }
        if (cur.term) { puts("The game is over; type -1 to undo.\n"); continue; }
        vector<MvEval> mv; listMoves(cur.p, mv);
        if ((size_t)k > mv.size()) { printf("No move number %ld (there are %zu).\n\n", k, mv.size()); continue; }
        const Mv& m = mv[k - 1].m; string txt = mvShort(m, cur.side);
        char other = cur.side == 'f' ? 'o' : 'f';
        if (m.cap && typeOf(m.cap) == G) {
            string res = ownerOf(m.cap) == 1 ? string(1, cur.side) + " captures the opposing General and wins"
                                             : string(1, cur.side) + " captured its own General and loses (" + other + " wins)";
            hist.push_back(St{cur.p, other, txt, true, res});
        } else hist.push_back(St{applyMv(cur.p, m), other, txt, false, ""});
    }
    return 0;
}

// ---- test vectors for the JavaScript port: random positions (optionally mirrored) with expected rank / value / move list ----
static void printPosJson(const Pos& p) {
    printf("\"b\":["); for (int i = 0; i < 16; i++) printf("%d%s", p.b[i], i < 15 ? "," : "");
    printf("],\"h\":[[%d,%d,%d,%d,%d],[%d,%d,%d,%d,%d]]", p.h[0][0], p.h[0][1], p.h[0][2], p.h[0][3], p.h[0][4], p.h[1][0], p.h[1][1], p.h[1][2], p.h[1][3], p.h[1][4]);
}
static int dumpRank(int n) {
    mt19937_64 rng(2024);
    for (int i = 0; i < n; i++) {
        u64 r = rng() % TOTAL; Pos p = unrankPos(r); if (rng() & 1) p = mirrorPos(p);
        printf("{"); printPosJson(p); printf(",\"rank\":%llu}\n", (unsigned long long)r);
    }
    return 0;
}
static int dumpTable(int n) {
    mt19937_64 rng(2025); vector<MvEval> mv;
    for (int i = 0; i < n; i++) {
        u64 r = rng() % TOTAL; Pos p = unrankPos(r); if (rng() & 1) p = mirrorPos(p);
        listMoves(p, mv);
        printf("{"); printPosJson(p); printf(",\"rank\":%llu,\"v\":%d,\"moves\":[", (unsigned long long)r, (int)QT[r]);
        for (size_t k = 0; k < mv.size(); k++) printf("%s[%d,%d,%d,%d,%d,%d]", k ? "," : "", mv[k].m.from, mv[k].m.to, mv[k].m.type, mv[k].m.cap, mv[k].kind, mv[k].plies);
        printf("]}\n");
    }
    return 0;
}

// ---- longest decisive positions: scan the whole table for the largest depths ----
static string codeOf(const Pos& p, char side) {           // the 20-digit position code (see WEB_API.md)
    Pos f = side == 'f' ? p : flipPos(p); string s;
    for (int i = 0; i < 16; i++) { int c = f.b[i]; s += (char)('0' + (c ? typeOf(c) + 4 * ownerOf(c) : 0)); }
    for (int t = J; t <= P; t++) s += (char)('0' + f.h[0][t]);
    s += side == 'f' ? '0' : '1';
    return s;
}
static int longestMain(int K) {
    vector<u64> hist(256, 0);
    #pragma omp parallel
    {
        vector<u64> lh(256, 0);
        #pragma omp for schedule(static)
        for (long long ii = 0; ii < (long long)TOTAL; ii++) lh[QT[ii]]++;
        #pragma omp critical
        for (int d = 0; d < 256; d++) hist[d] += lh[d];
    }
    int maxd = 0; for (int d = 255; d >= 1; d--) if (hist[d]) { maxd = d; break; }
    u64 nw = 0, nl = 0; for (int d = 1; d < 256; d++) (d & 1 ? nw : nl) += hist[d];
    printf("positions: %llu wins, %llu losses, %llu draws; deepest decisive value: %d plies\n\n", (unsigned long long)nw, (unsigned long long)nl, (unsigned long long)hist[0], maxd);
    printf("number of positions (up to mirror/colour symmetry) at the largest depths:\n");
    for (int d = maxd; d >= 1 && d > maxd - 14; d--) printf("  %3d plies (%s for the player to move): %llu\n", d, d & 1 ? "win " : "loss", (unsigned long long)hist[d]);
    u64 acc = 0; int T = maxd;
    for (int d = maxd; d >= 1; d--) { acc += hist[d]; T = d; if (acc >= (u64)K) break; }
    while (acc > 100000 && T < maxd) { acc -= hist[T]; T++; }
    vector<pair<int, u64>> found;                          // (depth, rank)
    #pragma omp parallel
    {
        vector<pair<int, u64>> loc;
        #pragma omp for schedule(static) nowait
        for (long long ii = 0; ii < (long long)TOTAL; ii++) if (QT[ii] >= T) loc.push_back({QT[ii], (u64)ii});
        #pragma omp critical
        found.insert(found.end(), loc.begin(), loc.end());
    }
    sort(found.begin(), found.end(), [](auto& a, auto& b) { return a.first != b.first ? a.first > b.first : a.second < b.second; });
    printf("\nThe %d deepest positions (shown with the first player to move; mirror images and colour-swapped versions are equivalent):\n\n", (int)min<size_t>(K, found.size()));
    for (size_t i = 0; i < found.size() && i < (size_t)K; i++) {
        Pos p = unrankPos(found[i].second); int d = found[i].first;
        printf("#%zu: %s in %d plies (%d moves each side, roughly)   code %s   rank %llu\n", i + 1, d & 1 ? "first player wins" : "first player loses", d, (d + 1) / 2, codeOf(p, 'f').c_str(), (unsigned long long)found[i].second);
        printAbs(p, 'f');
        if (i < 5) printBestLine(p, 'f', d + 1);
        puts("");
    }
    return 0;
}
static int gDump = 0;
static int gLongest = 0;
int queryMain(const string& file, int pvLen, bool verify, bool interactive, const string& posFile) {
    int fd = open(file.c_str(), O_RDONLY); if (fd < 0) { perror("open"); return 1; }
    struct stat sb; fstat(fd, &sb);
    void* base = mmap(nullptr, sb.st_size, PROT_READ, MAP_SHARED, fd, 0);
    if (base == MAP_FAILED) { perror("mmap"); return 1; }
    const TBHeader* h = (const TBHeader*)base;
    if (sb.st_size < (off_t)sizeof(TBHeader) || memcmp(h->magic, "G4TB", 4) || h->version != 1) { puts("not a table file (bad header)"); return 1; }
    string mask(h->mask, strnlen(h->mask, 8));
    initRanking(mask);
    if (h->total != TOTAL || (u64)sb.st_size != sizeof(TBHeader) + TOTAL) { puts("table file size does not match its header"); return 1; }
    QT = (const uint8_t*)base + sizeof(TBHeader);
    printf("table: pieces=%s, %llu positions\n\n", mask.c_str(), (unsigned long long)TOTAL);
    if (gDump) return dumpTable(gDump);
    if (gLongest) return longestMain(gLongest);
    if (verify) return verifyTable();
    if (interactive) {
        vector<string> lines;
        if (posFile.empty()) lines.push_back("start");
        else { ifstream in(posFile); if (!in) { printf("cannot open position file %s\n", posFile.c_str()); return 1; } string l; while (getline(in, l)) { size_t c = l.find('#'); lines.push_back(c == string::npos ? l : l.substr(0, c)); } }
        Pos p; char side; string err;
        if (!parsePosition(lines, mask, p, side, err)) { printf("input error: %s\n", err.c_str()); return 1; }
        return interactiveLoop(p, side, pvLen);
    }
    vector<string> lines, block; string l; vector<vector<string>> blocks;
    while (getline(cin, l)) {
        size_t c = l.find('#'); if (c != string::npos) l = l.substr(0, c);
        if (l.find("---") != string::npos) { blocks.push_back(block); block.clear(); } else block.push_back(l);
    }
    blocks.push_back(block);
    int rc = 0;
    for (auto& b : blocks) {
        bool any = false; for (auto& x : b) if (x.find_first_not_of(" \t\r") != string::npos) any = true;
        if (!any) continue;
        Pos p; char side; string err;
        if (!parsePosition(b, mask, p, side, err)) { printf("input error: %s\n\n", err.c_str()); rc = 1; continue; }
        answer(p, side, pvLen);
    }
    return rc;
}


// Cost model for planning a big run: samples random positions (no table needed).
int benchMain(int n) {
    mt19937_64 rng(4242); vector<Pos> ps(n); for (auto& p : ps) p = unrankPos(rng() % TOTAL);
    vector<Pos> ch; u64 moves = 0; volatile u64 sink = 0; long long maxMoves = 0, maxRec = 0;
    auto t0 = chrono::steady_clock::now();
    for (auto& p : ps) { bool w; gen(p, w, ch); moves += ch.size(); maxMoves = max<long long>(maxMoves, ch.size()); sink += ch.size(); }
    double tGen = chrono::duration<double>(chrono::steady_clock::now() - t0).count();
    t0 = chrono::steady_clock::now(); u64 rec = 0;
    for (auto& p : ps) { long long r = 0; forEachUnmove(p, [&](const Pos& q) { sink += rankCanon(q); r++; }); rec += r; maxRec = max(maxRec, r); }
    double tUn = chrono::duration<double>(chrono::steady_clock::now() - t0).count();
    t0 = chrono::steady_clock::now();
    for (auto& p : ps) sink += rankCanon(p);
    double tRank = chrono::duration<double>(chrono::steady_clock::now() - t0).count();
    printf("positions sampled: %d\n", n);
    printf("avg moves per position (forward): %.2f (max %lld)   gen: %.2f us/position\n", (double)moves / n, maxMoves, tGen / n * 1e6);
    printf("avg unmove records per position:  %.2f (max %lld)   unmoves+ranking: %.2f us/position\n", (double)rec / n, maxRec, tUn / n * 1e6);
    printf("rankCanon alone: %.3f us\n", tRank / n * 1e6);
    return 0;
}
// Random-access cost of updating a big byte array (what the retrograde spends most time on).
int memBench(size_t gb) {
    size_t N = gb << 30; uint8_t* a = (uint8_t*)calloc(N, 1); if (!a) { puts("alloc failed"); return 1; }
    for (size_t i = 0; i < N; i += 4096) a[i] = 1;
    mt19937_64 rng(1); size_t M = 50000000; vector<u64> idx(M); for (auto& x : idx) x = rng() % N;
    auto t0 = chrono::steady_clock::now();
    for (size_t i = 0; i < M; i++) { uint8_t b = ld(a, idx[i]); __atomic_compare_exchange_n(&a[idx[i]], &b, (uint8_t)(b + 1), false, __ATOMIC_RELAXED, __ATOMIC_RELAXED); }
    double t1 = chrono::duration<double>(chrono::steady_clock::now() - t0).count();
    t0 = chrono::steady_clock::now();
    for (size_t i = 0; i < M; i += 32) {
        for (size_t k = i; k < i + 32 && k < M; k++) __builtin_prefetch(&a[idx[k]], 1);
        for (size_t k = i; k < i + 32 && k < M; k++) { uint8_t b = ld(a, idx[k]); __atomic_compare_exchange_n(&a[idx[k]], &b, (uint8_t)(b + 1), false, __ATOMIC_RELAXED, __ATOMIC_RELAXED); }
    }
    double t2 = chrono::duration<double>(chrono::steady_clock::now() - t0).count();
    printf("random CAS updates on a %zu GB array: %.1f ns each plain, %.1f ns each with batched prefetch (1 thread)\n", gb, t1 / M * 1e9, t2 / M * 1e9);
    return 0;
}

int main(int argc, char** argv) {
    string mask = "GP"; bool verify = false; int chkN = 0, chkD = 5, rankN = 200000; string save; string resumeFile, posFile; bool interactive = false; int benchN = 0; int memGB = 0; string queryFile; int pvLen = 40; bool verifyTab = false; bool rankOnly = false, useFwd = false, both = false, predtest = false; int predSamples = 0;
    for (int i = 1; i < argc; i++) {
        string a = argv[i];
        if (a == "--verify") verify = true;
        else if (a == "--check" && i + 2 < argc + 0) { chkN = atoi(argv[++i]); chkD = atoi(argv[++i]); }
        else if (a == "--rankcheck") rankN = atoi(argv[++i]);
        else if (a == "--ranktest") rankOnly = true;
        else if (a == "--query") queryFile = argv[++i];
        else if (a == "--interactive" || a == "-i") interactive = true;
        else if (a == "--dump") gDump = atoi(argv[++i]);
        else if (a == "--longest") gLongest = atoi(argv[++i]);
        else if (a == "--pos") posFile = argv[++i];
        else if (a == "--bench") benchN = atoi(argv[++i]);
        else if (a == "--ckpt") gCkpt = argv[++i];
        else if (a == "--ckpt-every") gCkptEvery = atoi(argv[++i]);
        else if (a == "--stop-after") gStopAfter = atoi(argv[++i]);
        else if (a == "--resume") resumeFile = argv[++i];
        else if (a == "--sample") gSample = strtoull(argv[++i], 0, 10);
        else if (a == "--membench") memGB = atoi(argv[++i]);
        else if (a == "--pv") pvLen = atoi(argv[++i]);
        else if (a == "--verifytable") verifyTab = true;
        else if (a == "--fwd") useFwd = true;
        else if (a == "--both") both = true;
        else if (a == "--predtest") predtest = true;
        else if (a == "--predsample") predSamples = atoi(argv[++i]);
        else if (a == "--save") save = argv[++i];
        else mask = a;
    }
    if (!queryFile.empty()) return queryMain(queryFile, pvLen, verifyTab, interactive, posFile);
    FILE* rf = nullptr; TBHeader rh; memset(&rh, 0, sizeof rh);
    if (!resumeFile.empty()) {
        rf = fopen(resumeFile.c_str(), "rb");
        if (!rf || fread(&rh, sizeof rh, 1, rf) != 1 || memcmp(rh.magic, "G4TB", 4) || rh.version != 2) { puts("cannot read checkpoint (missing or bad header)"); return 1; }
        mask = string(rh.mask, strnlen(rh.mask, 8));
    }
    gMask = mask;
    initRanking(mask);
    printf("pieces=%s  positions per side to move: %llu  (table %.3f GB)\n", mask.c_str(), (unsigned long long)TOTAL, TOTAL / 1e9);
    // rank/unrank round trip on random indices
    mt19937_64 rng(12345);
    for (int it = 0; it < rankN; it++) {
        u64 r = it < 1000 ? it : (it < 2000 ? TOTAL - 1 - (it - 1000) : rng() % TOTAL);
        if (r >= TOTAL) continue;
        Pos p = unrankPos(r);
        if (rankPos(p) != r) { printf("RANK ROUND-TRIP FAILURE at %llu\n", (unsigned long long)r); return 1; }
    }
    printf("rank/unrank round trip ok (%d samples)\n", rankN);
    if (rankOnly) return 0;
    if (gDump) return dumpRank(gDump);
    if (benchN) return benchMain(benchN);
    if (memGB) return memBench(memGB);
    if (predtest) return predTest();
    if (predSamples) return predSample(predSamples);
    uint8_t* tb = (uint8_t*)calloc(TOTAL, 1);
    if (!tb) { puts("allocation failed"); return 1; }
    if (rf) {
        if (rh.total != TOTAL || fread(tb, 1, TOTAL, rf) != TOTAL) { puts("checkpoint size mismatch"); return 1; }
        fclose(rf); gResumed = true; gStartLevel = (int)rh.reserved;
        printf("resuming from checkpoint: levels 1..%d already processed\n", gStartLevel);
    }
    auto t0 = chrono::steady_clock::now();
    if (useFwd || both) { if (!solveTable(tb)) return 1; }
    if (!useFwd || both) {
        uint8_t* tb2 = both ? (uint8_t*)calloc(TOTAL, 1) : tb;
        if (!solveRetro(tb2)) return 1;
        if (both) { u64 diff = 0; for (u64 i = 0; i < TOTAL; i++) diff += tb[i] != tb2[i];
                    printf("forward vs retrograde tables: %llu differing positions\n", (unsigned long long)diff); if (diff) return 1; free(tb2); }
    }
    printf("solve time: %.1f s\n", chrono::duration<double>(chrono::steady_clock::now() - t0).count());
    if (gStopped) { printf("stopped after level %d as requested (checkpoint: %s)\n", gStopAfter, gCkpt.c_str()); return 0; }
    u64 nw = 0, nl = 0, nd = 0; int maxd = 0;
    for (u64 i = 0; i < TOTAL; i++) { uint8_t v = tb[i]; if (!v) nd++; else if (v & 1) nw++; else nl++; maxd = max<int>(maxd, v); }
    printf("win=%llu loss=%llu draw=%llu  max depth=%d\n", (unsigned long long)nw, (unsigned long long)nl, (unsigned long long)nd, maxd);
    Pos s = startPos(mask); u64 rs = rankCanon(s); int v = tb[rs];
    printf("START: %s", !v ? "draw" : (v & 1) ? "first player wins" : "first player loses");
    if (v) printf(" in %d plies", v);
    puts("");
    int rc = 0;
    if (verify) rc |= verifyGraph(mask, tb);
    if (chkN) {
        int bad = 0;
        for (int it = 0; it < chkN; it++) {
            u64 r = rng() % TOTAL; Pos p = unrankPos(r); int d = tb[r]; bool okc;
            if (d == 0) okc = !canWin(p, chkD) && !mustLose(p, chkD);
            else if (d > chkD) okc = (d & 1) ? !canWin(p, chkD) : !mustLose(p, chkD);
            else if (d & 1) okc = canWin(p, d) && !canWin(p, max(0, d - 2));
            else okc = mustLose(p, d) && !mustLose(p, d - 1);
            if (okc) { Pos mp = mirrorPos(p);
                if (d == 0) okc = !canWin(mp, chkD) && !mustLose(mp, chkD);
                else if (d > chkD) okc = (d & 1) ? !canWin(mp, chkD) : !mustLose(mp, chkD);
                else if (d & 1) okc = canWin(mp, d) && !canWin(mp, max(0, d - 2));
                else okc = mustLose(mp, d) && !mustLose(mp, d - 1); }
            if (!okc) { if (bad++ < 5) { printf("BRUTE-FORCE MISMATCH rank %llu table=%d\n", (unsigned long long)r, d); printPos(p); } }
        }
        printf("brute-force check: %d random positions, %d mismatches (depth cap %d)\n", chkN, bad, chkD);
        rc |= bad != 0;
    }
    if (!save.empty()) { FILE* f = fopen(save.c_str(), "wb"); TBHeader hd; memset(&hd, 0, sizeof hd); memcpy(hd.magic, "G4TB", 4); hd.version = 1; strncpy(hd.mask, mask.c_str(), 8); hd.total = TOTAL; fwrite(&hd, sizeof hd, 1, f); fwrite(tb, 1, TOTAL, f); fclose(f); printf("saved %s\n", save.c_str()); }
    return rc;
}
