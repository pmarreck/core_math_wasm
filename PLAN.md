# PLAN

Intent: INTENT.md. Design and evidence: docs/scalar-contract.md, docs/batch-runtime.md, docs/verification.md, docs/boundary-benchmark.md.
Coverage and ABI design: docs/scalar-contract.md#full-library-coverage.

## Batching runtime

- [x] Reuse the bounded program ABI across kernel selections and the optional binary32 C rounding build, verify template portability, and measure the benefit of batching (context: docs/batch-runtime.md#choosing-kernels-and-rounding; done 2026-12-01 20:27 EST).

## CORE-MATH coverage in priority order

- [x] Port binary80 Euclidean magnitude and cube root and replay the full pinned corpora (context: docs/scalar-contract.md#binary80-cube-root-and-magnitude; done 2026-12-01 18:02 EST).
- [x] Port binary80 quadrant angle, correct the pinned rounding discrepancies, and replay the full corpus (context: docs/scalar-contract.md#binary80-quadrant-angle; done 2026-12-01 18:13 EST).
- [x] Port binary80 natural exponential, measure the guarded binary128 acceleration, and replay the full corpus (context: docs/scalar-contract.md#binary80-natural-exponential; done 2026-12-01 18:26 EST).
- [x] Port binary80 base-two exponential and logarithm, measure guarded acceleration, and replay the pinned corpora (context: docs/scalar-contract.md#binary80-base-two-exponential-and-logarithm; done 2026-12-01 18:38 EST).
- [x] Port binary80 power and replay its full pinned corpus (context: docs/scalar-contract.md#binary80-power; done 2026-12-01 18:46 EST).
- [x] Finish kernels that require replacing architecture-specific assembly or floating-point status machinery, then verify complete coverage of the pinned inventory and its applicable numerical test assertions (context: docs/scalar-contract.md#full-library-coverage; done 2026-12-01 18:46 EST).

## Game workload performance

- [x] Provide a supported source-selected scalar Nix package with exact kernel selection and provenance, and qualify the 11-kernel Quiet Depths profile for Linux x86-64, Linux Arm64 under emulation, and macOS Arm64 (context: docs/scalar-contract.md#selective-scalar-packaging; done 2026-12-01 19:20 EST).


## Test feedback


## Rounding and replay

- [x] Ship and replay standalone C rounding for binary32 sine, cosine, exponential, and logarithm in all four modes (context: docs/scalar-contract.md#standalone-c-rounding-for-binary32; done 2026-12-01 19:13 EST).
- [x] Extend standalone C rounding to all 42 binary32 kernels and verify raw-bit parity across four modes on the pinned shaped corpora and generated cases (context: docs/scalar-contract.md#standalone-c-rounding-for-binary32; done 2026-12-01 19:30 EST).
