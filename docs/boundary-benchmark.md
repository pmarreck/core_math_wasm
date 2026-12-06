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

The [standalone WebGPU experiment](webgpu-experiment.md) measures GPU-resident
binary32 projection, dispatch and transfer costs, and binary64 replay limits.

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

## Batching runtime results

The expanded `./bm` writes raw JSON to stdout and saves both JSON and Markdown
under `.evidence/benchmarks/`. It uses `table` for TSV-to-Markdown conversion
when available. Pass `--case NAME` for a single case, such as `matrix4_1` or
`reuse_12`. The complete run includes the fixed-program boundary experiment,
parse and compile in one pass, binding, execution with arguments already bound,
handle reuse versus recompilation, both random generators, and paired scalar
and SIMD matrix execution.

The runtime cases use the middle of three fresh processes. Each process
warms every size six times and keeps five timed samples. Matrix and reuse
cases alternate the order of the two paths inside each process. Compilation
includes guest handle release. Binding includes the JavaScript argument
marshaling. Timed matrix runs include the normal interpreter checks and
publishing the result. They stage input once and check equality outside timing.

November 30, 2026 measurements on Node/V8 24.22.3 and Linux amd64, with medians
in milliseconds. Each matrix row shows the largest tested size for that shape.

| Workload | Per-sample work | One core, scalar → SIMD | Twelve cores, scalar → SIMD |
| --- | ---: | ---: | ---: |
| 2×2 matmul | 4,194,304 | 120.54 → 119.44 | 118.30 → 109.68 |
| 3×3 matmul | 4,194,304 | 141.31 → 130.12 | 139.68 → 128.47 |
| 4×4 matmul | 4,194,304 | 214.52 → 171.51 | 180.86 → 146.80 |
| 16×16 matmul | 32,768 | 79.13 → 46.77 | 60.01 → 33.89 |

For 32,768 calls of the 16-iteration program, reusing a compiled handle took
9.47 ms versus 28.93 ms compiling again on one-core affinity. At 128 iterations
the same paths took 40.45 ms and 58.70 ms. Both paths bind different positional
values each call and return the same checksum. At size 1024, normalize by the
number of draws per sample to compare PRNG and CSPRNG. On one-core affinity they
took about 13.3 ns and 36.7 ns per draw including interpreter work and per-run
seed setup. The twelve-core setting still runs serially.

All 28 cases produced valid `UNBASELINED` observations. The one-core 16×16
case used the runner's allowed noise retry. An earlier run caught a warmup
ordering error in the benchmark itself and revealed unstable short samples.
The final harness compares matrix results after both paths have run and uses
longer samples with more warmup. The raw run records retain the samples and
diagnostics. The SIMD gain depends on shape, with near parity for 2×2 and
consistent gains for 3×3, 4×4 and 16×16 in this run.

## Three-path Node TypeScript comparison

`./bm --case typescript_three_path_1 --seed 42` runs three paths in the same
Node process. Use `typescript_three_path_12` for twelve-core affinity. Both
cases use the packaged baseline batch module and a serial workload.

Every iteration demotes the current value to binary32, computes sine, rounds
the result to binary32, and adds an f64 offset. Each of 4,096 calls per sample
selects one of 32 fixed starting values and offsets. A sample covers 64 to 512
iterations per call. The native path uses `Math.sin` and explicit
`Math.fround` conversions. The direct path calls `cr_sinf` per iteration.
The program path compiles once before timing and binds the step count, initial
value, and offset on each timed call. All paths store the same number of
outputs and check every value for exact equality outside the timed section.

Each process warms each size six times. It then collects six timed samples
per path, one for each ordering of the three paths. The profiling engine
retains all three processes and selects the median native-JavaScript wall-time
process for reporting. The other two medians come from that same process.
Compilation and Wasm instantiation occur outside the timed samples.

November 30, 2026, Node 24.22.3 on Linux amd64. Median wall milliseconds for
512 iterations per call, or 2,097,152 sine evaluations per sample.

| CPU affinity | Native JS | Direct Wasm | Precompiled Wasm |
| ---: | ---: | ---: | ---: |
| 1 core | 28.794 | 33.660 | 43.978 |
| 12 cores | 28.569 | 33.437 | 43.655 |

Native JS had the lowest median wall time at each tested size in this
feedback workload. The two profiling records are initial `UNBASELINED`
observations. Their generated Markdown tables include all sizes and both
clocks. The JSON retains the individual samples and all three process runs.

## Multi-step covariance forecast

The [forecast program](../integration/covariance.forth) propagates the full
covariance of a linear state model over six steps, then scores an observation.
Each step computes `P ← A P Aᵀ`. The program retains the final covariance
for the caller's next update and emits the observation variance and score.
With observation
direction `h`, noise variance `R`, and residual `r`, it computes
`v = hᵀ P h + R` and `exp(-0.5 * (log(v) + r*r/v))`. This is the Gaussian
likelihood up to a common normalization constant. It uses the full matrix
because later updates consume it.

`./bm --case covariance_1 --seed 42` runs the complete forecast 128 times per
sample with different matrices and residuals. The native and direct paths
use the same contiguous typed-array matrix implementation. The direct path
calls `cr_logf` and `cr_expf` individually. Both program paths run the same
compiled instructions inside Wasm, with baseline and SIMD matrix kernels.
Every path performs separate multiply and add in the same order and applies
the same binary32 rounding at the transcendental boundaries. The four paths
run synchronously on the calling thread, without a Node worker pool.

Timing includes staging inputs, binding parameters, running the program,
and returning the full matrix. Compilation, fixture setup and comparisons
occur outside the timed intervals. The runner rotates the path order and
collects three fresh processes. The current benchmark uses sixteen warmup
rounds followed by eight measured rounds per size. `./test` also checks a
diagonal forecast with a closed-form answer.

One logical CPU, December 1, 2026, Node 24.22.3 on an AMD Ryzen Threadripper
3990X running Linux amd64. These are median wall milliseconds per 128 forecasts
from `9beb037`, which used four warmup rounds. Every path matched all matrix
elements and both scalar results.

| Matrix order | Native JS | Direct Wasm scalars + JS matrices | Precompiled Wasm | Precompiled SIMD |
| ---: | ---: | ---: | ---: | ---: |
| 8 | 1.372 | 1.373 | 0.697 | 0.507 |
| 16 | 9.020 | 8.999 | 3.001 | 1.799 |
| 24 | 28.357 | 28.308 | 9.835 | 5.527 |
| 32 | 65.422 | 65.440 | 25.046 | 13.518 |

At order 32 each sample computes 1,536 matrix products, with 50,331,648
multiply-add terms. The compiled baseline was 2.61× as fast as native JS
and the SIMD variant was 4.84× as fast. Across the three fresh processes,
order-32 native JS medians ranged from 65.225 to 65.422 ms, and the same
processes measured SIMD medians from 13.457 to 13.541 ms. The two paths that
use JavaScript matrices took similar time. Each forecast makes two scalar
kernel calls and performs twelve matrix products.

The `covariance_12` case ran the same serial program with twelve-CPU affinity.
At order 32, native JS took 65.145 ms and precompiled SIMD took 13.445 ms.
Both observations are `UNBASELINED`. The one-CPU case passed the timing
checks on its first sweep, and the twelve-CPU case used the runner's one timing
retry. JSON and Markdown reports contain the full size sweep, CPU times, and
per-process samples.

### Eight-column matrix kernel

The SIMD module uses four independent `f64x2` accumulators when a matrix
product has at least 16 output columns. Each accumulator uses separate
multiply and add in the same order as the two-column kernel. The short-row
kernel stays in its own function. In experiments, a combined function
slowed small matrices on M4 Max.

These warmed single-thread medians compare the prior two-column module with
the new full SIMD module. Both paths stage inputs and collect all outputs.
Every covariance element, likelihood, centroid and point-cloud distance
matched the JavaScript reference.

| Workload | Linux, two → eight columns | M4 Max, two → eight columns |
| --- | ---: | ---: |
| 128 order-32 covariance forecasts | 15.11 → 9.11 ms | 7.23 → 3.94 ms |
| 256 point-cloud registrations | 4.12 → 2.89 ms | 1.26 → 0.89 ms |

Each result is the median of three processes after 12 warmup rounds per
process. Linux used Node 24.22.3 pinned to one logical CPU on a Threadripper
3990X. M4 Max used Node 24.21.0 with default affinity. A separate ordered
JavaScript oracle agreed on 4,608 matrix cases on each host, including
rectangular dimensions, odd tails and cancellation.

The four-path `./bm --case covariance_1 --seed 42` run on commit `1f282dc`
measured 66.85 ms for native JavaScript, 67.00 ms for direct Wasm calls with
matrices in JavaScript, 26.02 ms for the precompiled Wasm baseline and 8.50 ms
for precompiled Wasm SIMD at order 32. All four paths matched exactly. The
runner used one logical CPU, 16 warmups, eight timed rounds and three Node
processes. The timing passed policy as an `UNBASELINED` observation.

### Stack type specialization

We reran the same forecast with the default i64 and f64 stacks before and
after adding u32 and f32 in `f44ca00`. Three fresh processes per variant ran
in alternating order, with four warmups and eight timed samples per size in
each process. The table shows median wall milliseconds per 128 forecasts.

| Matrix order | Linux amd64 SIMD before | Linux amd64 SIMD after | Apple M4 Max SIMD before | Apple M4 Max SIMD after |
| ---: | ---: | ---: | ---: | ---: |
| 8 | 0.521 | 0.513 | 0.241 | 0.255 |
| 16 | 1.821 | 1.853 | 1.026 | 1.056 |
| 24 | 5.685 | 5.773 | 3.071 | 3.147 |
| 32 | 13.877 | 13.858 | 7.457 | 7.582 |

Linux used Node 24.22.3 pinned to one logical CPU. macOS used Node
24.21.0 with the same Wasm bytes and a single calling thread. The SIMD
artifact grew from 189,617 to 229,983 bytes.

Built-in casing aliases are resolved at compile time. In a single pinned Node
24.22.3 process, we rotated three builds through six warmups and ten measured
samples per size. Compiling 2,048 copies of a lowercase program with 1,026
instructions took 65.34 ms before aliases, 69.09 ms with one alias-aware pass,
and 65.59 ms with the shipped lowercase path. The retained compiler was
0.4–1.0% above the baseline across the four program sizes in this paired run.

Adding the binary16 and bfloat16 stacks grew the SIMD artifact from 239,054 to
278,131 bytes. In a single-process, paired Linux run with 16 warmups per size,
the order-8 f64 SIMD forecast went from 0.462 to 0.486 ms per 128 forecasts.
The order-16, -24, and -32 medians moved by less than 1%. The scalar f64
forecast also stayed within 1% at all four sizes.

Binary80 and binary128 grew the SIMD artifact to 367,447 bytes and fixed
linear memory at 3 MiB per instance. In the same paired Linux setup, the
default f64 SIMD forecast medians changed by less than 1% at all four sizes.
The order-8 median went from 0.493 to 0.491 ms per 128 forecasts.

After the geometry ports, the same paired forecast medians changed by less
than 1% with SIMD at all four sizes. A separate length calculation over
131,072 two-component vectors took 2.24 ms with `Math.hypot`, 11.06 ms with
direct Wasm calls, and 13.96 ms with a precompiled loop that returned every
length. The two Wasm paths matched bit for bit. The JavaScript benchmark path
was checked within four relative machine epsilons.

After adding the binary64 exponential and logarithm kernels, the paired
Node 24.22.3 forecast comparison against `5664173` put SIMD median changes
between 2.2% faster and 2.6% slower across the four sizes. At order 32 the
median elapsed-time ratio changed by 0.1%. Every result agreed exactly.
The warmed `covariance-six-step-v4` run at `71dfb76` measured 67.067 ms for
native JavaScript and 14.115 ms for precompiled SIMD at order 32, a 4.75×
speedup. The runner recorded this as `UNBASELINED` for the new definition.

### Quiet Depths patrol operands

**Historical comparison at `6a85eed`.** Every Wasm column in this first table
uses that revision. See the [matched rerun](#quiet-depths-old-and-current-builds)
for the current results.

Quiet Depths sampled real patrol operands and measured the published Wasm on
a Threadripper 3990X with Node 24.22.1 and one logical CPU.
The batch handles were compiled once. Timed calls bound changing inputs, ran
the program, and read its results. The Wasm paths matched the scalar Wasm
reference across the sampled inputs. Native trig sometimes produced different
bits.

| Workload | Native JS | Individual scalar Wasm | Paired `sincos` | Raw batch | Raw SIMD batch |
| --- | ---: | ---: | ---: | ---: | ---: |
| Sine and cosine | 39 ns | 129 ns | 119 ns | 189 ns | 224 ns |
| Boat projection to two coordinates | 69 ns | 190 ns | 138 ns | 290 ns | 319 ns |
| Two-result projection arithmetic | 21 ns |  |  | 132 ns | 115 ns |
| 128-step movement recurrence | 131 ns |  |  | 3,595 ns | 4,736 ns |

The movement case bound arguments once per job, ran all 128 steps in one
guest call, and returned two coordinates. The interpreter still dispatched
the loop body one instruction at a time in this build.
In a follow-up with fixed operands, pre-binding reduced the raw baseline
`sincos` program from 108 ns to 68 ns per call. The dedicated `sincos` export
took 18 ns in the same run. The movement recurrence changed from 3,810 ns
to 3,775 ns, within the timing spread. Native JS took 116 ns for the same
recurrence. All outputs matched the reference exactly and compilation was
outside the timed intervals. Argument binding accounted for little of the
recurrence's time.

#### Quiet Depths old and current builds

The same sampled patrol inputs ran against `6a85eed` and `435e968` together
using Node 24.22.3 on one logical CPU of the same Threadripper 3990X. The
numbers are warmed medians across three fresh processes, with four warmups
and nine timed samples per process. Raw program times include argument
binding, execution, and collection of both results. All Wasm results matched
the original reference exactly.

| Workload | Native JS | Current paired `sincos` | Current raw batch | Raw SIMD at `6a85eed` | Current raw SIMD |
| --- | ---: | ---: | ---: | ---: | ---: |
| Sine and cosine | 44 ns | 107 ns | 223 ns | 230 ns | 231 ns |
| Boat projection to two coordinates | 73 ns | 139 ns | 316 ns | 346 ns | 351 ns |
| Two-result projection arithmetic | 19 ns | | 145 ns | 129 ns | 144 ns |
| 128-step movement recurrence | 115 ns | | 3,796 ns | 4,567 ns | 261 ns |

The dedicated `sincos` export returns both values in one host call. The
programs also bind arguments, dispatch instructions, and decode results.
The float expression packer can group the two independent additions, and
its operation set leaves the trig calls scalar. In a separate one-CPU run,
the raw SIMD two-addition case measured 130 ns at `412473c`, immediately
before the binary32 packing change, and 137 ns at `435e968`. The measured
cost varied across the three processes.

The [loop fusion](#two-loop-carried-coordinates) added in `d25bb81` is
responsible for the movement gain. It keeps the two coordinates in lanes
and removes per-instruction dispatch inside the loop. Native JavaScript
still took 115 ns in this rerun.

#### Earlier worker and kernel measurements

Three full patrol replays used the Elm computation and a synchronous worker
relay. Across seven alternating pairs per mission on one CPU, shared scalar
trig took 1.020×, 1.034×, and 1.074× the native elapsed time. The 12-CPU
affinity run was noisy. The shared build reproduced the earlier shared-math
final digest for each replay.

The three replays executed the game's scaled Elm norm 325,223 times.
On 14,141 sampled finite pairs, `cr_hypot` at `5664173` took 106.3 ns per
call versus 69.9 ns for the uninstrumented Elm norm. The implementations
differed in 4,137 result encodings. All three world digests changed by call
index 4. The sampled boat coordinates, depth, and hull matched.

A compiled template taking 32 angles returned all 64 sine and cosine values
in one guest call. On one CPU it took 138 ns per angle with the raw baseline
ABI, 147 ns with raw SIMD, and 154 ns with the JavaScript `Batch` wrapper.
Separate scalar calls took 137 ns per angle and the dedicated `sincos` export
took 119 ns. All Wasm outputs matched exactly. With 4 or 16 angles the raw
baseline batch took 170 or 151 ns per angle respectively.

On the full Recon replay through a real headless Chromium Worker, shared
scalar trig reproduced the expected final digest. Across five paired runs per
affinity setting, the elapsed-time ratios against native had medians of 0.994
at one CPU and 1.064 at twelve CPUs. Individual pairs ranged from 0.809 to
1.229, so this run could not resolve a small elapsed-time difference.

An earlier shared-trig build, `ef6544c`, matched the results, errors, and world
digests for all 25,080 recorded simulation calls in 17 patrols across Node,
Chromium, and Firefox. Native trig produced divergences from Node on 13
recordings in both browsers. The updated Elm worker reproduced the same
cross-engine result.

In headless Chromium, the prototype started the Worker and completed the
real handshake 15.6 ms later at one-CPU affinity and 11.9 ms later at
twelve-CPU affinity, as measured by 15 alternating pairs per setting. The
prototype embeds the 119,614-byte scalar module as base64. The measurement
includes localhost transfer, parsing, decoding and Wasm setup in a running
browser.

Across three instrumented patrols, 712,859 disjoint, adjacent sine and cosine
pairs took the exact same angle, accounting for 1,425,718 of 4,978,063
sine and cosine calls. Those sites can use the paired export where the
caller already has both operations together.

Quiet Depths also compared `cr_exp` at `3ac66f8` against its Elm expression
for `e^x`, with shared trig held fixed. The three patrols called the Elm
helper 339,438 times. On 14,759 sampled finite operands, the uninstrumented
one-CPU timings were 39 ns for Elm and 67 ns for Wasm. The results differed
in 11,460 encodings. Elm raises a binary64 approximation of `e` to a power.
`cr_exp` rounds the exponential directly. The substitution changed the Recon
world digest at simulation call 1,746. The other two replays kept their exact
digests, and the sampled boat coordinates, depth, and hull matched in all three.

#### Faster binary64 hypot and exp

A Wasm-specific port computes the small product errors exactly from their
normalized integer significands. `hypot` uses this for the three scaled
squares in its main path. `exp` uses it for the product of two table
entries and uses Wasm nearest for range reduction. Both retain the
upstream rounding checks and fallback paths.

The timings below are warmed medians in nanoseconds per call. Each run
timed the uninstrumented Elm helper and both Wasm releases over the same
recorded inputs and included the result checksum. Linux amd64 with Node
24.22.1 used one logical CPU and three fresh processes. Apple M4 Max with
Node 24.21.0 used one application thread. Each process ran 12 warmups and
12 measured samples with rotated path order.

| Host | Kernel | Elm | Previous Wasm | Optimized Wasm |
| --- | --- | ---: | ---: | ---: |
| Linux amd64 | `hypot` | 71.7 | 114.6 | 55.9 |
| Linux amd64 | `exp` | 41.8 | 59.4 | 36.8 |
| Apple M4 Max | `hypot` | 38.0 | 64.3 | 25.6 |
| Apple M4 Max | `exp` | 16.0 | 34.2 | 18.3 |

The optimized kernels matched every prior Wasm result on the 14,141
`hypot` pairs and 14,759 `exp` inputs. With both kernels enabled, all 6,181
simulation calls matched their prior Wasm results and world digests across
three patrols. The Elm and CORE-MATH providers still produce the result
differences described above.

The complete pinned hard-case files, symmetries, and seeded checks matched
MPFR on 1,403,351 inputs across both kernels. The local suite also checks
every exponential table product against native FMA and verifies the
scaled square residual on structured and seeded operand pairs.

Two alternative `exp` implementations were measured on the same inputs.
Extracting the range-reduction index from the rounded significand took
18.2 ns versus 18.4 ns for the shipped port in a paired M4 Max run.
Precombining the exponential tables took 17.9 ns versus 18.1 ns on the M4
Max and 37.9 ns versus 37.4 ns on Linux. That table added 65,496 bytes to
the scalar module. The shipped port computes the product error on demand.

#### Two loop-carried coordinates

The program below advances two coordinates by independent increments. Each
coordinate keeps the original addition order and rounds once per iteration.
It also works with matching subtraction, multiplication, or division in the
two lanes.

```sh
core-math-wasm '{1} {0} {4} repeat {2} fadd fswap {3} fadd fswap end f. f.' \
  100.0 50.0 0.125 -0.5 128
# 116
# -14
```

On 6,140 recorded operand rows, the SIMD loop matched the native result for
every update count and both output coordinates. The table shows warmed
medians at 128 steps, in nanoseconds per job with changing arguments.
Sixteen warmups preceded ten samples, with rotating path order. The Wasm
paths include binding, execution and reading both results. The native path
uses an unrolled loop with the same per-coordinate arithmetic order.

| Host | Native JS, unrolled | Wasm interpreter | Wasm fused scalar loop | Wasm fused SIMD loop |
| --- | ---: | ---: | ---: | ---: |
| Linux amd64, Node 24.22.3 | 87.9 | 4,181 | 198.9 | 198.3 |
| Apple M4 Max, Node 24.21.0 | 35.5 | 2,277 | 103.4 | 103.2 |

The two fused Wasm loops had similar end-to-end time. Standard SIMD keeps
both live values in one vector. With fixed, pre-bound arguments, that
path took 166.4 ns on Linux and 92.9 ns on Apple Silicon.
The final build with binary64 `pow` repeated the Linux comparison at
4,192 ns before loop packing and 211 ns after it. The native control took
87.2 ns. In the covariance benchmark, all four paired median changes stayed
within 0.5% for SIMD.

## Shared template across Node workers

`./bm --case template_pool_1 --seed 42` and `./bm --case template_pool_12 --seed 42`
measure a pool with one or twelve actual Node workers on the same number of
eligible CPUs. Each sweep submits 32 to 256 independent order-32 covariance
forecasts using the same fixtures and six-step program described above. Both
cases time native JavaScript and serial precompiled Wasm SIMD alongside the
pool so each run has local references. Each timed output includes the
observation variance, likelihood and full covariance. The probe compares
every result with native JS
outside the timed intervals.

Four warmup rounds precede eight timed rounds per size and process. Each case
collects three fresh processes and reports the median native wall-time process.
Wall time includes job dispatch, argument and input staging, guest computation,
returning the matrix, and collecting ordered results. Workers boot and install
the template before timing. Process CPU time sums time across threads.

November 30, 2026, Node 24.22.3 on Linux amd64. Median wall milliseconds per
sweep for the two-result program (`covariance-worker-pool-v3`). The native and serial columns use
the twelve-core-affinity run so they have the same timing cohort as the
twelve-worker pool.

| Forecasts | Native JS | Serial Wasm SIMD | 1 worker | 12 workers |
| ---: | ---: | ---: | ---: | ---: |
| 32 | 16.489 | 5.357 | 5.734 | 1.695 |
| 64 | 33.081 | 10.571 | 11.463 | 3.764 |
| 128 | 66.061 | 21.560 | 23.620 | 7.291 |
| 256 | 132.586 | 42.246 | 45.737 | 10.234 |

The twelve-worker pool was 4.47× as fast as the one-worker pool and
4.13× as fast as serial SIMD at 256 forecasts. It used 75.860 ms of
process CPU time versus 43.049 ms for serial SIMD in the same run. Both
cases are initial `UNBASELINED` measurements. The generated reports retain
the three fresh processes and all wall and CPU samples.

## 3D point-cloud registration

The [Forth program](../integration/rotation.forth) rotates each object's 64 model
landmarks with its own 3D rotation matrix. It emits four values per object
in order: the integer ID and the three floating-point coordinates of its
rotated centroid. It also returns a 64×64 row-major matrix of squared distances
between rotated model points and 64 observed points. A correspondence solver
can use the matrix to match points. The
[runnable example](../examples/rotate-point-clouds.mjs) compares two poses.

The program lifts each model point to `[x, y, z, |p|², 1]`. Rigid rotation
preserves the last two coordinates. Dotting the rotated column with the
observation row `[-2qₓ, -2qᵧ, -2q_z, 1, |q|²]` gives `|q − Rp|²`.
Wasm SIMD evaluates pairs of model points in independent lanes. The native
JS comparison unrolls the three coordinate products and reuses the invariant
norms. A closed-form quarter-turn test independently verifies the centroid
and all distances for a small fixture.

```sh
./bm --case rotation_3d_1 --seed 42
./bm --case rotation_3d_12 --seed 42
```

Both cases sweep 32, 64, 128, and 256 objects. A 256-object sweep rotates
16,384 model points, returns 1,024 typed values, and builds 1,048,576
distance scores. The timed region includes guest input staging, dispatch
where applicable, and collection of all outputs. Fixture generation, worker
startup, compilation and correctness checks occur outside timing. Each
process runs four warmup rounds and nine timed rounds per path. Each sample
averages 16 independent sweeps, with all results checked after each sweep's
timer stops. The profiling engine runs three fresh processes and reports the
median native wall-time process for each case.

November 30, 2026, Node 24.22.3 on Linux amd64. Median wall milliseconds per
sweep. Native JS and serial SIMD columns use the twelve-core-affinity cohort,
and the one-worker column uses the one-core-affinity cohort.

| Objects | Native JS | Serial Wasm SIMD | 1 worker | 12 workers |
| ---: | ---: | ---: | ---: | ---: |
| 32 | 0.496 | 0.470 | 0.842 | 0.418 |
| 64 | 0.982 | 1.043 | 1.498 | 0.763 |
| 128 | 2.353 | 2.030 | 4.214 | 1.210 |
| 256 | 4.492 | 4.141 | 9.376 | 2.066 |

At 256 objects the twelve-worker pool was about 2.17× as fast as native JS by
wall time and used 10.919 ms of process CPU time versus 5.581 ms for native JS.
On one-core affinity the native and serial SIMD medians were 7.311 ms and
5.943 ms. Both cases are `UNBASELINED` and preserve the raw samples and checks.

## Automatic SIMD pairing

The compiler groups independent floating-point expressions with matching
operation shapes. We compared three pinned Wasm builds with the same matrix
SIMD support and different interpreter strategies. The control disables
expression pairing. The generic build runs two lanes on a vector stack. The
selected SIMD build adds a specialized evaluator for one-operation pairs.
LLVM IR for the pairing evaluator contains `<2 x double>` add, subtract,
multiply, and divide. The final Wasm contains the corresponding `f64x2`
instructions. The stripped Wasm grew from 57,890 to 60,695 bytes.

```sh
./bm --case packing_simple_1 --seed 42
./bm --case packing_pipeline_1 --seed 42
./bm --case packing_compile_1 --seed 42
```

The `simple` case subtracts paired per-channel inputs. `pipeline` applies a
gain and bias, subtracts a reference, and squares the residual. The two run
cases bind the inputs before timing and measure execution plus reading all
emitted values. `compile` times a compile and release of the pipeline source.
Each timing sample averages eight sweeps. The warmed benchmark checks output
arrays against JavaScript arithmetic between sweeps. The reported sizes below
use 32 independent expressions per program.

| Host | Workload | Scalar interpreter | Generic pairing | Pairing with short fast path |
| --- | --- | ---: | ---: | ---: |
| Linux amd64 | Simple, 4,096 runs | 2.194 ms | 1.590 ms | 1.338 ms |
| Linux amd64 | Pipeline, 4,096 runs | 4.398 ms | 2.248 ms | 2.290 ms |
| Linux amd64 | Pipeline, 512 compiles | 3.952 ms | 4.959 ms | 4.960 ms |
| Apple M4 Max | Simple, 4,096 runs | 1.180 ms | 0.764 ms | 0.680 ms |
| Apple M4 Max | Pipeline, 4,096 runs | 2.532 ms | 1.146 ms | 1.173 ms |
| Apple M4 Max | Pipeline, 512 compiles | 1.907 ms | 2.315 ms | 2.296 ms |

Both hosts ran the same hash-verified Wasm artifacts with Nix-pinned Node
24.22.3. Linux results use one-CPU affinity. The corresponding `*_12`
cohorts also passed the timing policy as `UNBASELINED`. Packing here is
intra-thread SIMD. Apple Silicon results are medians of three process medians
without affinity enforcement. The short path helps the simple workload on
both machines. The generic evaluator handles the pipeline, for which the
added compile cost broke even after about four runs on Linux and three on
the M4 Max in this measurement.

As a control, the covariance program has no eligible pair. Three one-CPU
runs with the same SIMD matrix kernels produced 13.66–13.86 ms medians with
packing disabled and 13.81–13.89 ms medians with the selected build. Each
sample ran 128 order-32 forecasts.

### Four-lane binary32 packing

The same workload uses `f32x4` for nearest-even binary32. Fixtures use
non-dyadic inputs and the JavaScript oracle calls `Math.fround` after every
arithmetic operation. The Wasm builds use the same matrix kernels. The
control runs the scalar interpreter, and the other builds pack four
expressions with and without a short-expression specialization.

```sh
./bm --case packing_f32_pipeline_1 --seed 42
./bm --case packing_f32_simple_12 --seed 42
./bm --case packing_f32_compile_12 --seed 42
```

| Host and workload, 32 channels | Scalar interpreter | SIMD packing |
| --- | ---: | ---: |
| Linux, squared-residual pipeline, 4,096 runs | 5.102 ms | 1.936 ms |
| M4 Max, squared-residual pipeline, 4,096 runs | 3.043 ms | 0.808 ms |
| Linux, squared-residual pipeline, 512 compiles | 7.861 ms | 9.220 ms |
| M4 Max, squared-residual pipeline, 512 compiles | 3.276 ms | 3.734 ms |

Each benchmark warms the paths for four rounds and times nine rounds with
rotating path order. The Linux pipeline result used one-CPU affinity on
Node 24.22.3. Linux compilation used twelve-CPU affinity on the same host.
The single-CPU Linux compile and simple cases exceeded the timing variation
policy. The matching twelve-CPU cases passed. M4 Max used Node 24.21.0 with
default affinity. The execution timings include reading all outputs.

### SIMD for patrol projections

The Quiet Depths math inventory lists 44 world functions that use both
sine and cosine, and 10 that use both an angle and a distance norm. These
are static call-site counts. For scalar calls, use `sincos` when a calculation
needs sine and cosine of the same angle. Preserve the order of
nested `hypot` calls when grouping a three-coordinate norm, and compute
`exp` and `expm1` separately to preserve both roundings.

The following prototypes use identical arithmetic and the same paired trig
kernel. The single-row degree projection uses sampled game inputs. The
contact cases use a generated operation fixture from the same rows. The
bulk prototype processes 256 contacts per Wasm call. The staged variant
includes copying each typed input batch into Wasm memory. Every scalar and
SIMD result was compared before timing.

| Prototype workload | Linux scalar | Linux SIMD | M4 Max scalar | M4 Max SIMD |
| --- | ---: | ---: | ---: | ---: |
| Degree-to-coordinate projection, one call per row | 40.49 ns | 44.74 ns | 16.84 ns | 18.27 ns |
| Contact extrapolation, one call per row | 12.01 ns | 11.89 ns | 5.86 ns | 5.68 ns |
| Contact extrapolation, 256 staged rows per call | 1.41 ns | 1.13 ns | 0.98 ns | 0.84 ns |
| Contact extrapolation, 256 rows already in Wasm memory | 0.95 ns | 0.65 ns | 0.48 ns | 0.34 ns |

Times are per row and exclude setup. The results are the medians of three
fresh-process medians with six warmup samples and eleven measured samples.
Linux Node 24.22.1 was pinned to one logical CPU. M4 Max Node 24.21.0 used
default affinity. Single-row calls return two numbers, and the bulk calls
write two consecutive numbers per row. The staged bulk benchmark includes
input copies from typed arrays. Bulk output remains in Wasm memory.

Packing arguments into vectors costs too much in the single-row degree
projection. The compiled path stays scalar. A bulk direct-call design can
use vector loads and stores on contiguous rows, where the prototype shows
a gain on both hosts.

### Batched Worth rotations

`compileRows` applies one Worth program to multiple points. The 2D case
rotates around a pivot. The 3D case translates each point about a common
pivot, applies a three-axis matrix, and translates back. The angle
coefficients are prepared once before timing, and both batched paths
include input staging and copying results into reusable typed arrays.
The harness checks every output against the same ordered arithmetic.

```sh
nix build .#batch --out-link .nix-out/row-bench
node bench/row-rotation.mjs .nix-out/row-bench
```

Pass an older package path as the optional second argument to reproduce a
comparison against its one-call-per-point `compileDirect`. The program
prints JSON lines, including all samples at 32, 256, 1,024, and 8,192 points.

| Workload | Host | JavaScript | Direct Worth per point | Scalar rows | SIMD rows |
| --- | --- | ---: | ---: | ---: | ---: |
| 2D rotation, 256 points | Linux | 1.89 ns | 33.69 ns | 3.17 ns | 2.64 ns |
| 2D rotation, 256 points | M4 Max | 0.82 ns | 15.86 ns | 1.62 ns | 1.24 ns |
| 3D rotation, 8,192 points | Linux | 3.55 ns | 92.64 ns | 4.21 ns | 3.11 ns |
| 3D rotation, 8,192 points | M4 Max | 1.37 ns | 45.01 ns | 2.45 ns | 1.84 ns |

Times are per point. The comparison uses `9ca169c` for direct Worth per
point. The medians come from three fresh Node processes with six warmup
samples and nine retained samples per path in rotating order. Linux used
one-CPU affinity on Node 24.22.1. M4 Max used default affinity on Node
24.21.0. The two hosts built byte-identical Wasm.

#### Small contact batches

The Quiet Depths contact program takes five varying columns for position,
velocity and age. Its two outputs use separate multiply and add rounding.
The comparison reuses caller-owned arrays and times copying inputs and
outputs. Scalar and SIMD results agreed with one direct call per row at
0, 1, 2, 3, 4, 8, 12, 32 and 256 rows, including odd tails and special
float values.

| Rows | Host | Repeated direct calls | Scalar rows | SIMD rows |
| ---: | --- | ---: | ---: | ---: |
| 4 | Linux | 0.141 µs | 0.649 µs | 0.647 µs |
| 4 | M4 Max | 0.058 µs | 0.265 µs | 0.263 µs |
| 12 | Linux | 0.390 µs | 0.682 µs | 0.686 µs |
| 12 | M4 Max | 0.158 µs | 0.264 µs | 0.260 µs |
| 32 | Linux | 1.002 µs | 0.728 µs | 0.716 µs |
| 32 | M4 Max | 0.419 µs | 0.287 µs | 0.281 µs |
| 256 | Linux | 8.405 µs | 1.160 µs | 0.969 µs |
| 256 | M4 Max | 3.314 µs | 0.512 µs | 0.444 µs |

Times are per batch and use the same hosts and revisions as the rotation
measurement, with six warmup and eleven timing samples. Small batches spend
more time validating and staging the columns than computing the projection.

#### Resident contact batches

The [contact benchmark](../bench/contact-crossover.mjs) uses the same
two-coordinate projection, with a uniform tick added to each contact's
starting age. It reads both outputs for every contact in the timed loop.
The resident case loads the five contact columns once and updates the
tick on each invocation. The refill case copies all five columns into
the frame on each invocation. The other paths use the same inputs and
return both columns. All paths matched the ordered JavaScript expression
bit for bit at every size and phase. The output digests matched across
hosts and CPU affinities.

```sh
product=$(nix build .#batch-3d-simd --no-link --print-out-paths)
node bench/contact-crossover.mjs "$product"
```

Warmed wall-clock nanoseconds per batch are the median of three fresh
process medians, each with six warmup and nine timed samples. The Linux
cohort used one CPU on a Threadripper 3990X with Node 24.22.3. The twelve-CPU
cohort reached the same clear refill crossover among the tested sizes.
Apple M4 Max used Node 24.21.0 and default affinity. The package was
3D Essentials SIMD at `c87bcee`.

| Host | Contacts | Native JS, resident | Scalar frame, resident | SIMD frame, resident | Native JS, refill | SIMD frame, refill |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Linux | 8 | 48 | 32 | 29 | 49 | 102 |
| Linux | 32 | 137 | 74 | 60 | 140 | 142 |
| Linux | 64 | 256 | 129 | 100 | 261 | 202 |
| Linux | 256 | 990 | 474 | 356 | 997 | 565 |
| Apple M4 Max | 8 | 20 | 17 | 15 | 20 | 51 |
| Apple M4 Max | 32 | 56 | 40 | 31 | 57 | 80 |
| Apple M4 Max | 64 | 105 | 74 | 57 | 104 | 114 |
| Apple M4 Max | 256 | 411 | 293 | 226 | 419 | 386 |

With resident contact columns, frames led native JS from the smallest
tested batch of one contact, where the frame runs scalar. Refilling
the columns each tick, the first tested size that won in all three fresh
processes was 64 on Linux and 256 on M4 Max. At 32 contacts on Linux, the
refilled frame took 142 ns, copying SIMD rows took 632 ns, and repeated
direct Worth calls took 1,129 ns. Refresh frequency and the host's existing
column layout therefore matter for choosing a path on the game workload.

Quiet Depths also replayed its recorded fixes with a shared clock and
individual fix timestamps. The frame computed `max(0, clock - fixTime)`
before the projection. With both outputs consumed, the single-CPU Node
medians per snapshot were 49 ns direct and 43 ns with a fully refilled
frame at one contact, 185 ns and 129 ns at four, and 327 ns and 213 ns at
eight. All compared rows matched exactly. Checking five fields before
writing cost 363 ns at eight contacts, even though only 10 of 13,440
visited lanes changed. These measurements start with collected fixes.
The full Elm producer and consumer timing remains a game-side check.

### Resident register-frame transforms

The [pose example](../examples/register-frame-pose.mjs) rotates and translates
the same binary64 point cloud through 32 poses. Every path uses the same
ordered multiplies, additions and subtraction and retains both coordinate
columns. The fixture computes sine and cosine once per pose before timing.
The register paths populate point columns once, write four uniform values
per pose, and read result coordinates through the frame views. The
`compileRows` path copies inputs and outputs using reusable host arrays.
`compileDirect` runs the positional-argument stack program once per point.
The JavaScript loop writes to reusable typed arrays.

```sh
product=$(nix build .#batch-3d-simd --no-link --print-out-paths)
node examples/register-frame-pose.mjs "$product" --benchmark
```

The benchmark checks both full output columns for each pose against
JavaScript before timing. Each timed iteration also consumes two result
values. Time is wall-clock nanoseconds per pose, including the transform,
with six warmup and nine measured samples of 8,192 invocations in each
process. The table reports the median of three process medians on an
AMD Ryzen Threadripper 3990X with Linux amd64, Node 24.22.1, and
3D Essentials at `30154ef`.

| Logical CPUs available | Points | Native JS | Direct Worth per point | Copying SIMD rows | Scalar frame | SIMD frame |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 31 | 46 | 1,168 | 477 | 46 | 35 |
| 1 | 512 | 786 | 18,866 | 862 | 445 | 229 |
| 12 | 31 | 46 | 1,175 | 485 | 46 | 34 |
| 12 | 512 | 785 | 18,937 | 867 | 443 | 228 |

All paths use one application thread. At 512 points with one CPU available,
resident scalar Worth was 1.8× as fast as the JavaScript loop, and resident
SIMD Worth was 3.4× as fast. The 31-point case exercises the scalar tail.

#### Quiet Depths sonar pilot

Quiet Depths separately tested the same frame API on its production sonar
projection and rendering pipeline. Its pilot used the game's two scribbler
strip widths and 48 poses from four recorded patrols. It loaded band
centers into the frame once per width and wrote the changing pose values
per scan. Node and packaged Chromium matched 91,392 coordinates and 43,008
rendered pixel bytes. Deliberately changing resident coordinates changed
the rendered pixels.

Warmed one-CPU medians with Node 24.22.2 follow. These are nanoseconds per
projection including the pose writes and two result reads.

| Width | Inline JS | Copying SIMD rows | Scalar frame | SIMD frame |
| ---: | ---: | ---: | ---: | ---: |
| 384 | 507 ns | 713 ns | 301 ns | 191 ns |
| 512 | 647 ns | 813 ns | 376 ns | 222 ns |

The complete 512-sample scan line took 2.119 ms inline, 2.113 ms with a
scalar frame, and 2.152 ms with a SIMD frame. The SIMD projection saves
about 0.43 µs within a roughly 2.1 ms scan. Chart-depth evaluation accounted
for 84.8% of in-scan samples in the baseline CPU profile. The pilot kept the
existing production renderer and pin.

#### Five-wave hull response with paired sine and cosine

The [wave benchmark](../bench/register-waves.mjs) computes heave, pitch,
and roll for 384 synthetic poses. Each pose uses five independent
binary64 wave phases. The timed frame paths write four five-element columns,
evaluate the wave responses, and read and fold the three output columns
in wave order. All paths use the same precomputed phases and lever factors.
The SIMD frame runs two pairs of waves and one scalar tail. Each wave calls
the same scalar CORE-MATH paired kernel.

```sh
product=$(nix build .#batch-3d-simd --no-link --print-out-paths)
node bench/register-waves.mjs "$product"
```

Every timed path reproduced the same three binary64 outputs for each
pose. All nine processes produced digest
`542b789ccf83d7286e19ffadb76674a0dd6427e8e547d7f50875c6a3871b3c96`.
The numbers are nanoseconds per five-wave aggregate, using the median of
three process medians per host configuration. Each process alternated
paths through six warmup and nine measured samples of 32,768 poses.
Linux used Node 24.22.3 and a Threadripper 3990X. M4 Max used Node 24.21.0
and default affinity. All paths use one application thread.

| Host | Separate scalar calls from JS | Direct pair from JS | Separate SIMD frame | Paired scalar frame | Paired SIMD frame |
| --- | ---: | ---: | ---: | ---: | ---: |
| Linux, one CPU available | 740 ns | 254 ns | 777 ns | 262 ns | 253 ns |
| Linux, twelve CPUs available | 762 ns | 258 ns | 773 ns | 265 ns | 268 ns |
| Apple M4 Max | 358 ns | 105 ns | 373 ns | 106 ns | 105 ns |

Pairing cut the SIMD frame time by 2.9–3.6×. Timing the same workload with
direct pairs from JavaScript gave similar results to the paired frames.
The frame arithmetic showed little additional speedup from SIMD on five
lanes. The paired kernel accounts for the large gain here. These timings
cover the wave aggregate within a hull calculation.

Quiet Depths then timed the full five-wave hull calculation with heading
conversion, phases, lag and scale, forward and starboard lever factors,
register refills, and the ordered three-output fold. Each option reproduced
the scalar sums and previous packaged renderer pose for all 384 cases. The
table shows warmed microseconds per hull sample from three fresh Node 24
processes with one Linux CPU available.

| Scalar loop | Direct pairs | Separate-trig frame | Paired wave phase | Paired wave phase and forward lever |
| ---: | ---: | ---: | ---: | ---: |
| 1.907 µs | 1.044 µs | 1.828 µs | 1.369 µs | 0.851 µs |

With twelve CPUs available, the scalar loop took 1.947 µs and pairing both
angles took 0.866 µs. The candidate shares those programs between patrol
and rendering. Its packaged pose check also passed five cutoff and
signed-zero cases. The game's broader release checks were in progress
when these timings were reported.

#### Ordered sums from resident registers

The paired wave benchmark also compares three ways to sum its three
result columns. The host can add the five lanes of each column directly,
pass all 15 values to `compileDirect`, or return three ordered sums from
the frame itself. A separate Wasm fold over the same memory measures
the cost of a second host call. All four match the same 384-pose digest.

```sh
product=$(nix build .#batch-3d-simd --no-link --print-out-paths)
node bench/register-waves.mjs "$product"
node bench/register-sums.mjs "$product"
```

These are nanoseconds per five-wave aggregate, including the register
refills and consuming all three results. Each row is the median of
three process medians with six warmup and nine measured samples.

| Host | JS fold | 15-argument Worth fold | Separate resident fold | Same-call resident fold |
| --- | ---: | ---: | ---: | ---: |
| Linux, one CPU available | 366 ns | 529 ns | 358 ns | 340 ns |
| Linux, twelve CPUs available | 350 ns | 498 ns | 373 ns | 339 ns |
| Apple M4 Max | 127 ns | 175 ns | 132 ns | 127 ns |

At five lanes, adding across two columns with `f64x2.add` produced
312 ns on one Linux CPU and 126 ns on M4 Max. The measured difference
was small, so short folds use unrolled scalar addition. Above eight
lanes, a program with one unconditional store to each summed column
can add the value as it is written. Each accumulator follows lane order.

In the resident arithmetic benchmark, the program computed three columns
and returned their totals. At 512 lanes, the JavaScript fold and same-call
Worth fold took 899 and 545 ns on one Linux CPU, and 445 and 328 ns on M4
Max. At five lanes with only cheap arithmetic, JavaScript took 64 ns
versus 106 ns for the same-call fold on Linux. The arithmetic and range
tests also cover the scalar tail, positive zero, cancellation, and
multiple writes.

Quiet Depths tested the same one-call option in its five-wave hull
calculation. The producer and register refills were identical, and the
fold returned heave, pitch slope, and roll slope. From three fresh Node
24.22.2 processes per cohort, its median full wave sample took 1.060 µs
with the JavaScript fold and 1.021 µs with the same-call fold on one CPU.
With twelve CPUs available, the medians were 1.008 and 1.012 µs. The times
include all 384 checked poses. In the packaged renderer, including request
decoding and pose return, medians went from 4.873 to 5.053 µs and from
4.581 to 4.671 µs respectively, with overlapping run-to-run spread.

The 384 sets of sums and poses matched exactly, and the installed site
matched its separate frozen 389-pose digest. The worker matched the
previous release on 25,080 replay calls and canonical worlds. Chromium
and Linux WebKit matched the same 25,080 Node replay calls, and WebKit
resumed offline. Quiet Depths adopted the fold in its candidate build.

#### Complete sonar lines with resident chart programs

Quiet Depths later tested the complete chart stages against its packaged
scalar CORE-MATH-backed renderer. It replayed 48 poses from four archived
patrols spanning five seeded chart contexts. The Chromium 158 medians were
1.600 to 0.344 ms at width 384 and 2.102 to 0.444 ms at width 512, using
nine alternating warmed samples. Those timings included both terrain
queries, scan and echo setup, all pixel writes, and wreck overlays. Node
24.22.2 reproduced the drop with either one or twelve CPUs available.

Quiet Depths reported exact agreement on 108,416 primary depths, 108,105
active offset depths, and 43,008 final pixels in both runtimes. Its control
changed a pixel when it perturbed a resident depth. The game used SIMD for
the first shelf, scalar lanes for guarded stages, and skipped the offshore
stage for strips inside the shelf. One-lane versions of the same programs
matched all 3,316 single-point inputs, including boundaries and island
centers. Warm one-CPU medians were 0.21 µs on the surveyed shelf and 1.1 µs
offshore, down from 1.8 µs and 2.8 µs respectively.

#### Guarded binary64 terrain strips

The [terrain benchmark](../bench/register-terrain.mjs) computes terrain
depth for 384- and 512-sample strips. It combines two exponential shoals,
ordered sine and cosine, and a lazy offshore shelf blend. The frame keeps
the coordinates in Wasm, updates two broadcast phase values each run, and
writes the depth column in place. The two host loops reuse their output
arrays. One calls CORE-MATH for each trig and exponential operation and
uses the same arithmetic order. The other uses JavaScript `Math`.

```sh
product=$(nix build .#batch-3d-simd --no-link --print-out-paths)
node bench/register-terrain.mjs "$product"
```

Before timing, the frame matched every scalar CORE-MATH reference output
bit for bit across 16 phase pairs at each width, on Linux and macOS.
At width 512, JavaScript `Math` differed in 84 of 8,192 outputs on Linux,
and in 83 on Apple Silicon. The largest absolute difference on either
host was `5.684341886080802e-14`.

Times are wall-clock microseconds per strip, including phase updates and
one result read. Each number is the median of three fresh process medians,
each with six warmup and nine measured samples of 512 runs. Linux used
Node 24.22.1 on an AMD Ryzen Threadripper 3990X. Apple M4 Max used
Node 24.21.0 and default affinity. All paths use one application thread.
Worth uses scalar groups so each lane evaluates only its chosen branch.

| Host | Samples per strip | Native JS | Scalar kernel calls from JS | Worth register frame |
| --- | ---: | ---: | ---: | ---: |
| Linux, one CPU available | 384 | 59.1 µs | 156.1 µs | 127.8 µs |
| Linux, one CPU available | 512 | 80.0 µs | 205.6 µs | 169.2 µs |
| Linux, twelve CPUs available | 384 | 60.2 µs | 157.7 µs | 128.1 µs |
| Linux, twelve CPUs available | 512 | 81.3 µs | 216.5 µs | 169.8 µs |
| Apple M4 Max | 384 | 25.1 µs | 79.7 µs | 65.0 µs |
| Apple M4 Max | 512 | 34.4 µs | 106.3 µs | 85.8 µs |

#### Guarded SIMD experiment on complete sonar lines

In a Node 24.22.3 profile of 2,880 complete 512-pixel sonar lines, the
guarded offset shelf accounted for 18% of the samples. In the 48-pose
corpus, 12,110 of 12,288 offset pairs had both lanes active, 124 had
neither active, and 54 had one active. Every strip contained some
inactive lanes.

The prototype ran a vector body for all-active pairs, skipped all-inactive
pairs, and ran just the selected scalar lane for mixed pairs. A raw import
that rejects inactive inputs verified skipped kernel calls and the odd
scalar tail. The scalar and prototype profiles produced the same full
pixel digest across all 48 poses.

| Complete line, warmed | Scalar guards | Prototype |
| --- | ---: | ---: |
| Linux, one CPU available | 0.449 ms | 0.454 ms |
| Linux, twelve CPUs available | 0.456 ms | 0.449 ms |

These are three-process medians with six warmup and nine measured samples
of 288 complete lines. The one-CPU isolated offset stage improved from
81.1 to 78.6 µs with a dense mask. A cheap affine stage with one active lane
in every pair regressed from 0.55 to 1.15 µs. The released compiler keeps
scalar guards because the complete-line gain fell within measurement
variation and the mixed-mask arithmetic regression was repeatable.

### Binary-angle heading updates

The [BAM benchmark](../bench/bam-heading.mjs) advances a wrapping `u32`
heading and returns the shortest signed steering error. It checks every
heading and error in an 8,192-step trace against a BigInt reference before
timing. North crossing in both directions and the negative half-turn tie
also have separate acceptance cases. The same trace produced checksum
`1229462981` on Linux amd64 and Apple M4 Max.

```sh
product=$(nix build .#batch-3d-simd --no-link --print-out-paths)
node bench/bam-heading.mjs "$product"
```

Warmed nanoseconds per update and error, including two returned values
and checksum work, are the median of three fresh process medians.
Each process ran six warmup and nine measured samples per path, with 32
replays in each sample. The raw Wasm path runs the module generated by
Worth using i32 parameters and results. The JavaScript `compileDirect`
adapter accepts and returns the public `u32` BigInt values.

| Host | Native JS | Generated raw Wasm | `compileDirect` |
| --- | ---: | ---: | ---: |
| Linux, one CPU available, Node 24.22.1 | 41.8 ns | 47.8 ns | 219.3 ns |
| Linux, twelve CPUs available, Node 24.22.1 | 41.8 ns | 47.1 ns | 223.1 ns |
| Apple M4 Max, Node 24.21.0 | 22.0 ns | 24.0 ns | 91.5 ns |

These results cover boundary costs for this standalone integer update.
The trace starts in BAM and establishes replay parity for the same integer
inputs. Historical floating-point replays need their original heading
calculation to retain their existing digests.

#### Signed i32 JavaScript adapter

The same benchmark also measures `i32 stacktypes` with signed JavaScript
number arguments and results. The heading and turn step carry the same
32 bits as in the `u32` program. The subtraction result is already signed.
The two programs, the raw Wasm call, and native JS reproduced the same
8,192-step trace and checksum `1229462981`.

| Host | Native JS | Generated raw Wasm | `compileDirect` u32 | `compileDirect` i32 |
| --- | ---: | ---: | ---: | ---: |
| Linux, one CPU available, Node 24.22.3 | 41.4 ns | 49.4 ns | 257.6 ns | 52.7 ns |
| Linux, twelve CPUs available, Node 24.22.3 | 42.5 ns | 52.3 ns | 271.7 ns | 53.9 ns |
| Apple M4 Max, Node 24.21.0 | 20.2 ns | 22.8 ns | 91.2 ns | 23.6 ns |

Each column uses the same warmed harness, two results, and checksum work.
The `i32` call includes public argument validation and the host's signed-bit
conversion of the inputs. All entries are medians of three fresh process
medians. The 3D Essentials SIMD module grew from 589,325 to 624,252 bytes
with the additional signed integer stack.

### Four-input direct arithmetic

The [direct integer benchmark](../bench/integer-direct.mjs) computes
`a * b + c - d` on 4,096 signed inputs within the exact range of every
path. It checks each result against a BigInt reference before timing.
Every timed path produced checksum `456471749`.

```sh
product=$(nix build .#batch-3d-simd --no-link --print-out-paths)
node bench/integer-direct.mjs "$product"
```

Times are warmed nanoseconds per result, including input reads and
checksum work. Each entry is the median of three fresh process medians
with six warmup and nine measured samples each. Linux used Node 24.22.3
on an AMD Ryzen Threadripper 3990X. The M4 Max used Node 24.21.0 and
default affinity. All paths use one application thread. The prior adapter
is from `b0ce510`.

| Host | Native JS | Raw Wasm `f64` / wrapping `i32` | Worth `f64` | Worth wrapping `i32`, prior → current | Worth checked `i32`, prior → current |
| --- | ---: | ---: | ---: | ---: | ---: |
| Linux, one CPU available | 9.24 | 13.44 / 11.27 | 16.23 | 32.89 → 17.35 | 51.87 → 17.86 |
| Linux, twelve CPUs available | 9.43 | 13.57 / 11.46 | 16.40 | 33.28 → 17.55 | 52.74 → 18.00 |
| Apple M4 Max | 4.40 | 5.86 / 5.25 | 7.64 | 22.67 → 11.48 | 26.69 → 9.92 |

The raw wrapping body uses `i32.mul`, `i32.add`, and `i32.sub`. Worth's
JavaScript adapter validates each signed argument. Fixed-arity adapters
for four and five arguments avoid the generic argument loop. A guarded
single-`i32` result reads its status global only for a zero result, since
all failures return zero. The benchmark includes a successful zero, and
the test suite exercises overflow at each of the three operations.

In a separate replay of the Quiet Depths timing fixture, Node 26.14.0 on
one Linux CPU measured 7.02 ns for JavaScript, 14.25 ns for Worth `f64`,
and 10.87 ns for Worth wrapping `i32`. The same fixture measured 27.33 ns
for wrapping `i32` on Quiet Depths' former `aaef564` pin. All 2,048 inputs
and every timed checksum matched in three fresh processes per build.

### Two-argument floats and short `i64` signatures

The [direct signature benchmark](../bench/direct-signatures.mjs) uses
`compileDirect` from each packaged build. It compares every result for
2,048 input rows against a JavaScript `Math.fround`, `Number`, or `BigInt`
reference and checks the checksum in every timed sample. The two-input
workloads add their arguments. The four-input `i64` workload wraps
`a * b + c - d` at 64 bits.

```sh
product=$(nix build .#batch-3d-simd --no-link --print-out-paths)
node bench/direct-signatures.mjs "$product" f64
```

Pass `f32`, `f64`, `i64-2`, or `i64-4` to choose a workload, and an optional
baseline package path to interleave both builds. The baseline below is
`4d1ba9c`. Times are warmed nanoseconds per call, including the input reads
and checksum. Each value is the median of three fresh process medians,
with six warmup and nine measured samples per process. The Linux system
was a Threadripper 3990X with Node 26.14.0. The M4 Max used Node 24.21.0
with default affinity. Each run used one application thread.

| Workload | Linux, one CPU | Linux, twelve CPUs available | Apple M4 Max |
| --- | ---: | ---: | ---: |
| `f32` add | 35.0 → 22.5 | 32.0 → 20.8 | 15.2 → 10.3 |
| `f64` add | 33.0 → 22.1 | 35.4 → 21.5 | 15.2 → 10.5 |
| `i64` wrapping add | 72.5 → 48.7 | 68.8 → 53.6 | 29.9 → 21.4 |
| `i64` wrapping multiply, add, subtract | 89.2 → 58.5 | 92.3 → 62.9 | 40.0 → 25.6 |

The packaged guest Wasm was byte-identical before and after on both
hosts. The new wrappers improve the JavaScript call boundary. One shared
wrapper with a runtime-selected validator nearly doubled `i32` latency in
an interleaved integer and float benchmark on Node 26. The implementation
uses separate validators with fixed call sites for each argument type.
