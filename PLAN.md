# PLAN

Intent: INTENT.md. Design and evidence: docs/scalar-contract.md, docs/batch-runtime.md, docs/verification.md, docs/boundary-benchmark.md.
Coverage and ABI design: docs/scalar-contract.md#full-library-coverage.

## Integer stack types

- [x] Can Worth wrap integer arithmetic for BAM? Answer: wrap_add, wrap_sub, and wrap_mul use the active width; Linux and M4 Max matched the same BAM trace (context: docs/boundary-benchmark.md#binary-angle-heading-updates; done 2026-12-03 15:02 EST; commit 9370a30).

- [ ] Add a signed `i32` integer stack with checked arithmetic, signed comparisons, and support across the CLI, JavaScript, ABI, and compiled templates (context: docs/batch-runtime.md#program-stack-types).

## Batching runtime

- [x] Add Worth dump snapshots for interpreter, workers, and register frames with CLI table and JSON output (context: docs/batch-runtime.md#inspect-a-program-with-dump; done 2026-12-03 16:07 EST; commit 6ff0fa9).


## CORE-MATH coverage in priority order


## Game workload performance

- [x] Record Quiet Depths' bit-identical complete sonar and one-lane terrain results and give missing ELSE errors the closing token and byte offset (context: docs/boundary-benchmark.md#complete-sonar-lines-with-resident-chart-programs; done 2026-12-03 15:02 EST; commit 9370a30).
- [ ] Explore guarded SIMD if profiling identifies lane-varying guards as a remaining chart bottleneck (context: docs/boundary-benchmark.md#complete-sonar-lines-with-resident-chart-programs).

- [x] Add direct f64 float predicates and in-program selection, signed `fmod`, negate, absolute value, floor, ceil, truncation, and nearest with ties toward +∞ and signed zero for the patrol cutover (context: docs/batch-runtime.md#float-comparisons-remainder-and-rounding; done 2026-12-03 07:43 EST; commit 168a9a1).
- [x] Lower `to_float` and checked `to_int` in direct Worth with interpreter parity for `i64` and `u32`, including rounding, nonfinite values, overflow, and 3D Essentials verification (context: docs/batch-runtime.md#converting-between-stacks; done 2026-12-03 13:03 EST; commit 0bb9154).
- [x] Add selectable register banks, ordered CORE-MATH calls, and lazy per-lane guards, with a bit-identical binary64 terrain strip benchmark (context: docs/boundary-benchmark.md#guarded-binary64-terrain-strips; done 2026-12-03 13:03 EST; commit 0bb9154).
- [x] Measure the resident contact crossover with exact output digests on Linux and Apple Silicon (context: docs/boundary-benchmark.md#resident-contact-batches; done 2026-12-03 17:05 EST; commit 7d210b1).
- [x] Use the Quiet Depths inventory to add 3D Essentials, 3D World, and Deluxe profiles, enable the remaining inventoried direct kernels, and measure scalar versus SIMD projections (context: docs/boundary-benchmark.md#simd-for-patrol-projections; done 2026-12-02 22:57 EST).
- [x] Add a bulk direct-call path for contiguous rows with WebAssembly SIMD detection and a scalar override, with bit-for-bit rotation benchmarks on Linux and M4 Max (context: docs/boundary-benchmark.md#batched-worth-rotations; done 2026-12-03 01:33 EST).
- [ ] Keep WebGPU experimental and measure large GPU-resident workloads, including transfers and dispatch; evaluate binary64 replay compatibility separately from production integration.


## Test feedback

- [x] Restore fresh test execution below five seconds with all 39 spans and report the matched before and after trials (context: docs/verification.md#fresh-suite-timing; done 2026-12-03 17:05 EST; commit 7d210b1).

## Rounding and replay
