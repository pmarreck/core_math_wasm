# PLAN

Intent: INTENT.md. Design and evidence: docs/scalar-contract.md, docs/batch-runtime.md, docs/verification.md, docs/boundary-benchmark.md.
Coverage and ABI design: docs/scalar-contract.md#full-library-coverage.

## Batching runtime


## CORE-MATH coverage in priority order

- [x] Port both 16-bit hyperbolic families and sinpi, cospi, and tanpi with exhaustive checks (context: docs/scalar-contract.md#short-format-hyperbolic-functions-and-angles-in-multiples-of-π; done 2026-12-01 16:45 EST).
- [x] Finish portable binary16 and bfloat16 coverage, including paired results and less commonly used scientific kernels (context: docs/scalar-contract.md#complete-short-format-coverage; done 2026-12-01 16:56 EST).
- [x] Port binary128 square root and magnitude with a two-limb scalar ABI and verify the full corpora (context: docs/scalar-contract.md#binary128-square-root-and-magnitude; done 2026-12-01 17:06 EST).
- [x] Port binary128 cube root and reciprocal square root and verify the full corpora (context: docs/scalar-contract.md#binary128-square-root-and-magnitude; done 2026-12-01 17:16 EST).
- [x] Port binary128 exponential and logarithmic kernels with full pinned corpus replay (context: docs/scalar-contract.md#binary128-exponential-and-logarithmic-functions; done 2026-12-01 17:27 EST).
- [x] Complete binary128 coverage with direct and inverse trigonometry and full pinned corpus replay (context: docs/scalar-contract.md#binary128-trigonometry; done 2026-12-01 17:47 EST).
- [x] Qualify the exact binary80 scalar representation and port reciprocal square root with full pinned corpus replay (context: docs/scalar-contract.md#binary80-reciprocal-square-root; done 2026-12-01 17:51 EST).
- [x] Port binary80 Euclidean magnitude and cube root and replay the full pinned corpora (context: docs/scalar-contract.md#binary80-cube-root-and-magnitude; done 2026-12-01 18:02 EST).
- [x] Port binary80 quadrant angle, correct the pinned rounding discrepancies, and replay the full corpus (context: docs/scalar-contract.md#binary80-quadrant-angle; done 2026-12-01 18:13 EST).
- [x] Port binary80 natural exponential, measure the guarded binary128 acceleration, and replay the full corpus (context: docs/scalar-contract.md#binary80-natural-exponential; done 2026-12-01 18:26 EST).
- [ ] Port binary80 base-two exponential, base-two logarithm, and power through portable source paths (context: docs/scalar-contract.md#port-order).
- [ ] Finish kernels that require replacing architecture-specific assembly or floating-point status machinery, then verify complete coverage of the pinned inventory and its test assertions (context: docs/scalar-contract.md#port-order).

## Game workload performance

- [ ] Provide a supported source-selected scalar Nix package with exact kernel selection and provenance after the kernel ports (context: docs/scalar-contract.md#selective-scalar-packaging).


## Test feedback


## Rounding and replay

- [ ] Qualify bitwise standalone Wasm parity with the pinned native reference for the supported binary32 inputs and opted-in C rounding modes (context: docs/scalar-contract.md#native-c-compatibility).
