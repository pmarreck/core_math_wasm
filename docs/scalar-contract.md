# First scalar artifact

This increment wraps upstream CORE-MATH rather than rewriting its algorithms.
`kernels.json` is the build/export selection. Zig compiles the selected C sources
unchanged from official upstream revision
`4531625f19bbc37c122cb3a6d3084c00db98a70a`; `flake.lock` pins its NAR content hash.
The official Git transport succeeded; no mirror or access-control bypass is used.
Nixpkgs revision `78cc855faf4382e44b781c23bf9f456b924ef0e2` supplies Zig 0.17.1.

## ABI and numeric contract

The product is a freestanding wasm32 core module, with no WASI, host math imports,
entry point or initialization call. Exported scalar functions are:

| Export | Parameters | Result | Source |
| --- | --- | --- | --- |
| `cr_sinf` | f32 | f32 | CORE-MATH binary32 sine |
| `cr_cosf` | f32 | f32 | CORE-MATH binary32 cosine |
| `cr_expf` | f32 | f32 | CORE-MATH binary32 exponential |
| `cr_logf` | f32 | f32 | CORE-MATH binary32 logarithm |
| `cm_fma32` | f32, f32, f32 | f32 | Zig compiler-rt support primitive |
| `cm_fma64` | f64, f64, f64 | f64 | Zig compiler-rt support primitive |

The `memory` export has a fixed two-page (128 KiB) ceiling. Scalar calls allocate
no caller-owned buffers and need no deallocation; internal stack/scratch belongs
to the instance. Use an instance serially. There are no arbitrary-byte APIs yet.
JavaScript callers pass numbers; Wasm rounds f32 arguments to binary32 on entry.
JavaScript number return values represent the binary32 output exactly.

Only round-to-nearest, ties-to-even is supported. There is no rounding-mode API,
C fenv, observable exception flags or errno. Wasm floating arithmetic does not
inherit a host `fesetround` setting. Preserve subnormals; no flush-to-zero or
unsafe fast-math contract. Signed-zero behavior is tested by bits. NaN results
are compared by classification: payload, sign and signaling state are not a
portable contract. Domain and range results follow upstream paths under these
Wasm constraints, e.g. log(negative) produces NaN and log(±0) produces -infinity.

Sine/cosine small-input paths explicitly require FMA. The selected Zig toolchain
lowers `llvm.fma.f32/f64` to its bundled musl-derived software implementation on
baseline Wasm. C contraction is disabled (`-ffp-contract=off`), while explicit
FMA stays fused. SIMD and relaxed SIMD are disabled. Neither replacing FMA with
multiply/add nor using relaxed multiply-add satisfies this contract. The
packaged LLVM IR and Wasm text are retained for inspection; numerical runtime
checks remain required because lowering alone does not prove correct results.

## Native C compatibility

Native CORE-MATH uses the C floating-point environment to select rounding.
Standard Wasm has fixed nearest-even arithmetic. Correct rounding in both
environments can yield different result bits when the C caller selects a
directed mode. The guest language's integer division and float-to-integer
conversion have their own separate rules. [CORE-MATH FAQ](https://core-math.gitlabpages.inria.fr/faq.html)
and [Wasm numerics](https://webassembly.github.io/spec/core/exec/numerics.html#floating-point-operations).

A Linux amd64 probe called `cr_sinf` from the pinned upstream C source with
`fesetround`, using `-O2 -fno-fast-math -frounding-math -ffp-contract=off`.
For input `0x30800000` (`2⁻³⁰`), both bounds of a 256-bit MPFR interval round
to the same result under each C mode. The packaged Wasm result is `0x30800000`.

| Native C rounding mode | Native result bits | MPFR result bits |
| --- | --- | --- |
| Nearest, ties to even | `0x30800000` | `0x30800000` |
| Downward | `0x307fffff` | `0x307fffff` |
| Upward | `0x30800000` | `0x30800000` |
| Toward zero | `0x307fffff` | `0x307fffff` |

The compatibility target is standalone Wasm. The `native-reference` Nix
package builds the selected, unchanged C sources for Linux amd64 using the
pinned toolchain and C library. It takes raw little-endian binary32 operands
on stdin and emits the native result bits on stdout. Its first argument
selects the hardware rounding direction with `fesetround`. Its second
argument names the kernel. For example:

```sh
nix build .#native-reference --out-link .nix-out/native-reference
printf '\x00\x00\x80\x30' | \
  .nix-out/native-reference/bin/core-math-native-reference downward cr_sinf | od -An -tx1
# ff ff 7f 30
```

`./test` compares the native reference to independent directed MPFR intervals
in all four C modes. It also compares Wasm to the reference at nearest-even.
The tests compare NaNs by classification and other results by bits. This
qualifies a finite corpus. An exact result guarantee needs the full promised
binary32 input domain and explicit NaN handling. Exception flags and `errno`
are separate observables.

A future opt-in `fesetround`-style Wasm mode needs software support within
the artifact. Its qualification must include rounding-sensitive intermediates,
FMA, final conversion, and exceptional values. Keep the current Wasm path
available and measure the opt-in mode separately. The native reference remains
a verification tool outside the Wasm dependency graph.

### Ball arithmetic design

A candidate ball cell stores one midpoint and a nonnegative radius bounding
the total error. The radius includes propagated input uncertainty and rounding
error from the current operation. An opt-in executor can attach a parallel
radius stack to the floating-point stack, keeping each radius with its value
through stack operations and matrix results. Exact integer cells keep their
existing representation. [FLINT error propagation](https://fredrikj.net/fdoc/html/algorithms/ball-arithmetic/error-propagation.html).

For rounding a scalar, a certified enclosure can determine a result when
both endpoints round to the same target bits. If they differ, the evaluator
needs a tighter bound or a bounded hard-case fallback. Define the behavior
when an enclosure crosses a domain boundary, such as a divisor containing
zero. Ball cells and their ABI remain design choices.

## Build and evidence paths

`./build` invokes canonical `nix build`; `./build --safe` selects ReleaseSafe.
Outputs remain in the store through retained links at
`.nix-out/wasm32-freestanding/{ReleaseFast,ReleaseSafe}`. Wasm is a portable
compiler target, not a native OS/architecture PF; no native executable is
published to `bin/`. The initial supported builder is Linux amd64. Other native
builders and browser engines are not qualified by this increment.

Each product contains `lib/core-math.wasm`, selected kernel metadata, the complete
upstream declaration inventory, LLVM IR, Wasm text, source/license notices and
machine-readable provenance. Clean builds on the project's yolo history record
`rN-abcdef`, the full built commit, upstream revision/hash, toolchain and profile.
An exact GitHub source build records the full commit and reports the revision
label as unavailable when the fetcher supplies no history count. Uncommitted
builds and source exports without Git metadata report unavailable revision and
dirty status. Release publication is not authorized.

`./test` builds exact prerequisites with Nix and executes the full suite freshly.
The flake's complete check executes the same suite inside the Nix sandbox.
Test-only native helpers use the pinned builder runtime and are not standalone
product executables. Tests read immutable artifacts and use in-memory state;
they do not install products or modify user/application/service state.

MPFR is a justified test-only addition: it supplies an independent high-precision
oracle rather than comparing CORE-MATH with a native build of itself. Directed
256-bit MPFR intervals must both round to the same binary32 result, or the test
refuses an undecided answer. FMA uses 4608-bit MPFR and requires an exact finite
product-plus-addend before rounding to the destination precision. This covers
the full binary64 exponent span. NaNs are checked by classification.

Cases include signed zeros, subnormals, endpoints, infinities, NaNs, deterministic
bit-pattern sweeps, every hexadecimal floating literal in each selected upstream
source and adjacent input bit patterns. This includes the sine/cosine hard-case
databases. FMA includes cancellation, midpoint double rounding, overflow recovery,
subnormal rounding and cartesian exceptional-value triples. A separately compiled
deliberately unfused module must fail both FMA precisions while preserving the
scalar results. Node/V8 exercises the full vectors; Wasmtime exercises smoke
cases including a cancellation case. WABT validates the module and exposes its
Wasm instructions. These tools have distinct roles; none ships as a math import.

This is finite qualification, not an exhaustive binary32-domain proof or proof
of all upstream numerical guarantees. The machine inventory discovers 193
upstream `function_under_test.h` declarations across precisions; only the four
selected binary32 functions are exported here. The other 189 declarations and
all directed-rounding, extended-precision, C exception and architecture-specific
requirements remain outside the qualified surface. New functions need explicit
portability investigation, oracle mapping and real exported-module tests.

## Primary references

- [CORE-MATH mission and function table](https://core-math.gitlabpages.inria.fr/)
- [Pinned upstream sources](https://gitlab.inria.fr/core-math/core-math/-/tree/4531625f19bbc37c122cb3a6d3084c00db98a70a)
- [WebAssembly numeric semantics](https://webassembly.github.io/spec/core/exec/numerics.html)
- [Zig 0.17.1 distribution](https://ziglang.org/download/)
- [MPFR manual](https://www.mpfr.org/mpfr-current/mpfr.html)

See the [batching runtime reference](batch-runtime.md) for the program syntax,
typed parameters, matrices, deterministic random streams, and worker templates.
