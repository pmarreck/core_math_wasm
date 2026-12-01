# PLAN

Intent: INTENT.md. Design and evidence: docs/scalar-contract.md, docs/batch-runtime.md, docs/verification.md, docs/boundary-benchmark.md.
Coverage and ABI design: docs/scalar-contract.md#full-library-coverage.

## First callable artifact

- [ ] Expose and qualify every kernel in the pinned CORE-MATH inventory at its original precision, including the multiple-result signatures (context: docs/scalar-contract.md#full-library-coverage).
- [x] Verify the recorded contact bearing and all 1,962 recon calls through the shipped Quiet Depths worker in Node and Chromium, sharing Wasm `atan2`, `sin`, and `cos` (context: docs/scalar-contract.md#binary64-atan2; done 2026-12-01 08:31 EST).
- [ ] Qualify bitwise standalone Wasm parity with the pinned native reference for the supported binary32 inputs and opted-in C rounding modes (context: docs/scalar-contract.md#native-c-compatibility).

## Batching runtime

- [ ] Implement the leading `stacktypes` declaration with one fixed integer and one fixed float type per program, starting with `u32` and `f32` alongside the existing defaults (context: docs/batch-runtime.md#program-stack-types).
- [ ] Add `b16`, `bf16`, `b80`, and `b128` as exact float stack types and expose each available `sincos` kernel as a two-result word at its declared precision (context: docs/batch-runtime.md#program-stack-types).
- [ ] Evaluate checked widened-intermediate integer `*/` and `*/mod` against fixed-point use cases and the program's integer rounding modes (context: docs/batch-runtime.md#widened-integer-intermediates).
- [x] Measure compiler pairing of independent float expressions on Linux amd64 and Apple Silicon. Retain generic pairing and the short path, which ran the calibration pipeline 1.92× and 2.16× as fast as the scalar interpreter respectively (context: docs/boundary-benchmark.md#automatic-simd-pairing; done 2026-11-30 23:20 EST; commit 56d2f8c).
- [x] Benchmark threaded 3D rotation and point-cloud registration with multiple typed results per object. Twelve workers finished 256 objects in 2.066 ms versus 4.492 ms for native JS (context: docs/boundary-benchmark.md#3d-point-cloud-registration; done 2026-11-30 22:53 EST; commit 56b2629).
- [x] Emit ordered i64 and f64 values, require empty stacks, and verify the new raw ABI, CLI and worker result arrays (context: docs/batch-runtime.md#emitting-results; done 2026-11-30 22:38 EST; commit 8dea4ba).
- [x] Implement bounded programs, small-matrix and SIMD paths, deterministic PRNG and CSPRNG curve words, with packaged-runtime tests (context: docs/batch-runtime.md; done 2026-11-30 19:49 EST; commit cadf3d0).
- [x] Measure the compile pass, binding, execution, reuse, matrix SIMD and seeded RNG, retaining JSON and rendering Markdown through ./bm (context: docs/boundary-benchmark.md; done 2026-11-30 19:49 EST; commit cadf3d0).
- [x] Type-check a Node consumer of the packaged Wasm runtime and benchmark equal workloads in native JS, direct Wasm and precompiled Wasm with JSON and Markdown reports (context: docs/boundary-benchmark.md; done 2026-11-30 19:57 EST; commit ebe5e9b).
- [x] Verify and benchmark a multi-step covariance forecast through native JS, direct scalar Wasm, precompiled Wasm and precompiled SIMD (context: docs/boundary-benchmark.md; done 2026-11-30 21:35 EST; commit 974a8ae).
- [x] Share compiled templates across Node workers, verify ordered job results and measure one-versus-twelve-worker covariance throughput. Twelve workers finished 256 forecasts in 12.298 ms versus 45.997 ms with one worker (context: docs/boundary-benchmark.md; done 2026-11-30 21:51 EST; commit ec92e14).
- [x] Package the bounded program CLI with quoted positional placeholders, structured output and packaged contract tests (context: README.md; done 2026-11-30 21:51 EST; commit f32bd6f).
