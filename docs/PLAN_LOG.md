# PLAN log

Completed PLAN.md items retired by plan-retire, oldest retirement first.

## Retired 2026-11-30

- [x] [First callable artifact] Pin Zig 0.17.1 and official CORE-MATH source/license; inventory 193 upstream declarations and portability requirements (context: docs/scalar-contract.md; done 2026-11-30 16:18 EST; commit 8089d9b).
- [x] [First callable artifact] Establish canonical nix build, one complete ./test and a Zig build graph compiling four upstream binary32 kernels to Wasm (done 2026-11-30 16:18 EST; commit 8089d9b).
- [x] [First callable artifact] Qualify selected kernels and true software FMA under nearest-even using independent MPFR hard cases on actual Wasm; directed rounding remains unsupported (context: docs/verification.md; done 2026-11-30 16:18 EST; commit 8089d9b).
- [x] [First callable artifact] Define the import-free scalar ABI and exercise packaged artifacts in Node/V8 and Wasmtime with explicit coverage limits (context: docs/scalar-contract.md; done 2026-11-30 16:18 EST; commit 8089d9b).
- [x] [Proposed extensions] Propose the bounded Forth subset with separate stacks, private guest-decremented counters, total work limits and exactly one final value; semantics remain proposals (context: docs/batching-proposal.md; done 2026-11-30 16:18 EST; commit 8089d9b).
- [x] [Proposed extensions] Design reusable typed positional-parameter programs with arity/type checks and guest bounds; recommend generation-checked instance handles while lifetime/portability decisions remain open (context: docs/batching-proposal.md; done 2026-11-30 16:18 EST; commit 8089d9b).
- [x] [Proposed extensions] Evaluate integer widths and tags: full i64 payload cannot carry an in-band two-bit tag without lost range; i128/u128 require limb/memory ABI and software costs; no extra types selected (context: docs/batching-proposal.md; done 2026-11-30 16:18 EST; commit 8089d9b).
- [x] [Proposed extensions] Propose bounded row-major dot products and versioned xoshiro256++ seed/state behavior; matrix ownership, generator and seed semantics remain open (context: docs/batching-proposal.md; done 2026-11-30 16:18 EST; commit 8089d9b).
- [x] [Proposed extensions] Measure scalar host calls against bounded in-Wasm batches with correctness/work controls and separate one-core/twelve-core CPU/wall samples; valid initial cohorts remain unbaselined (context: docs/boundary-benchmark.md; done 2026-11-30 16:33 EST; commit 2a3c8c1).

## Retired 2026-12-01

- [x] [Batching runtime] Select initial stack formats, execution ceilings and compiled handle contract. Answer: checked full-width i64 and f64, proposed guest limits, and runtime-only instance handles with typed positional parameters (context: docs/batch-runtime.md; done 2026-11-30 19:49 EST; commit cadf3d0).
- [x] [Batching runtime] Implement bounded programs, small-matrix and SIMD paths, deterministic PRNG and CSPRNG curve words, with packaged-runtime tests (context: docs/batch-runtime.md; done 2026-11-30 19:49 EST; commit cadf3d0).
- [x] [Batching runtime] Measure the compile pass, binding, execution, reuse, matrix SIMD and seeded RNG, retaining JSON and rendering Markdown through ./bm (context: docs/boundary-benchmark.md; done 2026-11-30 19:49 EST; commit cadf3d0).
- [x] [Batching runtime] Type-check a Node consumer of the packaged Wasm runtime and benchmark equal workloads in native JS, direct Wasm and precompiled Wasm with JSON and Markdown reports (context: docs/boundary-benchmark.md; done 2026-11-30 19:57 EST; commit ebe5e9b).
- [x] [Batching runtime] Verify and benchmark a multi-step covariance forecast through native JS, direct scalar Wasm, precompiled Wasm and precompiled SIMD (context: docs/boundary-benchmark.md; done 2026-11-30 21:35 EST; commit 974a8ae).
- [x] [Batching runtime] Share compiled templates across Node workers, verify ordered job results and measure one-versus-twelve-worker covariance throughput. Twelve workers finished 256 forecasts in 12.298 ms versus 45.997 ms with one worker (context: docs/boundary-benchmark.md; done 2026-11-30 21:51 EST; commit ec92e14).
- [x] [Batching runtime] Package the bounded program CLI with quoted positional placeholders, structured output and packaged contract tests (context: README.md; done 2026-11-30 21:51 EST; commit f32bd6f).
- [x] [Batching runtime] Emit ordered i64 and f64 values, require empty stacks, and verify the new raw ABI, CLI and worker result arrays (context: docs/batch-runtime.md#emitting-results; done 2026-11-30 22:38 EST; commit 8dea4ba).
- [x] [Batching runtime] Measure compiler pairing of independent float expressions on Linux amd64 and Apple Silicon. Retain generic pairing and the short path, which ran the calibration pipeline 1.92× and 2.16× as fast as the scalar interpreter respectively (context: docs/boundary-benchmark.md#automatic-simd-pairing; done 2026-11-30 23:20 EST; commit 56d2f8c).
- [x] [Batching runtime] Benchmark threaded 3D rotation and point-cloud registration with multiple typed results per object. Twelve workers finished 256 objects in 2.066 ms versus 4.492 ms for native JS (context: docs/boundary-benchmark.md#3d-point-cloud-registration; done 2026-11-30 22:53 EST; commit 56b2629).
- [x] [Rounding and replay] Verify the recorded contact bearing and all 1,962 recon calls through the shipped Quiet Depths worker in Node and Chromium, sharing Wasm `atan2`, `sin`, and `cos` (context: docs/scalar-contract.md#binary64-atan2; done 2026-12-01 08:31 EST).
- [x] [CORE-MATH coverage in priority order] Add twelve portable binary32 inverse trig, hyperbolic, exp and log kernels and adapt the numeric and signaling-NaN assertions to call packaged Wasm (context: docs/scalar-contract.md#port-order; done 2026-12-01 10:01 EST).
- [x] [Batching runtime] Add `stacktypes` with fixed `i64` or `u32` and `f64` or `f32` stacks, including typed CLI, raw ABI and worker templates (context: docs/batch-runtime.md#program-stack-types; done 2026-12-01 12:27 EST).
- [x] [Batching runtime] Make binary64 `atan2` report uncertified rounding without trapping and let batch callers set the handling policy in the prelude (context: docs/scalar-contract.md#binary64-atan2; done 2026-12-01 12:37 EST).
- [x] [Batching runtime] Implement checked widened-intermediate `*/` and `*/mod` and verify fixed-point results for all four integer rounding modes (context: docs/batch-runtime.md#widened-integer-intermediates; done 2026-12-01 13:02 EST).
- [x] [Batching runtime] Implement exact `b16` and `bf16` stack types, bit patterns, arithmetic, CLI and worker templates (context: docs/batch-runtime.md#program-stack-types; done 2026-12-01 13:10 EST).
- [x] [Batching runtime] Implement exact `b80` and `b128` stacks and precision-aware `sincos` dispatch for available kernels (context: docs/batch-runtime.md#program-stack-types; done 2026-12-01 13:25 EST).
- [x] [CORE-MATH coverage in priority order] Port binary64 `acos`, `asin`, `atan`, `tan`, `hypot`, `cbrt`, and `rsqrt` and verify their pinned upstream hard cases (context: docs/scalar-contract.md#binary64-geometry-kernels; done 2026-12-01 13:43 EST).
- [x] [Game workload performance] Compare the Quiet Depths pre-bound template, complete patrol timings, and binary64 geometry on real operands (context: docs/boundary-benchmark.md#quiet-depths-patrol-operands; done 2026-12-01 13:52 EST).
