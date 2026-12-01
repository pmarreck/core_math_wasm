# PLAN

Intent: INTENT.md. Design and evidence: docs/scalar-contract.md, docs/batch-runtime.md, docs/verification.md, docs/boundary-benchmark.md.
Coverage and ABI design: docs/scalar-contract.md#full-library-coverage.

## Batching runtime


## CORE-MATH coverage in priority order

- [x] Port binary32 `atan2`, `hypot`, `pow`, and paired `sincos` and replay the pinned hard cases (context: docs/scalar-contract.md#binary32-two-input-and-paired-kernels; done 2026-12-01 14:31 EST).
- [x] Expose binary16 and bfloat16 square roots and verify every input encoding against pinned native C and MPFR (context: docs/scalar-contract.md#binary16-and-bfloat16-square-root; done 2026-12-01 14:42 EST).
- [x] Add common binary16 trig, `hypot`, `exp`, `log`, and `pow` with exact bit encodings (context: docs/scalar-contract.md#binary16-trig-exponential-and-logarithm; done 2026-12-01 15:20 EST).
- [x] Add common bfloat16 trig, `hypot`, `exp`, `log`, and `pow` with exact bit encodings (context: docs/scalar-contract.md#bfloat16-trig-exponential-logarithm-magnitude-and-power; done 2026-12-01 15:47 EST).
- [x] Port the portable binary32 and binary64 hyperbolic, error, and base-specific functions in the first scientific batch (context: docs/scalar-contract.md#binary32-and-binary64-hyperbolic-error-and-base-specific-functions; done 2026-12-01 15:55 EST).
- [x] Add the remaining portable binary32 and binary64 kernels, including scientific, scaled-angle, and base-specific functions (context: docs/scalar-contract.md#quadrant-angles-compound-growth-and-gamma; done 2026-12-01 16:24 EST).
- [x] Port binary16 and bfloat16 cube root, reciprocal square root, and common exp and log variants and verify all input encodings (context: docs/scalar-contract.md#short-format-roots-and-scaling; done 2026-12-01 16:29 EST).
- [x] Port paired sine and cosine and quadrant angles for both 16-bit formats (context: docs/scalar-contract.md#short-format-geometry; done 2026-12-01 16:40 EST).
- [x] Port both 16-bit hyperbolic families and sinpi, cospi, and tanpi with exhaustive checks (context: docs/scalar-contract.md#short-format-hyperbolic-functions-and-angles-in-multiples-of-π; done 2026-12-01 16:45 EST).
- [ ] Finish portable binary16 and bfloat16 coverage, including paired results and less commonly used scientific kernels (context: docs/scalar-contract.md#port-order).
- [ ] Qualify exact binary128 and binary80 representations and port broadly useful kernels through portable source paths, starting with binary128 `sqrt` and `hypot` (context: docs/scalar-contract.md#port-order).
- [ ] Finish kernels that require replacing architecture-specific assembly or floating-point status machinery, then verify complete coverage of the pinned inventory and its test assertions (context: docs/scalar-contract.md#port-order).

## Game workload performance

- [x] Make binary64 `hypot` and `exp` faster than the uninstrumented Elm helpers on the recorded Linux workload and verify the previous Wasm replay digests (context: docs/boundary-benchmark.md#faster-binary64-hypot-and-exp; done 2026-12-01 14:56 EST).

## Test feedback


## Rounding and replay

- [ ] Qualify bitwise standalone Wasm parity with the pinned native reference for the supported binary32 inputs and opted-in C rounding modes (context: docs/scalar-contract.md#native-c-compatibility).
