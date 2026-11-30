# PLAN

Intent: INTENT.md. Detailed design and evidence belong in docs/.

## First callable artifact

- [ ] Verify and pin the Zig toolchain and upstream CORE-MATH source/license; inventory export coverage and Wasm portability requirements.
- [ ] Establish canonical nix build, one complete ./test and a Zig build graph that compiles the upstream C kernels to Wasm.
- [ ] Resolve correctness-critical FMA and rounding behavior with independent hard-case tests on the actual module.
- [ ] Define a minimal host ABI and verify a real caller exercises the packaged Wasm artifact with honest function/precision coverage.

## Proposed extensions

- [ ] Propose a minimal Forth subset with separate integer/float stacks, guest-decremented finite loop counters, total execution/resource bounds and exactly one final value across both stacks.
- [ ] Design compile-once placeholder programs returned to the caller and executable with positional arguments, avoiding repeated text parsing while preserving type/arity validation and guest resource bounds.
- [ ] Evaluate i64 baseline versus u64/i32/u32 tags and software i128/u128 support; explain actual ABI/representation costs before deciding.
- [ ] Propose matrix operations and a deterministic generator/seed/state contract that can compose inside the batching language.
- [ ] Measure real scalar-boundary costs against in-Wasm batches and retain correctness/resource controls in the benchmark.
