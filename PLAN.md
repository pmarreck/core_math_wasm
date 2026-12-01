# PLAN

Intent: INTENT.md. Design and evidence: docs/scalar-contract.md, docs/batch-runtime.md, docs/verification.md, docs/boundary-benchmark.md.
Coverage and ABI design: docs/scalar-contract.md#full-library-coverage.

## Batching runtime

- [x] Add `stacktypes` with fixed `i64` or `u32` and `f64` or `f32` stacks, including typed CLI, raw ABI and worker templates (context: docs/batch-runtime.md#program-stack-types; done 2026-12-01 12:27 EST).
- [x] Make binary64 `atan2` report uncertified rounding without trapping and let batch callers set the handling policy in the prelude (context: docs/scalar-contract.md#binary64-atan2; done 2026-12-01 12:37 EST).
- [x] Implement exact `b16` and `bf16` stack types, bit patterns, arithmetic, CLI and worker templates (context: docs/batch-runtime.md#program-stack-types; done 2026-12-01 13:10 EST).
- [x] Implement exact `b80` and `b128` stacks and precision-aware `sincos` dispatch for available kernels (context: docs/batch-runtime.md#program-stack-types; done 2026-12-01 13:25 EST).
- [x] Implement checked widened-intermediate `*/` and `*/mod` and verify fixed-point results for all four integer rounding modes (context: docs/batch-runtime.md#widened-integer-intermediates; done 2026-12-01 13:02 EST).

## CORE-MATH coverage in priority order

- [x] Add twelve portable binary32 inverse trig, hyperbolic, exp and log kernels and adapt the numeric and signaling-NaN assertions to call packaged Wasm (context: docs/scalar-contract.md#port-order; done 2026-12-01 10:01 EST).
- [x] Port binary64 `acos`, `asin`, `atan`, `tan`, `hypot`, `cbrt`, and `rsqrt` and verify their pinned upstream hard cases (context: docs/scalar-contract.md#binary64-geometry-kernels; done 2026-12-01 13:43 EST).
- [x] Port binary64 `exp`, `exp2`, `expm1`, `log`, `log2`, `log10`, and `log1p` and verify all declared upstream hard cases (context: docs/scalar-contract.md#binary64-exponential-and-logarithm-kernels; done 2026-12-01 13:58 EST; commit 3ac66f8).
- [ ] Port binary64 `pow` and verify the upstream hard cases and recoverable rounding guard (context: docs/scalar-contract.md#port-order).
- [ ] Fill the remaining common binary32 functions, starting with `atan2`, `tan`, `hypot`, `cbrt`, `rsqrt`, `log10`, `pow`, and paired `sincos` (context: docs/scalar-contract.md#port-order).
- [ ] Add common binary16 and bfloat16 kernels with exact bit encodings, starting with `sqrt`, basic and inverse trig, `hypot`, `exp`, `log`, and `pow` (context: docs/scalar-contract.md#port-order).
- [ ] Add the remaining portable binary32 and binary64 kernels, including scientific, scaled-angle, and base-specific functions (context: docs/scalar-contract.md#port-order).
- [ ] Finish portable binary16 and bfloat16 coverage, including paired results and less commonly used scientific kernels (context: docs/scalar-contract.md#port-order).
- [ ] Qualify exact binary128 and binary80 representations and port broadly useful kernels through portable source paths, starting with binary128 `sqrt` and `hypot` (context: docs/scalar-contract.md#port-order).
- [ ] Finish kernels that require replacing architecture-specific assembly or floating-point status machinery, then verify complete coverage of the pinned inventory and its test assertions (context: docs/scalar-contract.md#port-order).

## Game workload performance

- [x] Compare the Quiet Depths pre-bound template, complete patrol timings, and binary64 geometry on real operands (context: docs/boundary-benchmark.md#quiet-depths-patrol-operands; done 2026-12-01 13:52 EST).
- [x] Record the uninstrumented Quiet Depths `hypot` timing, grouped 64-result benchmark, and Chromium Worker replay, with the determinism comparison counted in simulation calls (context: docs/boundary-benchmark.md#quiet-depths-patrol-operands; done 2026-12-01 14:00 EST; commit a4f7ffb).
- [ ] Profile the Quiet Depths 128-step movement loop for dispatch and SIMD opportunities after the pre-bound control ruled out binding as the main cost (context: docs/boundary-benchmark.md#quiet-depths-patrol-operands).

## Rounding and replay

- [ ] Qualify bitwise standalone Wasm parity with the pinned native reference for the supported binary32 inputs and opted-in C rounding modes (context: docs/scalar-contract.md#native-c-compatibility).
