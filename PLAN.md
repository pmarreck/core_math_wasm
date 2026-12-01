# PLAN

Intent: INTENT.md. Design and evidence: docs/scalar-contract.md, docs/batch-runtime.md, docs/verification.md, docs/boundary-benchmark.md.
Coverage and ABI design: docs/scalar-contract.md#full-library-coverage.

## Batching runtime


## CORE-MATH coverage in priority order

- [x] Add common bfloat16 trig, `hypot`, `exp`, `log`, and `pow` with exact bit encodings (context: docs/scalar-contract.md#bfloat16-trig-exponential-logarithm-magnitude-and-power; done 2026-12-01 15:47 EST).
- [x] Port the portable binary32 and binary64 hyperbolic, error, and base-specific functions in the first scientific batch (context: docs/scalar-contract.md#binary32-and-binary64-hyperbolic-error-and-base-specific-functions; done 2026-12-01 15:55 EST).
- [x] Add the remaining portable binary32 and binary64 kernels, including scientific, scaled-angle, and base-specific functions (context: docs/scalar-contract.md#quadrant-angles-compound-growth-and-gamma; done 2026-12-01 16:24 EST).
- [x] Port binary16 and bfloat16 cube root, reciprocal square root, and common exp and log variants and verify all input encodings (context: docs/scalar-contract.md#short-format-roots-and-scaling; done 2026-12-01 16:29 EST).
- [x] Port paired sine and cosine and quadrant angles for both 16-bit formats (context: docs/scalar-contract.md#short-format-geometry; done 2026-12-01 16:40 EST).
- [x] Port both 16-bit hyperbolic families and sinpi, cospi, and tanpi with exhaustive checks (context: docs/scalar-contract.md#short-format-hyperbolic-functions-and-angles-in-multiples-of-π; done 2026-12-01 16:45 EST).
- [x] Finish portable binary16 and bfloat16 coverage, including paired results and less commonly used scientific kernels (context: docs/scalar-contract.md#complete-short-format-coverage; done 2026-12-01 16:56 EST).
- [x] Port binary128 square root and magnitude with a two-limb scalar ABI and verify the full corpora (context: docs/scalar-contract.md#binary128-square-root-and-magnitude; done 2026-12-01 17:06 EST).
- [x] Port binary128 cube root and reciprocal square root and verify the full corpora (context: docs/scalar-contract.md#binary128-square-root-and-magnitude; done 2026-12-01 17:16 EST).
- [x] Port binary128 exponential and logarithmic kernels with full pinned corpus replay (context: docs/scalar-contract.md#binary128-exponential-and-logarithmic-functions; done 2026-12-01 17:27 EST).
- [ ] Qualify exact binary128 and binary80 representations and port broadly useful kernels through portable source paths, starting with binary128 `sqrt` and `hypot` (context: docs/scalar-contract.md#port-order).
- [ ] Finish kernels that require replacing architecture-specific assembly or floating-point status machinery, then verify complete coverage of the pinned inventory and its test assertions (context: docs/scalar-contract.md#port-order).

## Game workload performance

- [ ] Provide a supported source-selected scalar Nix package with exact kernel selection and provenance after the kernel ports (context: docs/scalar-contract.md#selective-scalar-packaging).


## Test feedback


## Rounding and replay

- [ ] Qualify bitwise standalone Wasm parity with the pinned native reference for the supported binary32 inputs and opted-in C rounding modes (context: docs/scalar-contract.md#native-c-compatibility).
