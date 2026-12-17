# Bounded batching runtime

Build the baseline with `./build --batch` or the standard Wasm SIMD variant
with `./build --batch-simd`. Both have the same ABI and require zero imports.
The baseline is useful when a host lacks SIMD support. A host can validate or
compile the SIMD module first and load the baseline if the SIMD module is
unsupported. `./build --batch-safe` provides a safety-checked baseline.

## Automatic SIMD selection

`loadBatchModule` probes fixed-width SIMD with a 32-byte Wasm module. It calls
only the loader for the compatible artifact and returns a compiled module for
`Batch` or `TemplatePool`. Keep the same kernel selection and rounding options
in both artifacts so the application can run the same programs on either one.

```js
import {Batch, loadBatchModule} from './batch.mjs';

const module = await loadBatchModule({
  simd: () => fetch('./batch-simd.wasm'),
  baseline: () => fetch('./batch.wasm'),
});
const batch = new Batch(module);
```

Serve both Wasm files as `application/wasm` for streaming compilation. For Node
or for a host with the bytes already available, return an `ArrayBuffer` or
typed array from the callbacks. You can omit `simd` if you ship a single
baseline file. Errors loading or compiling the chosen file reach the caller.
For a manual browser deployment, copy the package's `batch.mjs`,
`batch-abi.mjs`, `batch-direct.mjs`, and `batch-results.mjs` together and
serve them as JavaScript. Bundlers can follow the relative imports.

## Qualified kernel names

The pinned inventory gives each CORE-MATH kernel a unique `cr_*` name. Use
the same spelling for raw Wasm exports, `bindKernel`, `--scalar`, and program
words. For example, `cr_sinf` requires an `f32` float stack, while `cr_sin`
requires `f64`. Unqualified words such as `sin` use the program's float stack.

```sh
core-math-wasm --scalar cr_sincosf 0.5
core-math-wasm '{0} cr_sincosf f. f.' 0.5
core-math-wasm '{0} cr_sqrtf16 f.' 0x4400
```

All reachable qualified words must agree on the float stack. The compiler
checks both branches of a conditional and follows inline definitions used
by the program. Comments and unused definitions contribute no requirements.
With an explicit float type in `stacktypes`, the qualified names must match
it. With no explicit float type, the compiler infers it from the qualified
names. A source with only unqualified words keeps the `f64` default. The
integer stack is independent and defaults to `i64`.

`0.0 cr_sinf f. 0.0 cr_cos f.` fails to compile with a `type_conflict`
that names both kernels and their required types. `f64 stacktypes 0.0
cr_sinf f.` reports the mismatch with the prelude. Selected builds still
require each corresponding kernel to be linked.

For JavaScript, load the packaged `scalar.mjs` and `kernels.json`. Pass a
Wasm instance and the parsed inventory to `bindKernel`. For numeric kernels
with one result, `call` is the original Wasm export. Paired kernels return
`[sine, cosine]`. Binary16, bfloat16, binary80, and binary128 values use
`{kind, bits}` with a `bigint` payload. The CLI accepts those formats as
hexadecimal bit patterns in both modes.

```js
import {bindKernel} from './scalar.mjs';

const {call: sin} = bindKernel(instance, inventory, 'cr_sinf');
console.log(sin(0.5));

const evaluate = batch.callable('$0 cr_sinf f. $0 cr_cosf f.', ['auto-float']);
try {
  console.log(evaluate(0.5));
  console.log(evaluate(1));
} finally {
  evaluate.release();
}
```

`callable` compiles once and binds fresh arguments on every call. Use
`Batch.compile`, `bind`, and `run` directly for programs that take data,
seed options, or repeated calls with the same bound arguments. Schemas may
specify a concrete cell type or use `auto-float` and `auto-int` to request
the resolved stack type. `Batch.programTypes(handle)` reports those types.

### Compile small programs to a direct Wasm function

`Batch.compileDirect(source, inputTypes, resultTypes)` compiles a
straight-line Worth program to a typed Wasm function. It links used scalar
kernels from the same math instance. Each invocation crosses into Wasm
once and passes typed arguments without staging or decoding tagged cells.
For two results of the same floating-point type, the Wasm function writes to
a dedicated pair buffer. The JavaScript adapter copies that pair into a
fresh array. The entire numeric expression executes in Wasm.

```js
const squareRoot = batch.compileDirect('$0 sqrt f.', ['f64'], ['f64']);
const trace = batch.compileDirect(
  '$0 sqrt fdup f. sin fdup f. cos f.', ['f64'], ['f64', 'f64', 'f64'],
);
console.log(squareRoot(2)); // 1.4142135623730951
console.log(trace(2));     // [root, sin(root), cos(sin(root))]
```

Declare results in emission order. A single result is a scalar, multiple
results form an array, and zero results return `undefined`. Integer inputs
and results use `bigint` for `i64` and `u32`. Signed `i32` and floating-point
values use JavaScript `number`. The wrapper checks argument arity and types. The
compiler checks result types and requires empty stacks at the end. The
returned function lives as long as the caller holds it and uses no Worth
handle after compilation.

The JavaScript host selects fixed-arity wrappers for one to five `i32`
arguments, `i64` arguments, or floating-point arguments. The wrappers still
validate each argument, including the signed 64-bit range for `i64`.
Mixed integer and floating-point signatures use the general wrapper.

The direct compiler accepts up to 128 compiled instructions and 64 results.
It supports `f32` and `f64` literals and parameters, float arithmetic
(`fadd fsub fmul fdiv`), integer literals and parameters, stack duplication,
swapping and dropping, and result emission. Its kernels are `sqrt`,
`sin cos sincos tan asin acos atan atan2 atan2pi`, `cbrt hypot pow`, and
`exp expm1 tanh log log2 log10`. The qualified names select the same kernels.
It also supports the [float controls](#float-comparisons-remainder-and-rounding)
below and [checked conversions](#converting-between-stacks) between
`i64`, `i32`, or `u32` and `f64` or `f32`.
It also supports [wrapping integer arithmetic](#wrapping-integer-arithmetic),
signed `i32` comparisons, and checked `i32` `+`, `-`, `*`, and toward-zero `/`.
Use the baseline or SIMD build. Programs that need loops, wide floats, C
rounding, I/O, or additional checked integer words can use
`Batch.callable`. Unsupported direct programs report `not_lowerable`.
An incorrect declared result signature reports `result_shape`.

To compute sine and cosine together, use
`batch.compileDirect('$0 sincos f. f.', ['f64'], ['f64', 'f64'])`.
The function returns sine first and cosine second, with one call to the
paired CORE-MATH kernel inside Wasm.

`atan2` and `atan2pi` take `y x` in that order. `pow` takes
`base exponent`. A finite-input certification failure normally raises
`BatchError` with code `unresolved_rounding`, including for `pow`.
The `nan atan2_failure` prelude keeps NaN as a value for the angle words.
An ordinary domain NaN, such as `-2.0 0.5 pow`, still returns NaN.

### Float comparisons, remainder, and rounding

These words work in `f64` and `f32` programs, including
`Batch.compileDirect`, `Batch.callable`, and the CLI. They are available in
3D Essentials, 3D World for `f64`, and Deluxe.

| Words | Stack effect | Behavior |
|---|---|---|
| `f< f<= f> f>= f= f<>` | `( F: a b -- ) ( -- flag )` | IEEE comparisons, with `a` on the left. With either operand NaN, only `f<>` returns true. Both zero signs compare equal. |
| `fisnan fisfinite` | `( F: x -- ) ( -- flag )` | Test for NaN or for a finite value, respectively. |
| `fselect` | `( flag -- ) ( F: yes no -- value )` | Select `yes` for nonzero flags or `no` for zero. Both candidates are evaluated before selection. |
| `fmod` | `( F: dividend divisor -- remainder )` | Signed remainder after truncating the exact quotient toward zero, as in C `fmod` and JS `%`. A zero result keeps the dividend's sign. |
| `fmin fmax` | `( F: a b -- value )` | Propagate NaN. With two differently signed zeros, min returns negative zero and max returns positive zero. |
| `fneg fabs` | `( F: x -- value )` | Negate or take the absolute value. |
| `floor ceil ftrunc` | `( F: x -- rounded )` | Round toward negative infinity, positive infinity, or zero. |
| `fnearest fround` | `( F: x -- rounded )` | Round to nearest. `fnearest` breaks ties toward even. `fround` breaks ties toward positive infinity, as in JS `Math.round`. |

Flags are `0` for false and all bits set for true (`-1n` on the default
`i64` stack). Use `fselect` to choose a float or `select` to choose an integer.
All rounding words leave floats on the float stack and preserve the sign
of zero, including `-0.5 fround` producing negative zero. `fmod` returns
NaN for a zero divisor, an infinite dividend, or either operand NaN. A
finite dividend and an infinite divisor return the dividend. IEEE
nearest-quotient remainder is a separate operation.

For example, normalize a heading into a signed offset and return whether
it is negative. This computes the remainder and predicate inside one Wasm
call.

```js
const headingOffset = batch.compileDirect(
  '$0 360.0 fmod fdup f. 0.0 f< .', ['f64'], ['f64', 'i64'],
);
console.log(headingOffset(-370)); // [-10, -1n]
```

### Apply one Worth program to many rows

`Batch.compileRows(source, inputTypes, resultTypes, options)` compiles a
straight-line float expression to apply across independent rows. Pass one
typed array per varying argument and one number per argument listed in
`options.uniform`. Each output is a typed array in input-row order. Use a
single precision per program, `Float64Array` for f64 or `Float32Array` for f32.

For example, rotate a cloud of points around one pivot. The angle is in
radians and Worth computes its sine and cosine once.

```js
const xy = ['f64', 'f64'];
const sincos = batch.compileDirect('$0 sincos f. f.', ['f64'], xy);
const rotate = batch.compileRows(`
  ( x y center_x center_y cosine sine )
  $0 $2 fsub $4 fmul $1 $3 fsub $5 fmul fsub $2 fadd f.
  $0 $2 fsub $5 fmul $1 $3 fsub $4 fmul fadd $3 fadd f.
`, Array(6).fill('f64'), xy, {uniform: [2, 3, 4, 5]});

const [sine, cosine] = sincos(0.4);
const x = Float64Array.of(11, 10, 9);
const y = Float64Array.of(20, 21, 20);
const [rotatedX, rotatedY] = rotate(x.length, [x, y, 10, 20, cosine, sine]);
```

Use `rotate(count, inputs, outputColumns)` to reuse caller-owned output
arrays. Each array must cover at least `count` rows. The used output ranges
must be disjoint from each other and from the used input ranges. A negative
or noninteger row count fails. Zero rows produce empty columns or leave
provided output columns untouched.

Standard Wasm SIMD is selected when the engine supports it. Check
`rotate.lanes` for the selected width, or pass `simd: false` to compile a
scalar control. SIMD runs two f64 or four f32 rows in lockstep on one thread.
Each lane keeps the program's original operation order and the scalar path
handles the final partial vector. Programs support `fadd fsub fmul fdiv sqrt`,
float parameters and literals, `fdup fswap fdrop`, and `f.`. Each program
must declare at least one float result. Bound data, control flow, C rounding,
and imported kernels belong in the other Worth execution modes.

The JavaScript adapter stages columns and collects results in bounded chunks.
Each compiled function owns a fixed 64 KiB linear memory and can be called
serially for as long as the caller holds it. For digesting raw floats, use
the same NaN canonicalization as for other Wasm results.

### Run Worth in a register frame

`batch.registerFrame({lanes: 512})` allocates fixed Wasm memory and returns
typed-array views over it. `batch.registerFrame()` creates one lane.
Compile source once and call it when the registers have data.

```js
const frame = batch.registerFrame({lanes: 512});
const {rf64_0: x, rf64_1: y, rf64_2: sum} = frame.registers;
const add = frame.compile('rf64_0 rf64_1 fadd wf64_2');

x[17] = 3.5;
y[17] = 2;
add();
console.log(sum[17]); // 5.5
```

The frame exposes eight columns each for `rf32_0…rf32_7`,
`rf64_0…rf64_7`, and `ri64_0…ri64_7`. The corresponding JavaScript
views are `Float32Array`, `Float64Array`, and `BigInt64Array`. Worth
`r` words load the current lane's value and push it on the appropriate
stack. The corresponding `w` words pop that stack and write the slot.
For example, `rf64_2 2.0 fmul wf64_2` updates the sum in place. A later
read in the same program sees the updated value. Programs compiled on the
same frame see one another's stores.

Frame programs accept register access, numeric literals,
`fadd fsub fmul fdiv sqrt fneg fabs fmin fmax floor ceil ftrunc fnearest`,
float comparisons and classification, `fselect` and `select`, integer
`band bor bxor bnot` and `wrap_add wrap_sub wrap_mul`, and stack
duplication, swapping, and dropping.
Use `sin cos sincos tan asin acos atan exp expm1` for the linked CORE-MATH
kernels at the active precision. Paired `sincos` leaves cosine below sine.
For example, `rf64_0 sincos wf64_1 wf64_2` stores sine in column 1 and cosine
in column 2. The frame calls the paired CORE-MATH kernel once per lane using
a Wasm adapter. This works with f32 and f64 on providers with direct lowering
and the corresponding kernel.
`if … else … then` executes only the chosen arm for each lane. Arms that
continue must agree on the number of integer and float values. For a conditional
store with an empty alternative, write `if … else then`. A missing `else`
before `then` reports the closing token and its zero-based UTF-8 byte offset.
Start a program with `f32 stacktypes` to use the f32 bank. Each program has one float
precision and can also use the signed `i64` stack. Stores are the program's output and both
stacks must end empty. Compile-time checks reject unsupported instructions,
type mismatches, and stack underflow. Register words run in frame programs.

`frame.compile(source, {uniform: ['rf64_1']})` reads that register's
lane zero for every lane and rejects writes to it within the program.
The compiler uses standard Wasm SIMD when available and handles remaining
lanes with scalar code. For a kernel call inside a SIMD group, each lane
calls the scalar CORE-MATH kernel in order. Programs with branches and
programs mixing f32 and i64 use scalar lanes.
`add.lanes` reports the execution group width. Pass `simd: false` to
choose scalar execution. A frame holds 1–4096 lanes and runs synchronously
on little-endian JavaScript hosts. All banks are allocated by default.
Use `batch.registerFrame({lanes: 512, banks: ['f64']})` to allocate only
the f64 columns. Programs and uniform declarations must use allocated banks.

Read and write the views directly to keep data resident. The frame runs
in one parameterless Wasm call and leaves per-lane results in the columns.

#### Sum resident columns in order

Pass `sum` when compiling a frame program to return one to eight distinct
f64 column sums from the same call. For example, load the two vectors into
`rf64_0` and `rf64_1`, then compute their dot product with:

```js
const dot = frame.compile('rf64_0 rf64_1 fmul wf64_2', {sum: ['rf64_2']});
const [product] = dot();
```

The result array follows the order of the names in `sum`. Each accumulator
starts at positive zero and adds every lane in increasing lane order.
The fold reads the finished columns, including lanes an `if` left untouched.
It reads every physical lane even for a column declared `uniform` in the
program. The per-lane program still ends with both stacks empty and can
use SIMD. `dump` applies to frame programs compiled without `sum`.

## Choosing kernels and rounding

One program can use any linked kernel supported by its stack precision. For
example, a binary64 program can call `hypot`, `atan2`, and `sincos` in the same
run. The numeric type and the word select the kernel. The caller chooses which
Wasm module to load.

The Nix flake offers named packages with the same Worth host and Wasm batch
ABI. Choose the SIMD variant on an engine that supports standard WebAssembly
SIMD, or use the packaged `loadBatchModule` probe with the two variant URLs.

| Profile | Baseline Nix target | SIMD Nix target | Float stacks and linked kernels |
| --- | --- | --- | --- |
| 3D Essentials | `batch-3d` | `batch-3d-simd` | f32 and f64. Includes the World kernels plus `acos`, `tan`, `log`, `log2`, and `log10` for a shared simulation and presentation binding. |
| 3D World | `batch-3d-world` | `batch-3d-world-simd` | f64. Includes `sin`, `cos`, `sincos`, `asin`, `atan`, `atan2`, `hypot`, `cbrt`, `pow`, `exp`, `expm1`, and `tanh`. |
| Deluxe | `batch-deluxe` | `batch-deluxe-simd` | All six Worth float stacks and the full pinned CORE-MATH inventory. The `batch` and `batch-simd` names also select Deluxe. |

All three profiles support the `i64`, `i32`, and `u32` integer stacks and Wasm square
root. 3D Essentials supports the current shared game kernel binding used by
Quiet Depths. Use 3D World once the worker's loader requests only its
simulation kernels. Profiles report their exact kernel inventory and
`worthFloatStacks` in the package metadata.

Use `lib.mkBatch` with `preset = "3d-essentials"`, `"3d-world"`, or
`"deluxe"` to select a named profile for another Nix host. For a custom
build, pass `symbols` instead. Omitting both selects Deluxe.
The options `simd` and `cRounding` select standard Wasm SIMD and software C
rounding for binary32. They default to `true` and `false`, respectively.
The f64-only 3D World profile supports nearest-even rounding.

Set `directArithmetic = "stacks"` to expose the four `cm_{add,sub,mul,div}_TYPE`
operations for the profile's float stacks and for `i32`, `u32`, `i64`, and
`u64`. 3D Essentials exports these operations for `f32` and `f64`. 3D World
exports them for `f64`. With `directArithmetic = "all"`, the default, the
package exports arithmetic for all ten types. The package records the policy
as `directArithmetic` in `provenance.json`.

ReleaseFast Wasm binary sizes in bytes, measured with gzip level 9.

| Profile | Direct arithmetic | Raw bytes | Gzip bytes |
| --- | --- | ---: | ---: |
| 3D Essentials baseline | `all` | 627,088 | 238,352 |
| 3D Essentials SIMD | `all` | 648,142 | 243,041 |
| 3D Essentials SIMD | `stacks` | 633,791 | 237,713 |
| 3D World baseline | `all` | 452,736 | 179,739 |
| 3D World baseline | `stacks` | 438,128 | 174,066 |
| 3D World SIMD | `all` | 464,405 | 183,622 |

```nix
navigationMath = core-math-wasm.lib.mkBatch {
  inherit system;
  symbols = [ "cr_atan2" "cr_hypot" "cr_sincos" ];
};
```

In a source-selected build, compilation and template installation report
`unsupported_kernel` if a word needs a missing kernel, including in an
untaken branch. A disabled float stack reports `unsupported_stack_type`.
The module also exports its selected scalar kernels for direct
calls. Build with `lib.mkScalar` when the application only needs scalar calls.

Use `./build --batch-c-rounding` for the full build with all four C rounding
directions available to `f32` programs. The prelude accepts `nearest_even`,
`downward`, `upward`, or `toward_zero` before `c_rounding`. The choice is stored
in the compiled program and applies during each run. It governs binary32
CORE-MATH calls, `fadd`, `fsub`, `fmul`, `fdiv`, `sqrt`, `to_float`, and the
binary32 result conversion of `dot`. The binary64 matrix arithmetic and the
encoding of literals and arguments use nearest-even. The `integer_rounding`
prelude controls integer results independently.

```sh
./bin/linux-amd64/core-math-wasm --c-rounding \
  'f32 stacktypes downward c_rounding {0} sin f.' 9.313225746154785e-10
```

The standard batch module accepts nearest-even `f32` programs and reports
`unsupported_rounding` for a template or source program requiring a directed
mode. A compiled template can move between batch modules that support its
rounding mode and every kernel it calls. Each module validates the template
before installing it. [Scalar C rounding and oracle coverage](scalar-contract.md#standalone-c-rounding-for-binary32).

### Module size and program timing

A build that selects eight kernels across six float formats produced a 381 kB
Wasm file with SIMD and C rounding. The full C-rounding module was 1.98 MB.
The smaller build includes the selected kernel sources and their link
dependencies, along with the bounded program runtime. Both reserve the same
linear memory.

For a program that returns a heading and distance, the time from compiling
in-memory Wasm bytes to the first result fell from 13.69 ms to 7.53 ms on
Linux and from 3.72 ms to 2.66 ms on M4 Max. These are medians of eleven fresh
Node processes per module, excluding file I/O and Node startup. The Linux
processes were pinned to one logical CPU. Node used default CPU affinity on
macOS.

In a warmed single-thread comparison, each job computed 128 steps of a
binary32 noise-envelope recurrence, `state = log1p(hypot(state, noise))`.
The program version uses `$0 $1 repeat $2 hypot log1p end f.` with the same
arguments and result bits as the two scalar calls per step. The medians below
are per job, after eight warmup samples in each of three Node processes.

| Host and rounding mode | Direct Wasm calls | Prebound program | Bind and run |
| --- | ---: | ---: | ---: |
| Linux, nearest-even | 3.93 µs | 3.41 µs | 3.47 µs |
| M4 Max, nearest-even | 2.91 µs | 2.88 µs | 2.90 µs |
| Linux, upward | 44.75 µs | 44.98 µs | 44.83 µs |
| M4 Max, upward | 16.91 µs | 17.03 µs | 17.01 µs |

Linux used a Threadripper 3990X and Node 24.22.3. M4 Max used Node 24.21.0.
For one recurrence step, direct calls won on both hosts. For a workload
that benefits from SIMD inside the program, see the [covariance forecast
benchmark](boundary-benchmark.md#multi-step-covariance-forecast).

## JavaScript use

```js
import {readFileSync} from 'node:fs';
import {Batch} from './.nix-out/wasm32-freestanding/Batch/share/core-math/batch.mjs';

const bytes = readFileSync('.nix-out/wasm32-freestanding/Batch/lib/core-math.wasm');
const batch = new Batch(new WebAssembly.Module(bytes));
const program = batch.compile('0 $0 repeat $1 add end .', ['i64', 'i64']);
batch.bind(program, [7n, 9n]);
console.log(batch.run()); // [63n]
batch.bind(program, [3n, -4n]);
console.log(batch.run()); // [-12n]
batch.release(program);
```

A handle belongs to its `Batch` instance and is reusable until released.
Binding copies arguments and selects one active program per instance. Repeated
runs with the same binding skip source parsing and parameter marshaling. A raw
handle's numeric value is instance-local and may coincide with a handle in
another instance. The JavaScript wrapper checks ownership before passing a
handle to Wasm. Run instances serially. Use independent instances or deterministic
stream IDs when working concurrently.

The adjacent `batch.d.mts` declares the wrapper API for TypeScript callers.
The Node consumer exercised by `./test` and `./bm` is in
[`integration/sine.mts`](../integration/sine.mts).

## Node worker pool

```js
import {readFileSync} from 'node:fs';
import {TemplatePool} from './.nix-out/wasm32-freestanding/BatchSIMD/share/core-math/template-pool.mjs';

const bytes = readFileSync('.nix-out/wasm32-freestanding/BatchSIMD/lib/core-math.wasm');
const module = new WebAssembly.Module(bytes);
const pool = await TemplatePool.create(module, '0 $0 repeat $1 add end .', ['i64', 'i64'], {workers: 3});
try {
  const jobs = [{args: [7n, 9n]}, {args: [3n, -4n]}, {args: [12n, 7n]}];
  const results = await pool.run(jobs);
  console.log(results.map(result => result.values)); // [[63n], [-12n], [84n]]
} finally {
  await pool.close();
}
```

One pool owns one program template. The parent compiles the source once and
publishes its bytecode in a private `SharedArrayBuffer`. Workers receive the
same compiled `WebAssembly.Module` and bytecode buffer. Each validates and
installs the instructions once into its private Wasm instance. The bytecode
transport stays inside the running application and uses compatible batch builds.
Workers keep their arguments, stacks, matrix scratch, and RNG state private.
Node schedules blocks of independent jobs, and `await pool.run(jobs)` joins
them in submission order. A single Wasm job runs on one worker.

Each job takes optional `args`, `data`, `seed`, `stream`, and `secureSeed`
and returns a typed `values` array and a `Float64Array` named `output`. Ordinary input arrays
are copied by Node. Output buffers are transferred to the caller. Use a stable
logical `stream` for deterministic random work across different worker counts.
Pools support 1–32 workers and one active sweep of up to 256 jobs at a time.
A failed Wasm job rejects the sweep with a `TemplateJobError` containing its
zero-based `jobIndex` and guest status `code`. You can submit another sweep
after handling the error. `close()` waits for an active sweep and shuts down
the workers.

The packaged `template-pool.d.mts` declares `TemplateJob`, `TemplateResult`,
`TemplateJobError`, and `TemplatePool` for TypeScript. The [covariance program](../integration/covariance.forth)
and its [typed argument builder](../integration/covariance.mts) show how to
submit a different row-major input buffer per job and return the observation
variance and likelihood in `values`, alongside the final covariance matrix.
Use independent jobs with similar work for effective
load distribution. Pool creation includes worker startup and template
installation, so keep a pool alive between sweeps.

## Language

In Worth, separate words with ASCII spaces, tabs, carriage returns, or line feeds.
Quoted CLI programs and programs read from stdin can span multiple lines.
Built-in words recognize exact lowercase, uppercase, and initial-capital
spellings, such as `atan2`, `ATAN2`, and `Atan2`. Prelude directives, type
names, rounding modes, and Boolean literals follow the same rule. The
`atan2_failure` policy accepts exactly `nan`, `NAN`, and `NaN` for NaN.
Names you define use exact case. For example, `AtAn2` can be your own word
and `: Square ... ;` defines `Square` independently of `square`.
Use decimal literals with a point or exponent for finite floating-point values
and decimal integer literals for integers. The default types are f64 and i64.
Source supports literals,
positional parameters, built-in words, and inline definitions.

### Named constants

`pi` (π), `tau` (2π), `e` (Euler's number), `sqrt2` (√2),
`inv_sqrt2` (1/√2), `ln2` (ln 2), and `ln10` (ln 10) each push one
value onto the float stack. The compiler emits one nearest-even literal at
the stack's resolved precision, including inferred stack types and the
16-bit, binary80, and binary128 formats. This uses the same rounding as
decimal literals even when a program requests directed binary32 arithmetic.

```sh
core-math-wasm 'pi f. sqrt2 f.'
core-math-wasm 'b80 stacktypes 2.0 sqrt f. sqrt2 f.'
```

Use `nan`, `NaN`, or `NAN` to push a positive quiet NaN at the current
float precision. JavaScript callers can pass `NaN` as a numeric argument.
The CLI also accepts these spellings as `f32` or `f64` arguments and
prints numeric NaN results as `NaN`, or the string `"NaN"` in JSON. Short
and wide CLI arguments continue to use the exact hexadecimal ABI.
For raw-bit replay, canonicalize NaN at the point of serialization.
[Canonical float encodings](scalar-contract.md#abi-and-numeric-contract)

### Strings and byte output

A double-quoted string pushes its elements in reverse order and then pushes
its **encoded byte length** onto the integer stack. In `utf8 textmode` (the
default), each element is a byte. In `utf16 textmode`, each element is a
Unicode code point, and output encodes it as UTF-16LE. A supplementary code
point takes one stack cell and four encoded bytes. For example, `"AB" . . .`
emits `2`, `65`, and `66` in UTF-8 mode. `utf16 textmode "A🙂" . . .` emits
`6`, `65`, and `128578`. The empty string `""` pushes `0`.

`bom` pushes U+FEFF in UTF-16 mode and is ignored in UTF-8 mode. Use
`bom 2 echo` to emit one BOM at the start of a stream. `auto_bom` in the
prelude prefixes every UTF-16 string literal with U+FEFF and adds two to its
byte length. The BOM cell is directly beneath the length, so it is emitted
first. This also applies to an empty string and to a formatting string.
The default adds no BOM. Use an explicit `bom 2 echo` for a single BOM across
multiple writes.

Text mode applies to output and is independent of the source file encoding.
The CLI reads UTF-8 source or auto-detects UTF-16LE with a leading BOM on
stdin. Pass `--source-encoding=utf16le` when stdin is UTF-16LE without a BOM.
JavaScript passes a string to `Batch.compile()`. The raw ABI receives UTF-8
source. CLI argument placeholders inside quotes are literal text.

String escapes include `\\`, `\"`, `\'`, `\/`, `\0`, `\a`,
`\b`, `\t`, `\n`, `\v`, `\f`, and `\r`. Use `\xHH`, `\uHHHH`,
`\u{H…}` (one to six hex digits), or `\UHHHHHHHH` for Unicode code
points. An adjacent pair of `\uHHHH` escapes can encode a surrogate pair.
Hex escapes are encoded according to `textmode`. To emit arbitrary binary
bytes, push their integer values and a length.

`echo ( elementN … element1 byteLength -- )` appends encoded bytes in pop
order.
`>&2` or `fd2` selects stderr, and `>&1` or `fd1` selects stdout.
Each execution starts on stdout with both streams empty. The streams have
4,096 bytes of capacity by default. Set `stdoutBytes stderrBytes output_limits`
in the prelude to select capacities from 0 to 32,768 bytes each. Each appended
byte spends one work unit. A literal uses up to 255 elements because the
length takes one of the 256 integer stack cells. Overrunning a stream returns
`echo_limit`.
An unsuccessful run publishes no byte output.

```sh
core-math-wasm '"x=" echo 5 . "y=" echo 7 . >&2 "done\n" echo'
core-math-wasm 'utf16 textmode bom 2 echo "雪🙂\n" echo' > example.utf16
```

The plain CLI writes raw bytes. It interleaves stdout chunks with
numeric results in execution order. Plain `.` and `f.` results use the
selected encoding as well. With `--json`, nonempty stdout bytes
appear in `stdoutBase64` so stdout remains one JSON document. Stderr bytes
still go to stderr.

After `Batch.run()`, `byteOutput()` returns copies of any nonempty
`stdout` and `stderr` streams as `Uint8Array`s, or `undefined` when
both are empty. `stdoutWrites()` returns ordered `{beforeResult, bytes}`
chunks for clients that interleave stdout with numeric results.
Worker jobs return optional `stdout` and `stderr` arrays alongside
`values` and matrix `output`.

### Formatted output

Use `printf` in UTF-8 mode and `wprintf` in UTF-16 mode. The wrong word for
the mode raises `text_mode`. Either word pops the format string and then
reads interpolation arguments from the tops of the integer and floating
stacks. Each conversion reads the next argument from the relevant stack.
All interpolation values, including strings and dynamic widths, remain on
their stacks when the word finishes. Output goes to the selected stream.

| Conversions | Values read |
| --- | --- |
| `%d`, `%i`, `%u`, `%o`, `%x`, `%X` | Integer |
| `%f`, `%e`, `%g`, `%a` and their uppercase forms | Float |
| `%c` | Integer Unicode code point |
| `%s` | Worth string from the integer stack |
| `%%` | Literal percent sign |

Supported flags are `-`, `+`, space, `#`, and `0`. Width and precision support
decimal literals or `*`, which reads the next integer before the value.
Width and precision are limited to 256. For strings they apply to Unicode
code points. Floating-point formatting uses the pinned Wasm C library's
numeric conversions. Length modifiers, pointers, positional
arguments, and writes through `%n` are outside the supported grammar.

```sh
core-math-wasm 'utf16 textmode bom 2 echo 42 1.25 "value=%04d, reading=%.2f\n" wprintf drop fdrop' > labeled.utf16
core-math-wasm - < examples/utf16-bottles.worth > bottles.utf16
iconv -f UTF-16 -t UTF-8 bottles.utf16
```

### Comments and inline definitions

Text from `(` through the next `)` is a comment, even across lines. Write
any explanatory text there. The stack-effect convention shows inputs on
the left of `--` and outputs on the right, with the top of the stack at the
right of each list. The CLI ignores argument placeholders inside comments.
The comment and definition delimiters can touch adjacent words.

```forth
: square ( n -- n² ) dup * ;
: sum-of-squares ( a b -- a²+b² ) square swap square + ;
( Each instruction below uses the i64 stack. )
$0 $1 sum-of-squares .
```

Define each word at the top level before its first use. A definition can use
built-ins, literals, positional parameters, balanced control blocks,
and earlier definitions. Names start with an ASCII letter or `_` and can
contain letters, digits, `_`, or `-`. Choose a unique name outside the built-in
spellings and reserved prelude names. Nested declarations, forward references, and recursion
are syntax errors. An empty definition expands to zero instructions.

Compilation substitutes each use with its body. Source bytes include the
comments and definitions. The instruction and loop-nesting limits apply
to the expanded program. Worker templates carry the resulting instructions
and parameter schema, so a worker can run them with its own arguments.

### Parameters and stack words

Each `$0` through `$63` reads one position from the schema passed to `compile`
or `TemplatePool.create` and pushes it on that type's stack. Supply integer
arguments as JavaScript `bigint`s and f32/f64 arguments as JavaScript `number`s.
The wrapper binds JavaScript NaNs as canonical quiet NaNs.
For b16, bf16, b80, and b128, supply `{kind, bits}` with the encoded bits as
an unsigned `bigint`.
Every binding must match the schema's arity and selected types, including
positions the program never reads. Each run starts and must finish with both
stacks empty. A leftover value on either stack returns `final_shape`.

Stack effects are shown with the top on the right. Lower items stay in place.

| Words | Stack effect |
| --- | --- |
| `add sub mul div` or `+ - * /` | Integer `a b → result`, with `a` the left operand |
| `dup swap drop` | Integer `a → a a`, `a b → b a`, `a → empty` respectively |
| `.` | Pops one integer and appends it to the result array |
| `expect` | Integer `( actual expected -- actual )`. Requires equal values |
| `fadd fsub fmul fdiv` (aliases `f+ f- f* f/`) | Float `a b → result`, with `a` the left operand |
| `fdup fswap fdrop` | Float `a → a a`, `a b → b a`, `a → empty` respectively |
| `f.` | Pops one float and appends it to the result array |
| `to_float` | Pops one integer and pushes one float |
| `to_int` | Pops one float and pushes one integer |
| `sin32 cos32 exp32 log32` | Float `x → result` using a binary32 kernel |
| `sin cos tan` | Float `radians → result` at b16, bf16, f32, f64, or b128 precision. An uncertified b128 tangent result on finite input returns `unresolved_rounding` |
| `acos asin atan` | Float `x → radians` at b16, bf16, f32, f64, or b128 precision |
| `sinpi cospi tanpi` | Float `angle → result`, with the input in multiples of π, at b16, bf16, f32, or f64 precision |
| `asinpi acospi atanpi` | Float `x → angle`, with the result in multiples of π, at b16, bf16, f32, or f64 precision |
| `cbrt` | Float `x → result` using cube root at b16, bf16, f32, f64, b80, or b128 precision |
| `rsqrt` | Float `x → result` using reciprocal square root at b16, bf16, f32, f64, b80, or b128 precision |
| `sqrt` | Float `x → result` at b16, bf16, f32, f64, b80, or b128 precision |
| `hypot` | Float `x y → magnitude` at b16, bf16, f32, f64, b80, or b128 precision |
| `exp` | Float `x → result` at b16, bf16, f32, f64, b80, or b128 precision |
| `log` | Float `x → natural logarithm` at b16, bf16, f32, f64, or b128 precision |
| `exp2` | Float `x → result` at b16, bf16, f32, f64, b80, or b128 precision |
| `expm1 exp10` | Float `x → result` at b16, bf16, f32, f64, or b128 precision |
| `log2` | Float `x → result` at b16, bf16, f32, f64, or b80 precision |
| `log10 log1p` | Float `x → result` at b16, bf16, f32, or f64 precision |
| `acosh asinh atanh cosh sinh tanh` | Float `x → result` at the selected b16, bf16, f32, or f64 precision |
| `erf` | Float `x → result` at the selected b16, bf16, f32, or f64 precision |
| `erfc exp2m1 exp10m1 log2p1 log10p1` | Float `x → result` at the selected b16, bf16, f32, or f64 precision |
| `lgamma tgamma` | Float `x → result` at b16, bf16, f32, or f64 precision. `lgamma` returns the log of absolute gamma |
| `pow` | Float `base exponent → result` at the selected b16, bf16, f32, f64, or b80 precision. An uncertified f64 or b80 result on finite valid input returns `unresolved_rounding` |
| `compound` | Float `x y → (1 + x)^y` at b16, bf16, or f32 precision. An uncertified f32 result on finite valid input returns `unresolved_rounding` |
| `sincos` | Float `( radians -- cosine sine )` at b16, bf16, f32, or f64 precision |
| `atan2` | Float `y x → radians` at b16, bf16, f32, f64, b80, or b128 precision |
| `atan2pi` | Float `y x → angle` in multiples of π at b16, bf16, f32, or f64 precision |
| `repeat … end` | Pops one integer count and runs the body |
| `dot` | Pops three integers and pushes one float |
| `matmul` | Pops five integers and pushes the integer output element count |
| `prng_bits csprng_bits` | Push one integer draw |
| `prng csprng` and curve words | Push one float draw |

Integer arithmetic reports overflow and division by zero. By default `div` truncates
toward zero, so `5 2 div` returns `2` and `-5 2 div` returns `-2`. `fdiv`
uses Wasm nearest-even IEEE floating-point arithmetic, so `5.0 2.0 fdiv`
returns `2.5`. There is no implicit conversion between stacks. If the two
operands are on the float stack, `div` reports `underflow` when the integer
stack has fewer than two cells.

A word ending in `32` calls the binary32 kernel and moves its result to
the selected float stack.

### Converting between stacks

| Words | Conversion | Rounding rule |
| --- | --- | --- |
| `to_float`, `to_f`, `>f` | Pop the selected integer stack and push the selected float stack. | Round to the float stack's precision. |
| `S>F`, `s>f` | Pop a signed integer and push a float. | Same rule as `to_float` when the integer exceeds the float precision. |
| `to_int` | Pop a float and push onto the selected integer stack. | Honor `integer_rounding`. The default is toward zero. |
| `to_i`, `>i` | Pop a float and push a signed integer. | Honor `integer_rounding`. |
| `to_unsigned`, `to_u`, `>u` | Pop a float and push an unsigned integer. | Honor `integer_rounding`. |
| `F>S`, `f>s` | Pop a float and push a signed integer. | Always truncate toward zero. |

Explicit signed and unsigned words require the matching integer stack and
report `arg_type` otherwise. Float-to-integer words report `conversion`
for nonfinite inputs or rounded values outside the destination range.
Both Forth spellings are part of the floating-point extensions.
[Forth S>F](https://forth-standard.org/standard/float/StoF) · [Forth F>S](https://forth-standard.org/standard/float/FtoS)

```js
const convert = batch.compileDirect(
  'floor integer_rounding $0 F>S . $0 >i .', ['f64'], ['i64', 'i64'],
);
console.log(convert(-2.75)); // [-2n, -3n]
const fraction = batch.compileDirect(
  'u32 stacktypes $0 >f 4294967296.0 fdiv f.', ['u32'], ['f64'],
);
console.log(fraction(4294967295n)); // 0.9999999997671694
```

### Wrapping integer arithmetic

`wrap_add`, `wrap_sub`, and `wrap_mul` each have stack effect
`( a b -- result )`. They compute `a + b`, `a - b`, and `a * b`, keeping the
low 32 bits on `i32` or `u32` and the low 64 bits on `i64`. The signed
stacks read those bits as two's-complement values. Plain `+`, `-`, and `*`
still report `overflow` outside the active integer type's range.
`compileDirect` lowers each wrapping word to one Wasm integer arithmetic
instruction. Resident `i64` frames also support these words in SIMD groups.
[WebAssembly integer numerics](https://webassembly.github.io/spec/core/exec/numerics.html#op-iadd)

For a 32-bit binary angle (BAM), north is `0x00000000`, a quarter-turn is
`0x40000000`, and a half-turn is `0x80000000`. Store a negative turn step
as its `u32` bit pattern. Add the step to the heading, then subtract the
new heading from the target. Interpret the error bits as signed `i32` to
choose the shortest turn, with an exact half-turn taking the negative sign.

```js
const update = batch.compileDirect(
  'u32 stacktypes $0 $1 wrap_add dup . $2 swap wrap_sub .',
  ['u32', 'u32', 'u32'], ['u32', 'u32'],
);
const [heading, errorBits] = update(0xffffffffn, 2n, 0x80000001n);
console.log(heading, BigInt.asIntN(32, errorBits)); // 1n -2147483648n
```

An `i32` program can carry the same BAM bits through JavaScript numbers.
The steering error already has the signed representation, and `>>> 0`
reads the heading as an unsigned angle.

```js
const update = batch.compileDirect(
  'i32 stacktypes $0 $1 wrap_add dup . $2 swap wrap_sub .',
  ['i32', 'i32', 'i32'], ['i32', 'i32'],
);
const [heading, error] = update(0xffffffff | 0, 2, 0x80000001 | 0);
console.log(heading >>> 0, error); // 1 -2147483648
```

The same initial BAM heading and integer inputs reproduce the same heading
and error bits. A simulation migrating from floating-point headings should
keep its legacy path for replay compatibility. Converting a heading or a
floating-point yaw step to BAM quantizes it to multiples of `360° / 2³²`.
Choose and record the quantization rule for replays using BAM.

### Booleans, bitwise words, and integer powers

`false` pushes `0` and `true` pushes `-1`, with all 64 bits set. Comparisons
`<`, `>`, `<>` (alias `!=`), and `=` consume two signed i64 cells `( a b )`
and push one canonical flag. `0<>` (alias `0!=`) consumes any i64 and pushes
`true` when it is nonzero.

- `and` (`&&`), `or` (`||`), and `xor` (`^^`) consume two canonical flags.
  `not` (`!!`, `0=`) consumes one canonical flag and flips it. Any other
  operand value produces `boolean`. For an arbitrary integer zero comparison,
  use `0<> not`.
- `band` (`&`), `bor` (`|`), and `bxor` (`^`) consume two i64 cells and apply
  their operation to every bit. `bnot` (`!`) inverts the bits in one cell.
  Logical words produce the same result as their bitwise equivalents on
  canonical flags. The compiler can use the bitwise instruction directly
  when it can prove the inputs are canonical.
- `2*` doubles an i64. `2/` shifts right by one and preserves the sign, so
  `-3 2/` is `-2`. `<<` and `>>` consume `( value count )` with `0 ≤ count < 64`.
  Left shifts check the signed range, while right shifts preserve the sign.
- `**` consumes `( base exponent )`. The exponent must be nonnegative. The
  result is a checked i64, and `0 0 **` returns `1`. Each multiplication
  spends a unit of the job budget.

Stack underflow returns `underflow`. A full stack or a result outside the
signed i64 range returns `overflow`. Out-of-range shift counts return
`shift_range`, and negative exponents return `exponent_range`.

`expect` requires two integers and checks them for exact equality. On success
it drops the expected value and leaves the actual value on the stack. For
example, `6 7 * 42 expect .` emits `42`, and `2 3 < true expect .` checks
that the comparison succeeded and emits the true flag. Too few operands gives `underflow`.
A mismatch gives `expectation_failed` and discards all results from the run,
including values emitted before the check.

### Selection and control flow

`select` consumes `( yes no flag )` and pushes `yes` for a nonzero flag or
`no` for zero. `fselect` consumes the flag from the integer stack and
`( yes no )` from the float stack. It pushes the selected f64. Both candidates
are already on the stack when the selector runs.

`flag if ... else ... then` runs just one branch and consumes the flag. Zero
selects the `else` branch. Both branches are required, and either may be empty.
`?? ... :: ... ;;` is equivalent. These forms work at the top level or inside
an inline definition.

| Form | Execution |
| --- | --- |
| `count repeat ... end` or `count times ... end` | Pop the count and execute the body that many times. Use `times` for a counted loop directly inside a `while` body, where `repeat` closes the `while`. |
| `begin ... until` | Execute the body and pop a flag. A nonzero flag exits. |
| `begin ... while ... repeat` | Execute the guard and pop a flag at `while`. Zero exits. Nonzero executes the rest of the body and returns to the guard. |
| `limit start do ... loop` | Pop `start` and `limit`. Execute at `start`, then increment the index after each body. Exit when the new index equals `limit`. |
| `limit start do ... step +loop` | Pop a nonzero signed `step` after each body. Exit when the index crosses the boundary between `limit - 1` and `limit`. |

`i` pushes the current index of the innermost `do` loop, even inside a nested
branch or `begin` block. `do` enters its body even when `start` equals `limit`.
Index updates use 64-bit modular arithmetic. For example, `0 4 do i . -2 +loop`
emits `4`, `2`, and `0`. All these loops have the bounds below. The flag and
index conventions follow the [Forth standard for `IF`](https://forth-standard.org/standard/core/IF)
and [`+LOOP`](https://forth-standard.org/standard/core/PlusLOOP).

### Program stack types

Write `u32 f32 stacktypes` at the start of the source. Use one or both
types in either order. Use `i32` for signed 32-bit integers. You can also
declare `i64` and `f64` explicitly. An
omitted stack keeps its default type. If you use `integer_rounding`, either
directive may come first. Each stack's type applies throughout the program,
including definitions and loops, and travels with its compiled template.

```sh
./bin/linux-amd64/core-math-wasm --json 'u32 f32 stacktypes {0} true band . {1} sincos f. f.' 4294967295 0.0
# {"values":[{"kind":"u32","value":"4294967295"},{"kind":"f32","value":0},{"kind":"f32","value":1}],"output":[]}
```

Use `['u32', 'f32']` as the schema for those positional arguments in JS.
`u32` uses `0` through `4294967295`, checked arithmetic, unsigned comparisons,
and shift counts from 0 through 31. `true` sets every bit in the selected
type, so it emits `4294967295` with `u32` and `-1` with `i64`. `false` is zero
in both. `u32` loop indices wrap modulo 2³², and `+loop` steps are positive.
Matrix buffers and computation use f64. `dot` rounds the final result to
the float stack type. A `u32` matrix offset uses its signed 32-bit bit
pattern, so `4294967295` addresses element zero of the last matrix output.

`i32` accepts integers from `-2147483648` through `2147483647`, with signed
comparisons, checked arithmetic, signed right shifts, and shift counts
from 0 through 31. `true` is `-1`. In JavaScript, `i32` arguments and results
are exact `number` values. Use `batch.resultKinds()` after `run()` for a
mixed `i32` and float result array. Worker jobs for `i32` programs include
the same kinds alongside the values. The CLI emits `i32` values as numbers
with `--json`.

```sh
core-math-wasm --json 'i32 stacktypes {0} 1 wrap_add . -2 1 < .' 2147483647
# {"values":[{"kind":"i32","value":-2147483648},{"kind":"i32","value":-1}],"output":[]}
```

The `f32` interpreter rounds arithmetic to binary32. Source literals round
directly from decimal. Positional values arrive as JS numbers and round on
binding. The CLI parses positional decimal arguments as JS numbers before
binding. Uniform draws use the top 24 bits in `f32` programs and the top 53
in `f64` programs. `i32` and `u32` draws from `prng_bits` and `csprng_bits`
keep the low 32 bits. Automatic SIMD packing applies to `f64` and nearest-even `f32`.

`sincos` leaves cosine below sine, so `f. f.` emits sine first. It uses the
paired upstream kernel for `b16`, `bf16`, `f32`, and `f64`. The
selected precision also applies to `atan2` and `atan2pi`.

Use `b16` for IEEE binary16, `bf16` for bfloat16, `b80` for extended
binary80, or `b128` for IEEE binary128. The stack stores the exact encoding.
Arithmetic rounds to the selected format after each operation. Decimal
literals round directly to the selected type. Hexadecimal literals enter the
bit pattern directly, including signed zeros, infinities, and NaN payloads.
Use four hex digits for b16 and bf16, 20 for b80, and 32 for b128. Binary80
accepts canonical encodings, with its explicit integer bit matching the
exponent class. The CLI uses the hexadecimal form for these types' positional
arguments and emitted results. JavaScript and worker calls use objects such
as `{kind: 'b16', bits: 0x3c00n}` for both arguments and results.

```sh
./bin/linux-amd64/core-math-wasm --json 'b16 stacktypes {0} 3.0 fdiv f. 0x8000 f.' 0x3c00
# {"values":[{"kind":"b16","value":"0x3555"},{"kind":"b16","value":"0x8000"}],"output":[]}
./bin/linux-amd64/core-math-wasm 'b128 stacktypes {0} 1.0 fsub f.' 0x3fff0000000000000000000000000001
# 0x3f8f0000000000000000000000000000
```

All 65,536 bit patterns for each 16-bit format round-tripped through packaged Wasm.
We also checked 32,768 arithmetic results per format against independent
packing routines, alongside decimal rounding and worker tests in `./test`.

Uniform draws use 11 bits in b16 and 8 bits in bf16. The associated curves
combine those draws in binary64 before rounding the result to the stack type.
Binary80 and binary128 uniform draws use all 64 random bits. Their curves use
the selected precision. Both extended formats use software arithmetic in Wasm.
The runtime rounds wide products and quotients from exact significands.
This avoids precision errors observed in the pinned compiler's Wasm helpers.
The packaged runtime matched MPFR on 19,008 arithmetic cases per wide format,
including subnormals, overflow, signed zeros, infinities, and NaNs.
The `32`-suffixed words use their named binary32 kernels. The word table
lists which stack types the precision-selected kernels accept. A kernel
reports `arg_type` when it lacks a matching stack type. Other integer types
remain open.

### `atan2` and `atan2pi` failure policy

The `error atan2_failure` prelude is the default. If binary64 `atan2` or
`atan2pi`, or binary80 `atan2`, cannot certify rounding for two finite
operands, the job reports `unresolved_rounding` and discards its results.
An existing worker pool can run another sweep.
Use `nan atan2_failure` in the prelude to let the job continue with a NaN
on the float stack. Both modes propagate NaN from NaN inputs. Put the policy,
`stacktypes`, and `integer_rounding` before the body, in any order. Use each
directive at most once. [Scalar `atan2` contract](scalar-contract.md#binary64-atan2).

### Widened integer intermediates

`*/` takes `( value multiplier divisor -- quotient )`. It divides the
exact product and applies the program's `integer_rounding` to the quotient.
When the product exceeds the stack type's range, the calculation uses twice
the cell width. Thus `9223372036854775807 2 2 */ .` emits
`9223372036854775807` with the default i64 stack.

`*/mod` leaves `remainder quotient` on the stack. The remainder is the
exact difference `value × multiplier − quotient × divisor`. Both words
return `divide_zero` for a zero divisor. Either result outside the stack
type gives `overflow`, including a negative remainder on `u32` when the
quotient rounds up.

Compute 8.25% of 1,999 cents and emit the rounded tax, then the difference
in ten-thousandths of a cent.

```sh
./bin/linux-amd64/core-math-wasm 'nearest_even integer_rounding {0} {1} 10000 */mod . .' 1999 825
# 165
# -825
```

In a warmed Linux amd64 benchmark with Node 24.22.3, 262,144 precompiled
calculations took a median of 7.34 ms with `*/` on amounts that fit without
widening and 8.45 ms with separate multiply and divide. An input that
required the widened product took 13.36 ms with `*/`. Each sample used
one calling thread, and the results were checked against BigInt arithmetic.

[Forth `*/`](https://forth-standard.org/standard/core/TimesDiv)
and [Forth `*/MOD`](https://forth-standard.org/standard/core/TimesDivMOD).

### Automatic SIMD pairing

The SIMD build recognizes adjacent, independent floating-point expressions
with the same sequence of operations. Each expression must produce one
`f.` result from its own literals or float parameters. The compiler groups
compatible loads, `fadd`, `fsub`, `fmul`, `fdiv`, and `fdup` into two `f64`
lanes or four `f32` lanes. The interpreter keeps the intermediate results
in those lanes and emits the original scalar values in order. The planner
examines blocks up to 31 instructions per expression, with up to seven
temporary cells. Directed `f32` rounding uses the scalar interpreter.

```forth
$0 1.25 fmul 0.25 fadd $1 fsub fdup fmul f.
$2 1.10 fmul 0.25 fadd $3 fsub fdup fmul f.
```

This produces two calibrated squared residuals. The two gains and all four
arguments can differ between lanes. Short expressions with one arithmetic
operation use a specialized path. The general SIMD path handles longer
expressions. Loop instructions, changes to externally live stack values, and
incompatible operations separate groups. Leftover expressions run through the
scalar interpreter. Packing preserves each lane's operation order, leaves the
scalar work charges intact, and uses scalar execution when a group would
cross a stack, result, or work limit. The runtime rebuilds its private pairing
plan when it installs a template. [Benchmark results](boundary-benchmark.md#automatic-simd-pairing).

This binary32 program applies a gain to four independent channels. Bind each
parameter as `f32`.

```forth
f32 stacktypes
$0 1.25 fmul f. $1 1.25 fmul f.
$2 1.25 fmul f. $3 1.25 fmul f.
```

In a counted `repeat … end`, the SIMD build also recognizes two independent
updates to the top two f64 cells. The body loads a literal or f64 parameter,
performs `fadd`, `fsub`, `fmul`, or `fdiv`, and uses `fswap` to expose the
other cell. It repeats that sequence with the same arithmetic word and
ends with a second `fswap`. The two cells keep their order and each lane
rounds at every iteration. The loop charges the original guest work budget.
When a stack or work limit could be hit, the interpreter reports the original
error. See the [movement example](boundary-benchmark.md#two-loop-carried-coordinates).

### Emitting results

`.` and `f.` append values to the same array in execution order. They take
values from the integer and float stacks respectively. Either word reports
`underflow` when its stack is empty. Use `drop` or `fdrop` to discard a value.
A successful program can emit zero values, for example when the caller only
needs the last matrix. Any run error, including leftover stack values, discards
the entire emitted array and matrix output.

```sh
./bin/linux-amd64/core-math-wasm --json '{0} {1} div . {2} {3} fdiv f.' 5 2 5.0 2.0
# {"values":[{"kind":"i64","value":"2"},{"kind":"f64","value":2.5}],"output":[]}
./bin/linux-amd64/core-math-wasm '3 repeat 7 . end'
# 7
# 7
# 7
```

`Batch.run()` returns the emitted array as JavaScript `bigint`, `number`, and
typed float-bit objects. The CLI prints one value per line. With `--json`, it returns typed
entries in `values` and the last matrix in `output`.

### Inspect a program with `dump`

`dump` ends execution at the point it is reached and succeeds with either
stack occupied. Both stacks appear in bottom-to-top order. Values already
emitted with `.` or `f.` and binary output written to either stream are
still available. If the program skips `dump`, it follows the normal rules
for empty stacks and result emission.

```sh
core-math-wasm '7 2.5 "before the check\n" echo >&2 "diagnostic" echo dump'
core-math-wasm --json '7 2.5 "before the check\n" echo dump'
core-math-wasm --register-frame '7 wi64_0 2.5 wf64_0 rf64_0 dump'
```

The CLI prints a table with colored headings on a terminal. Byte streams
appear as hexadecimal rows. `--json` gives typed stacks and Base64 streams
inside the `dump` field. The CLI snapshot contains the stream contents in
the table or JSON, so binary bytes remain inspectable in a text terminal.
Set `NO_COLOR` to disable the ANSI styling.
`--register-frame` runs one lane and lists its register names and values in
the table. Initialize its registers in the program.

In JavaScript, `batch.run()` and `batch.callable()` keep the emitted values
as an array. Read `results.dump` for the optional snapshot. Worker jobs
expose it as `result.dump` on each job result. Stacks, byte streams, and
register columns in a snapshot keep their values across subsequent runs.
Use the interpreter for stack programs with `dump`.

For a register frame, a program containing `dump` runs in scalar lanes in
ascending order. The first lane that reaches it ends that frame invocation.
`run()` returns that lane number, its stack values, and copies of all
allocated register columns, including writes that already happened.
Untaken guards allow the other lanes to continue. A run that skips every
`dump` returns `undefined`.

```js
const frame = batch.registerFrame({lanes: 3, banks: ['f64']});
frame.registers.rf64_0.set([5, -2, 4]);
const check = frame.compile('rf64_0 0.0 f< if rf64_0 dump else rf64_0 wf64_1 then');
const report = check();
console.log(report.lane, report.floats, report.registers.rf64_1); // 1 [-2] [5, 0, 0]
```

### Division in the CLI and ABI

```sh
./bin/linux-amd64/core-math-wasm --json '{0} {1} div .' 5 2
# {"values":[{"kind":"i64","value":"2"}],"output":[]}
./bin/linux-amd64/core-math-wasm --json '{0} {1} fdiv f.' 5.0 2.0
# {"values":[{"kind":"f64","value":2.5}],"output":[]}
./bin/linux-amd64/core-math-wasm --json '{0} to_float {1} to_float fdiv f.' 5 2
# {"values":[{"kind":"f64","value":2.5}],"output":[]}
```

In the raw ABI, compile `$0 $1 div .` with parameter kinds `[1, 1]` and bind
the i64 payloads for `5` and `2`. The result kind is `1` and the result bits
are `0x0000000000000002`. Compile `$0 $1 fdiv f.` with kinds `[2, 2]` and bind
the f64 payloads for `5.0` and `2.0`. The result kind is `2` and the result
bits are `0x4004000000000000`, the IEEE representation of `2.5`.

### Configuring integer rounding

Start a program with `MODE integer_rounding` to select how `div` (including `/`)
and `to_int` round. This setting applies to the whole program, including inline
definitions. The compiler resolves those words when compiling the
program. The resulting worker template carries the selected instructions,
and each run executes them with the same semantics. This applies to integer
results. Floating-point arithmetic and CORE-MATH calls still use the
[Wasm floating-point contract](scalar-contract.md#abi-and-numeric-contract).

| Mode | Integer result of `5 / 2` | `-5 / 2` | `7 / 2` |
| --- | ---: | ---: | ---: |
| `toward_zero` (default) | 2 | -2 | 3 |
| `floor` | 2 | -3 | 3 |
| `ceil` | 3 | -2 | 4 |
| `nearest_even` (bankers' rounding) | 2 | -2 | 4 |

```sh
./bin/linux-amd64/core-math-wasm 'nearest_even integer_rounding {0} {1} div .' 7 2
# 4
./bin/linux-amd64/core-math-wasm 'floor integer_rounding {0} to_int .' -2.5
# -3
```

Use `div_floor`, `div_ceil`, `div_nearest_even`, `to_int_floor`, `to_int_ceil`,
or `to_int_nearest_even` to name a rule at the individual operation. Division
uses the exact i64 operands throughout. The default `div` path uses a
truncating divide. The other modes can also examine the remainder. Rounding
selection leaves the cell types, stack limits and work budget in place.
Existing programs using `integer_rounding MODE` remain accepted.

## Limits and termination

| Resource | Limit |
| --- | ---: |
| Source | 64 KiB |
| Compiled instructions | 4,096 per template after expansion |
| Live compiled handles | 8 per Wasm instance |
| Positional arguments | 64 per template |
| Stack capacity | 256 i64 cells and 256 f64 cells per execution |
| Nested control blocks | 16 |
| Iterations per loop entry | At most 65,536 |
| Emitted i64 and f64 values | 0–65,536 combined per execution |
| Work budget | 1,000,000 units per execution |
| Matrix input and output | 8,192 input and 4,096 output f64 values |
| Binary stdout and stderr | 4,096 bytes per stream by default, configurable up to 32,768 |
| Wasm linear memory | Fixed 65 pages (4,160 KiB) per batch instance |

Stack capacity is fixed in the shipped Wasm. Changing it requires changing
`max_stack` in [the guest limits](../src/batch/program.zig) and rebuilding
with a Wasm native stack budget that fits the larger VM frame. `workers`
controls how many independent executions can run concurrently.

Counted `repeat` consumes its count on entry. Zero skips the body, and a
negative or oversized count returns `loop_limit`. Every loop uses a private
guest counter. Continuing past 65,536 iterations or supplying a zero `+loop`
step returns `loop_limit`. Source compilation and template installation both
validate control block nesting and derive every jump target.

The emission limit equals the per-loop iteration limit, so a single loop can
emit once per iteration at its maximum count. The output limit is cumulative
across loops and words. An extra emission returns `result_limit`. The result
buffer reserves 1 MiB of the instance's fixed memory.

Every instruction, including every executed `end`, spends one unit from the
same job budget. Matrix terms, random draws, formatted input bytes, and
appended output bytes consume additional units.
Nested loops that stay within their own count limits can still hit the shared
budget and return `work_limit`. This bounds guest execution regardless of
worker scheduling. Host startup, message traffic and OS scheduling affect
wall-clock time.

For example, `65536 repeat 65536 repeat end end` validates both individual
counts. If it ran to completion it would execute over four billion inner
iterations. The guest returns `work_limit` after spending one million units
across both loops. A program nested 17 levels deep is rejected at compile
time with `nesting`.

`./test` exercises the packaged guest directly and through the worker pool.
It checks the separate stack capacities at 256 and 257 cells, zero and maximum
loop counts, out-of-range counts, nested loops that exceed the work budget,
and recovery when a job fails. It also compares the full ordered covariance
results with the native implementation and verifies seeded replay across
different job-to-worker assignments.

## Matrices

Stage up to 8192 f64 elements with `setData` and pass the returned length to
`run({dataLength})`. Offsets count elements. A nonnegative offset reads staged
input. Negative offsets address the latest intermediate matrix, with `-1` for
its first element. A matrix result is copied to the output buffer after a
successful run. A failed run publishes an output length of zero.

- `a b length dot` consumes three integers and pushes an f64 dot product. Length
  can be zero and is capped at 4096 elements.
- `a b rows inner cols matmul` consumes five integers and pushes the output
  element count. Shapes are rows×inner and inner×cols in row-major order.
  Each dimension is 1 through 64. Retrieve the result with `output()`.
  Drop the count to continue computing with the temporary result.

Both kernels start each sum at +0 and add products in ascending input order
with separate multiplication and addition. Dot charges one unit per product.
Matrix multiplication charges one unit per product and one per output element.
Square 2×2, 3×3 and 4×4 cases have unrolled kernels. The SIMD variant handles
independent columns in f64 pairs and uses four pairs at a time for matrices
with at least 16 output columns. Remaining columns use pairs followed by a
scalar tail for an odd column count.
This keeps the order of each sum, including cases where reassociation would
change the answer.

## Seeded random words

The generator and curve contracts below define replay version 1. Each run
initializes its own streams lazily. Draws advance guest-local state, which
ends with that run. The CLI starts a new run on every invocation. `seed` and `stream` are u64
bit patterns represented by JavaScript BigInts. Use a stable logical work ID
as the stream number to reproduce a run independently of worker scheduling.

- `prng_bits` uses xoshiro256++ seeded by SplitMix64. Stream zero uses the
  given seed. Other streams XOR it with the first SplitMix64 output for the
  stream ID before expanding that seed. `prng` maps the top 53 bits to [0,1).
- `csprng_bits` requires an explicit 32-byte `secureSeed`. A BLAKE3 KDF derives
  a keyed XOF over the empty message. Stream zero reproduces the raw byte stream
  of the sibling random project's v1 DRBG. Consecutive eight-byte draws are
  big-endian. A nonzero stream appends the literal
  `core-math-wasm substream v1` and an eight-byte big-endian stream ID to the
  seed input for domain separation. `csprng` also maps the top 53 bits to [0,1).
- Both `*_bits` words push the signed i64 interpretation of all 64 bits. Use
  `BigInt.asUintN(64, bits)` to read the unsigned value in JavaScript.
- Both generator families offer `*_triangular` (mean of two uniforms),
  `*_beta22` (median of three), `*_normal12` (sum of twelve minus six, a
  bounded normal approximation), and `*_exp` (unit-rate exponential with
  a 24-bit input grid and the qualified binary32 log kernel).

The curve words consume fixed draw counts. They are separately defined for
this library. The sibling project's fixed-point Ziggurat, parameterized beta
and other distribution streams are separate algorithms. CSPRNG use for
unpredictability requires a high-entropy secret seed supplied by the caller.
A public seed is suitable for replay. Reusing a seed and stream repeats the
same bytes, so use distinct stream IDs when a protocol requires fresh output.
The runtime wipes staged seed bytes and initialized BLAKE3 state after a run.
The host owns the memory and the input seed.

### RNG continuation proposal

An optional ABI state record could accompany a successful run's emitted
values. Record the format and generator versions, logical stream, and the
xoshiro256++ generator's four state words when the fast generator was used.
For the CSPRNG, record the byte offset of the next raw BLAKE3 draw. The caller
supplies the original secret seed when resuming. A byte offset lets the guest
seek directly even when a distribution consumed several raw draws per value.

The CLI could write one versioned JSON record to stderr with `--state` and
read it back with `--resume FILE`. Use decimal strings or hexadecimal words
for exact 64-bit fields. Keep the numerical results on stdout and publish
state only after a successful run. A split-run check can compare the combined
outputs with one uninterrupted run, including jobs that use both generators.

## Raw Wasm ABI

`batch_buffer(i)` returns a byte offset in the exported fixed memory.
Regions 0 through 6 contain source or template bytes (69708), schema or argument kind
bytes (64), little-endian argument payloads (64 × u64), input data
(8192 × f64), seed bytes (32), matrix output (4096 × f64), and emitted results
(65536 × 16 bytes), respectively.
Regions 7 and 8 contain the high u64 words of wide arguments and wide results
at the same indices as their low words. Each region is little-endian.
Region 9 contains seven u32s of compile metadata. The first holds the
stack-type bits after a successful source compile. Bit 8 selects `i32`
and bits 0–7 hold the base stack and mode flags. The other six
hold two records of source byte offset, byte length, and cell kind on a
`type_conflict`. A second length of zero describes the explicit stack type.
Cell kind 1 is i64, 2 is f64, 3 is u32, 4 is f32, 5 is b16, 6 is bf16, 7 is b80,
8 is b128, and 9 is i32.
On `syntax`, the first record kind is 1 for an unrecognized token or 2 for
an invalid or missing `textmode` directive. Kind 2 uses the second record
for the encoding name and a first length of zero for a missing directive.
Kind 3 identifies a closing `then` or its alias with a missing `else`.
Regions 10 and 11 hold the stdout and stderr bytes. Read `batch_byte_counts()`
as a packed u32 with stdout length in bits 0–15 and stderr length in bits
16–31. Region 12 holds one little-endian u32 for every emitted stdout byte.
It gives the number of typed results already emitted before that byte.
Kinds 3 through 6 and 9 store their bits at the low end of the payload and require
the unused high bits to be zero. Use only designated staging ranges.
The raw memory export is for a cooperating host. Treat the compiled program
source, argument values and dimensions as untrusted at the guest boundary.

`batch_compile(sourceBytes, argc)` accepts up to 65536 source bytes and returns
a nonzero instance-local handle or zero. Read `batch_status()` on failure.
Source schema tags 254 and 255 request the program's integer and float
stack types, respectively. A successful compile writes concrete tags back to
region 1. Use concrete kinds for argument binding and template transport.
`batch_export_template(handle)` writes
compiled bytes to region 0 and returns the length. `batch_install_template(len)`
validates that bytecode in region 0 and returns a fresh local handle. Both
return zero on error. The template's arity byte stores the count in bits
0–6 and the signed 32-bit stack flag in bit 7. `batch_bind(handle, argc)` copies the
kind-checked payloads. `batch_run(dataElements, seedBits, streamBits, seedBytes)`
executes the active binding. Seed length is either zero or 32. Run and bind
invalidate previous outputs. After a successful run, `batch_result_count()`
gives the number of valid records in region 6. Each record begins with a
little-endian u64 payload. For kinds 7 and 8 it carries bits 0–63, with the
remaining bits in region 8. A little-endian u64 kind follows at byte offset 8.
Read `batch_output_count()`
for the number of valid matrix elements in region 5. Results, matrix,
and byte lengths are zero on failure.
`batch_release(handle)` invalidates that handle and its binding, if active.

Region 14 holds the optional `dump` snapshot after a successful run. Its
first six little-endian u32s are integer kind, float kind, integer count,
float count, integer offset, and float offset. The first kind is zero
when no snapshot is present. Offsets are relative to the region. Integer
cells are u64 bit patterns. Float cells hold two u64s, low word first,
with the precision's bits at the low end. The byte streams and emitted
results remain in their regular regions.

To build a typed direct call, put the concrete result tags in region 1 and
call `batch_lower(handle, resultCount)`. It writes a core Wasm module to
region 0 and returns the byte length, or zero with a status on failure.
Instantiate it with the original instance's scalar exports in the `math`
import namespace. The new module exports one function named `run`. Its
parameters follow the resolved input schema and its results follow the
declared output order. The original handle can then be released.
If a program uses `sincos`, the generated module also imports the original
instance's memory in the `math` namespace. It uses that instance's paired
result buffer as scratch and copies each pair before the next call.

`batch_lower_pair(handle, 2)` accepts two result tags of the same float
type. The generated `run` has the same parameters and stores its results
in region 13 of the original instance's memory. Read two consecutive
little-endian f32 or f64 values in emission order. The region is
instance-owned, and every successful buffered direct call can overwrite
it. The JavaScript API returns a separate array per call.

A generated module with a checked binary64 angle or power operation also
exports a mutable i32 global named `status`. The function resets it at
entry and stores `unresolved_rounding` if a certification fails. On a
nonzero status, discard the native results or the prior pair-buffer
contents. Managed JavaScript calls check the status and throw a
`BatchError` with its code.

A guarded direct call with one `i32` result can also export
`status_if_zero` as an alias of `status`. This export certifies that
a failure returns zero. Check the global when `run` returns zero.
A successful result may also be zero.

`batch_lower_rows(handle, resultCount, uniformMask, simd)` writes an
import-free module to region 0. The result tags must all match the f32 or
f64 stack. In the i64 mask, bit 0 marks argument 0 as uniform, and so on.
Choose `simd = 1` for standard WebAssembly SIMD or `0` for scalar code.
The generated module exports its fixed `memory`, a `run(count)` function,
and immutable i32 globals `capacity`, `output`, and `lanes`. Argument
columns start at byte offset zero, and result columns start at `output`.
Each column occupies `capacity × sizeof(float)` bytes. Values use
little-endian order. Store one value at the start of each uniform column.
`run` returns `ok` on success or `input_limit` if the unsigned count
exceeds capacity. Read the first `count` values of each result column.

`batch_lower_registers(handle, laneCount, uniformMask, simd)` takes a
Worth program with an empty positional input schema. It writes a module
to region 0 and returns its byte length, or zero with a status. Mask bits
0–7, 8–15, and 16–23 mark uniform f32, f64, and i64 register columns.
The module imports `frame.memory` and exports parameterless `run()`
and an immutable i32 `lanes` group-width global. If the program uses
CORE-MATH kernels, the generated module imports their scalar exports
from the provider in the `math` namespace. Paired `sincos` imports
`math.sincos_pair` with one float argument and two results in the order
sine, cosine, all at the active precision. To supply that import from a
raw host, compile `$0 sincos f. f.` with one argument of that precision,
lower it with `batch_lower` and two matching float result tags, and pass its
Wasm `run` export as the import. The JavaScript adapter does this once per
precision and provider instance.
Register programs with `dump` also import `debug.enter(i32)`,
`debug.integer(i64)`, and `debug.float(f64)`. On a dump, `run` calls
`enter` with the lane, passes the stack values in bottom-to-top order,
then returns. Float32 cells are exactly promoted to f64 for the callback.
The host can snapshot the shared register columns after that return.

For layout, round `laneCount` up to a multiple of four to get the column
stride in elements. Lay out eight columns per bank in order f32, f64,
i64, using little-endian cells. Allocate fixed memory with initial and
maximum pages both equal to `ceil(160 × stride / 65536)`. Keep the same
memory to run multiple generated programs against the same registers.
`batch_lower_registers_banked` takes an additional bank mask with bits
0–2 for f32, f64, and i64. Pack only the selected banks in that same order.
The byte count per stride element is 32 for f32 plus 64 for each selected
f64 or i64 bank. Uniform mask bits retain their original bank positions.

`batch_lower_registers_sum(handle, laneCount, uniformMask, simd, bankMask, sumColumns)`
uses that same memory layout. Supply up to eight distinct f64 columns as
successive four-bit fields in `sumColumns`, starting with the low bits.
Values 1–8 select `rf64_0…rf64_7`, and unused upper fields are zero.
For example, `0x12` requests column 1 followed by column 0. The generated
`run()` returns corresponding Wasm f64 results in that order. It accepts
the same fixed frame memory and requires the f64 bank for any sums.

Status numbers in order from zero are `ok`, `input_limit`, `syntax`,
`nesting`, `instruction_limit`, `storage_full`, `invalid_handle`, `arity`,
`arg_type`, `not_bound`, `underflow`, `overflow`, `divide_zero`,
`conversion`, `loop_limit`, `work_limit`, `final_shape`, `matrix_bounds`,
`missing_seed`, `invalid_template`, `result_limit`, `boolean`, `shift_range`,
`exponent_range`, `expectation_failed`, `unresolved_rounding`,
`unsupported_rounding`, `unsupported_kernel`, `type_conflict`,
`invalid_string`, `string_limit`, `echo_length`, `echo_byte`, `echo_limit`,
`text_mode`, `format_syntax`, `format_limit`, `not_lowerable`,
`result_shape`, and `unsupported_stack_type`.
