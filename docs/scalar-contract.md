# Scalar ABI and verification

This increment wraps upstream CORE-MATH rather than rewriting its algorithms.
`kernels.json` is the build/export selection. Zig compiles the selected C sources
from official upstream revision
`2c5c3189da16e4942e4ccbb6dd35abc46a6abc8a`. The lockfile records its NAR content hash.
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
| `cr_acosf`, `cr_asinf`, `cr_atanf` | f32 | f32 | CORE-MATH binary32 inverse trig |
| `cr_asinhf`, `cr_atanhf`, `cr_coshf`, `cr_sinhf`, `cr_tanhf` | f32 | f32 | CORE-MATH binary32 hyperbolic kernels |
| `cr_exp2f`, `cr_expm1f`, `cr_log1pf`, `cr_log2f` | f32 | f32 | CORE-MATH binary32 exp and log variants |
| `cr_sin` | f64 radians | f64 | CORE-MATH binary64 sine |
| `cr_cos` | f64 radians | f64 | CORE-MATH binary64 cosine |
| `cr_acos`, `cr_asin`, `cr_atan` | f64 | f64 radians | CORE-MATH binary64 inverse trig |
| `cr_tan` | f64 radians | f64 | CORE-MATH binary64 tangent |
| `cr_cbrt`, `cr_rsqrt` | f64 | f64 | CORE-MATH binary64 cube root and reciprocal square root |
| `cm_sqrt64` | f64 | f64 | A single WebAssembly `f64.sqrt` operation |
| `cm_sqrt32` | f32 | f32 | A single WebAssembly `f32.sqrt` operation |
| `cr_hypot` | two f64 components | f64 magnitude | CORE-MATH binary64 Euclidean norm |
| `cr_sincos` | f64 radians, i32 sine address, i32 cosine address | Writes two f64 values | CORE-MATH paired binary64 sine and cosine |
| `cm_sincos64_buffer` | none | i32 | Address of two aligned f64 result cells |
| `cr_atan2`, `cr_atan2pi` | f64 `y`, f64 `x` | f64 | Quadrant-aware angle in radians or multiples of π |
| `cr_atan2f`, `cr_atan2pif` | f32 `y`, f32 `x` | f32 | Quadrant-aware angle in radians or multiples of π |
| `cr_compoundf` | f32 increment, f32 exponent | f32 | CORE-MATH binary32 `(1 + x)^y` |
| `cr_lgammaf`, `cr_tgammaf` | f32 | f32 | Log absolute gamma or gamma |
| `cr_lgamma`, `cr_tgamma` | f64 | f64 | Log absolute gamma or gamma |
| `cr_sinf16`, `cr_cosf16`, `cr_tanf16`, `cr_acosf16`, `cr_asinf16`, `cr_atanf16`, `cr_expf16`, `cr_logf16`, `cr_sqrtf16` | i32 with the binary16 encoding in the low 16 bits | i32 with an encoded binary16 | CORE-MATH binary16 kernels |
| `cr_hypotf16`, `cr_powf16` | two i32 values with binary16 encodings in the low 16 bits | i32 with an encoded binary16 | CORE-MATH binary16 magnitude and power |
| `cr_sincosf16`, `cr_sincos_bf16` | i32 encoded angle, i32 sine address, i32 cosine address | Writes two 16-bit encodings | Paired short-format sine and cosine |
| `cm_sincos16_buffer` | none | i32 | Address of two aligned 16-bit result cells |
| `cr_sqrt_bf16` | i32 with the bfloat16 encoding in the low 16 bits | i32 with an encoded bfloat16 | Equivalent Zig operations |
| `cr_asin_bf16`, `cr_acos_bf16`, `cr_atan_bf16` | i32 with the bfloat16 encoding in the low 16 bits | i32 with an encoded bfloat16 | CORE-MATH bfloat16 inverse trig |
| `cr_sin_bf16`, `cr_cos_bf16`, `cr_tan_bf16`, `cr_exp_bf16`, `cr_log_bf16` | i32 with the bfloat16 encoding in the low 16 bits | i32 with an encoded bfloat16 | CORE-MATH bfloat16 trig, exponential, and logarithm |
| `cr_hypot_bf16`, `cr_pow_bf16` | two i32 values with bfloat16 encodings in the low 16 bits | i32 with an encoded bfloat16 | CORE-MATH bfloat16 magnitude and power |
| `cr_sqrtq` | i64 low limb, i64 high limb, i32 result address | Writes one binary128 encoding | CORE-MATH binary128 square root |
| `cr_cbrtq`, `cr_rsqrtq` | i64 low limb, i64 high limb, i32 result address | Writes one binary128 encoding | CORE-MATH binary128 cube root and reciprocal square root |
| `cr_expq`, `cr_exp2q`, `cr_exp10q`, `cr_expm1q`, `cr_logq` | i64 low limb, i64 high limb, i32 result address | Writes one binary128 encoding | CORE-MATH binary128 exponential and logarithmic kernels |
| `cr_sinq`, `cr_cosq`, `cr_tanq`, `cr_asinq`, `cr_acosq`, `cr_atanq` | i64 low limb, i64 high limb, i32 result address | Writes one binary128 encoding | CORE-MATH binary128 trigonometric kernels |
| `cr_atan2q` | Binary128 `y` and `x` as low and high i64 limbs, i32 result address | Writes one binary128 encoding | CORE-MATH binary128 quadrant angle |
| `cr_hypotq` | Two binary128 operands as low and high i64 limbs, i32 result address | Writes one binary128 encoding | CORE-MATH binary128 Euclidean norm |
| `cm_binary128_buffer` | none | i32 | Address of a binary128-sized result cell |
| `cr_rsqrtl` | i64 significand, i64 sign and exponent, i32 result address | Writes one binary80 encoding | CORE-MATH binary80 reciprocal square root |
| `cr_cbrtl` | i64 significand, i64 sign and exponent, i32 result address | Writes one binary80 encoding | CORE-MATH binary80 cube root |
| `cr_hypotl` | Two binary80 operands as significand and sign/exponent i64 limbs, i32 result address | Writes one binary80 encoding | CORE-MATH binary80 Euclidean magnitude |
| `cr_atan2l` | Binary80 `y` and `x` as significand and sign/exponent i64 limbs, i32 result address | Writes one binary80 encoding | CORE-MATH binary80 quadrant angle |
| `cr_expl` | i64 significand, i64 sign and exponent, i32 result address | Writes one binary80 encoding | CORE-MATH binary80 natural exponential |
| `cr_exp2l`, `cr_log2l` | i64 significand, i64 sign and exponent, i32 result address | Writes one binary80 encoding | CORE-MATH binary80 base-two exponential and logarithm |
| `cr_powl` | Binary80 base and exponent as significand and sign/exponent i64 limbs, i32 result address | Writes one binary80 encoding | CORE-MATH binary80 power |
| `cm_binary80_buffer` | none | i32 | Address of an aligned 16-byte binary80 result cell |
| `cm_fma32` | f32, f32, f32 | f32 | Zig compiler-rt support primitive |
| `cm_fma64` | f64, f64, f64 | f64 | Zig compiler-rt support primitive |

The `memory` export has a fixed 18-page (1,152 KiB) ceiling. Scalar calls allocate
no caller-owned buffers and need no deallocation; internal stack/scratch belongs
to the instance. Use an instance serially. There are no arbitrary-byte APIs yet.
JavaScript callers pass numbers; Wasm rounds f32 arguments to binary32 on entry.
JavaScript number return values represent the binary32 output exactly.

`cm_sqrt32` and `cm_sqrt64` use nearest-even rounding in every package, including selected
builds and the optional directed-rounding module. Positive finite inputs,
signed zeros, and positive infinity have a fixed result encoding across Wasm
hosts. Negative inputs other than negative zero, and NaN inputs, produce a NaN.
Sign and payload can vary for NaN results. If replay digests include raw result
bits, normalize NaNs to a fixed encoding before hashing.
[WebAssembly square-root semantics](https://webassembly.github.io/spec/core/exec/numerics.html#op-fsqrt)

The packaged `scalar.mjs` exports `canonicalF64Bits(value)` and
`canonicalF32Bits(value)` for binary replay. They encode every NaN as
`0x7ff8000000000000n` or `0x7fc00000`, respectively, and preserve signed
zeros. Serialize the returned integer in the byte order declared by your
protocol. With little-endian binary64, use
`view.setBigUint64(offset, canonicalF64Bits(value), true)`.

Only round-to-nearest, ties-to-even is supported. There is no rounding-mode API,
C fenv, observable exception flags or errno. Wasm floating arithmetic does not
inherit a host `fesetround` setting. Preserve subnormals; no flush-to-zero or
unsafe fast-math contract. Signed-zero behavior is tested by bits. The public
JavaScript ABI compares NaNs by classification. The raw binary32 unary
checks also require quieting signaling inputs. NaN payload and sign remain
unspecified. Domain and range results follow upstream paths under these
Wasm constraints, e.g. log(negative) produces NaN and log(±0) produces -infinity.

Sine/cosine small-input paths explicitly require FMA. The selected Zig toolchain
lowers `llvm.fma.f32/f64` to its bundled musl-derived software implementation on
baseline Wasm. C contraction is disabled (`-ffp-contract=off`), while explicit
FMA stays fused. SIMD and relaxed SIMD are disabled. Neither replacing FMA with
multiply/add nor using relaxed multiply-add satisfies this contract. The
packaged LLVM IR and Wasm text are retained for inspection; numerical runtime
checks remain required because lowering alone does not prove correct results.

## Direct arithmetic exports

Scalar packages and Worth packages built with `directArithmetic = "all"`
export `cm_{add,sub,mul,div}_TYPE` for every type below. Worth packages built
with `directArithmetic = "stacks"` export those operations for their enabled
float stack types and all four integer types. These functions take the left
operand first. They need no Worth source, compiled handle, or initialization.
[Select a profile and arithmetic policy](batch-runtime.md#choosing-kernels-and-rounding)

| Types | Core Wasm signature | Result |
| --- | --- | --- |
| `f32`, `f64` | `(TYPE, TYPE) -> TYPE` | One native float operation, rounded to nearest with ties to even |
| `i32`, `u32` | `(i32, i32) -> i32` | Signed or unsigned 32-bit integer |
| `i64`, `u64` | `(i64, i64) -> i64` | Signed or unsigned 64-bit integer |
| `b16`, `bf16` | `(i32, i32) -> i32` | Encoded float in the low 16 bits, with zero upper bits |
| `b80`, `b128` | `(i64, i64, i64, i64, i32) -> ()` | Two little-endian limbs written to the result address |

Integer add, subtract, and multiply wrap modulo the type width. Integer
division truncates toward zero. A zero divisor traps, as does dividing a
signed minimum by `-1`. Floating-point operations use the same rounding
in all packages, including the directed-rounding package. Float division
follows IEEE rules for signed zeros, infinities, and NaNs. NaN signs and
payloads are unspecified.

Pass two encoded operands to `b16` or `bf16`. The upper 16 input bits are
ignored. For `b80` and `b128`, pass `left_low`, `left_high`, `right_low`,
`right_high`, and an aligned 16-byte result cell in the library's own
linear memory. `cm_binary80_buffer()` and `cm_binary128_buffer()` provide
cells for serial callers. A `b80` high limb holds only the sign and
exponent in its low 16 bits. Unsupported x87 encodings trap and result
padding is written as zero. `b128` uses all 128 bits.

For a Roc wasm32 platform, forward a hosted math function to the same
import module used for the other scalar kernels. For example, a hosted
`add! : F64, F64 => F64` can use this Zig platform function:

```zig
extern "core_math" fn cm_add_f64(a: f64, b: f64) f64;

export fn platform_add(a: f64, b: f64) callconv(.c) f64 {
    return cm_add_f64(a, b);
}
```

Bind `platform_add` to `Math.add!` in the platform's `hosted` block and
instantiate the Roc module with `core_math: mathInstance.exports`.
The native float and integer functions return their values directly.
The standalone scalar package exports each native operation body directly.
The Worth package links formatting libc, which adds a linker-generated
call wrapper around its exports.

The CLI and `bindKernel` also accept these names. In JavaScript, pass
`number` for `i32`, `f32`, and `f64`, `bigint` for `u32`, `i64`, and `u64`,
and `{kind, bits}` for the encoded float formats. When using raw Wasm
exports from JavaScript, unsigned results use signed `i32` or `i64`
carriers. Interpret those bits as unsigned in the caller.

### Why use one math provider?

For finite results and infinities, WebAssembly already fixes the result bits
of scalar `f32` and `f64` addition, subtraction, multiplication, division, and
square root given the same operand bits and instruction sequence. NaN results
follow separate rules. Use the canonical bit helpers above if a replay digest
includes NaNs.
[WebAssembly floating-point semantics](https://webassembly.github.io/spec/core/exec/numerics.html#floating-point-operations)

Routing arithmetic through one pinned Core Math Wasm build gives every caller
one versioned ABI and one documented place to check rounding, special values,
integer overflow, and kernel coverage. For a replay or simulation, you can
audit the same math imports across clients and use the library's conformance
suite to check basic arithmetic and library kernels. The application still
controls operand conversions and evaluation order. Each scalar import call
also has a cost to account for in hot loops.

## Binary64 atan2

`cr_atan2(y, x)` accepts and returns binary64 directly. On the batch float
stack, `atan2` consumes `( y x )` and pushes the angle in radians. The two
inputs reach the same kernel in both APIs. The Wasm build keeps the upstream
numeric path, explicit FMA and the exception table for hard rounding cases.
At the rounding guard, it checks that table first. For a tiny angle left
unresolved with positive `x`, the Wasm fallback encloses the angle using
integer arithmetic and the alternating Taylor series. It returns the rounded
angle when both bounds round to the same binary64 result. The guard returns
NaN for inputs outside that domain or if the bounds still disagree. A NaN
from two finite operands means rounding could not be
certified. Hosts can check `Number.isNaN(angle)` for finite inputs and decide
how to handle the individual calculation. NaN inputs still propagate NaN.
The native reference builds the unchanged pinned C with its C floating-point
environment intact.

Batch programs default to `error atan2_failure`. An unresolved result from
two finite operands ends that job with `unresolved_rounding` and clears its
emitted results. Its worker remains usable for later jobs. To let the job
continue with NaN on the float stack, start the program with
`nan atan2_failure`. The prelude option applies to every binary64 `atan2`
and `atan2pi` in the compiled template.

The full upstream replay matched MPFR on 238,272 inputs, including the
declared sign and operand symmetries. A separate test artifact bypasses the
exception table and refinement at the upstream guard. It exercises the
scalar NaN, both batch policies, and a second sweep on the same workers
after an error.

On one Linux amd64 CPU with Node 24.22.3, a warmed test of 262,144 calls
took 18.99 ms before the change and 18.91 ms after it at the scalar ABI.
The precompiled path took 18.61 ms before and 18.86 ms after. The medians
come from ten samples with alternating build order. The check for the policy
runs only when the kernel returns NaN.

```sh
./build --cli
./bin/linux-amd64/core-math-wasm '{0} {1} atan2 f.' 1.0 -1.0
# 2.356194490192345
```

In the recorded Quiet Depths recon run, the Elm worker passed binary64 operands
`c0877d9553fb9f75` and `4091290ee4d9cf7f` at call index 4. Node 24.22.3's
`Math.atan2` returned `bfe334e681d829bc`. Chromium 158.0.8127.36, the packaged
Wasm in both engines, and directed MPFR bounds agreed on `bfe334e681d829bb`.
Across the full 1,962-call replay, swapping in Wasm `atan2` still left a world
divergence at call 4. With `atan2` shared, the initial worker trace had 74 `sin`
and 42 `cos` results that differed across engines for identical inputs. The
probe used the shipped worker from Quiet Depths revision
`a148d7c3589edcce7ebaccd9078fdb29c23fd7c8` with a temporary math override.
With `atan2`, `sin`, and `cos` all supplied by the same Wasm artifact, Node
and Chromium matched the comparison at each of the 1,962 calls and both
produced final world digest `2crsisr3cld`. The probe did not modify the shipped
game source. This result covers the recon recording on the two tested engines.

With tracing and per-call hashing removed, the median of five warmed runs
was 4.101 s native and 4.458 s with the three Wasm kernels in Node. Chromium
took 4.018 s native and 4.165 s with Wasm. Each mode reused a worker after
two warm-up replays. These local wall times include worker transport. The
Node native run produced a different world digest, so its median is a timing
baseline for the original behavior.

An alternating-order rerun gave a median paired gap of +98 ms in Node and
−12 ms in Chromium. Chromium's five paired gaps ranged from −41 to +168 ms.
Each replay called `sin` 971,140 times, `cos` 566,295 times, and `atan2` 23,661
times. Timing those exact operands separately estimates 67 ms of added
kernel and host-call time in Node and 66 ms in Chromium. The original replay
wall-time gaps include worker and host variation beyond those calls.

## Binary16 and bfloat16 square root

`cr_sqrtf16(bits)` and `cr_sqrt_bf16(bits)` take an i32 containing a
binary16 or bfloat16 encoding in its low 16 bits. They return the encoded
result in the low 16 bits of an i32. Both use the upstream sequence of an
exact conversion to binary32, a binary32 square root, and rounding to the
destination format.

The binary16 port compiles upstream C using Clang's `__fp16` mode and wraps
the call in the raw-bit ABI. The bfloat16 port uses the equivalent Zig
operations because the pinned C compiler lacks `__bf16` on Wasm. Neither
port exposes C floating-point status flags or `errno`.

The suite checks all 65,536 encodings in each format against both the pinned
native C source and target-precision MPFR at nearest-even. The checks
preserve signed zeros and require a quiet NaN for NaN results.
In a warmed Linux amd64 sweep of every nonnegative finite binary16 encoding,
the C port took 14.9 ns per raw call. The equivalent Zig prototype took
15.7 ns. Both returned identical bits.

## Binary16 trig, exponential, and logarithm

`cr_sinf16`, `cr_cosf16`, `cr_tanf16`, `cr_asinf16`, `cr_acosf16`,
`cr_atanf16`, `cr_expf16`, and `cr_logf16` use the same raw-bit ABI as
`cr_sqrtf16`. Their batch words operate directly on a `b16` float stack.
The ports use the upstream C calculations and tables through Clang's half
carrier. Sine and tangent share one identical 8 KiB table, checked against
both pinned sources at build time. The added tables increase the scalar and
batch Wasm memory ceilings by one 64 KiB page each.

For each word, the suite compares all 65,536 encodings with pinned native C
and MPFR configured for binary16 precision, including gradual underflow.
It checks both signed zeros and quiet NaN classification.

The scalar ReleaseFast module grew from 339,757 to 457,250 bytes. Across
three warmed paired Linux sessions on the recorded Quiet Depths inputs,
binary64 `hypot` took 57.1 ns before this expansion and 57.3 ns after.
Binary64 `exp` took 38.5 ns before and 38.0 ns after. All result bits matched.

## Binary16 magnitude and power

`cr_hypotf16(xBits, yBits)` and `cr_powf16(baseBits, exponentBits)` take
two binary16 encodings and return a binary16 encoding. A `b16` float stack
uses these same kernels for `hypot` and `pow`. The Wasm ports retain the
pinned numeric C paths and use the fixed nearest-even environment.

All six Wasm builds matched the pinned native reference and MPFR on
33,024 `hypot` pairs and 33,038 `pow` pairs. The suite covers signed zeros,
subnormals, overflow, infinities, and NaNs, and includes the exact input
pairs handled by the upstream `pow` exceptions.

## Bfloat16 inverse trigonometric kernels

`cr_asin_bf16`, `cr_acos_bf16`, and `cr_atan_bf16` take and return the
low 16 bits of an i32. The `asin`, `acos`, and `atan` words use these
kernels on a `bf16` float stack.

The pinned C compiler lacks `__bf16` on Wasm. These three upstream
kernels compute in binary32, so the port widens the bfloat16 input
exactly, keeps the upstream binary32 calculations, and rounds the
result once to bfloat16. The Wasm and pinned native implementations
are compared with MPFR on all 65,536 input encodings for each kernel.

The same binary32-to-bfloat16 conversion reduced raw bfloat16 square-root
time from 15.1 ns to 9.6 ns on Linux amd64. Three fresh Node 24.22.1 processes
on one logical CPU each ran 16 warmups and 12 paired samples across every
nonnegative finite encoding. The finite result bits matched throughout.

## Bfloat16 trig, exponential, logarithm, magnitude, and power

The bfloat16 sine, cosine, tangent, exponential, and natural logarithm use
the upstream binary32 calculations with exact bfloat16 input encodings and
one rounding to bfloat16. Sine, cosine, and tangent share four identical
upstream lookup tables. The build verifies their equality and stores one
copy, saving 6 KiB of duplicate table data.

`cr_hypot_bf16` and `cr_pow_bf16` keep the upstream binary64 calculations
through the final rounding to bfloat16. The batch words use these same
kernels on a `bf16` stack. The suite checks all 65,536 encodings for each
unary function and 33,024 magnitude and 33,026 power input pairs against
MPFR and pinned native C across six packaged Wasm builds.

## Binary32 tangent, roots, and base-10 logarithm

`cr_tanf`, `cr_cbrtf`, `cr_rsqrtf`, and `cr_log10f` use the upstream
portable C branches. Tangent uses Wasm nearest for its range-reduction
rounding. The tangent and reciprocal square root ports use a freestanding
quiet NaN constant for their invalid domains.

The four kernels added 18,432 numerical samples to the suite. The native
reference matched MPFR at all four rounding modes. Wasm matched the
nearest-even baseline and quieted every signaling binary32 NaN for each
kernel. Reciprocal square root preserves the sign of a zero input in its
infinity result.

## Binary32 two-input and paired kernels

The module exports `cr_atan2f(y, x)`, `cr_hypotf(x, y)`, and
`cr_powf(base, exponent)`. `cr_sincosf(radians, offset, offset + 4)` stores
sine and cosine as adjacent f32 cells. Call `cm_sincos32_buffer()` for an
aligned eight-byte region owned by the instance. The batch words select
the matching kernel for their stack precision. The `atan2_failure` prelude
handles the binary64 kernel's rounding guard.

The full replay matched pinned native CORE-MATH and MPFR for 540,445 inputs
including the three binary hard-case files, their declared symmetries, and
seeded and boundary inputs for all four kernels.

On 25,354 recorded angles rounded to f32 before timing, the warmed median
per angle included reading or storing both results. Linux amd64 with Node
24.22.3 measured 35.6 ns for separate calls and 16.8 ns for `cr_sincosf`.
Apple M4 Max with Node 24.21.0 measured 14.5 ns and 5.7 ns. Each process
ran 16 warmups and 12 alternating measured pairs. The two approaches
returned identical bits on the fixture.

```sh
nix run .#check-upstream-binary32 -- cr_atan2f cr_hypotf cr_powf cr_sincosf
```

## Binary64 geometry kernels

The pinned C sources for `tan`, `cbrt`, `rsqrt`, and `hypot` compile through
their portable branches. Their Wasm build uses a small `fenv.h` that reports
nearest-even and makes status-flag operations inert. The compiler can fold
the fixed rounding mode and keep the upstream arithmetic, including explicit
FMA. The tangent source patch removes a freestanding-incompatible header used
by disabled debug output. The reciprocal square root uses a quiet NaN constant
for its negative domain. The pinned native reference uses the system
floating-point environment and each kernel's platform branch.

The batch words `tan`, `cbrt`, and `rsqrt` use the selected f32 or f64 precision.
`hypot` consumes two components at the selected f32 or f64 precision.
`rsqrt` computes the reciprocal square root in a single kernel
and preserves the sign of a zero input in its infinity result.
`hypot` returns infinity for a quiet NaN paired with infinity. A signaling
NaN produces NaN in the raw ABI. The raw verification adapter passes the
operands as integer bits and reinterprets them inside Wasm.

The full upstream comparison included the declared symmetries and seeded
samples. Every case matched directed MPFR bounds.

| Export | Checked inputs |
| --- | ---: |
| `cr_hypot` | 269,744 |
| `cr_rsqrt` | 24,020 |
| `cr_cbrt` | 216,682 |
| `cr_tan` | 2,200,694 |

```sh
nix run .#check-upstream-binary64 -- cr_hypot cr_rsqrt cr_cbrt cr_tan
```

## Binary64 exponential and logarithm kernels

`cr_exp`, `cr_exp2`, `cr_expm1`, `cr_log`, `cr_log2`, `cr_log10`, and
`cr_log1p` export the pinned CORE-MATH algorithms. The Wasm build gives `exp`
and `exp2` the nearest-even environment described above. The `log` and
`log10` header patches remove dependencies used by disabled debug output.
The batch words use the selected f32 or f64 kernel.

All 2,288,702 results matched MPFR over the pinned hard cases, their declared
symmetries, boundary values, and seeded samples. The local suite also checks
sampled cases against the pinned native reference across all six Wasm builds.

```sh
nix run .#check-upstream-binary64 -- \
  cr_exp cr_exp2 cr_expm1 cr_log cr_log2 cr_log10 cr_log1p
```

## Binary64 power

`cr_pow(base, exponent)` uses the pinned CORE-MATH algorithm and its
successive rounding checks. The Wasm port uses `f64.nearest` for nearest
integer rounding and the fixed nearest-even environment for the kernel.
The last rounding guard returns a quiet NaN in the scalar ABI. The `pow`
batch word reports `unresolved_rounding` for that outcome when both operands
are finite and the result lies in the real domain. Domain errors such as a
negative base with a fractional exponent return NaN as a numerical result.
All 1,007,668 cases matched MPFR, including the complete pinned hard-case
file. The guard-control build routes a selected input to the final guard and
verifies that the same worker can process later jobs.

```sh
nix run .#check-upstream-binary64 -- cr_pow
```

## Binary64 paired sine and cosine

Call `cm_sincos64_buffer()` once per instance to get 16 bytes of aligned
guest storage. Call `cr_sincos(radians, offset, offset + 8)` and read sine
from the first f64 cell and cosine from the second. The next writes to that
buffer replace those values. The same ABI is available in the scalar and
batch products. A JavaScript worker can use a single view for its lifetime.

```js
const { cr_sincos, cm_sincos64_buffer, memory } = instance.exports;
const offset = cm_sincos64_buffer();
const values = new DataView(memory.buffer, offset, 16);
cr_sincos(Math.PI / 4, offset, offset + 8);
const sine = values.getFloat64(0, true);
const cosine = values.getFloat64(8, true);
```

The Quiet Depths recon replay called sine and cosine back to back for the same
angle 239,299 times. Both paired outputs matched the separate Wasm kernels on
every one of those angles. The following are medians from nine warmed trials
on one CPU. Both Wasm paths include the JavaScript calls and reading both
outputs. Chromium's native results matched Wasm on the measured angles.

| Engine | Native `Math.sin` + `Math.cos` | Separate Wasm | Paired Wasm |
| --- | ---: | ---: | ---: |
| Node 24.22.3 | 21.0 ns | 116.9 ns | 94.7 ns |
| Chromium 158 | 38.0 ns | 117.9 ns | 97.3 ns |

A replay variant used the paired call in three places in the shipped Elm
surface-motion function: boat heading, wave phase, and the fore-aft wave
term. The rest of the worker used the same deterministic scalar exports.
Both versions matched at all 1,962 comparisons and produced final digest
`2crsisr3cld` in both engines. Five alternating warmed trials gave median
paired wall-time changes of −75 ms in Node and −83 ms in Chromium. These
end-to-end observations include worker and host variation. The isolated
angle timings above measure the cost of the paired kernel and its API.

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
pinned toolchain and C library. It reads raw little-endian operands on stdin
and emits the native result bits on stdout. `cr_atan2` reads consecutive
binary64 `(y, x)` pairs and emits one binary64 result per pair. Unary kernels
read one value per record at their declared precision. `cr_sincos` writes
two binary64 values per record, sine first. The first argument selects the
hardware rounding direction with `fesetround`. Its second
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

For the selected binary32 unary kernels, the Wasm check also adapts upstream's
`check_signaling_nan` assertion. A separate Wasm bridge passes raw encodings
through typed Wasm imports and inspects the result bits. It checks all
8,388,606 signaling NaNs of both signs per kernel and requires a quiet NaN
for each one. A deliberately unquieted identity export must fail that check.
The numerical comparisons use the same bridge to preserve signed zero. The
full finite binary32 domain, C exception flags, and `errno` are separate
qualification work.

### Standalone C rounding for binary32

The opt-in `c-rounding` module supports all 42 pinned binary32 kernels.
It starts in nearest-even and changes the mode for that Wasm
instance with `cm_fesetround(mode)`. Valid calls return zero. An unsupported
mode returns one and leaves the current mode in effect. `cm_fegetround()`
returns the active mode.

| Mode argument | C rounding direction |
| ---: | --- |
| 0 | Nearest, ties to even |
| 1 | Downward |
| 2 | Upward |
| 3 | Toward zero |

Build the module with `nix build .#c-rounding --out-link .nix-out/c-rounding`.
Instantiate `.nix-out/c-rounding/lib/core-math.wasm` without imports.
For exact encodings, replace the `cr_` prefix with `cm_` and append `_bits`,
as in `cr_sinf` → `cm_sinf_bits`. The raw functions take i32 encodings in
the same operand order and return an i32 encoding. `cm_sincosf_bits` takes
an i32 input and the two result addresses, sine first. `cm_sincos32_buffer`
provides a pair of adjacent four-byte result cells. In JavaScript, use
`>>> 0` to read an unsigned result encoding.

```js
wasm.cm_fesetround(1);
const sine = wasm.cm_sinf_bits(0x30800000) >>> 0;
console.log(sine.toString(16)); // 307fffff
```

The module compiles the pinned C kernels with constrained floating-point
operations. Software rounding applies to intermediates, FMA, and conversions.
It determines the side of the nearest representable value from exact
residuals or widened integer significands and applies the selected direction.
The raw-bit functions reproduce the pinned Linux amd64 NaN payload and domain
encodings. C exception flags and `errno` are outside the result-bit contract.
The default scalar module and the program runtime use nearest-even arithmetic.

The extended replay matched 23,187,224 pinned native C result encodings and
3,497,752 directed MPFR results across all four modes. It includes the full
pinned corpora for the shaped kernels, sampled unary cases, and generated
raw-bit cases. The MPFR check compares NaNs by classification. Node on
macOS Arm64 and emulated Linux Arm64 each replayed 11,300,480 native C result
encodings with the same bits. Run `nix run .#check-c-rounding` to repeat the
extended replay. The qualification covers these cases across the input domain.

Warmed, single-thread Node medians for 8,192 binary32 sine inputs spanning
`[-π, π]` and small angles. The two nearest-even paths agree by bits, and
both upward paths agree by bits. All artifacts use ReleaseFast. Times are
in nanoseconds per call.

| Host | Default nearest-even | Opt-in nearest-even | Binary128-intermediate prototype upward | Packaged upward |
| --- | ---: | ---: | ---: | ---: |
| Linux x86-64 | 24.1 | 73.6 | 1,753.0 | 349.0 |
| Apple M4 Max | 8.9 | 35.3 | 950.0 | 160.0 |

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
bit-pattern sweeps, every hexadecimal floating literal in the selected binary32
sources and adjacent input bit patterns. This includes the sine/cosine hard-case
databases. FMA includes cancellation, midpoint double rounding, overflow recovery,
subnormal rounding and cartesian exceptional-value triples. A separately compiled
deliberately unfused module must fail both FMA precisions while preserving the
scalar results. Node/V8 exercises the full vectors; Wasmtime exercises smoke
cases including a cancellation case. WABT validates the module and exposes its
Wasm instructions. These tools have distinct roles; none ships as a math import.

The binary64 `atan2` test compares the pinned native C and all six Wasm
builds against MPFR at nearest-even on every upstream `atan2.wc` pair, 4,096
deterministic random pairs, and the recorded bearing. The corpus includes
signed zeros, subnormals, infinities and NaNs. The 25 inputs that reached the
rounding guard before the upstream exception table was added also exercise
the test artifact's failure path. The `asinpi` check always runs the four
upstream tiny-input regressions and their sign mirrors alongside its sample.

The `2c5c3189` update matched MPFR on 3,509,641 inputs across the full
upstream corpora for seven binary64 kernels. In a 116,088-row comparison
with the previous pin across ten kernels, the four result changes were the
corrected `asinpi` cases.

```sh
nix run .#check-upstream-binary64 -- cr_asinpi cr_atan2 cr_atan2pi cr_hypot cr_pow cr_erfc cr_exp2
```

The binary64 `sin` and `cos` checks cover 8,300 and 6,598 inputs respectively.
The tests compare the native C and all six packaged Wasm builds to MPFR on
sampled upstream hard cases and their sign mirrors, edge values and deterministic
random bit patterns. The Wasm port uses `f64.nearest` for range reduction and
keeps explicit FMA. The batch words use the same kernels.

The binary64 `sincos` check compares both outputs from each of 167,288 inputs
against directed MPFR intervals and pinned native C, across all six Wasm
builds. It covers the pinned hard-case file, sign mirrors, edge cases, and
random input bit patterns. Template, stack-bound, and CLI checks verify the
two-result word and its emission order.

The binary64 Wasm port uses exact split products to compute the rounding
residuals of the bounded table multiplications. For magnitudes below
`2^12`, it also splits the range reduction into exact products followed
by one rounded addition. This removes five software FMA calls from the
common moderate-angle path. The MPFR check includes both signs and the
adjacent representable inputs at the split cutoff and at the first
range-reduction midpoint. [Accurate Sum and Dot Product](https://doi.org/10.1137/030601818)

For `acos`, `asin`, and `atan`, the main suite checks sampled upstream rows,
their sign mirrors, and boundary and random cases against MPFR and the pinned
native C source. The full-corpus command reads every upstream row and applies
its sign and operand-swap directives to the packaged ReleaseFast Wasm
module. It includes boundary and deterministic random inputs. The seven
binary64 exports passed 7,787,966 input cases in total, including 238,256
`atan2` pairs and both results of each paired sine/cosine call.

```sh
nix run .#check-upstream-binary64 -- \
  cr_sin cr_cos cr_sincos cr_acos cr_asin cr_atan cr_atan2
```

## Binary32 and binary64 hyperbolic, error, and base-specific functions

The f32 and f64 stacks support `acosh`, `asinh`, `atanh`, `cosh`, `sinh`,
`tanh`, `erf`, `erfc`, `exp10`, `exp2m1`, `exp10m1`, `log2p1`, and
`log10p1`. Direct exports use the CORE-MATH C names, with an `f` suffix
for binary32.

The ports keep the upstream calculations. Both `exp10` precisions use
Wasm nearest for range reduction. Binary32 `acosh` returns a freestanding
quiet NaN for a domain error.

The binary64 `exp2m1`, `exp10m1`, and `erfc` ports also use Wasm nearest
for range reduction. The freestanding power-of-two scaling in `exp2m1`
and `erfc` uses the musl sequence bundled with the pinned Zig, including
its handling of subnormal results.

The eight binary64 kernels matched MPFR on 5,603,032 inputs, covering
every pinned worst-case row, its declared symmetries, and boundary and
seeded inputs. The local suite also checks samples through each Wasm
profile and the batch runtime. The binary32 native fixtures cover all
four C rounding directions. The Wasm exports use nearest-even.

The additional five binary64 exports matched MPFR on 6,158,156 inputs
under the same full-corpus check.

## Trigonometry in multiples of π

`sinpi`, `cospi`, and `tanpi` take an angle in multiples of π.
`asinpi`, `acospi`, and `atanpi` return an angle in the same units.
Both f32 and f64 stacks and the matching raw C-named exports are available.
These kernels retain exact special values, including `sinpi(0.5) = 1`
and `cospi(1) = -1`.

The six binary64 kernels matched MPFR on 984,192 inputs covering all pinned
worst-case rows, their declared sign symmetries, and boundary and seeded
inputs. The binary32 suite compares sampled outputs with MPFR and pinned
native C and exercises all signaling NaN encodings.

## Quadrant angles, compound growth, and gamma

`atan2pi` consumes `( y x )` and returns the quadrant-aware angle in
multiples of π. Both f32 and f64 stacks select their native-width kernel.
`compound` consumes `( x y )` on an f32 stack and computes `(1 + x)^y`
with a correctly rounded result. It follows the upstream domain `x >= -1`.
`lgamma` computes the natural logarithm of the absolute value of gamma,
and `tgamma` computes gamma. Both use the selected f32 or f64 stack type.
The Wasm ABI exposes the numeric `lgamma` result. Native C additionally
writes `signgam` as a side effect.

The Wasm ports of binary64 `atan2pi` and binary32 `compound` return NaN
if upstream reaches a rounding-failure path that would exit a native process.
The batch runtime reports `unresolved_rounding` for those NaNs on finite,
valid inputs. Binary64 `atan2pi` also honors `nan atan2_failure`. An
independent control exercises both fallback paths, including subsequent jobs
on the same workers. Domain and NaN inputs follow their upstream numeric paths.

The full pinned corpus and its declared symmetries matched MPFR on 1,668,384
binary64 `atan2pi` inputs, including four diagnostic rows. Binary64
`lgamma` and `tgamma` matched on 1,622,333 and 549,713 inputs. The
binary32 ports of `atan2pi` and `compound` matched both MPFR and pinned
native C on 9,010 and 301,887 inputs.

## Full library coverage

The default module exposes all 193 declarations discovered at the pinned
upstream revision. The packaged inventory records each function's input and
output counts. The suite checks every declaration against the package manifest.
Numerical evidence is documented by precision and kernel below.

| Upstream precision | Declarations | Selected |
| --- | ---: | ---: |
| binary16 | 43 | 43 |
| bfloat16 | 43 | 43 |
| binary32 | 42 | 42 |
| binary64 | 41 | 41 |
| binary80 | 8 | 8 |
| binary128 | 16 | 16 |

Use scalar WebAssembly parameters where they preserve the upstream type and
signature. Both 16-bit formats use exact bit transport. All four paired
`sincos` kernels are covered. Upstream's test harness classifies the other
functions as 165 unary and 24 binary kernels. Each function needs a source pin,
an independent numerical oracle, and a packaged invocation at its declared precision.

### Short-format roots and scaling

Both 16-bit formats offer `cbrt`, `rsqrt`, `exp2`, `expm1`, `log1p`,
`log2`, and `log10`. These functions take and return the exact encoding
in the low 16 bits of an i32 scalar, or use the selected b16 or bf16 batch
stack. Reciprocal square root of negative zero returns negative infinity.
The suite compares all 917,504 input encodings for these additions against
the pinned native C and MPFR on six packaged Wasm builds.

### Short-format geometry

`cr_sincosf16(bits, offset, offset + 2)` and
`cr_sincos_bf16(bits, offset, offset + 2)` write sine and cosine to adjacent
two-byte little-endian cells. Use `cm_sincos16_buffer()` for storage owned by
the instance. On a typed floating-point stack, `sincos f. f.` emits sine
first and cosine second. `cr_atan2f16` and `cr_atan2_bf16` return radians.
`cr_atan2pif16` and `cr_atan2pi_bf16` return multiples of π. Each quadrant
function takes `y` before `x` and preserves 16-bit encoding at the ABI boundary.

Both `sincos` outputs matched pinned native C and MPFR on every input encoding.
The four quadrant kernels matched both references on 157,020 input pairs,
including all pairings of signed zeros, infinities, and the other selected
boundary encodings. These checks cover six packaged Wasm builds. The b16
paired port shares two coefficient tables with sine, and the bf16 port
shares four with sine, cosine, and tangent. The package checks these tables
against the original upstream literals.

One warmed thread computed both outputs for 16,384 encoded angles drawn
from `[-π, π]`. Each path reads and returns short-format encodings. All
three paths agreed for these angles. Medians are nanoseconds per pair.

| Host and format | Paired Wasm | Separate Wasm calls | JS sine and cosine |
| --- | ---: | ---: | ---: |
| Linux amd64, binary16 | 40.3 | 45.7 | 53.4 |
| Linux amd64, bfloat16 | 33.4 | 39.2 | 67.1 |
| Apple M4 Max, binary16 | 24.7 | 27.6 | 32.7 |
| Apple M4 Max, bfloat16 | 22.4 | 26.2 | 39.5 |

Linux used Node 24.22.3 and Apple used Node 24.21.0. Each result is the
median of three independent processes, each using twelve warmup rounds
and sixteen measured rounds in rotating order.

### Short-format hyperbolic functions and angles in multiples of π

`acosh`, `asinh`, `atanh`, `cosh`, `sinh`, `tanh`, `sinpi`, `cospi`,
and `tanpi` preserve the selected short format at the ABI boundary.
Across the two formats, all 1,179,648 input encodings matched pinned native
C and MPFR on six packaged Wasm builds. The Wasm linker shares coefficient
tables whose upstream literals match. The source inventory verifies every
shared table against the pinned revision.

### Complete short-format coverage

Both short formats also support inverse angles in multiples of π,
base-specific exponential and logarithmic variants, error functions,
gamma and log absolute gamma, and `compound`. `compound` follows
the same domain rule as binary32 and uses the precision of the chosen
stack or raw encoded parameters. The Wasm port of bfloat16 `tgamma`
handles a negative integer pole before any float-to-integer conversion.
This preserves the NaN result for large negative inputs.

The last 24 unary ports matched pinned native C and MPFR on all
1,572,864 input encodings. The two compound kernels matched on another
66,048 input pairs. Each check exercises six packaged Wasm builds.

### Binary128 square root and magnitude

`cr_sqrtq(xLow, xHigh, result)` and
`cr_hypotq(xLow, xHigh, yLow, yHigh, result)` take each input as two
Wasm i64 values, low 64 bits first. The result address must be eight-byte
aligned and have 16 writable bytes in the module's linear memory. Use the
instance's `cm_binary128_buffer()` address or supply your own. Read both
little-endian limbs with `DataView.getBigUint64` and combine them as a BigInt.
JavaScript's i64 boundary accepts BigInt arguments directly. Batch programs
select these kernels with `b128 stacktypes`.

These ports keep the pinned integer algorithms. The Wasm adaptation uses
explicit 64-bit carries, shifts an unsigned low limb during square-root
refinement, and avoids a zero argument to the leading-zero intrinsic during
hypot normalization. The full replay matched the pinned native C and MPFR
on 197,181 square-root cases and 16,062 magnitude cases across six Wasm
builds. Run it against the default scalar package with
`nix run .#check-upstream-binary128`.

`cr_cbrtq` and `cr_rsqrtq` use the same scalar layout as `cr_sqrtq`.
`cbrt` preserves the sign of zero. `rsqrt` returns negative infinity for
negative zero. The full corpora matched pinned native C and MPFR on
63,088 cube-root cases and 96,574 reciprocal-square-root cases across six
Wasm builds. Both ports select the upstream 64-bit carry path on Wasm.

### Binary128 exponential and logarithmic functions

`exp`, `exp2`, `exp10`, `expm1`, and `log` support `b128 stacktypes`
and the corresponding two-limb scalar exports. The Wasm build checks
that its C `long double` carrier has a 113-bit significand. The pinned
numerical paths retain their wide integer reduction. The Wasm ports
select nearest-even, use 64-bit carry and mask operations, and guard
variable shifts when the input falls outside their valid range.

The five ports matched pinned native C and MPFR on all 701,199 cases in
the full replay across six Wasm builds. The replay includes every numeric
row from the upstream corpora, plus boundary inputs and seeded cases.

### Binary128 trigonometry

`sin`, `cos`, `tan`, `asin`, `acos`, `atan`, and `atan2` accept
`b128 stacktypes`. The scalar functions use the same limb order and
output buffer as the binary128 roots. Pass `y` before `x` to `atan2`
at both entry points. The separate scalar `sin` and `cos` calls use
the upstream binary128 sources.

The Wasm ports select the pinned kernels' nearest-even paths and retain their
wide integer reduction. They keep the original width of reduction limbs and
test wide branch conditions before passing them to C's branch-hint intrinsic.
If the final binary128 tangent fallback cannot certify
rounding for a finite argument, the scalar call returns a quiet NaN and the
program reports `unresolved_rounding`.

All 1,586,203 trigonometry replay cases matched pinned native C and MPFR
across six packaged builds. The replay covers the full upstream corpora,
the sign mirrors specified in the upstream harness, and generated edge cases.

In a single-thread Node benchmark, 4,096 directions produced the same
binary128 heading, sine, and cosine through separate scalar calls and
through a precompiled program. Warmed median time for the three outputs
was 1,029.5 ns with scalar calls and 1,189.1 ns with the precompiled
program on Linux x86-64. The M4 Max measured 537.3 ns and 611.0 ns,
respectively. The scalar inputs were already encoded and the precompiled
program bound 32 input pairs per invocation.

### Binary80 reciprocal square root

`cr_rsqrtl(significand, signExponent, result)` takes the explicit 64-bit
significand and the sign and exponent field in the low 16 bits of an i64.
The 16-byte result holds the two fields as consecutive little-endian i64
words with zero padding in the upper 48 bits. Use `cm_binary80_buffer()`
or supply your own eight-byte-aligned cell. Inputs must have the explicit
integer bit set for normal values, infinities, and NaNs and clear for zeros
and subnormals. Noncanonical inputs return a quiet NaN. The raw kernel
preserves positive signaling NaN encodings as the pinned x87 implementation does.

`rsqrt` selects the same implementation in `b80 stacktypes` programs.
The Wasm port preserves the pinned integer approximation and refinement
and selects the nearest-even result. All 240,775 full replay inputs
matched both pinned native C and MPFR across six Wasm builds. The replay
includes the entire upstream corpus, selected power-of-four rescalings,
encoding boundaries, and seeded values. Run it with
`nix run .#check-upstream-binary80`.

On 4,096 inputs in `[1, 2)`, Wasm and an exact JS BigInt implementation
returned identical encodings. Warmed single-thread medians were 80.5 ns
for Wasm and 982.3 ns for JS on Linux x86-64. The M4 Max measured 36.9 ns
and 323.4 ns, respectively.

### Binary80 cube root and magnitude

`cr_cbrtl` and `cr_hypotl` use the same operand and result layout as
`cr_rsqrtl`. Reusable programs select them with `b80 stacktypes` and
call `cbrt` or `hypot`.

Cube root retains the upstream fused binary64 approximation and checks
rounding near the boundary with an exact integer comparison. Magnitude
retains the upstream integer remainder test and gets its initial root
from WebAssembly's binary64 square root followed by one correction.
Magnitude emits the canonical minimum normal when rounding crosses the
subnormal boundary. The native x87 representation can express that same
value with the integer bit set and the exponent field clear.

All 888,086 cube-root and 141,742 magnitude cases matched MPFR and the
pinned native result across six packaged builds. On 4,096 inputs in
`[1, 2)`, warmed single-thread scalar medians compared with exact JS BigInt
were 310.9 vs. 2,112.7 ns for cube root and 146.3 vs. 1,415.2 ns for magnitude
on Linux x86-64. The M4 Max measured 153.1 vs. 842.2 ns and 78.8 vs. 616.3 ns,
respectively. The benchmark compared complete binary80 encodings.

### Binary80 quadrant angle

`cr_atan2l` accepts `y` first and `x` second in the binary80 scalar
layout. Use `atan2` in a `b80 stacktypes` program. The port uses the
pinned double-double approximation and integer fallback. For a small
angle near positive `x`, it compares the exact ratio against the rounding
midpoint using consecutive bounds from the alternating arctangent series.

The full replay matched MPFR on 280,257 inputs across six Wasm builds.
The pinned x87 code rounds one bit lower on 23 distinct input pairs in
this replay, including two repeated rows. The regression checks both the
original native bits and the corrected Wasm bits for those pairs.
For example, `atan2(0xb.ffffffffffffffdp-65, 0xf.ffffffffffffffap-4)`
returns `0xc.000000000000002p-65` in Wasm and
`0xc.000000000000001p-65` in the pinned native library.

If the rounding bounds cannot resolve a finite result, the scalar call
returns a quiet NaN and the program reports `unresolved_rounding` by
default. A program can select `nan atan2_failure` to emit the NaN and
continue. No replay case returned this error.

On 4,096 directions with both input magnitudes in `[1, 2)`, the direct
binary80 path matched a binary128 call rounded to binary80. With both
inputs already encoded, warmed single-thread medians were 349.7 vs. 535.5 ns
on Linux x86-64 and 164.2 vs. 256.5 ns on the M4 Max. The direct binary80
port includes the additional small-angle rounding check for cases where
rounding a binary128 result can lose the rounding decision.

### Binary80 natural exponential

`cr_expl` uses the binary80 scalar layout. Reusable programs use
`b80 stacktypes` with `exp`. For `|x| < 1024` the port tries the
pinned binary128 kernel. A binary80 midpoint is representable in
binary128, so a binary128 result strictly on one side certifies the same
side for the exact value. At an exact midpoint, and outside that input
range, the port uses the pinned binary80 algorithm with its original
wide-integer refinement. The scalar package links `cr_expq` as an
implementation dependency of `cr_expl`.

All 322,534 full replay inputs matched pinned native C and MPFR across
six Wasm builds. The regular suite includes an input whose binary128
result is exactly at a binary80 midpoint where rounding twice gives a
different answer.

On 4,096 inputs with magnitudes in `[0.5, 1)`, the guarded scalar port
reduced warmed single-thread median time from 592.3 to 258.8 ns on
Linux x86-64 and from 297.4 to 120.3 ns on the M4 Max. Separate scalar
binary128 calls with JavaScript narrowing took 450.3 and 179.4 ns on
the same workloads. The timed inputs produced the same binary80 bits.

### Binary80 base-two exponential and logarithm

`exp2` and `log2` support `b80 stacktypes`. The scalar forms
`cr_exp2l` and `cr_log2l` use the binary80 limb ABI.

The exponential uses the same midpoint test as natural exponential,
with `cr_exp2q` as its fast path. The logarithm uses `cr_logq` followed
by a binary128 multiplication by the inverse of ln(2). The port takes
that result only when the binary80 midpoint is more than eight binary128
ulps away. This covers the combined error of the logarithm, constant,
and multiplication. Both kernels use the original binary80 algorithm
near rounding boundaries and explicitly round its intermediate
double-double operations to binary80.

The full packaged replay matched MPFR and pinned native C on 373,396
exponential and 195,981 logarithm inputs across six Wasm builds. The
regular suite includes cases where an unguarded binary128 path gives a
different result.

Warmed scalar results on one thread, in nanoseconds. The three paths
returned identical binary80 encodings on all 4,096 timed inputs per
kernel on each host.

| Host | Kernel | Original binary80 path | Unguarded binary128 path | Guarded Wasm |
| --- | --- | ---: | ---: | ---: |
| Linux x86-64 | `exp2` | 596.3 | 557.9 | 329.8 |
| Linux x86-64 | `log2` | 975.3 | 309.0 | 370.9 |
| Apple M4 Max | `exp2` | 256.5 | 187.0 | 128.6 |
| Apple M4 Max | `log2` | 458.9 | 149.3 | 161.4 |

The exponential comparison uses inputs with magnitudes in `[0.5, 1)`
and includes JS narrowing in the unguarded column. The logarithm uses
inputs in `[1, 2)` and narrows in Wasm for all paths.

### Binary80 power

`cr_powl` accepts an exact binary80 base and exponent in the scalar limb ABI.
In a program, `b80 stacktypes` selects this precision for `pow`. The port uses
CORE-MATH's double-precision fast path and wide integer accurate path. For
finite inputs within the domain, failure to certify rounding returns a quiet
NaN from the scalar ABI and `unresolved_rounding` from a program. A negative
base with a noninteger exponent produces a domain NaN.

All 3,548,437 replay cases matched MPFR and the pinned native C across six
packaged Wasm builds, including the full upstream worst-case corpus.

The single-thread Node benchmark computes compound growth for 4,096 binary80
bases in `[1, 1.03125)` and integer periods from 1 to 120. Both paths produce
the same binary80 encodings. The exact JavaScript implementation raises the
significand with BigInt and rounds the result to nearest-even.

| Host | Scalar Wasm | Exact JavaScript with BigInt | Speedup |
| --- | ---: | ---: | ---: |
| Linux x86-64 | 933.2 ns | 3,917.5 ns | 4.20× |
| Apple M4 Max | 484.9 ns | 1,093.8 ns | 2.26× |

### Selective scalar packaging

The `lib.mkScalar` flake function builds an import-free scalar module for an
exact list of CORE-MATH symbols. Pin the flake as `core-math-wasm` in your
consumer's lock file and use the function in its package outputs.

```nix
navigationMath = core-math-wasm.lib.mkScalar {
  inherit system;
  symbols = [ "cr_atan2" "cr_hypot" "cr_sin" "cr_cos" ];
};
```

`symbols` accepts a nonempty list in any order. Unknown or repeated symbols
are evaluation errors. `profile` defaults to `"ReleaseFast"` and also accepts
`"ReleaseSafe"`. The resulting package puts the module in `lib/core-math.wasm`.
It validates the exact function exports, linear memory, both `cm_sqrt` helpers,
direct arithmetic exports, and result-buffer helpers. Private link dependencies and their
license notices are included automatically. `share/core-math/provenance.json`
records the public selection, complete link closure, upstream pin, and toolchain.

For Quiet Depths, select `cr_acos`, `cr_asin`, `cr_atan`, `cr_atan2`, `cr_cbrt`,
`cr_cos`, `cr_exp`, `cr_expm1`, `cr_hypot`, `cr_sin`, and `cr_tanh`. The selected
package agreed with the full package on 2,200,585 edge, representative, and
raw-bit comparisons. The two providers exported the same function signatures
for those kernels.

The selected Wasm bytes matched across independent Nix builds on Linux
x86-64, emulated Linux Arm64, and macOS Arm64. Linux Arm64 Node under
emulation also passed all 2,200,585 comparisons. The module's SHA-256 is
`27708011ad93b7b86ee7018796f966325a557588ca1b6296c7dc6cb2cf9ab908`.

| Artifact | Raw bytes | Gzip bytes on Linux |
| --- | ---: | ---: |
| Full scalar | 1,684,956 | 745,050 |
| Selected 11 kernels | 101,899 | 46,507 |

Node medians for a bearing calculation using `hypot`, `atan2`, `sin`, and
`cos`. Startup includes uncached compilation, instantiation, and the first
calculation. Warm timings use 8,192 operand pairs and identical results.

| Host | Full startup | Selected startup | Full warm | Selected warm |
| --- | ---: | ---: | ---: | ---: |
| Linux x86-64 | 5.75 ms | 0.87 ms | 325.9 ns | 319.1 ns |
| Apple M4 Max | 1.16 ms | 0.22 ms | 142.4 ns | 142.3 ns |

### Port order

[PLAN.md](../PLAN.md#core-math-coverage-in-priority-order) ordered the ports by
common use, available portable C, and qualification cost.

An assembly fast path in the source can coexist with an equivalent portable
branch. For example, upstream binary64 trig can use x86 `roundsd` or ARM
`frintn`. The Wasm patch selects Clang's `__builtin_roundeven`, which lowers
to `f64.nearest`. Standard Wasm has fixed nearest-even arithmetic and lacks
a scalar exact FMA instruction. The current build uses Zig's exact software
FMA. Some binary128 kernels read x86 MXCSR or fall back to C `fenv`. Those
paths need an explicit rounding and exception design on Wasm.

The pinned C compiler gives `long double` 113 significand bits on
`wasm32-freestanding`. That supports binary128 arithmetic through compiler
helpers. The x87 binary80 sources need an explicit 64-significand-bit
representation to retain their original precision.

For binary64 `acos` and `asin`, the port was measured against the unchanged
upstream portable C branch. The `f64.nearest` variants agreed bit for bit
on the benchmark's inputs and reduced the scalar module by 411 bytes.
Warmed Node medians on one pinned CPU were 64.2 → 60.6 ns for `acos` and
73.9 → 71.5 ns for `asin`. The retained package also passed the MPFR and
native reference checks. These timings use 8,192 reproducible inputs in
`[-1, 1]` and alternate between implementations.

For frequently used kernels, compare the existing portable branch and any
Wasm-specific equivalent on upstream assertions, warmed throughput, and code
size. The same test cases and result precision apply to every candidate.
Reserve low-demand ports that need a replacement for native assembly or
floating-point state for the last batch. Keep useful kernels eligible for an
earlier batch when an equivalent, qualified Wasm path exists.

## Primary references

- [CORE-MATH mission and function table](https://core-math.gitlabpages.inria.fr/)
- [Pinned upstream sources](https://gitlab.inria.fr/core-math/core-math/-/tree/2c5c3189da16e4942e4ccbb6dd35abc46a6abc8a)
- [WebAssembly numeric semantics](https://webassembly.github.io/spec/core/exec/numerics.html)
- [Zig 0.17.1 distribution](https://ziglang.org/download/)
- [MPFR manual](https://www.mpfr.org/mpfr-current/mpfr.html)

See the [batching runtime reference](batch-runtime.md) for the program syntax,
typed parameters, matrices, deterministic random streams, and worker templates.
