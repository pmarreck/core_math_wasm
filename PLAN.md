# PLAN

Intent: INTENT.md. Design and evidence: docs/scalar-contract.md, docs/batch-runtime.md, docs/verification.md, docs/boundary-benchmark.md.
Coverage and ABI design: docs/scalar-contract.md#full-library-coverage.

## Integer stack types

- [ ] Add a signed `i32` integer stack with checked arithmetic, signed comparisons, and support across the CLI, JavaScript, ABI, and compiled templates (context: docs/batch-runtime.md#program-stack-types).

## Batching runtime

- [x] Add code-point UTF-16LE strings, BOM controls, bounded format words, and a verified 99-verse example (context: docs/batch-runtime.md#formatted-output; done 2026-12-02 13:19 EST).
- [x] Name the language Worth and add UTF-8 and UTF-16LE string literals and bounded binary stdout/stderr (context: docs/batch-runtime.md#strings-and-byte-output; done 2026-12-02 11:08 EST).
- [x] Expose the same qualified kernel names in direct calls, CLI scalar calls, and compiled programs, with float-stack inference and conflict diagnostics (context: docs/batch-runtime.md#qualified-kernel-names; done 2026-12-02 09:16 EST).
- [x] Integrate the eight-column matrix kernel, preserve the small-matrix path, and verify covariance and point-cloud performance (context: docs/boundary-benchmark.md#eight-column-matrix-kernel; done 2026-12-01 21:18 EST).
- [x] Pack nearest-even binary32 expressions into four SIMD lanes and measure the compile and execution costs (context: docs/boundary-benchmark.md#four-lane-binary32-packing; done 2026-12-01 21:18 EST).
- [x] Reuse the bounded program ABI across kernel selections and the optional binary32 C rounding build, verify template portability, and measure the benefit of batching (context: docs/batch-runtime.md#choosing-kernels-and-rounding; done 2026-12-01 20:27 EST).

## CORE-MATH coverage in priority order


## Game workload performance

- [x] Give Quiet Depths direct Worth `atan2`, `hypot`, and `pow` with recoverable certification failures and buffered paired results (context: docs/batch-runtime.md#compile-small-programs-to-a-direct-wasm-function; done 2026-12-02 22:18 EST; commit 4216c22).
- [ ] Add direct f64 float predicates and in-program selection, signed `fmod`, negate, absolute value, floor, ceil, truncation, and nearest with ties toward +∞ and signed zero for the patrol cutover.
- [ ] Reduce Worth row staging overhead for small contact batches, and measure the crossover for reused columns (context: docs/boundary-benchmark.md#small-contact-batches).
- [x] Use the Quiet Depths inventory to add 3D Essentials, 3D World, and Deluxe profiles, enable the remaining inventoried direct kernels, and measure scalar versus SIMD projections (context: docs/boundary-benchmark.md#simd-for-patrol-projections; done 2026-12-02 22:57 EST).
- [x] Add a bulk direct-call path for contiguous rows with WebAssembly SIMD detection and a scalar override, with bit-for-bit rotation benchmarks on Linux and M4 Max (context: docs/boundary-benchmark.md#batched-worth-rotations; done 2026-12-03 01:33 EST).
- [ ] Compare WebGPU for large already-resident workloads and measure transfers, dispatch, and whether it can satisfy the binary64 replay contract.


## Test feedback


## Rounding and replay

- [x] Extend standalone C rounding to all 42 binary32 kernels and verify raw-bit parity across four modes on the pinned shaped corpora and generated cases (context: docs/scalar-contract.md#standalone-c-rounding-for-binary32; done 2026-12-01 19:30 EST).
