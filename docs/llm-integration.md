# Integrating CORE-MATH Wasm

Use this guide to turn a computational requirement into a call you can run
and verify. The library exports CORE-MATH kernels and a bounded stack language
called Worth. The same core Wasm module can run in a browser, Node.js, Wasmtime,
or another host that can load core Wasm and call its exports.

## Choose an entry point

| Requirement | Entry point |
| --- | --- |
| An isolated operation such as `hypot`, `sinpi`, or fused multiply-add | Call the scalar export directly |
| Several operations share intermediate values, or a loop repeatedly calls Wasm | Compile a Worth program once and reuse it |
| Repeated independent rows can stay in Wasm memory between runs | Compile a Worth register frame and read its result columns in place |
| Matrix work or independent jobs to run in parallel | Measure the SIMD batch variant. Use one instance per worker or the Node `TemplatePool` |
| A shell task, a one-off result, or a quick check of argument conventions | Use the CLI with `--json` |

Start with the required precision, units, input range, output shape, and
rounding policy. Make sure binary floating-point or the available fixed-width
integers meet the calculation's precision and representation requirements. The
[kernel inventory](../kernels.json) lists qualified export names. In a
packaged build, use its own `share/core-math/kernels.json` to see exactly
what was linked. Names have precision-specific forms such as `cr_sin`
(binary64), `cr_sinf` (binary32), `cr_sinf16` (binary16), `cr_sin_bf16`,
`cr_sinl` (binary80), and `cr_sinq` (binary128).
[Scalar signatures and numerical contract](scalar-contract.md#abi-and-numeric-contract)

Use `instance.exports.cm_sqrt64(x)` or `cm_sqrt32(x)` for an isolated
square root in the matching precision. These expose Wasm's nearest-even
square root directly, including in selected builds.
Inside Worth, use `sqrt` to operate at the current float stack precision and
`sqrt2` to push a precomputed literal for that precision. If you hash floating
results by their raw bits, normalize NaNs before hashing.

For a small straight-line Worth program with a known result signature, try
`batch.compileDirect('$0 sqrt sin cos f.', ['f64'], ['f64'])`. This returns
a callable Wasm function adapter with one scalar result. Compare it with
direct scalar calls on the target engine. For more general programs, keep
using the batch ABI and rebind a compiled program for each job.
[Direct compilation and supported words](batch-runtime.md#compile-small-programs-to-a-direct-wasm-function)

When moving values between stacks, `S>F` or `s>f` converts a signed integer
to the active float precision. `F>S` or `f>s` truncates toward zero. Use
`to_int`, `>i`, or `>u` to apply `integer_rounding`. Check for `conversion`
when the input can be nonfinite or outside the destination range after rounding.
[Stack conversions](batch-runtime.md#converting-between-stacks)

Use `wrap_add`, `wrap_sub`, and `wrap_mul` when integer arithmetic must
wrap at the stack's width, for example to update a `u32` binary-angle
heading. Interpret a wrapping `target - heading` result as signed i32 for
the shortest steering error. Keep the original state format when old
replays require exact floating-point results.
[Binary-angle heading example](batch-runtime.md#wrapping-integer-arithmetic)

## Build and run a known case

Pin a repository commit or a consumer flake lock before using this in an
application. The commands below use the repository's Linux x86-64 Nix builder.
Deploy the resulting `lib/core-math.wasm` as an asset on the target host.
Keep its matching inventory, provenance, and any JS adapter you use.

```sh
./build
./build --batch
./build --cli

./bin/linux-amd64/core-math-wasm --json --scalar cr_hypot 3 4
./bin/linux-amd64/core-math-wasm --json '{0} {1} cr_hypot f.' 3.0 4.0
# Both print {"values":[{"kind":"f64","value":5}],"output":[]}

nix develop --command wasmtime run -C cache=n --invoke cr_hypot \
  .nix-out/wasm32-freestanding/ReleaseFast/lib/core-math.wasm 3 4
# 5
```

`./build --batch-simd` puts the SIMD variant under
`.nix-out/wasm32-freestanding/BatchSIMD`. Validate support before choosing
SIMD. Use the baseline if the host lacks it. Keep kernel selections and
rounding capabilities aligned between both variants. To reduce deployed
size, select only the needed exports once the full build works.
[SIMD loading](batch-runtime.md#automatic-simd-selection) · [Selected builds](batch-runtime.md#choosing-kernels-and-rounding)

## Node.js, browsers, and TypeScript

Save the JavaScript examples in one `.mjs` file at the repository root and
run it with `nix develop --command node FILE.mjs` after the builds above.
The packaged adapters include adjacent TypeScript declarations.

```js
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bindKernel } from './.nix-out/wasm32-freestanding/ReleaseFast/share/core-math/scalar.mjs';
import { Batch } from './.nix-out/wasm32-freestanding/Batch/share/core-math/batch.mjs';

const scalar = '.nix-out/wasm32-freestanding/ReleaseFast';
const { instance } = await WebAssembly.instantiate(
  readFileSync(scalar + '/lib/core-math.wasm'), {},
);
const inventory = JSON.parse(readFileSync(scalar + '/share/core-math/kernels.json', 'utf8'));
const { call: hypot } = bindKernel(instance, inventory, 'cr_hypot');
assert.equal(hypot(3, 4), 5);

const batch = new Batch(await WebAssembly.compile(
  readFileSync('.nix-out/wasm32-freestanding/Batch/lib/core-math.wasm'),
));
const distance = batch.callable('$0 $1 cr_hypot f.', ['f64', 'f64']);
try {
  assert.deepEqual(distance(3, 4), [5]);
  assert.deepEqual(distance(5, 12), [13]);
} finally {
  distance.release();
}
```

In a browser, serve the Wasm and matching ES modules as assets. Import the
same adapter functions and replace file reads with `fetch` plus
`response.arrayBuffer()` or `response.json()`. For streaming compilation,
serve Wasm as `application/wasm`. The packaged `loadBatchModule` can
select between baseline and SIMD URLs.

Use `number` for `i32`, `f32`, and `f64`, `bigint` for `i64` and `u32`, and exact
`{kind, bits: bigint}` objects for `b16`, `bf16`, `b80`, and `b128`. The CLI
uses a decimal point or exponent to identify a floating-point argument.
`--json` uses exact numbers for `i32`, decimal strings for `i64` and `u32`,
and hexadecimal strings for wide and short floats. It also uses strings
for nonfinite floats and negative zero. [Stack types](batch-runtime.md#program-stack-types)

## Keep intermediate work inside Worth

Batch a whole unit of work when its stages can run in Worth. Compile the
program once, bind changing scalars as positional arguments, and stage array
inputs once per job or whenever they change. Run once per job and read only the
outputs you need. This removes per-step Wasm calls and keeps intermediate
values and their representation inside Wasm. The host still pays for
binding, input staging, and decoding or copying the outputs it takes.

For example, rotate two points and reduce the resulting matrix to a
sum-of-squares score. `matmul` writes a row-major matrix into guest scratch.
`-1` addresses its first element, so `dot` can consume that matrix directly.
The host only needs the score.

```js
// Reuse the Batch instance from the previous example.
const score = batch.compile('0 4 2 2 2 matmul drop -1 -1 4 dot f.');
try {
  const dataLength = batch.setData([0, -1, 1, 0, 2, 1, 1, 3]);
  batch.bind(score);
  assert.deepEqual(batch.run({dataLength}), [15]);
} finally {
  batch.release(score);
}
```

The same rule applies to iterative math. Keep a recurrence's current value
on the stack, pass the step count and initial conditions as arguments, and
emit the final value after the loop. You can also chain matrix operations
through guest scratch. Use `Batch.output()` only when the host needs the
final matrix. Compare warmed end-to-end timings against your actual
alternative with the same precision and results. Include staging, binding,
and collection. The project has examples where batch SIMD wins on covariance
and where an interpreted recurrence costs more despite fewer boundary calls.
[Matrix words](batch-runtime.md#matrices) · [Benchmarks and controls](boundary-benchmark.md#three-path-node-typescript-comparison)

Before generating Worth code, establish these conventions.

- Write `$0` and `$1` in host/API source. The CLI also accepts `{0}`,
  `{1}`, and successive `{}`. Bind data separately so its values cannot
  become program words.
- Worth defaults to `i64` and `f64` stacks. Use `stacktypes` at the
  start to choose other precisions. Qualified words such as `cr_sinf`
  can infer the float stack. Within one program, all qualified float
  kernels must agree on that stack type. Use explicit conversions between
  integer and float stacks.
- `.` and `f.` pop and emit integer and float results into one ordered
  result array. Finish with both stacks empty. Use `drop` or `fdrop`
  for unused values. Check termination and output limits before choosing
  a batch size. [Worth words and syntax](batch-runtime.md#language) · [Limits](batch-runtime.md#limits-and-termination)
- Insert `dump` to stop at a checkpoint. Read `results.dump` from the
  interpreter, or the return value of a register-frame invocation that
  reaches the checkpoint. The CLI prints a table, and `--json` preserves
  the snapshot for automated inspection. [Debug snapshots](batch-runtime.md#inspect-a-program-with-dump)
- A handle belongs to one instance. Release it when finished. Serialize
  operations on that instance, including result reads. For concurrency,
  instantiate one guest per worker. A compiled template is runtime transport
  for compatible builds. Retain source and schema for long-term storage.
  [Node worker pool](batch-runtime.md#node-worker-pool)

## Translate a repeated transform into register-frame Worth

For a 2D rotation and translation, write the reference expression first
with the operation order you want to preserve.

```js
const worldX = (tx + x * cos) - y * sin;
const worldY = (ty + x * sin) + y * cos;
```

1. Put the reusable `x` and `y` columns in `rf64_0` and `rf64_1`.
   Map the per-pose values `tx`, `ty`, `cos`, and `sin` to
   `rf64_2` through `rf64_5`. Declare those pose registers uniform
   so every lane reads their element zero.
2. For each product, push its two inputs and use `fmul`. For the
   subtraction, leave the partial sum below the product being subtracted
   and use `fsub`. Use a separate store for each of the two results.
3. Fill the reusable point views once. Compute sine and cosine once per
   pose with `batch.compileDirect('$0 sincos f. f.', ['f64'], ['f64', 'f64'])`.
   Update the four uniform values, call the transform, and consume its
   two output views before the next transform overwrites them.

```js
const frame = batch.registerFrame({lanes: pointsX.length, banks: ['f64']});
const r = frame.registers;
r.rf64_0.set(pointsX);
r.rf64_1.set(pointsY);
const transform = frame.compile(`
  rf64_2 rf64_0 rf64_4 fmul fadd rf64_1 rf64_5 fmul fsub wf64_6
  rf64_3 rf64_0 rf64_5 fmul fadd rf64_1 rf64_4 fmul fadd wf64_7
`, {uniform: ['rf64_2', 'rf64_3', 'rf64_4', 'rf64_5']});

r.rf64_2[0] = tx;
r.rf64_3[0] = ty;
r.rf64_4[0] = cos;
r.rf64_5[0] = sin;
transform();
const {rf64_6: transformedX, rf64_7: transformedY} = r;
```

Register-frame programs use `r` words to push values and `w` words to
pop them into memory. Finish with both stacks empty. The result views
stay attached to the frame, so another program compiled on that frame can
read them directly. Choose `banks` to allocate just the columns you need.
Use `f32 stacktypes` for the f32 bank and `simd: false` for a one-lane
comparison. Trig and exponential words call linked CORE-MATH kernels.
Use `if … else … then` to skip work or stores per lane. Both arms must
leave the same stack depths, and frames with branches run in scalar lanes.
[Register words and limits](batch-runtime.md#run-worth-in-a-register-frame)

If the host only needs totals, pass `sum: ['rf64_6', 'rf64_7']` when
compiling the frame program. Calling it returns the two column sums in
that order. Each sum starts at positive zero and follows lane order.
The column views are still available for later programs.
[Ordered column sums](batch-runtime.md#sum-resident-columns-in-order)

At 512 points, the warmed one-CPU example took **0.229 µs** per pose with a
SIMD register frame, **0.786 µs** in native JavaScript, and **0.862 µs**
through copying SIMD `compileRows`. One stack-only `compileDirect` call
per point took **18.87 µs** for the batch. Those gains depend on reusing
the point columns. Measure input writes and result consumption if the
surrounding application needs to move them each time.
[Runnable benchmark](../examples/register-frame-pose.mjs) · [Benchmark conditions](boundary-benchmark.md#resident-register-frame-transforms)

## Raw core Wasm ABI for any host

Load the module with your engine's core-module API, instantiate it with an
empty import set, and look up exports by their exact names. Call them
directly after instantiation. The basic scalar example is typed
`cr_hypot(f64, f64) -> f64`. Paired or extended-precision exports use the
documented buffer helpers. For example, obtain `p = cm_sincos64_buffer()`,
call `cr_sincos(angle, p, p + 8)`, then read two little-endian `f64` values
at `p` and `p + 8` for sine and cosine. Copy both values before reusing
that buffer. [Raw scalar signatures](scalar-contract.md#abi-and-numeric-contract)

For a Worth program, use the same procedure in a Rust, Python, Go, .NET,
mobile, or embedded runtime. The functions and memory operations below are
pseudocode for your engine's host API.

```text
source = UTF8("$0 $1 cr_hypot f.")
write_bytes(batch_buffer(0), source)            # exact UTF-8 byte count
write_bytes(batch_buffer(1), [2, 2])            # f64 argument schema
program = batch_compile(byte_length(source), 2)
if program == 0: report batch_status() and stop

try:
    write_bytes(batch_buffer(1), [2, 2])        # actual argument kinds
    args = batch_buffer(2)
    write_f64_le(args, 3.0)
    write_f64_le(args + 8, 4.0)
    check_zero(batch_bind(program, 2))
    check_zero(batch_run(0, i64(0), i64(0), 0)) # data count, seed, stream, seed length
    assert batch_result_count() == 1
    result = batch_buffer(6)
    assert read_u64_le(result + 8) == 2         # record kind
    assert read_f64_le(result) == 5.0
finally:
    batch_release(program)
```

Wasm addresses are byte offsets in exported linear memory. Use little-endian
reads and writes, the declared sizes, and only the specified regions. Pass
`i32` and `i64` arguments with the bit widths the export requires. Copy output
before the next bind or run. Matrix results, bit patterns with high limbs,
and binary stdout/stderr each have explicit counts and regions.
[Raw batch ABI and status numbers](batch-runtime.md#raw-wasm-abi)

For a resident frame, compile with an empty positional schema and call
`batch_lower_registers`, or `batch_lower_registers_banked` to select banks.
Instantiate the generated module with the fixed `frame.memory` import and
provide the scalar kernel exports under `math` if the program imports them.
Write and read the register columns through your host's memory API and
invoke its parameterless `run` export.
[Register frame memory layout](batch-runtime.md#raw-wasm-abi)

## Verify the application result

- Run a known case on the target engine before integrating the full workload.
  Check expected values, result kinds and order, and an error case. Check bits
  when signed zero, subnormals, or exact short or wide encodings matter.
- Pick rounding deliberately. The standard Wasm build uses nearest-even
  floating-point rounding. Directed binary32 rounding requires the
  C-rounding variant. Worth integer division defaults to truncation toward
  zero and has its own `integer_rounding` setting. [Rounding options](batch-runtime.md#choosing-kernels-and-rounding)
- Treat any nonzero run status as failure and handle scalar NaNs according
  to the kernel's contract. For example, a NaN from finite binary64
  `atan2` operands can mean rounding could not be certified. For replayable
  random jobs, pin the build and supply a seed and a stable stream ID.
  [Angle failure policy](batch-runtime.md#atan2-and-atan2pi-failure-policy) · [Seeded words](batch-runtime.md#seeded-random-words)
- Report which artifact and runtime you used and which checks actually ran.
  In this checkout, `./test` qualifies the packaged exports across Node
  and Wasmtime. [Verification evidence](verification.md)
