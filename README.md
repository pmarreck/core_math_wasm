# core_math_wasm

A Zig-built WebAssembly library integrating
[CORE-MATH](https://core-math.gitlabpages.inria.fr/).

The first increment builds an import-free scalar module from pinned upstream C
sources using Zig 0.17.1. It exports binary32 `cr_sinf`, `cr_cosf`, `cr_expf`,
and `cr_logf`, plus `cm_fma32`/`cm_fma64` support primitives. Other functions
and precisions are not yet exported or qualified.

```sh
./build          # canonical Nix build, ReleaseFast
./build --safe   # ReleaseSafe
./build --batch       # bounded runtime, baseline Wasm
./build --batch-simd  # bounded runtime, standard Wasm SIMD
./test               # fresh numerical and runtime checks
./bm                 # raw JSON on stdout and a Markdown report under .evidence/
```

With Node.js:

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

The batch packages include TypeScript declarations for the Node wrapper.
`./test` type-checks and runs a Node TypeScript consumer against the baseline,
safety-checked, and SIMD artifacts. To time the same workload through native
JavaScript, direct Wasm exports, and a precompiled program, run
`./bm --case typescript_three_path_1` or select `typescript_three_path_12`.
For a larger workload that returns both a multi-step forecast covariance
and an observation likelihood, run `./bm --case covariance_1`.
The packaged Node `TemplatePool` compiles a template once and runs it across
workers with private Wasm state. Run `./bm --case template_pool_12` to compare
twelve real workers with serial SIMD and native JavaScript.

The scalar pins, ABI, coverage, licenses and numerical limits are in
[the scalar contract](docs/scalar-contract.md). Benchmarks use the shared
profiling engine and preserve raw JSON alongside Markdown tables. See
[the benchmark notes](docs/boundary-benchmark.md) for scopes and reproduction.

See [INTENT.md](INTENT.md) for requirements and open choices, and
[PLAN.md](PLAN.md) for implementation work. Nix is the required build path.
