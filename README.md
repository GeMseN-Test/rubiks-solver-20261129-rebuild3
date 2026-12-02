# Rubik's Cube Solver — Rebuild 3

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/GeMseN-Test/rubiks-solver-20261129-rebuild3.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/GeMseN-Test/rubiks-solver-20261129-rebuild3/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/GeMseN-Test/rubiks-solver-20261129-rebuild3/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

A fast, deterministic Rubik's Cube solver for the [make.fun bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129) — build the best Rubik's Cube solver.

## How it works

Kociemba two-phase IDA* search, written from scratch in plain JavaScript (no dependencies, runs on Node 22):

- **Cube model:** cubie representation (corner/edge permutation + orientation) with move tables verified against an independent sticker-permutation model.
- **Coordinates:** twist (2187), flip (2048), slice (495), corner permutation (40320), UD edge permutation (40320), slice edge permutation (24).
- **Pruning:** three combined phase-1 tables (twist×flip, slice×twist, slice×flip) and three phase-2 tables (corner, UD×slice, corner×slice), all built by BFS from the solved state.
- **Search:** two passes. Pass 1 finds a safe solution (≤ 21 moves) for every cube. Pass 2 spends the remaining node budget shortening the worst cubes first, keeping the best solution found.

## Determinism and budget

The solver budgets by **node count, never by wall clock**, so two runs on the same set produce byte-identical output. Total node budget is 250,000,000, which runs in about 10–11 seconds locally (well inside the 60-second wall for the whole set).

## Local results (practice set)

| | |
|---|---|
| Grade-local score | 662,198 |
| Mean moves | 19.5 (10/10 solved) |
| Solution lengths | 16, 20, 20, 21, 19, 20, 20, 19, 20, 20 |
| Wall per execution | ~10.7 s (limit 60 s) |

## Run it

```sh
node main.ts
```

Reads `/input/i001..i010/cube.txt` and writes `/output/<id>/solution.txt` (space-separated moves, half-turn metric). Under a local process run the harness points the same names at temp dirs via `MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR`.

## License

MIT — see [LICENSE](LICENSE).
