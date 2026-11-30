# Project intent

Provide a callable WebAssembly library built with Zig around the upstream
[CORE-MATH](https://core-math.gitlabpages.inria.fr/) numerical kernels. Preserve
the upstream algorithms, licensing and numerical guarantees that can actually
be qualified on the selected Wasm targets.

The purpose is to make high-quality scalar mathematics available to Wasm
callers, then allow useful groups of operations to execute within one Wasm
call. Reduced host-boundary overhead is a hypothesis to measure.

## Owner-stated requirements

- Zig builds the Wasm library and integrates the upstream C/C++ sources as
  appropriate. This is a wrapper/porting project, not an independent rewrite of
  the numerical algorithms.
- Investigate fused multiply-add explicitly. Preserve true FMA semantics where
  the kernels require them; separate multiply and add are not interchangeable.
- Proposed additions are matrix operations, deterministic randomization, and
  a small Forth-like language for batching operations inside Wasm.
- The language has a separate integer data stack and floating-point stack.
  i64 is the baseline proposed integer cell. u64, i32/u32, a possible two-bit
  tag, and i128/u128 are open design questions, not accepted requirements.
- Every loop requires a reasonable finite counter that the guest itself
  decrements. Execution must remain bounded within Wasm rather than relying
  only on a cooperative host.
- Successful completion leaves exactly one value in total: one integer and
  no floats, or one float and no integers. Every other final stack shape errors.
- A proposed speed optimization accepts a human-readable program containing
  parameter placeholders, compiles it into a reusable representation returned
  to the caller, then accepts that representation with positional arguments
  on later calls. Reuse should avoid reparsing the original program. Exact
  representation, lifetime, portability and trust validation remain to design.

## Development sequence and verification

First establish a reproducible Nix/Zig build, an exact upstream source pin,
export coverage and a callable artifact exercised by a real Wasm host. Identify
and report portability gaps, including FMA, rounding environment, exceptional
values and architecture-specific code. Do not claim all upstream functions or
rounding modes work before verification.

Then refine the proposed additions into bounded increments. Qualify numerical
results against independent high-precision references and upstream difficult
cases. Test the actual packaged module, guest-side resource limits, errors and
final stack invariant. Measure scalar calls versus in-guest batching before
claiming a performance improvement.

## Open design choices

The initial precision/function set, rounding-mode contract, import policy and
host ABI need evidence-backed proposals. Plain import-free Wasm callable from
JavaScript and standalone runtimes is a provisional starting point. Floating
stack precision, integer overflow/signedness, extra integer widths, matrix
layout, generator/seed contract, instruction set and concrete execution limits
remain open. Keep the scalar build progressing while resolving these choices.

Implementation work is authorized. Remote repository creation, publication and
release are not yet requested. See [PLAN.md](PLAN.md).
