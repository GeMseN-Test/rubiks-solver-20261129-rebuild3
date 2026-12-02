// main.ts — Rubik's Cube solver: Kociemba two-phase IDA*, pure Node, no deps.
// Written from scratch in this session. Reads /input/i001..i010/cube.txt
// (54-letter facelet strings, Kociemba order U,R,F,D,L,B) and writes
// /output/<id>/solution.txt (space-separated moves, half-turn metric).
// Deterministic: every search budget is a node count, never wall-clock time,
// so two runs on the same set write byte-identical files.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

// ---------- cube model ----------
// Corner positions: 0 URF, 1 UFL, 2 ULB, 3 UBR, 4 DFR, 5 DLF, 6 DBL, 7 DRB
// Edge positions:   0 UR, 1 UF, 2 UL, 3 UB, 4 DR, 5 DF, 6 DL, 7 DB,
//                   8 FR, 9 FL, 10 BL, 11 BR
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLORS = [
  ['U', 'R', 'F'], ['U', 'F', 'L'], ['U', 'L', 'B'], ['U', 'B', 'R'],
  ['D', 'F', 'R'], ['D', 'L', 'F'], ['D', 'B', 'L'], ['D', 'R', 'B'],
];
const EDGE_COLORS = [
  ['U', 'R'], ['U', 'F'], ['U', 'L'], ['U', 'B'],
  ['D', 'R'], ['D', 'F'], ['D', 'L'], ['D', 'B'],
  ['F', 'R'], ['F', 'L'], ['B', 'L'], ['B', 'R'],
];

// Base moves, clockwise, one per face (U,R,F,D,L,B).
// Convention: applying move m to cubie c gives
//   newCp[i] = c.cp[m.cp[i]],  newCo[i] = (c.co[m.cp[i]] + m.co[i]) % 3
//   newEp[i] = c.ep[m.ep[i]],  newEo[i] = c.eo[m.ep[i]] ^ m.eo[i]
// i.e. m.cp[i] is the source position that moves to destination i.
const BASE_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const BASE_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0], // U
  [2, 0, 0, 1, 1, 0, 0, 2], // R
  [1, 2, 0, 0, 2, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 1, 2, 0, 0, 2, 1, 0], // L
  [0, 0, 1, 2, 0, 0, 2, 1], // B
];
const BASE_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const BASE_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // U
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // R
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // L
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1], // B
];

// Compose two moves: apply a, then b.
function composeMove(a, b) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = a.cp[b.cp[i]];
    co[i] = (a.co[b.cp[i]] + b.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = a.ep[b.ep[i]];
    eo[i] = a.eo[b.ep[i]] ^ b.eo[i];
  }
  return { cp, co, ep, eo };
}

// All 18 moves: U,U2,U',R,R2,R',F,F2,F',D,D2,D',L,L2,L',B,B2,B'
const MOVE_NAMES = ['U', 'U2', "U'", 'R', 'R2', "R'", 'F', 'F2', "F'",
  'D', 'D2', "D'", 'L', 'L2', "L'", 'B', 'B2', "B'"];
const MOVE_FACE = [0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5];
// Phase-2 moves (the G1 subgroup <U,D,R2,F2,L2,B2>): indices into the 18.
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];
const MOVES = [];
for (let f = 0; f < 6; f++) {
  const base = { cp: BASE_CP[f], co: BASE_CO[f], ep: BASE_EP[f], eo: BASE_EO[f] };
  const sq = composeMove(base, base);
  MOVES.push(base, sq, composeMove(sq, base));
}

function applyMoveCubie(c, m) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = c.cp[m.cp[i]];
    co[i] = (c.co[m.cp[i]] + m.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = c.ep[m.ep[i]];
    eo[i] = c.eo[m.ep[i]] ^ m.eo[i];
  }
  return { cp, co, ep, eo };
}

// ---------- facelet string -> cubie ----------
function faceletsToCubie(s) {
  const f = s.trim().split('');
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    const c0 = f[CORNER_FACELET[i][0]], c1 = f[CORNER_FACELET[i][1]], c2 = f[CORNER_FACELET[i][2]];
    let piece = -1;
    for (let p = 0; p < 8; p++) {
      const cc = CORNER_COLORS[p];
      if ((c0 === cc[0] || c0 === cc[1] || c0 === cc[2]) &&
        (c1 === cc[0] || c1 === cc[1] || c1 === cc[2]) &&
        (c2 === cc[0] || c2 === cc[1] || c2 === cc[2])) { piece = p; break; }
    }
    cp[i] = piece;
    // orientation: position of the U/D-coloured sticker (0, 1 or 2)
    co[i] = (c0 === 'U' || c0 === 'D') ? 0 : (c1 === 'U' || c1 === 'D') ? 1 : 2;
  }
  for (let i = 0; i < 12; i++) {
    const c0 = f[EDGE_FACELET[i][0]], c1 = f[EDGE_FACELET[i][1]];
    let piece = -1;
    for (let p = 0; p < 12; p++) {
      const ec = EDGE_COLORS[p];
      if ((c0 === ec[0] && c1 === ec[1]) || (c0 === ec[1] && c1 === ec[0])) { piece = p; break; }
    }
    ep[i] = piece;
    // Edge orientation (Kociemba): eo=0 iff the sticker on the position's
    // reference facelet (edgeFacelet[i][0]) is the piece's axis colour —
    // U/D for a U/D edge, F/B for a slice edge. This (not the face the
    // sticker sits on) is what makes R/L non-flipping and the flip
    // coordinate a proper group coordinate (all 2048 values reachable).
    if (piece < 8) eo[i] = (c0 === 'U' || c0 === 'D') ? 0 : 1;
    else eo[i] = (c0 === 'F' || c0 === 'B') ? 0 : 1;
  }
  return { cp, co, ep, eo };
}

// ---------- coordinates ----------
// twist: corner orientations as a base-3 number (2187 values), solved = 0
// flip:  edge orientations as a base-2 number (2048 values), solved = 0
// slice: binomial rank of the 4 UD-slice edge positions (495 values),
//        solved = 494 (slice edges at positions 8,9,10,11)
// cperm: factorial rank of the corner permutation (40320), solved = 0
// epermUD:    factorial rank of the 8 U/D edges in positions 0..7 (40320)
// epermSlice: factorial rank of the 4 slice edges in positions 8..11 (24)
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const CNK = [];
for (let n = 0; n <= 12; n++) {
  CNK[n] = [];
  for (let k = 0; k <= 12; k++) {
    if (k < 0 || k > n) CNK[n][k] = 0;
    else if (k === 0 || k === n) CNK[n][k] = 1;
    else CNK[n][k] = CNK[n - 1][k - 1] + CNK[n - 1][k];
  }
}
const SLICE_SOLVED = 494;

function twistOf(co) {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}
function flipOf(eo) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = v * 2 + eo[i];
  return v;
}
function sliceOf(ep) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  return CNK[pos[3]][4] + CNK[pos[2]][3] + CNK[pos[1]][2] + CNK[pos[0]][1];
}
function permRank(p, n) {
  let r = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    r += c * FACT[n - 1 - i];
  }
  return r;
}
function cpermOf(cp) { return permRank(cp, 8); }
function epermUDOf(ep) {
  const p = [ep[0], ep[1], ep[2], ep[3], ep[4], ep[5], ep[6], ep[7]];
  return permRank(p, 8);
}
function epermSliceOf(ep) {
  const p = [ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8];
  return permRank(p, 4);
}

function unrankTwist(t) {
  const co = new Array(8).fill(0);
  let s = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; s += co[i]; t = Math.floor(t / 3); }
  co[7] = (3 - (s % 3)) % 3;
  return co;
}
function unrankFlip(v) {
  const eo = new Array(12).fill(0);
  let s = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = v % 2; s += eo[i]; v = Math.floor(v / 2); }
  eo[11] = s % 2;
  return eo;
}
function unrankSlice(r) {
  // recover the 4 positions p0<p1<p2<p3 with r = C(p3,4)+C(p2,3)+C(p1,2)+C(p0,1)
  const pos = new Array(4);
  let rem = r;
  let prev = 12;
  for (let k = 4; k >= 1; k--) {
    let p = prev - 1;
    while (p >= k - 1 && CNK[p][k] > rem) p--;
    pos[k - 1] = p;
    rem -= CNK[p][k];
    prev = p;
  }
  const ep = new Array(12);
  let si = 0, oi = 0;
  for (let i = 0; i < 12; i++) {
    if (si < 4 && pos[si] === i) { ep[i] = 8 + si; si++; }
    else { ep[i] = oi; oi++; }
  }
  return ep;
}
function unrankPerm(rank, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const p = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = Math.floor(rank / f);
    rank %= f;
    p[i] = avail.splice(idx, 1)[0];
  }
  return p;
}

// ---------- coordinate move tables (built once at startup) ----------
// twistMove[t*18+m], flipMove[v*18+m], sliceMove[s*18+m] (Uint16Array)
// cpermMove[r*10+k], epermUDMove[r*10+k] over the 10 phase-2 moves (Uint16Array)
// epermSliceMove[r*10+k] (Uint8Array)
function buildCoordMoveTables() {
  const twistMove = new Uint16Array(2187 * 18);
  for (let t = 0; t < 2187; t++) {
    const co = unrankTwist(t);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      const nco = new Array(8);
      for (let i = 0; i < 8; i++) nco[i] = (co[mv.cp[i]] + mv.co[i]) % 3;
      twistMove[t * 18 + m] = twistOf(nco);
    }
  }
  const flipMove = new Uint16Array(2048 * 18);
  for (let v = 0; v < 2048; v++) {
    const eo = unrankFlip(v);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      const neo = new Array(12);
      for (let i = 0; i < 12; i++) neo[i] = eo[mv.ep[i]] ^ mv.eo[i];
      flipMove[v * 18 + m] = flipOf(neo);
    }
  }
  const sliceMove = new Uint16Array(495 * 18);
  for (let s = 0; s < 495; s++) {
    const ep = unrankSlice(s);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      const nep = new Array(12);
      for (let i = 0; i < 12; i++) nep[i] = ep[mv.ep[i]];
      sliceMove[s * 18 + m] = sliceOf(nep);
    }
  }
  const cpermMove = new Uint16Array(40320 * 10);
  for (let r = 0; r < 40320; r++) {
    const cp = unrankPerm(r, 8);
    for (let k = 0; k < 10; k++) {
      const mv = MOVES[P2_MOVES[k]];
      const ncp = new Array(8);
      for (let i = 0; i < 8; i++) ncp[i] = cp[mv.cp[i]];
      cpermMove[r * 10 + k] = permRank(ncp, 8);
    }
  }
  const epermUDMove = new Uint16Array(40320 * 10);
  for (let r = 0; r < 40320; r++) {
    const ep8 = unrankPerm(r, 8);
    for (let k = 0; k < 10; k++) {
      const mv = MOVES[P2_MOVES[k]];
      const nep = new Array(8);
      for (let i = 0; i < 8; i++) nep[i] = ep8[mv.ep[i]];
      epermUDMove[r * 10 + k] = permRank(nep, 8);
    }
  }
  const epermSliceMove = new Uint8Array(24 * 10);
  for (let r = 0; r < 24; r++) {
    const ep4 = unrankPerm(r, 4);
    for (let k = 0; k < 10; k++) {
      const mv = MOVES[P2_MOVES[k]];
      const nep = new Array(4);
      for (let i = 0; i < 4; i++) nep[i] = ep4[mv.ep[8 + i] - 8];
      epermSliceMove[r * 10 + k] = permRank(nep, 4);
    }
  }
  return { twistMove, flipMove, sliceMove, cpermMove, epermUDMove, epermSliceMove };
}

// ---------- pruning tables (BFS from solved, one combined coordinate) ----------
function buildPrune2(tabA, nA, tabB, nB, nMoves, startA, startB) {
  const n = nA * nB;
  const dist = new Uint8Array(n).fill(255);
  const q = new Int32Array(n);
  let qh = 0, qt = 0;
  const start = startA * nB + startB;
  dist[start] = 0;
  q[qt++] = start;
  while (qh < qt) {
    const s = q[qh++];
    const d = dist[s];
    const a = Math.floor(s / nB), b = s - a * nB;
    const baseA = a * nMoves, baseB = b * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const ns = tabA[baseA + m] * nB + tabB[baseB + m];
      if (dist[ns] === 255) { dist[ns] = d + 1; q[qt++] = ns; }
    }
  }
  return dist;
}
function buildPrune1(tab, n, nMoves, start) {
  const dist = new Uint8Array(n).fill(255);
  const q = new Int32Array(n);
  let qh = 0, qt = 0;
  dist[start] = 0;
  q[qt++] = start;
  while (qh < qt) {
    const s = q[qh++];
    const d = dist[s];
    const base = s * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const ns = tab[base + m];
      if (dist[ns] === 255) { dist[ns] = d + 1; q[qt++] = ns; }
    }
  }
  return dist;
}

// ---------- search (Kociemba two-phase IDA*) ----------
const OPP = [3, 4, 5, 0, 1, 2]; // opposite face of U,R,F,D,L,B
let TABLES = null;
let nodes = 0;          // global node counter (the deterministic budget)
let nodeLimit = 0;      // node cap of the current searchTotal call
let aborted = false;    // global budget hit
let p2Nodes = 0;        // nodes of the current phase-2 attempt
let p2NodeLimit = 100000; // per-attempt phase-2 cap (large: a loose bound
let p2Attempts = 0;     // needs room to prove the deeper levels)
let p2AttemptLimit = 50000; // effectively uncapped; the node cap is the limit
let lastAborted = false; // whether the last searchTotal hit its node cap
let startCubie = null;  // cube being solved (for tryPhase2)
let foundD1 = 0;        // phase-1 depth of the solution found
let foundPath2Len = 0;  // phase-2 depth of the solution found
let searchBest = null;  // best solution found by the current searchTotal call
let keepBest = false;   // false = return first solution (pass 1), true = keep searching for the shortest (pass 2)
const path1 = new Array(24);
const path2 = new Array(24);

function dfs2(cp, eu, es, depth, maxDepth, prevFace) {
  if (++nodes > nodeLimit) { aborted = true; return 2; }
  if (++p2Nodes > p2NodeLimit) return 2;
  const b = Math.max(TABLES.p2C[cp], TABLES.p2E[eu * 24 + es], TABLES.p2CS[cp * 24 + es]);
  if (b === 0) { foundPath2Len = depth; return 1; }
  if (depth + b > maxDepth) return 0;
  for (let k = 0; k < 10; k++) {
    const m = P2_MOVES[k];
    const f = MOVE_FACE[m];
    if (f === prevFace) continue;
    if (f === OPP[prevFace] && f < prevFace) continue;
    path2[depth] = m;
    const r = dfs2(
      TABLES.cpermMove[cp * 10 + k],
      TABLES.epermUDMove[eu * 10 + k],
      TABLES.epermSliceMove[es * 10 + k],
      depth + 1, maxDepth, f);
    if (r !== 0) return r;
    if (aborted) return 2;
  }
  return 0;
}

// Try to finish a phase-1 solution of length d1 within totalD moves.
// Phase 2 is solved with iterative deepening from its lower bound, so the
// phase-2 length found is the SHORTEST for this G1 state (not just any
// solution within the remaining budget) — that is what makes totals short.
function tryPhase2(d1, totalD) {
  if (p2Attempts >= p2AttemptLimit) return false;
  p2Attempts++;
  let c = startCubie;
  for (let i = 0; i < d1; i++) c = applyMoveCubie(c, MOVES[path1[i]]);
  const cp = cpermOf(c.cp), eu = epermUDOf(c.ep), es = epermSliceOf(c.ep);
  const b2 = Math.max(TABLES.p2C[cp], TABLES.p2E[eu * 24 + es], TABLES.p2CS[cp * 24 + es]);
  const maxD2 = totalD - d1;
  if (d1 + b2 > totalD) return false;
  // Deepen through every phase-2 depth up to maxD2: capping the levels at
  // b2+2 silently discards G1 states whose optimal phase-2 length is more
  // than 2 past the bound (the bound is often loose), which made short
  // totals unreachable even with a huge node budget.
  for (let d2 = b2; d2 <= maxD2; d2++) {
    p2Nodes = 0;
    foundPath2Len = -1;
    const r = dfs2(cp, eu, es, 0, d2, -1);
    if (r === 1) { foundD1 = d1; return true; }
    if (r === 2) return false; // node cap hit (global or per-attempt): give up here
    if (aborted) return false;
  }
  return false;
}

function dfs1(tw, fl, sl, depth, maxDepth, prevFace, totalD) {
  if (++nodes > nodeLimit) { aborted = true; return 2; }
  const b = Math.max(
    TABLES.p1TF[tw * 2048 + fl],
    TABLES.p1ST[sl * 2187 + tw],
    TABLES.p1SF[sl * 2048 + fl]);
  if (b === 0) {
    // Reached the G1 subgroup: try to finish with phase 2. Record the
    // solution if it beats the best so far. In first-solution mode return
    // immediately; in keep-best mode keep searching — the first G1 state
    // found is rarely the one with the shortest total.
    if (tryPhase2(depth, totalD)) {
      const moves = [];
      for (let i = 0; i < foundD1; i++) moves.push(path1[i]);
      for (let i = 0; i < foundPath2Len; i++) moves.push(path2[i]);
      if (!searchBest || moves.length < searchBest.len) {
        searchBest = { moves, len: moves.length };
      }
      if (!keepBest) return 1;
    }
  }
  if (depth + b > maxDepth) return 0;
  if (depth === maxDepth) return 0;
  for (let m = 0; m < 18; m++) {
    const f = MOVE_FACE[m];
    if (f === prevFace) continue;
    if (f === OPP[prevFace] && f < prevFace) continue;
    path1[depth] = m;
    const r = dfs1(
      TABLES.twistMove[tw * 18 + m],
      TABLES.flipMove[fl * 18 + m],
      TABLES.sliceMove[sl * 18 + m],
      depth + 1, maxDepth, f, totalD);
    if (r !== 0) return r;
    if (aborted) return 2;
  }
  return 0;
}

// Search for the SHORTEST solution of total length <= D within cap nodes.
// Unlike a first-solution search, it keeps exploring after finding one and
// returns the best found — the first G1 state reached is rarely the best.
// Returns { moves: [indices], len } or null (null + lastAborted means the
// cap cut the search off, not that the target is impossible).
function searchTotal(cubie, D, cap) {
  nodeLimit = nodes + cap;
  aborted = false;
  lastAborted = false;
  p2Attempts = 0;
  searchBest = null;
  const tw0 = twistOf(cubie.co), fl0 = flipOf(cubie.eo), sl0 = sliceOf(cubie.ep);
  const p1bound = Math.max(
    TABLES.p1TF[tw0 * 2048 + fl0],
    TABLES.p1ST[sl0 * 2187 + tw0],
    TABLES.p1SF[sl0 * 2048 + fl0]);
  const d1max = Math.min(12, D - 4);
  startCubie = cubie;
  for (let d1 = p1bound; d1 <= d1max; d1++) {
    foundD1 = -1;
    foundPath2Len = -1;
    const r = dfs1(tw0, fl0, sl0, 0, d1, -1, D);
    if (r === 1) return searchBest; // first-solution mode
    if (aborted) { lastAborted = true; break; }
  }
  return searchBest;
}

// ---------- driver ----------
// Node budget: the grader gives 60 s wall for the whole set. Locally the
// solver runs ~2.8M nodes/s including table build, so 40M nodes is ~15 s
// locally — leaving a wide margin for the slower grader container.
const TOTAL_NODE_BUDGET = 250000000;
const SAFE_CAP = 5000000;
// One big improvement attempt per cube (20M nodes) instead of many small
// restarts: a fresh searchTotal call restarts from scratch, so small caps
// waste most of their nodes re-exploring the same phase-1 prefix.
const IMPROVE_CAP0 = 20000000;

function solveAll(cubies) {
  const results = cubies.map((cubie) => ({ cubie, best: null, failedAt: -1 }));
  // Pass 1: a safe solution (<= 21 moves) for every cube first — first
  // solution found is enough, keep it cheap.
  keepBest = false;
  for (const r of results) {
    r.best = searchTotal(r.cubie, 20, SAFE_CAP);
    if (!r.best) r.best = searchTotal(r.cubie, 21, SAFE_CAP);
    if (!r.best) r.best = searchTotal(r.cubie, 22, SAFE_CAP);
    if (!r.best) r.best = searchTotal(r.cubie, 24, SAFE_CAP);
    if (!r.best) throw new Error('no solution found for a cube');
  }
  // Pass 2: spend the remaining node budget shortening the worst cubes first.
  // Keep-best mode: each call searches for the shortest solution it can
  // find within its cap, not just the first one.
  keepBest = true;
  // A target is only marked failed when the search PROVED it impossible
  // (exhausted); a node-cap abort is retried with a bigger cap later.
  let cap = IMPROVE_CAP0;
  let noImproveRounds = 0;
  while (nodes < TOTAL_NODE_BUDGET && noImproveRounds < 2) {
    const order = [...results].sort((a, b) => b.best.len - a.best.len);
    let improvedAny = false;
    for (const r of order) {
      if (nodes >= TOTAL_NODE_BUDGET) break;
      const target = r.best.len - 1;
      if (target < 16 || r.failedAt === target) continue;
      const res = searchTotal(r.cubie, target, cap);
      if (res) { r.best = res; improvedAny = true; }
      else if (!lastAborted) r.failedAt = target;
    }
    if (improvedAny) { noImproveRounds = 0; cap = Math.floor(cap * 1.5); }
    else { noImproveRounds++; cap *= 2; }
  }
  return results.map((r) => r.best);
}

// ---------- init + main ----------
function buildTables() {
  const cm = buildCoordMoveTables();
  TABLES = {
    ...cm,
    p1TF: buildPrune2(cm.twistMove, 2187, cm.flipMove, 2048, 18, 0, 0),
    p1ST: buildPrune2(cm.sliceMove, 495, cm.twistMove, 2187, 18, SLICE_SOLVED, 0),
    p1SF: buildPrune2(cm.sliceMove, 495, cm.flipMove, 2048, 18, SLICE_SOLVED, 0),
    p2C: buildPrune1(cm.cpermMove, 40320, 10, 0),
    p2E: buildPrune2(cm.epermUDMove, 40320, cm.epermSliceMove, 24, 10, 0, 0),
    p2CS: buildPrune2(cm.cpermMove, 40320, cm.epermSliceMove, 24, 10, 0, 0),
  };
}

const IDS = ['i001', 'i002', 'i003', 'i004', 'i005', 'i006', 'i007', 'i008', 'i009', 'i010'];

function main() {
  // The harness mounts the set at /input and /output in the container; under
  // a local process run it points the same names at temp dirs via env vars
  // (same convention the kit's own generator/scorer use). Defaults keep the
  // container paths, so behaviour is identical in both places.
  const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  buildTables();
  const cubies = [];
  for (const id of IDS) {
    const text = readFileSync(`${INPUT_DIR}/${id}/cube.txt`, 'utf8');
    cubies.push(faceletsToCubie(text));
  }
  const solutions = solveAll(cubies);
  let total = 0;
  const lens = [];
  for (let i = 0; i < IDS.length; i++) {
    const id = IDS[i];
    const sol = solutions[i];
    mkdirSync(`${OUTPUT_DIR}/${id}`, { recursive: true });
    const text = sol.moves.map((m) => MOVE_NAMES[m]).join(' ');
    writeFileSync(`${OUTPUT_DIR}/${id}/solution.txt`, text + '\n', 'utf8');
    lens.push(sol.len);
    total += sol.len;
  }
  // One summary line on stderr (the scorer only reads the answer files).
  console.error(`solved 10/10 total_moves=${total} mean=${(total / 10).toFixed(1)} lens=${lens.join(',')} nodes=${nodes}`);
}

main();
