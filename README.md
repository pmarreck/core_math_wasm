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
./test           # fresh complete MPFR, artifact, and host checks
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

See [the scalar contract](docs/scalar-contract.md) for pins, ABI, coverage,
licenses and numerical limits, and [the batching proposal](docs/batching-proposal.md)
for bounded Forth, matrix operations, deterministic randomization and reusable
positional-parameter programs. Those extension semantics remain proposals.

The [fixed-program boundary experiment](docs/boundary-benchmark.md) compares
scalar host calls with a bounded guest loop using `./bm` and the shared profiling
engine. Initial observations are unbaselined; Forth parsing/compilation and
reusable-program execution are not yet implemented.

See [INTENT.md](INTENT.md) for requirements and open choices, and
[PLAN.md](PLAN.md) for implementation work. Nix is the required build path.
