# PLAN

Intent: INTENT.md. Design and evidence: docs/scalar-contract.md, docs/batch-runtime.md, docs/verification.md, docs/boundary-benchmark.md.
Coverage and ABI design: docs/scalar-contract.md#full-library-coverage.

## Integer stack types

- [x] Can Worth wrap integer arithmetic for BAM? Answer: wrap_add, wrap_sub, and wrap_mul use the active width; Linux and M4 Max matched the same BAM trace. (context: docs/boundary-benchmark.md#binary-angle-heading-updates, done: 2026-12-03T15:02:00-05:00, commit: 9370a30, id: 01a23d7fdec07000800321196f3474a3)

- [x] Add a signed i32 stack with checked arithmetic, comparisons, typed CLI, ABI and worker templates, and benchmark the numeric direct adapter. (context: docs/boundary-benchmark.md#signed-i32-javascript-adapter, done: 2026-12-03T17:20:00-05:00, commit: fcc8a6d, id: 01a23dfe36807000801473a86a06e77e)

## Batching runtime

- [x] Add Worth dump snapshots for interpreter, workers, and register frames with CLI table and JSON output. (context: docs/batch-runtime.md#inspect-a-program-with-dump, done: 2026-12-03T16:07:00-05:00, commit: 6ff0fa9, id: 01a23dbb61207000801173d7ca5178d1)


## CORE-MATH coverage in priority order


## Game workload performance

- [x] Add ordered binary64 sums over resident register columns and qualify the five-wave Quiet Depths calculation and 25,080 exact replay calls. (context: docs/boundary-benchmark.md#ordered-sums-from-resident-registers, done: 2026-12-03T20:09:00-05:00, commit: aaef564, id: 01a23e98efe07000801fbd9271c2e7be)
- [x] Lower paired sincos in Worth register frames and prove exact five-wave heave, pitch, and roll on Linux, M4 Max, and Quiet Depths hull poses. (context: docs/boundary-benchmark.md#five-wave-hull-response-with-paired-sine-and-cosine, done: 2026-12-03T17:31:00-05:00, commit: 5a894f8, id: 01a23e0848a0700080009ac490fda44a)
- [x] Record Quiet Depths' bit-identical complete sonar and one-lane terrain results and give missing ELSE errors the closing token and byte offset. (context: docs/boundary-benchmark.md#complete-sonar-lines-with-resident-chart-programs, done: 2026-12-03T15:02:00-05:00, commit: 9370a30, id: 01a23d7fdec070008011e8663dc04df8)
- [x] Profile and prototype guarded SIMD: exact sonar lines ran in 0.454 ms versus 0.449 ms with scalar guards on one CPU, so the compiler keeps scalar guards. (context: docs/boundary-benchmark.md#guarded-simd-experiment-on-complete-sonar-lines, done: 2026-12-03T17:46:00-05:00, commit: a44450d, id: 01a23e1604407000801f144fb2b3d93b)

- [x] Measure the resident contact crossover across Linux, Apple Silicon, and recorded game clocks. (context: docs/boundary-benchmark.md#resident-contact-batches, done: 2026-12-03T17:05:00-05:00, commit: 7d210b1, id: 01a23df07ae07000801f73c8d40d1ccd)
- [x] Benchmark WebGPU in a standalone experiment: at one million points the resident binary32 dispatch took 0.60 ms and the round trip took 19 ms; binary64 replay requires software arithmetic. (context: docs/webgpu-experiment.md, done: 2026-12-03T17:46:00-05:00, commit: a44450d, id: 01a23e1604407000801781accc60977d)


## Test feedback

- [x] Restore fresh test execution below five seconds with all 39 spans and report the matched before and after trials. (context: docs/verification.md#fresh-suite-timing, done: 2026-12-03T17:05:00-05:00, commit: 7d210b1, id: 01a23df07ae07000801be9abcc64737c)
- At the next benchmark or gate review, move the four elapsed growth verdicts and 40 elapsed absolute verdicts in ./bm to verified work counts, scoped CPU time or retired instructions. Keep the same workloads and every adjacent size ratio, and establish separate baselines by CPU and measurement scope. Keep wall time as the hang watchdog. (owner: core_math_wasm, context: profiling.json, impact: 5, exposure: 10, upfront: 5, carrying: 2, id: 01a2843b83a47c7ea40d54428d484797)

## Rounding and replay

- Qualify CORE-MATH 2c5c3189 as the next pin. The current scalar Wasm disagrees with MPFR on both signs of two finite asinpi cases. Rebase the atan2 and hypot Wasm patches, add the upstream regressions and check changed result bits before publishing. (owner: core_math_wasm, context: https://gitlab.inria.fr/core-math/core-math/-/commit/2e3bf617e581663cd97d1266acd2d2263c4e78c2, impact: 10, exposure: 1, upfront: 5, carrying: 2, id: 01a28440166c71bcbac2ad4a5b538a54)
