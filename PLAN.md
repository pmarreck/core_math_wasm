# PLAN

Intent: INTENT.md. Design and evidence: docs/scalar-contract.md, docs/batch-runtime.md, docs/verification.md, docs/boundary-benchmark.md.
Coverage and ABI design: docs/scalar-contract.md#full-library-coverage.

## Integer stack types

- [x] Can Worth wrap integer arithmetic for BAM? Answer: wrap_add, wrap_sub, and wrap_mul use the active width; Linux and M4 Max matched the same BAM trace (context: docs/boundary-benchmark.md#binary-angle-heading-updates; done 2026-12-03 15:02 EST; commit 9370a30).

- [x] Add a signed i32 stack with checked arithmetic, comparisons, typed CLI, ABI and worker templates, and benchmark the numeric direct adapter (context: docs/boundary-benchmark.md#signed-i32-javascript-adapter; done 2026-12-03 17:20 EST; commit fcc8a6d).

## Batching runtime

- [x] Add Worth dump snapshots for interpreter, workers, and register frames with CLI table and JSON output (context: docs/batch-runtime.md#inspect-a-program-with-dump; done 2026-12-03 16:07 EST; commit 6ff0fa9).


## CORE-MATH coverage in priority order


## Game workload performance

- [ ] Follow up with an ordered binary64 fold over resident register columns and benchmark it against the exact five-wave host fold (context: docs/plan_context/ordered-register-fold.md).
- [x] Lower paired sincos in Worth register frames and prove exact five-wave heave, pitch, and roll on Linux, M4 Max, and Quiet Depths hull poses (context: docs/boundary-benchmark.md#five-wave-hull-response-with-paired-sine-and-cosine; done 2026-12-03 17:31 EST; commit 5a894f8).
- [x] Record Quiet Depths' bit-identical complete sonar and one-lane terrain results and give missing ELSE errors the closing token and byte offset (context: docs/boundary-benchmark.md#complete-sonar-lines-with-resident-chart-programs; done 2026-12-03 15:02 EST; commit 9370a30).
- [x] Profile and prototype guarded SIMD: exact sonar lines ran in 0.454 ms versus 0.449 ms with scalar guards on one CPU, so the compiler keeps scalar guards (context: docs/boundary-benchmark.md#guarded-simd-experiment-on-complete-sonar-lines; done 2026-12-03 17:46 EST; commit a44450d).

- [x] Add selectable register banks, ordered CORE-MATH calls, and lazy per-lane guards, with a bit-identical binary64 terrain strip benchmark (context: docs/boundary-benchmark.md#guarded-binary64-terrain-strips; done 2026-12-03 13:03 EST; commit 0bb9154).
- [x] Measure the resident contact crossover across Linux, Apple Silicon, and recorded game clocks (context: docs/boundary-benchmark.md#resident-contact-batches; done 2026-12-03 17:05 EST; commit 7d210b1).
- [x] Benchmark WebGPU in a standalone experiment: at one million points the resident binary32 dispatch took 0.60 ms and the round trip took 19 ms; binary64 replay requires software arithmetic (context: docs/webgpu-experiment.md; done 2026-12-03 17:46 EST; commit a44450d).


## Test feedback

- [x] Restore fresh test execution below five seconds with all 39 spans and report the matched before and after trials (context: docs/verification.md#fresh-suite-timing; done 2026-12-03 17:05 EST; commit 7d210b1).

## Rounding and replay
