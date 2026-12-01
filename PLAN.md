# PLAN

Intent: INTENT.md. Design and evidence: docs/scalar-contract.md, docs/batch-runtime.md, docs/verification.md, docs/boundary-benchmark.md.
Coverage and ABI design: docs/scalar-contract.md#full-library-coverage.

## Batching runtime


## CORE-MATH coverage in priority order

- [x] Port binary64 `pow` and verify the upstream hard cases and recoverable rounding guard (context: docs/scalar-contract.md#binary64-power; done 2026-12-01 14:12 EST; commit 74d531f).
- [x] Port binary32 `tan`, `cbrt`, `rsqrt`, and `log10` and verify all signaling NaNs and sampled numerical cases (context: docs/scalar-contract.md#binary32-tangent-roots-and-base-10-logarithm; done 2026-12-01 14:19 EST; commit 7b277f0).
- [x] Port binary32 `atan2`, `hypot`, `pow`, and paired `sincos` and replay the pinned hard cases (context: docs/scalar-contract.md#binary32-two-input-and-paired-kernels; done 2026-12-01 14:31 EST).
- [x] Expose binary16 and bfloat16 square roots and verify every input encoding against pinned native C and MPFR (context: docs/scalar-contract.md#binary16-and-bfloat16-square-root; done 2026-12-01 14:42 EST).
- [ ] Add common binary16 and bfloat16 trig, `hypot`, `exp`, `log`, and `pow` with exact bit encodings (context: docs/scalar-contract.md#port-order).
- [ ] Add the remaining portable binary32 and binary64 kernels, including scientific, scaled-angle, and base-specific functions (context: docs/scalar-contract.md#port-order).
- [ ] Finish portable binary16 and bfloat16 coverage, including paired results and less commonly used scientific kernels (context: docs/scalar-contract.md#port-order).
- [ ] Qualify exact binary128 and binary80 representations and port broadly useful kernels through portable source paths, starting with binary128 `sqrt` and `hypot` (context: docs/scalar-contract.md#port-order).
- [ ] Finish kernels that require replacing architecture-specific assembly or floating-point status machinery, then verify complete coverage of the pinned inventory and its test assertions (context: docs/scalar-contract.md#port-order).

## Game workload performance

- [x] Make binary64 `hypot` and `exp` faster than the uninstrumented Elm helpers on the recorded Linux workload and verify the previous Wasm replay digests (context: docs/boundary-benchmark.md#faster-binary64-hypot-and-exp; done 2026-12-01 14:56 EST).
- [x] Record Quiet Depths Worker startup and the number of same-angle sine and cosine calls (context: docs/boundary-benchmark.md#quiet-depths-patrol-operands; done 2026-12-01 14:18 EST).
- [x] Record Quiet Depths performance and replay results for exact binary64 `exp` on recorded operands (context: docs/boundary-benchmark.md#quiet-depths-patrol-operands; done 2026-12-01 14:07 EST).
- [x] Record the uninstrumented Quiet Depths `hypot` timing, grouped 64-result benchmark, and Chromium Worker replay, with the determinism comparison counted in simulation calls (context: docs/boundary-benchmark.md#quiet-depths-patrol-operands; done 2026-12-01 14:00 EST; commit a4f7ffb).
- [x] Fuse two independent loop-carried float updates and measure the Quiet Depths 128-step recurrence on Linux and Apple Silicon (context: docs/boundary-benchmark.md#two-loop-carried-coordinates; done 2026-12-01 14:18 EST).

## Test feedback

- [x] Reduce fresh `./test` execution from a median of 8.48 s to 4.30 s with the same 22 checks (context: docs/verification.md#fresh-suite-timing; done 2026-12-01 14:28 EST).

## Rounding and replay

- [ ] Qualify bitwise standalone Wasm parity with the pinned native reference for the supported binary32 inputs and opted-in C rounding modes (context: docs/scalar-contract.md#native-c-compatibility).
