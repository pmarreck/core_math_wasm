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

- [x] Finish kernels that require replacing architecture-specific assembly or floating-point status machinery, then verify complete coverage of the pinned inventory and its applicable numerical test assertions (context: docs/scalar-contract.md#full-library-coverage; done 2026-12-01 18:46 EST).

## Game workload performance

- [x] Provide a supported source-selected scalar Nix package with exact kernel selection and provenance, and qualify the 11-kernel Quiet Depths profile for Linux x86-64, Linux Arm64 under emulation, and macOS Arm64 (context: docs/scalar-contract.md#selective-scalar-packaging; done 2026-12-01 19:20 EST).


## Test feedback


## Rounding and replay

- [x] Ship and replay standalone C rounding for binary32 sine, cosine, exponential, and logarithm in all four modes (context: docs/scalar-contract.md#standalone-c-rounding-for-binary32; done 2026-12-01 19:13 EST).
- [x] Extend standalone C rounding to all 42 binary32 kernels and verify raw-bit parity across four modes on the pinned shaped corpora and generated cases (context: docs/scalar-contract.md#standalone-c-rounding-for-binary32; done 2026-12-01 19:30 EST).
