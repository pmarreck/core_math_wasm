# Bounded batching runtime

Build the baseline with `./build --batch` or the standard Wasm SIMD variant
with `./build --batch-simd`. Both have the same ABI and require zero imports.
The baseline is useful when a host lacks SIMD support. A host can validate or
compile the SIMD module first and load the baseline if the SIMD module is
unsupported. `./build --batch-safe` provides a safety-checked baseline.

## JavaScript use

```js
import {readFileSync} from 'node:fs';
import {Batch} from './.nix-out/wasm32-freestanding/Batch/share/core-math/batch.mjs';

const bytes = readFileSync('.nix-out/wasm32-freestanding/Batch/lib/core-math.wasm');
const batch = new Batch(new WebAssembly.Module(bytes));
const program = batch.compile('0 $0 repeat $1 add end', ['i64', 'i64']);
batch.bind(program, [7n, 9n]);
console.log(batch.run()); // 63n
batch.bind(program, [3n, -4n]);
console.log(batch.run()); // -12n
batch.release(program);
```

A handle belongs to its `Batch` instance and is reusable until released.
Binding copies arguments and selects one active program per instance. Repeated
runs with the same binding skip source parsing and parameter marshaling. A raw
handle's numeric value is instance-local and may coincide with a handle in
another instance. The JavaScript wrapper checks ownership before passing a
handle to Wasm. Run instances serially. Use independent instances or deterministic
stream IDs when working concurrently.

For a Node worker pool, assign a template ID to the program and parameter
schema, then compile it once per worker. Send the template ID and each job's
arguments and data to the chosen worker. The worker resolves its local handle
and keeps its binding, stack, scratch buffers, random streams, and results in
its own instance. Node can pass the compiled library's `WebAssembly.Module`
to each worker at setup. Sharing one physical copy of the Forth instructions
would require a separate runtime ABI for publishing immutable compiled templates
and giving each execution private state.

The adjacent `batch.d.mts` declares the wrapper API for TypeScript callers.
The Node consumer exercised by `./test` and `./bm` is in
[`integration/sine.mts`](../integration/sine.mts).

## Language

Tokens are case-sensitive and separated by ASCII spaces, tabs, CR or LF. Decimal
literals with a decimal point or exponent are finite f64 values. Other decimal
literals must fit signed i64. `$0` through `$63` select positions from an explicit
schema. Tokens are compiled directly into internal instructions.

| Stack | Words |
| --- | --- |
| Integer | `add sub mul div dup swap drop` |
| Float | `fadd fsub fmul fdiv fdup fswap fdrop` |
| Conversion | `to_float to_int` |
| CORE-MATH | `sin32 cos32 exp32 log32` |
| Counted block | `repeat … end` |
| Matrices | `dot matmul` |
| Random words | `prng csprng prng_bits csprng_bits` and the curve words below |

Integer arithmetic reports overflow and division by zero. Division truncates
toward zero. Float arithmetic follows Wasm nearest-even IEEE behavior. `to_float`
can round. `to_int` truncates toward zero and checks the signed range, including
rejecting nonfinite inputs. A word ending in `32` explicitly demotes its argument
to binary32, calls the upstream kernel and promotes the result to f64.

`repeat` consumes an i64 count from the integer stack. Zero skips the block.
Guest-owned loop frames decrement counters and expose no words that modify them.
Each instruction, including a loop back edge, costs one work unit. Bounds include
64 KiB source, 4096 instructions per program, eight live handles, 64 positional
arguments, 256 elements per stack, 16 loop frames, 65,536 iterations per entered
loop and 1,000,000 work units per execution. The batching module has fixed 1 MiB
linear memory. A successful run leaves exactly one scalar across both stacks.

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
independent columns in f64 pairs, with scalar tails for odd column counts.
This keeps the order of each sum, including cases where reassociation would
change the answer.

## Seeded random words

The generator and curve contracts below define replay version 1. Each run
initializes its own streams lazily. `seed` and `stream` are u64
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

## Raw Wasm ABI

`batch_buffer(i)` returns a byte offset in the exported fixed memory.
Regions 0 through 5 contain source bytes (65536), schema or argument kind
bytes (64), little-endian argument payloads (64 × u64), input data
(8192 × f64), seed bytes (32), and matrix output (4096 × f64).
Kind 1 is i64 and kind 2 is f64. Use only designated staging ranges.
The raw memory export is for a cooperating host. Treat the compiled program
source, argument values and dimensions as untrusted at the guest boundary.

`batch_compile(sourceBytes, argc)` returns a nonzero instance-local handle or
zero. Read `batch_status()` on failure. `batch_bind(handle, argc)` copies the
kind-checked payloads. `batch_run(dataElements, seedBits, streamBits, seedBytes)`
executes the active binding. Seed length is either zero or 32. Run and bind
invalidate the previous result. Read `batch_result_kind()` and
`batch_result_bits()` on success. Float results are returned as raw f64 bits.
Read `batch_output_count()` for the number of valid matrix elements.
`batch_release(handle)` invalidates that handle and its binding, if active.

Status numbers in order from zero are `ok`, `input_limit`, `syntax`,
`nesting`, `instruction_limit`, `storage_full`, `invalid_handle`, `arity`,
`arg_type`, `not_bound`, `underflow`, `overflow`, `divide_zero`,
`conversion`, `loop_limit`, `work_limit`, `final_shape`, `matrix_bounds`
and `missing_seed`.
