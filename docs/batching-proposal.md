# Bounded batching and reusable programs: proposal

Historical proposal. The implemented contract and owner decisions are in
[the runtime reference](batch-runtime.md).

These are implementation recommendations, not settled owner choices. The scalar
artifact comes first. This document preserves both kickoff notes and the
compile-once positional-parameter idea without committing to a full Forth system.

## Smallest useful execution contract

Recommend a structured, whitespace-delimited stack language with decimal integer
literals, explicit floating literals, positional parameters (`$0`, `$1`, ...),
integer arithmetic, floating arithmetic, selected CORE-MATH words, stack-local
`dup`, `swap`, and `drop`, and structured counted `repeat ... end` blocks.
No arbitrary jumps, recursion, definitions, memory writes, host calls or dynamic
code generation in the first increment. Static names and opcodes form a closed
enum; unknown words and malformed blocks fail compilation.

Recommend provisional full-width signed i64 data cells and f64 floating cells,
with explicit conversions between stacks. The binary32 scalar kernels still
take binary32 operands; any f64-to-f32 narrowing must be an explicit operation,
not a hidden conversion implied by a word name. Recommend checked integer
overflow, explicit signed division, division-by-zero errors, and an error for
INT64_MIN / -1. Keep u64, i32/u32, tags and i128/u128 open.

Execution begins with empty stacks. Success leaves integer=1,float=0 or
integer=0,float=1. Return a discriminated result record carrying the complete
64-bit payload. Every other final shape errors, including both stacks populated.
Underflow, capacity overflow, invalid arguments and exhausted budgets are errors.
Use scratch execution state and discard it on failure; no partially committed
generator state or observable output buffers in the first version.

## Guest-enforced bounds

Proposed initial ceilings: 64 KiB source, 4096 instructions, 256 cells per stack,
16 nested loop frames, each count at most 65536, and 1,000,000 work units per
execution. These are reviewable starting values, not approved scale requirements.
Reject negative or excessive counts before entering a loop. A zero count skips
the body. Pop/copy the count into a private loop-frame field, then decrement that
field in the guest; body words cannot address it. Charge each instruction and
loop step before doing its work. Check `cost > remaining` before subtraction.
Nested counts cannot evade the total-work budget even if each count is legal.
Costly primitives charge their own bounded work, using checked dimensions and
lengths. Reject allocation/size overflow before accessing memory. Limit lexical
nesting at compile time and enforce all dynamic limits again at execution.

## Compile once, bind positional arguments, execute

Recommend instance-owned generation-checked handles first. Compilation receives
UTF-8 bytes as pointer-plus-length and an ordered parameter schema, returning a
handle and diagnostics. Compiled instructions contain typed parameter slots,
not interpolated source text. Require exact parameter arity and types; duplicate
references reuse the same positional value. Explicit parameter schema avoids
guessing whether an integer-looking argument is an integer cell or float cell.

Execution accepts the handle and a pointer-plus-count typed argument array.
It binds slots without reparsing source, checks dynamic loop/work bounds and
produces exactly one discriminated scalar result. Parameters cannot introduce
new words or control flow. Do not treat a parameterized loop count as trusted.

Release invalidates a handle; generation checks reject stale/recycled handles.
Handles belong to one module instance and do not survive instance destruction.
Bound total handles and compiled-storage bytes; never silently evict a live
handle. Define non-reentrant operation initially. This avoids exposing writable
compiled bytes and avoids promising serialization, persistence or cross-instance
portability. A caller-held portable blob remains an alternative: it needs a
versioned format, bounded full validation of opcodes/types/control flow/lengths
on every untrusted ingestion, and defined mutation behavior. A library-produced
blob is not automatically authentic or immutable when returned by a caller.

## Type and ABI costs

| Candidate | Payload/ABI consequences | Recommendation status |
| --- | --- | --- |
| i64 | Full signed range; Wasm i64 maps to JavaScript BigInt | Proposed baseline |
| u64 | Same Wasm bits, different comparisons/division/overflow; JS must normalize unsigned BigInt | Open |
| i32/u32 | Smaller memory, but not every u32 is a positive signed i32; widen explicitly at ABI | Open |
| Two-bit tag | Four cases; embedding in i64 loses two payload bits; separate tag/payload needs padding and explicit layout | Open |
| i128/u128 | No scalar Wasm i128 ABI; use two u64 limbs or memory, software arithmetic and different work costs | Open |

A full i64 plus tags and both 128-bit signedness variants cannot fit a simple
two-bit in-band encoding without dropping range or cases. Use separate stack
element types and a discriminant outside the payload until requirements justify
more widths. Float-stack f64 preserves all binary32 values but does not make a
binary32 kernel a binary64 correctly rounded implementation.

## Matrix and randomization increments

Recommend a bounded dot-product primitive before a matrix object system: explicit
row-major f64 buffers, exact pointer/element-count validation, maximum 4096
elements, fixed sequential accumulation order, and a stated choice between fused
and separate multiply/add. It returns one float, so it composes with the final
stack invariant. General matrix multiplication needs an owner decision on shape,
output-buffer ownership, aliasing and whether matrices are first-class stack
values. Proposed dimensions at most 64 each still need checked products and
per-element work charging; dimensions alone are not a total-work bound.

Recommend a named/versioned noncryptographic generator, e.g. xoshiro256++ with
four explicit u64 state words and a separately specified seed expansion. The
pinned Zig standard library already provides Xoshiro256; inspect that implementation
before adding an external package. A public seed/state contract must have its own
stable vectors rather than depend implicitly on `DefaultPrng` across toolchain
upgrades. Proposed f64 uniform output uses 53 random bits scaled by 2^-53, yielding
[0,1). No hidden entropy, clock seed, host imports or cryptographic claim.
Specify whether successful execution returns updated state; failures should leave
caller-owned state unchanged. Generator selection and seeding remain open.

## Verification and measurement to implement after semantics are selected

Test actual packaged guest execution with malformed programs and artifacts,
arity/type mismatches, all final stack shapes, arithmetic errors, stale handles,
storage exhaustion, nested/parameterized loops and budget exhaustion. Prove loop
body instructions cannot mutate counters. Check clean reuse after errors and
repeat execution without parsing. Include a host fuel backstop independently of
guest budgets. Fuzz bounded source/parameter inputs against these invariants.

Measure parse, compile, bind and execute separately, comparing the same operation
sequence as scalar host calls and in-guest execution. Validate identical outputs
and work counts before timing. Retain all guest controls in timed workloads.
Use the shared performance-profiling engine, pinned Nix-built artifacts and
separate single-core/multicore cohorts. Consider SIMD only after identifying the
bottleneck, and preserve the numeric contract if testing it. The independent
[fixed-program boundary experiment](boundary-benchmark.md) now measures scalar
calls against a bounded guest loop. A language-level speedup claim still depends
on selecting and implementing the bounded language and reusable-program contract
above, including its parse/compile/bind costs.

Unresolved owner choices: integer/float semantics, first matrix behavior and RNG
contract, guest ceilings and compiled handle versus blob semantics. The proposals
are small enough to review independently; none changes the scalar ABI.
