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
