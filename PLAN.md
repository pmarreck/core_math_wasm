# PLAN

Intent: INTENT.md. Design and evidence: docs/scalar-contract.md, docs/batching-proposal.md, docs/verification.md, docs/boundary-benchmark.md.
Coverage: 4 of 193 inventoried upstream declarations selected; the other 189 remain unqualified across all precisions (details: docs/scalar-contract.md).

## First callable artifact

- [x] Pin Zig 0.17.1 and official CORE-MATH source/license; inventory 193 upstream declarations and portability requirements (context: docs/scalar-contract.md; done 2026-11-30 16:18 EST; commit 8089d9b).
- [x] Establish canonical nix build, one complete ./test and a Zig build graph compiling four upstream binary32 kernels to Wasm (done 2026-11-30 16:18 EST; commit 8089d9b).
- [x] Qualify selected kernels and true software FMA under nearest-even using independent MPFR hard cases on actual Wasm; directed rounding remains unsupported (context: docs/verification.md; done 2026-11-30 16:18 EST; commit 8089d9b).
- [x] Define the import-free scalar ABI and exercise packaged artifacts in Node/V8 and Wasmtime with explicit coverage limits (context: docs/scalar-contract.md; done 2026-11-30 16:18 EST; commit 8089d9b).

## Proposed extensions

- [x] Propose the bounded Forth subset with separate stacks, private guest-decremented counters, total work limits and exactly one final value; semantics remain proposals (context: docs/batching-proposal.md; done 2026-11-30 16:18 EST; commit 8089d9b).
- [x] Design reusable typed positional-parameter programs with arity/type checks and guest bounds; recommend generation-checked instance handles while lifetime/portability decisions remain open (context: docs/batching-proposal.md; done 2026-11-30 16:18 EST; commit 8089d9b).
- [x] Evaluate integer widths and tags: full i64 payload cannot carry an in-band two-bit tag without lost range; i128/u128 require limb/memory ABI and software costs; no extra types selected (context: docs/batching-proposal.md; done 2026-11-30 16:18 EST; commit 8089d9b).
- [x] Propose bounded row-major dot products and versioned xoshiro256++ seed/state behavior; matrix ownership, generator and seed semantics remain open (context: docs/batching-proposal.md; done 2026-11-30 16:18 EST; commit 8089d9b).

- [x] Measure scalar host calls against bounded in-Wasm batches with correctness/work controls and separate one-core/twelve-core CPU/wall samples; valid initial cohorts remain unbaselined (context: docs/boundary-benchmark.md; done 2026-11-30 16:33 EST; commit 2a3c8c1).

## Awaiting batching semantics

- [ ] Select initial stack numeric semantics, execution ceilings and compiled handle/blob contract before batching implementation; owner question pending on checked i64/f64 with instance-owned handles (context: docs/batching-proposal.md).
- [ ] After the batching contract is selected and implemented, measure language parse/compile/bind/execute costs and reusable positional-parameter execution while retaining guest bounds and result invariants (context: docs/batching-proposal.md).
