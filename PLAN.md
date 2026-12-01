# PLAN

Intent: INTENT.md. Design and evidence: docs/scalar-contract.md, docs/batching-proposal.md, docs/verification.md, docs/boundary-benchmark.md.
Coverage: 4 of 193 inventoried upstream declarations selected; the other 189 remain unqualified across all precisions (details: docs/scalar-contract.md).

## First callable artifact

- [ ] Qualify bitwise standalone Wasm parity with the pinned native reference for the supported binary32 inputs and opted-in C rounding modes (context: docs/scalar-contract.md#native-c-compatibility).

## Proposed extensions

- [x] Evaluate integer widths and tags: full i64 payload cannot carry an in-band two-bit tag without lost range; i128/u128 require limb/memory ABI and software costs; no extra types selected (context: docs/batching-proposal.md; done 2026-11-30 16:18 EST; commit 8089d9b).
- [x] Propose bounded row-major dot products and versioned xoshiro256++ seed/state behavior; matrix ownership, generator and seed semantics remain open (context: docs/batching-proposal.md; done 2026-11-30 16:18 EST; commit 8089d9b).

- [x] Measure scalar host calls against bounded in-Wasm batches with correctness/work controls and separate one-core/twelve-core CPU/wall samples; valid initial cohorts remain unbaselined (context: docs/boundary-benchmark.md; done 2026-11-30 16:33 EST; commit 2a3c8c1).

## Batching runtime

- [ ] Emit ordered i64 and f64 values, require empty stacks, and verify the new raw ABI, CLI and worker result arrays (context: docs/batch-runtime.md#emitting-results).
- [x] Select initial stack formats, execution ceilings and compiled handle contract. Answer: checked full-width i64 and f64, proposed guest limits, and runtime-only instance handles with typed positional parameters (context: docs/batch-runtime.md; done 2026-11-30 19:49 EST; commit cadf3d0).
- [x] Implement bounded programs, small-matrix and SIMD paths, deterministic PRNG and CSPRNG curve words, with packaged-runtime tests (context: docs/batch-runtime.md; done 2026-11-30 19:49 EST; commit cadf3d0).
- [x] Measure the compile pass, binding, execution, reuse, matrix SIMD and seeded RNG, retaining JSON and rendering Markdown through ./bm (context: docs/boundary-benchmark.md; done 2026-11-30 19:49 EST; commit cadf3d0).
- [x] Type-check a Node consumer of the packaged Wasm runtime and benchmark equal workloads in native JS, direct Wasm and precompiled Wasm with JSON and Markdown reports (context: docs/boundary-benchmark.md; done 2026-11-30 19:57 EST; commit ebe5e9b).
- [x] Verify and benchmark a multi-step covariance forecast through native JS, direct scalar Wasm, precompiled Wasm and precompiled SIMD (context: docs/boundary-benchmark.md; done 2026-11-30 21:35 EST; commit 974a8ae).
- [x] Share compiled templates across Node workers, verify ordered job results and measure one-versus-twelve-worker covariance throughput. Twelve workers finished 256 forecasts in 12.298 ms versus 45.997 ms with one worker (context: docs/boundary-benchmark.md; done 2026-11-30 21:51 EST; commit ec92e14).
- [x] Package the bounded program CLI with quoted positional placeholders, structured output and packaged contract tests (context: README.md; done 2026-11-30 21:51 EST; commit f32bd6f).
