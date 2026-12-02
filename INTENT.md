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
- Cover every function in the pinned CORE-MATH inventory. Preserve each
  kernel's input and output precision, including results that need a
  memory-based ABI instead of WebAssembly scalar parameters.
- Investigate fused multiply-add explicitly. Preserve true FMA semantics where
  the kernels require them; separate multiply and add are not interchangeable.
- Make repeatable numerical behavior across hosts a product goal. Qualify the
  standalone Wasm artifact against an explicitly configured, pinned native
  CORE-MATH reference. Keep slower numerical modes opt-in and offer
  nearest-even rounding for integer results.
- Batching uses Worth, a small Forth-like language. Include row-major matrix operations
  with fast paths for common 2D and 3D workloads. Look for SIMD opportunities
  and measure their effect. Speed is a product requirement.
- The language has a separate integer data stack and floating-point stack.
  Keep checked i64 and f64 as the defaults, with explicit conversions. A
  program can use a leading directive such as `u32 f32 stacktypes` to choose
  one integer cell type and one floating-point cell type for its entire run.
  Include `b16`, `bf16`, `b80`, and `b128` as float choices to match upstream
  precision. Additional integer widths and signedness remain open.
- Every loop requires a reasonable finite counter that the guest itself
  decrements. Execution must remain bounded within Wasm rather than relying
  only on a cooperative host.
- Programs explicitly emit zero or more typed values in order. Both stacks
  must be empty on successful completion. Failed runs publish no results.
- Worth strings push UTF-8 bytes or Unicode code points onto the integer
  stack, followed by the encoded byte length. Support UTF-8 and UTF-16LE
  output and format stack values without consuming them. Programs can emit
  bounded binary stdout and stderr streams independently of typed values.
- Compile readable programs into instance-owned handles. Bind typed positional
  arguments and reuse the compiled program without reparsing it. Handles live
  for the caller's Wasm instance.
- Reuse one precompiled program template across worker threads. Each job binds
  its own arguments and data, and the caller collects results in input order.
- Provide a fast seeded PRNG and a seeded cryptographic generator. Draw on the
  sibling random project for generator and distribution design. Reproducible
  normalization curves and independent logical streams support deterministic
  game tests and concurrent multiplayer computation.
- Keep a `./bm` entry point backed by the shared profiling engine. Produce raw
  JSON and render a Markdown table from those measurements.

## Development sequence and verification

First establish a reproducible Nix/Zig build, an exact upstream source pin,
export coverage and a callable artifact exercised by a real Wasm host. Identify
and report portability gaps, including FMA, rounding environment, exceptional
values and architecture-specific code. Do not claim all upstream functions or
rounding modes work before verification.

Then refine the proposed additions into bounded increments. Qualify numerical
results against independent high-precision references and upstream difficult
cases. Adapt upstream test assertions for the actual packaged Wasm module,
and record the status of assertions that require directed rounding or C side
effects. Test guest-side resource limits, errors and
final stack invariant. Measure scalar calls versus in-guest batching before
claiming a performance improvement.

## Open design choices

The ABI for extended scalar formats, additional cell types beyond the initial
stack types, ball arithmetic, and additional distribution algorithms remain open. The first batching
contract and numerical limits are recorded in
[the runtime reference](docs/batch-runtime.md).

The project is MIT-licensed. The owner authorized publishing the repository
and pushing verified changes to `pmarreck/core_math_wasm`. See [PLAN.md](PLAN.md).
