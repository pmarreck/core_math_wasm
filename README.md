# CORE-MATH Wasm

[![Mechatron Prime CI](https://img.shields.io/endpoint?url=https%3A%2F%2Fthelio-nixos.tail66c90.ts.net%2Fbadges%2Fcore_math_wasm.json&style=for-the-badge)](https://thelio-nixos.tail66c90.ts.net/mechatron-prime/)

**Run correctly rounded math in a browser or from the command line.**
Call [CORE-MATH](https://core-math.gitlabpages.inria.fr/) functions directly
or batch a calculation in [Worth](#worth) and reuse it across jobs. On one Linux CPU,
precompiled Wasm SIMD ran [128 covariance forecasts](docs/boundary-benchmark.md#eight-column-matrix-kernel)
in 8.5 ms versus 66.9 ms for JavaScript. For a quick check, find the
diagonal of a 3-by-4 rectangle.

```console
$ core-math-wasm --scalar cr_hypot 3 4
5
```

[Try the interactive math lab](https://pmarreck.github.io/core_math_wasm/README.html)
to plot a function, [run the CLI in your browser](https://pmarreck.github.io/core_math_wasm/README.html#terminal), or
[compare individual Wasm calls with a batched transform](https://pmarreck.github.io/core_math_wasm/README.html#benchmark).

From a checkout with Nix, run `nix run .#core-math-wasm -- --scalar cr_hypot 3 4`.
Integrating from an AI agent or a new Wasm host? Start with the
[integration guide](docs/llm-integration.md) or the [LLM index](llms.txt).

Build the interactive Elm README with `nix build .#pages` and serve the
`result` directory over HTTP. Both the root page and README.html run the
same optimized [Elm app](pages/elm/src/Main.elm). Elm manages the plots,
command form, history navigation and benchmark results. The plot prompt uses
Ghostty. Separate workers run the CLI and benchmark locally, so you can
cancel either one. The full `./test` includes Elm formatting, unit tests and
`elm-review`.

The plot prompt accepts up to 64 printable ASCII characters. Use Left, Right,
Home and End to move the cursor. Backspace deletes before it and Delete
removes the next character. Pasting inserts text without running it. Enter
submits the whole line. Up and Down recall the last 32 entries or restore
your draft. Reset clears the plot history.

The CLI shares the Node command parser and loads the full Wasm build on demand.
Choose a kernel or enter arguments such as `'{} sincos f. f.' 0.5` after the
fixed command. Use **Inputs** to paste stdin or select local files by name
(4 MiB each). Shell expansion and pipes are unavailable. You can save the
original stdout and stderr bytes, including UTF-16LE output.

## Worth

[Worth](docs/batch-runtime.md#language) is a bounded, Forth-like language for running a calculation inside
WebAssembly. Put operands before the operation. Here each `{}` takes the
next argument, `hypot` computes the diagonal, and `f.` returns the floating-point result.

```console
$ core-math-wasm '{} {} hypot f.' 8.0 15.0
17
```

Compile once and reuse the program with new inputs. Separate integer and
floating-point stacks, bounded loops and a total work limit keep execution
predictable. [Language reference](docs/batch-runtime.md#language)

## Covariance forecasts 7.9× as fast as native JavaScript on one CPU

One application thread ran **128 six-step, order-32 covariance forecasts in
8.5 ms** using precompiled Wasm SIMD. Native JavaScript took 66.9 ms. Each
forecast returns the full covariance matrix, observation variance, and
likelihood. The benchmark checks every result for exact equality.

| Serial execution path | Warmed median wall time |
| --- | ---: |
| Native JavaScript | 66.9 ms |
| Direct Wasm `cr_logf` and `cr_expf`, matrices in JavaScript | 67.0 ms |
| Precompiled Wasm, scalar matrix kernels | 26.0 ms |
| Precompiled Wasm, SIMD matrix kernels | **8.5 ms** |

Measured with one logical CPU available on an AMD Ryzen Threadripper 3990X,
Linux amd64, and Node 24.22.3. The timed runs include input staging and
output collection. The program is compiled once before timing.

```sh
./bm --case covariance_1 --seed 42
```

[Single-thread benchmark details and matrix-size sweep](docs/boundary-benchmark.md#eight-column-matrix-kernel)

The binary32 `sincos` export returned both values in 16.8 ns per angle on
this Linux host and 5.7 ns on Apple M4 Max. Separate Wasm sine and cosine
calls took 35.6 ns and 14.5 ns respectively. The results matched bit for bit.
[Paired sine and cosine measurements](docs/scalar-contract.md#binary32-two-input-and-paired-kernels).

## Direct math calls on game inputs

On inputs recorded from three Quiet Depths patrols, direct Wasm `hypot`
took **55.9 ns** per call versus **71.7 ns** for the game's compiled Elm
helper. Wasm `exp` took **36.8 ns** versus **41.8 ns**. These are warmed
single-CPU Linux medians. The optimized kernels preserved the previous
Wasm replay digests across all three patrols. Switching from Elm to
CORE-MATH can change exact replay digests. [Benchmark and M4 Max results](docs/boundary-benchmark.md#faster-binary64-hypot-and-exp)

## Rotate and translate resident points with Worth

A register frame lets Worth and JavaScript read and write the same Wasm
memory through typed columns. Load the `Float64Array` point columns `x`
and `y` once, compile the transform once, and update the pose as it changes.
Here `angle` is in radians, and `tx` and `ty` are the translation.
`wf64_6` and `wf64_7` write the two result columns.

```js
const frame = batch.registerFrame({lanes: x.length, banks: ['f64']});
const r = frame.registers;
r.rf64_0.set(x);
r.rf64_1.set(y);
const sincos = batch.compileDirect('$0 sincos f. f.', ['f64'], ['f64', 'f64']);
const transform = frame.compile(`
  rf64_2 rf64_0 rf64_4 fmul fadd rf64_1 rf64_5 fmul fsub wf64_6
  rf64_3 rf64_0 rf64_5 fmul fadd rf64_1 rf64_4 fmul fadd wf64_7
`, {uniform: ['rf64_2', 'rf64_3', 'rf64_4', 'rf64_5']});

const [sin, cos] = sincos(angle);
r.rf64_2[0] = tx;
r.rf64_3[0] = ty;
r.rf64_4[0] = cos;
r.rf64_5[0] = sin;
transform();
const {rf64_6: worldX, rf64_7: worldY} = r; // Live result views
```

The SIMD frame took **0.229 µs per pose** for 512 binary64 points on one
Linux CPU, **3.4× as fast as native JavaScript**. All five paths agreed
exactly. The warmed timings cover the transform and two output reads, with
trig coefficients already computed and frame inputs resident.

| 512 points | Time per pose |
| --- | ---: |
| Native JavaScript | 0.786 µs |
| Stack-only `compileDirect`, one call per point | 18.87 µs |
| Stack-only SIMD `compileRows`, copying columns | 0.862 µs |
| Scalar register frame | 0.445 µs |
| SIMD register frame | **0.229 µs** |

```sh
product=$(nix build .#batch-3d-simd --no-link --print-out-paths)
node examples/register-frame-pose.mjs "$product"
node examples/register-frame-pose.mjs "$product" --benchmark
```

Use `batch-3d` for runtimes without SIMD. The same frame program can run
one point at a time while keeping its direct access to memory.
[Runnable example](examples/register-frame-pose.mjs) · [Register API](docs/batch-runtime.md#run-worth-in-a-register-frame) · [Benchmark conditions and the Quiet Depths pilot](docs/boundary-benchmark.md#resident-register-frame-transforms)

For five-wave hull motion in Quiet Depths, paired `sincos` in a Worth
register frame cut a complete heave, pitch, and roll sample from **1.907 µs
to 0.851 µs** on one Linux CPU. All 384 poses matched the game's scalar
calculation bit for bit. [Benchmark and runnable wave example](docs/boundary-benchmark.md#five-wave-hull-response-with-paired-sine-and-cosine)

Pass `sum` when compiling a register frame to return column totals in the
same call. Each sum follows lane order. [Ordered sums](docs/batch-runtime.md#sum-resident-columns-in-order)

Register frames also support a lazy `if … else … then` per lane and use
the same CORE-MATH kernels as direct scalar calls. A chart-depth example
combines ordered trig, exponential attenuation, and a conditional shelf
blend. For 512 samples on one Linux CPU, the warmed frame took **169 µs**
against **206 µs** for individual CORE-MATH calls with bit-identical
results. Native JavaScript took **80 µs** and produced some different
low bits. [Runnable terrain benchmark](docs/boundary-benchmark.md#guarded-binary64-terrain-strips)

In Quiet Depths' complete sonar renderer, a 512-pixel line took **0.444 ms**
with resident chart stages, down from **2.102 ms** in warmed Chromium.
The replay matched all 43,008 compared pixel bytes.
[Replay workload and timings](docs/boundary-benchmark.md#complete-sonar-lines-with-resident-chart-programs)

## Scaling across Node workers

In a separate sweep of 256 forecasts, twelve Node workers took **10.2 ms**
versus **132.6 ms** for native JavaScript on the same machine.

| Execution path | Warmed median wall time |
| --- | ---: |
| Native JavaScript | 132.6 ms |
| Serial precompiled Wasm SIMD | 42.2 ms |
| Precompiled Wasm SIMD, one worker | 45.7 ms |
| Precompiled Wasm SIMD, twelve workers | **10.2 ms** |

The worker timings include dispatch, input staging, and output collection.
Template compilation and worker startup happen before timing. The twelve-worker
run used 75.9 ms of total CPU time versus 43.0 ms for serial SIMD.

```sh
./bm --case template_pool_1 --seed 42
./bm --case template_pool_12 --seed 42
```

The twelve-worker case requires twelve eligible logical CPUs. `./bm` prints
raw JSON and saves it alongside the Markdown table. The reported runs are
valid `UNBASELINED` observations, which return exit status 3. See the
[measurement notes](docs/boundary-benchmark.md#shared-template-across-node-workers).

## Command line

Use a qualified `cr_*` name to call a Wasm export directly or name the same
kernel inside a compiled program. Qualified program words infer the float
stack and report conflicts at compile time. Both commands below return
sine and cosine using binary32. [Qualified names and JavaScript binding](docs/batch-runtime.md#qualified-kernel-names)

```sh
./bin/linux-amd64/core-math-wasm --scalar cr_sincosf 0.5
./bin/linux-amd64/core-math-wasm '{0} cr_sincosf f. f.' 0.5
```

Direct exports such as `cm_add_f64` and `cm_div_i32` also handle basic
arithmetic. Call them through `--scalar` or import them from another Wasm
module. [Arithmetic exports and Roc binding](docs/scalar-contract.md#direct-arithmetic-exports)

```sh
./bin/linux-amd64/core-math-wasm --scalar cm_add_f64 1.25 2.5
```

Worth can label numeric results and write a separate diagnostic stream.

```sh
./bin/linux-amd64/core-math-wasm '"distance=" echo 3.0 4.0 cr_hypot f. >&2 "done\n" echo'
```

This prints `distance=5` to stdout and `done` to stderr. Quoted strings
default to UTF-8, and `utf16 textmode` uses UTF-16LE. [Worth strings and byte output](docs/batch-runtime.md#strings-and-byte-output)

Stop at an intermediate value with `dump`. The CLI shows both stacks and
any byte streams in a table. Add `--json` to inspect the same snapshot from a script.

```sh
./bin/linux-amd64/core-math-wasm '7 2.5 "before the check\n" echo dump'
```

[Dump stack programs and register frames](docs/batch-runtime.md#inspect-a-program-with-dump)

`printf` and `wprintf` interpolate stack values and leave them available for
further computation. This UTF-16LE example starts at 198 and counts down by
two across all 99 verses. [Formatting reference](docs/batch-runtime.md#formatted-output)

```sh
./bin/linux-amd64/core-math-wasm - < examples/utf16-bottles.worth > bottles.utf16
iconv -f UTF-16 -t UTF-8 bottles.utf16
```

```sh
./build --cli
./bin/linux-amd64/core-math-wasm '0 {0} repeat {1} add end .' 7 9  # 63
./bin/linux-amd64/core-math-wasm --json '{0} {1} div . {2} {3} fadd f.' 5 2 1.25 2.5
# {"values":[{"kind":"i64","value":"2"},{"kind":"f64","value":3.75}],"output":[]}
```

Quote the program. Separate words with spaces, tabs, or line breaks. `{0}`,
`{1}`, and so on select zero-based arguments, and successive `{}` tokens
take arguments starting at zero. Bare
integer arguments select `i64`, and arguments with a decimal point or exponent
select `f64`. `div` uses the integer stack and truncates toward zero. `fdiv`
uses the float stack, and `to_float` explicitly moves an integer there. Add
`nearest_even integer_rounding` at the start to opt into bankers' rounding
for `div` and `to_int`.
[Division examples for the CLI and ABI](docs/batch-runtime.md#division-in-the-cli-and-abi)

Use `: name ... ;` to define shorthand for a sequence of words. The compiler
expands the definitions wherever you use them. Parentheses hold free-form
comments, including stack effects such as `( n -- n-squared )`.

```sh
./bin/linux-amd64/core-math-wasm '
  : square ( n -- n-squared ) dup * ;
  : sum-of-squares ( a b -- a²+b² ) square swap square + ;
  ( Squared distance from the origin. )
  {0} {1} sum-of-squares .
' 3 4
# 25
```

See the [program-writing reference](docs/batch-runtime.md#language) for
definition rules, comments, and the supported words.

Compare two integers and emit the larger one. `??`, `::`, and `;;` stand for
`if`, `else`, and `then`.

```sh
./bin/linux-amd64/core-math-wasm '{0} {1} > ?? {0} :: {1} ;; .' 3 8
# 8
```

Comparisons push `-1` for true and `0` for false. The language also supports
bitwise operations, checked shifts and powers, and bounded loops.
[Boolean and control-flow reference](docs/batch-runtime.md#booleans-bitwise-words-and-integer-powers)

Programs default to `i64` integers and `f64` floats. Put `u32 f32 stacktypes`
at the beginning to use checked unsigned integers and binary32 arithmetic.
`i32 stacktypes` selects signed 32-bit integers with exact JavaScript number
arguments and results. You can set either stack on its own. The float stack also supports `b16`, `bf16`,
`b80`, and `b128` with exact bit-pattern arguments and results. [Stack type reference](docs/batch-runtime.md#program-stack-types).

Use `.` to emit an integer result and `f.` to emit a float. A program can emit
up to 65,536 values and must finish with both stacks empty. The CLI prints
one result per line. Use `--json` for a typed result array and any row-major
matrix output. JSON encodes `i64` and `u32` values as decimal strings to preserve all bits.
It also uses strings for `NaN`, infinities, and negative zero. `--data FILE`
accepts a JSON number array, and `-` reads from stdin in place of a filename
or the program. Run `core-math-wasm worth --help` for Worth examples and
seeded random inputs. `--about` shows the platform and build revision.

Use `--show-program` to inspect the program with placeholders resolved and
the inferred argument types on stderr. Result output stays on stdout.

```sh
./bin/linux-amd64/core-math-wasm --show-program '{0} {1} fdiv f.' 5.0 2.0
```

Compute the length and heading of a 2D vector in one program. The heading is
in radians and uses `atan2(y, x)`.

```sh
./bin/linux-amd64/core-math-wasm '{0} {1} hypot f. {1} {0} atan2 f.' 3.0 4.0
# 5
# 0.9272952180016122
```

Rotate two points, `(2, 1)` and `(1, 3)`, 90° counterclockwise. The input
contains a row-major rotation matrix followed by a matrix with one point
per column. Read the rotated points down the columns of `output`.

```sh
printf '%s\n' '[0,-1,1,0,2,1,1,3]' | \
  ./bin/linux-amd64/core-math-wasm --data - --json '0 4 2 2 2 matmul .'
# {"values":[{"kind":"i64","value":"4"}],"output":[-1,-3,2,1]}
```

Apply repeatable game spawn jitter around 100 ms. The triangular draw favors
small offsets, with a range of ±25 ms. Use an entity or event ID as `--stream`
to replay the same result even if jobs run in a different order.

```sh
./bin/linux-amd64/core-math-wasm --seed 42 --stream 7 \
  '{0} prng_triangular 0.5 fsub {1} fmul fadd f.' 0.1 0.05
# 0.09001187993283831 seconds
```

Use `nix run .#core-math-wasm -- --help` to invoke the same packaged CLI.

### Try the random generators

```sh
./bin/linux-amd64/core-math-wasm --seed 42 --stream 7 'prng f. prng f.'
# 0.05310940658772756
# 0.5473657907258048
head -c 32 /dev/zero | ./bin/linux-amd64/core-math-wasm --secure-seed - --stream 7 'csprng_normal12 f.'
# -0.8558998091598395
```

Each invocation starts from the supplied seed and stream. State lives inside
one Wasm run, where each draw advances it. An omitted `--seed` means zero,
including when `--stream` is present. Use `f.` to emit a floating-point draw
or `.` to emit one from `prng_bits` or `csprng_bits`. The examples above use fixed seeds
for replay. For unpredictability, give the CSPRNG 32 secret bytes, for example
from `/dev/urandom`. See [the RNG words and curves](docs/batch-runtime.md#seeded-random-words).

## WebAssembly library

Call `cm_sqrt64` or `cm_sqrt32` directly for a single square root. In Worth, `sqrt`
uses the program's current float precision, and `sqrt2` and `pi` push
constants already rounded to that precision.

```sh
./bin/linux-amd64/core-math-wasm --scalar cm_sqrt64 2
./bin/linux-amd64/core-math-wasm 'f32 stacktypes 2.0 sqrt f. sqrt2 f.'
```

For short Worth programs, `Batch.compileDirect` can compile the complete
expression to a Wasm function with a fixed result signature. Use `S>F`
or `s>f` to move a signed integer to the float stack. `F>S` and `f>s`
truncate toward zero. `to_int`, `>i`, and `>u` honor `integer_rounding`.
[Stack conversions](docs/batch-runtime.md#converting-between-stacks)
[JavaScript direct-call examples](docs/batch-runtime.md#compile-small-programs-to-a-direct-wasm-function)

Use `wrap_add`, `wrap_sub`, and `wrap_mul` for modular integer arithmetic.
For example, `u32 stacktypes 4294967295 2 wrap_add .` emits `1`.
[Binary-angle heading example](docs/batch-runtime.md#wrapping-integer-arithmetic)

`Batch.compileRows` applies a Worth expression to many independent points
with SIMD lanes and shared parameters such as a rotation's pivot and angle.
[Rotate a point cloud in Worth](docs/batch-runtime.md#apply-one-worth-program-to-many-rows)

For 8,192-point 3D rotations on one Linux CPU, SIMD rows took 3.11 ns per
point, compared with 4.21 ns for scalar rows and 92.64 ns for a direct call
per point. Timings include staging the inputs and copying the results.
[Run the rotation benchmark](docs/boundary-benchmark.md#batched-worth-rotations)

`nix build .#batch-3d` builds 3D Essentials for simulations and presentation.
`nix build .#batch-3d-world` builds the smaller binary64 simulation profile.
`nix build .#batch-deluxe` includes every kernel and stack type.
[Compare profiles and SIMD variants](docs/batch-runtime.md#choosing-kernels-and-rounding)

```sh
./build               # scalar, ReleaseFast
./build --safe        # scalar, ReleaseSafe
./build --batch       # bounded runtime, baseline Wasm
./build --batch-simd  # bounded runtime, standard Wasm SIMD
./build --batch-c-rounding # bounded runtime with C rounding for binary32
./test               # fresh numerical and runtime checks
./bm                 # raw JSON on stdout and a Markdown report under .evidence/
```

On a Linux amd64 builder with Nix's experimental `ca-derivations` feature
enabled, `./build --content-addressed` builds the ReleaseFast scalar package
at `.nix-out/wasm32-freestanding/ReleaseFastCA`. Nix hashes the compiled
payload before the packaging step stamps the Git revision. When a build
input changes but produces the same payload, Nix can reuse downstream
outputs in that store. Run `./test --content-addressed` to test that scalar
package with the full suite.

The import-free scalar module uses pinned upstream C sources and Zig 0.17.1.
It covers all 193 kernels at the pinned CORE-MATH revision.
[Build a source-selected scalar module](docs/scalar-contract.md#selective-scalar-packaging)
to ship only the kernels your application calls.
It exports all 42 binary32 and all 41 binary64 kernels in the pinned
CORE-MATH revision, including paired sine and cosine, the gamma family,
and angles scaled by π. The module
also exports `cm_fma32` and `cm_fma64`. The batch runtime uses binary64 by
default and selects matching binary32 kernels under `f32 stacktypes`.
`compound` is a binary32 word for computing `(1 + x)^y` in one operation.
One program can mix kernels at its stack precision and return several values.
Use `lib.mkBatch` to ship only the kernels your programs and direct calls need.
The optional C-rounding build lets each `f32` program choose one of four
rounding directions for its arithmetic and CORE-MATH calls. Compiled
templates can be reused across compatible builds and Node workers.
[Choose a batch build and rounding mode](docs/batch-runtime.md#choosing-kernels-and-rounding).
[Scalar C rounding and oracle coverage](docs/scalar-contract.md#standalone-c-rounding-for-binary32).
JavaScript hosts can use `loadBatchModule` to detect SIMD support and load
only the matching artifact. [Automatic SIMD selection](docs/batch-runtime.md#automatic-simd-selection).

```sh
# The same program returns a heading and distance from an east/north offset.
./bin/linux-amd64/core-math-wasm '{1} {0} atan2 f. {0} {1} hypot f.' 3.0 4.0
# 0.9272952180016122
# 5
```

Use `sinpi` and `cospi` for angles given as multiples of π.

```sh
./bin/linux-amd64/core-math-wasm '{0} sinpi f. {0} cospi f.' 0.5
# 1
# 0
```

All 43 binary16 and all 43 bfloat16 kernels from the pinned revision are
available. Both formats support `sqrt`, trig and inverse trig, `exp`,
`log`, `hypot`, and `pow` on their typed float stacks. They also
offer `cbrt`, `rsqrt`, `exp2`, `expm1`, `log1p`, `log2`, and `log10`,
as well as the hyperbolic functions and `sinpi`, `cospi`, and `tanpi`.
Both formats support paired `sincos`. Pass the binary16 encoding of 0.5
radians and emit sine and cosine in that order.

```sh
./bin/linux-amd64/core-math-wasm 'b16 stacktypes {0} sincos f. f.' 0x3800
# 0x37ac
# 0x3b05
```

The binary128 stack supports all 16 binary128 kernels at the pinned CORE-MATH
revision, including roots, Euclidean norm, growth and logarithmic functions,
and trigonometry. The CLI emits full IEEE encodings for exact transport.

```sh
./bin/linux-amd64/core-math-wasm 'b128 stacktypes 3.0 4.0 hypot f. 9.0 sqrt f.'
# 0x40014000000000000000000000000000
# 0x40008000000000000000000000000000
```

The binary80 stack supports all eight pinned binary80 kernels, including
roots, Euclidean magnitude, quadrant angles, exponentials, base-two logarithm,
and power. This program computes 120 periods of growth at 3.125% and emits
the exact binary80 result encoding.

```sh
./bin/linux-amd64/core-math-wasm 'b80 stacktypes 1.03125 120.0 pow f.'
# 0x4004a098a34fdbd590ed
```

On a warmed single thread, binary80 compound growth took 933 ns per result
in Wasm versus 3,917 ns in exact JavaScript BigInt on Linux x86-64, and
485 ns versus 1,094 ns on Apple M4 Max. Both implementations produced the
same binary80 bits. [Workload and correctness evidence](docs/scalar-contract.md#binary80-power).

This program
emits the square root of 4 and cosine of 0 as binary16 encodings.

```sh
./bin/linux-amd64/core-math-wasm 'b16 stacktypes {} sqrt f. 0x0000 cos f.' 0x4400
# 0x4000
# 0x3c00
```
With Node.js:

```js
import { readFileSync } from 'node:fs';
const bytes = readFileSync('.nix-out/wasm32-freestanding/ReleaseFast/lib/core-math.wasm');
const { instance } = await WebAssembly.instantiate(bytes, {});
const { cr_sincos, cm_sincos64_buffer, cr_atan2, memory } = instance.exports;
const offset = cm_sincos64_buffer();
const values = new DataView(memory.buffer, offset, 16);
const angle = cr_atan2(1, -1);
cr_sincos(angle, offset, offset + 8);
console.log([values.getFloat64(0, true), values.getFloat64(8, true)]);
// [0.7071067811865476, -0.7071067811865475]
```

The CLI equivalent is `core-math-wasm '1.0 -1.0 atan2 sincos f. f.'`.

The Wasm contract uses round-to-nearest, ties-to-even, with subnormals and signed
zero. The native C rounding environment can produce different result bits.
The suite compares actual Wasm result bits against independent MPFR results,
including upstream hard cases and FMA controls. The supported builder is Linux
amd64, with Node/V8 and Wasmtime as initial runtime targets.
[Numerical contract and native C comparison](docs/scalar-contract.md#native-c-compatibility)

The batching runtime compiles readable programs into reusable handles with
typed positional arguments. It has checked i64 and f64 stacks, guest-enforced
loop and work limits, row-major matrix operations, and seeded PRNG and CSPRNG
words. The SIMD module processes matrix columns in parallel while preserving
each result's rounding order. Find examples, limits and raw ABI details in
[the runtime reference](docs/batch-runtime.md).

## Parallel programs in Node.js

The packaged `TemplatePool` compiles one program, shares the compiled template
and runs independent argument sets on Node workers with private Wasm state.
Call `pool.run(jobs)` to collect typed result arrays and matrices in submission order.
The package includes TypeScript declarations. The
[worker pool reference](docs/batch-runtime.md#node-worker-pool) shows setup
and shutdown, and the [language reference](docs/batch-runtime.md#language)
lists each word and its stack effects. Each execution has 256 i64 cells,
256 f64 cells and a guest-enforced work budget.

Try the [tracking example](examples/track-observation.mjs) to match a noisy
position measurement to one of three moving objects. Each worker applies the
same compiled program to a track's state uncertainty. The example ranks the
tracks by likelihood. Each job returns `[observationVariance, likelihood]`
in its `values` array and the predicted covariance in `output`. With the
given inputs, `track-1` is the best match. Its observation variance is `17.25`
and its predicted covariance is `[17, 8, 8, 4]` in row-major order.

```sh
./build --batch-simd
nix develop --command node examples/track-observation.mjs
```

`./test` exercises the packaged Wasm, worker API and CLI.

### Rotate 3D point clouds and match them to observations

Each worker job rotates an object's landmarks, emits its ID and rotated
centroid as `[id, x, y, z]`, and returns a matrix of squared distances to
the observed points. The runnable example compares two orientations of a
small point cloud and shows that the quarter turn gives the lower match cost.

For 256 objects, twelve workers returned **1,024 typed values and 1,048,576
distance scores in 2.07 ms**, versus 4.49 ms for native JS and 4.14 ms for
serial Wasm SIMD. These are warmed wall-time medians on the machine above.

```sh
./build --batch-simd
nix develop --command node examples/rotate-point-clouds.mjs
./bm --case rotation_3d_12 --seed 42
```

Use `rotation_3d_1` for the one-worker comparison. Both cases check every
typed result and matrix element against native JS. [3D benchmark details](docs/boundary-benchmark.md#3d-point-cloud-registration)

### SIMD inside compiled programs

The SIMD build also pairs compatible independent floating-point expressions
in the program itself. For 32 calibrated residuals, the paired interpreter
ran **1.92× as fast on Linux amd64** and **2.16× on Apple M4 Max** as the
scalar interpreter using the same matrix SIMD settings. These measurements
use warm, pre-bound programs. [Benchmarks and compile costs](docs/boundary-benchmark.md#automatic-simd-pairing)

Nearest-even `f32` programs can pack four expressions at once. A 32-channel
calibration pipeline ran **2.64× as fast on Linux** and **3.77× on M4 Max**.
Each path read all 32 results. [Binary32 comparison](docs/boundary-benchmark.md#four-lane-binary32-packing)

```sh
./bm --case packing_f32_pipeline_1 --seed 42
```

The scalar pins, ABI, coverage, licenses and numerical limits are in
[the scalar contract](docs/scalar-contract.md). Benchmarks use the shared
profiling engine and preserve raw JSON alongside Markdown tables. See
[the benchmark notes](docs/boundary-benchmark.md) for scopes and reproduction.

See [INTENT.md](INTENT.md) for requirements and open choices, and
[PLAN.md](PLAN.md) for implementation work. Nix is the required build path.

This project is distributed under the [MIT License](LICENSE). Packaged Wasm
includes the upstream CORE-MATH, Zig, and musl notices.
