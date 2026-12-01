# CORE-MATH Wasm

A Zig-built WebAssembly library and command-line tool for
[CORE-MATH](https://core-math.gitlabpages.inria.fr/). Call individual math
kernels or compile a bounded Forth-like program and reuse it across jobs.

## Command line

```sh
./build --cli
./bin/linux-amd64/core-math-wasm '0 {0} repeat {1} add end' 7 9  # 63
./bin/linux-amd64/core-math-wasm --json '{} {} fadd' 1.25 2.5
# {"kind":"f64","value":3.75,"output":[]}
```

Quote the space-separated program. `{0}`, `{1}`, and so on select zero-based
arguments, and successive `{}` tokens take arguments starting at zero. Bare
integer arguments select `i64`, and arguments with a decimal point or exponent
select `f64`. Use `--json` to retrieve the scalar and any row-major matrix
output. The JSON encodes i64 values as decimal strings to preserve all bits.
It also uses strings for `NaN`, infinities, and negative zero. `--data FILE`
accepts a JSON number array, and `-` reads from stdin in place of a filename
or the program. Run `--help` for seeded random inputs and `--about` for the
platform and build revision.

```sh
printf '%s\n' '[1,2,3,4,5,6,7,8]' | \
  ./bin/linux-amd64/core-math-wasm --data - --json '0 4 2 2 2 matmul'
# {"kind":"i64","value":"4","output":[19,22,43,50]}
```

Use `nix run .#core-math-wasm -- --help` to invoke the same packaged CLI.

## WebAssembly library

```sh
./build               # scalar, ReleaseFast
./build --safe        # scalar, ReleaseSafe
./build --batch       # bounded runtime, baseline Wasm
./build --batch-simd  # bounded runtime, standard Wasm SIMD
./test               # fresh numerical and runtime checks
./bm                 # raw JSON on stdout and a Markdown report under .evidence/
```

The import-free scalar module uses pinned upstream C sources and Zig 0.17.1.
It exports binary32 `cr_sinf`, `cr_cosf`, `cr_expf`, and `cr_logf`, plus
`cm_fma32` and `cm_fma64` support primitives. With Node.js:

```js
import { readFileSync } from 'node:fs';
const bytes = readFileSync('.nix-out/wasm32-freestanding/ReleaseFast/lib/core-math.wasm');
const { instance } = await WebAssembly.instantiate(bytes, {});
console.log(instance.exports.cr_sinf(1));
```

The contract is round-to-nearest, ties-to-even, with subnormals and signed zero;
NaN payloads, C exception flags, errno and directed rounding are not promised.
The suite compares actual Wasm result bits against independent MPFR results,
including upstream hard cases and FMA controls. Finite tests do not establish
exhaustive correctness for every input. The supported builder is Linux amd64;
Node/V8 and Wasmtime are the initial runtime targets.

The batching runtime compiles readable programs into reusable handles with
typed positional arguments. It has checked i64 and f64 stacks, guest-enforced
loop and work limits, row-major matrix operations, and seeded PRNG and CSPRNG
words. The SIMD module processes matrix columns in parallel while preserving
each result's rounding order. Find examples, limits and raw ABI details in
[the runtime reference](docs/batch-runtime.md).

## Parallel programs in Node.js

The packaged `TemplatePool` compiles one program, shares the compiled template
and runs independent argument sets on Node workers with private Wasm state.
Call `pool.run(jobs)` to collect scalar and matrix results in submission order.
The package includes TypeScript declarations. The
[worker pool reference](docs/batch-runtime.md#node-worker-pool) shows setup
and shutdown, and the [language reference](docs/batch-runtime.md#language)
lists each word and its stack effects. Each execution has 256 i64 cells,
256 f64 cells and a guest-enforced work budget.

`./test` exercises the packaged Wasm, worker API and CLI. `./bm --case
template_pool_12` compares twelve actual workers with serial SIMD and native
JavaScript. For 256 order-32 covariance forecasts, the warmed median was
12.3 ms on twelve workers, 42.5 ms with serial SIMD, and 134.1 ms in JavaScript.

The scalar pins, ABI, coverage, licenses and numerical limits are in
[the scalar contract](docs/scalar-contract.md). Benchmarks use the shared
profiling engine and preserve raw JSON alongside Markdown tables. See
[the benchmark notes](docs/boundary-benchmark.md) for scopes and reproduction.

See [INTENT.md](INTENT.md) for requirements and open choices, and
[PLAN.md](PLAN.md) for implementation work. Nix is the required build path.
