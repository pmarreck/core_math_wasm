# Fixed-program boundary measurement

On November 30, 2026, the shared performance-profiling engine measured the same
packaged ReleaseFast `cr_sinf` operation sequence through two paths: JavaScript
calling the scalar export once per operand, and a bounded Wasm fixture calling
that exact Wasm function through a direct Wasm-function import. The fixture is
separate from the public library and does not select any Forth stack types,
bytecode format or compiled-program ownership model.

The kernel source, toolchain and runtime pins match the scalar qualification.
The measurement engine is pinned to
`ecf713b81a74a51f76719bf9debc44fe23a0b331`. It is an additional development
dependency because it already owns affinity, sampling policy, immutable history,
noise handling and baseline approval; implementing those controls again would
create a competing measurement system. Its LuaJIT/runtime dependencies do not
become imports of the math module.

## Work and controls

The operand sequence is `(index % 16) / 16`, repeated from index zero for each
batch. A private guest counter decrements after every call and rejects counts
above 65,536, including negative i32 arguments interpreted as unsigned values.
The fixture has no memory, globals, tables, recursion or I/O. Both paths reduce
the binary32 outputs in f64. For the selected sizes the sums are exactly
representable, so comparisons use exact equality rather than a tolerance.

Each sample performs 512 repetitions. Sizes 2048, 4096, 8192 and 16384 preserve
all adjacent growth ratios. Each process warms each size three times, then
collects five back-to-back steady-state samples. CPU uses process-wide
`process.cpuUsage`; wall time uses monotonic `process.hrtime.bigint`. Times are
raw totals with no startup or empty-loop subtraction. Module instances are
reused. Startup, parsing, compilation, binding, memory use and cleanup costs are
not measured by these cases.

The full `./test` exercises the actual timed host-loop functions with counted
callees, and checks the guest using an independently counted callback with an
exact triangular-sum oracle. It verifies operand order, call counts, zero and
maximum counts, rejection before work, and equality against the packaged scalar
kernel. The declared work model is linear: N kernel calls per guest batch and
N*512 per timing sample. These bounded deterministic cost checks remain in the
complete suite. SIMD/automatic vectorization is deferred: this experiment
measures scalar call placement and keeps the selected kernel and strict numeric
contract fixed; it does not optimize a vector math algorithm.

## First observations

Selected medians at size 16,384, or 8,388,608 kernel evaluations per sample:

| Allowed CPU cores | Clock | Scalar calls (ms) | Guest batches (ms) | Scalar / batch |
| ---: | --- | ---: | ---: | ---: |
| 1 | Process CPU | 93.587 | 89.792 | 1.042 |
| 1 | Monotonic wall | 103.485 | 83.476 | 1.240 |
| 12 | Process CPU | 94.016 | 80.743 | 1.164 |
| 12 | Monotonic wall | 91.555 | 82.080 | 1.115 |

CPU and wall cases run in separate fresh processes. The twelve-core affinity
case is still a serial workload; it is not evidence of parallel scaling. The
host was under shared load, and these ratios describe this workload/run rather
than a general speedup guarantee or an isolated per-call boundary cost. The
guest path also includes a cross-instance Wasm-function call and both paths
include loop/indexing costs.

All eight cases produced valid first-cohort `UNBASELINED` observations, with
correctness and declared growth bounds satisfied. The twelve-core scalar CPU
case used the engine's one permitted timing retry because its first attempt
exceeded the sample-variation policy; that diagnostic is retained. No cohort
baseline was approved, and exit 3 is the expected unbaselined result, not a
historical regression pass. Raw samples and provenance are kept privately in
external project-specific history and `.evidence/boundary-benchmark.json`.

## Reproduce

```sh
mkdir -p "$HOME/.local/state/core-math-wasm-performance"
PERFORMANCE_HISTORY_URL="file://$HOME/.local/state/core-math-wasm-performance" ./bm --seed 1
```

`./bm` prepares the pinned artifacts once through Nix, then collects fresh
measurements outside the build sandbox. History must be an existing directory
outside the repository. Do not auto-approve an initial cohort to obtain a green
status. Approval is a separate owner decision.

The reusable-program proposal still needs stack/type, limits and handle/blob
decisions before implementation. Its future benchmark must separately measure
parse, compile, bind and execute costs while preserving guest bounds and the
exact-one-final-value invariant. See [batching-proposal.md](batching-proposal.md).
