# Scalar qualification evidence

Implementation commit: `8089d9b`. Verification performed November 30, 2026 on
Linux amd64 with Nix 2.35.6, pinned Zig 0.17.1, Node 24.22.3, Wasmtime 51.0.0,
MPFR 4.2.2 and WABT 1.0.41. No remote push, release or CI service run is claimed.

`./test` passed freshly in both ReleaseFast and ReleaseSafe; `nix flake check`
passed the same complete suite inside the Nix sandbox. The final precommit
fresh runtime was 1.21 seconds, with about four seconds of cached preparation.
An earlier cold module preparation took 123 seconds, separate from test
execution. These are suite observations, not library performance benchmarks.

| Export | MPFR vectors per profile | Result |
| --- | ---: | --- |
| cr_sinf | 4676 | All matched |
| cr_cosf | 4676 | All matched |
| cr_expf | 4442 | All matched |
| cr_logf | 5150 | All matched |
| cm_fma64 | 6297 | All matched |
| cm_fma32 | 6295 | All matched |
| Total | 31536 | Zero mismatches |

This is 63,072 comparisons across the two real profiles. NaNs compare by
classification; all other values, including signed zeros, compare by bits.
The independently compiled unfused control runs the same vectors and produces
175 FMA mismatches. Both FMA precisions must fail that control, while the four
scalar functions must still match. This establishes that the numerical gate
detects replacing fusion with separate multiplication and addition.

The suite also checks exact imports/exports, a fixed 320 KiB scalar memory ceiling,
actual LLVM FMA intrinsics, absence of relaxed instructions and unsafe fast
arithmetic, absence of Nix store paths in the module bytes, upstream inventory,
source/license notices and toolchain/source provenance. Wasmtime smoke calls
exercise all four kernels and a binary64 FMA cancellation case; Node/V8 runs
the full numerical corpus. Wasmtime caching is explicitly disabled, including
inside the sandbox with an unwritable HOME.

Two integration failures were caught and corrected before the implementation
commit: the explicit linker export list initially omitted Zig's FMA support
exports, and the sandboxed host initially attempted to create a Wasmtime cache
under its unwritable HOME. The same checks pass with the export list corrected
and cache disabled. No check was skipped or weakened.

The later bounded-batch increment adds deterministic checks of the actual host
and guest loop call counts, operand sequence, counter ceiling and result
equivalence to the complete suite. Its timing observations and unbaselined
status are recorded separately in [boundary-benchmark.md](boundary-benchmark.md).

This numerical evidence does not exhaust the binary32 input domain, qualify all 193
upstream declarations, promise directed rounding/NaN payloads/C exceptions, or
establish batching speedups. Follow [scalar-contract.md](scalar-contract.md) for
the supported scalar surface and the [batching runtime reference](batch-runtime.md)
for compiled programs, execution limits, and worker template behavior.

## Fresh suite timing

On Linux amd64 with Node 24.22.3, the median fresh execution time fell from
8.48 s to 4.30 s over three alternating runs of the same 22 checks. The
runner uses up to four independent processes for correctness checks and
runs the benchmark checks afterward. The times exclude Nix preparation
and include fresh numerical oracle and worker execution.

The binary32 unary oracle evaluates directly at IEEE binary32 precision
in MPFR, with the binary32 exponent range and gradual underflow. The
resulting vectors matched the previous interval oracle byte for byte
in all four rounding modes and in the combined FMA fixture. Both
generators produced 704,032 identical rows across those invocations.

The binary64 oracle uses the same approach at 53 significant bits and
with the binary64 exponent range. It produced identical bytes to the
interval oracle across 433,010 sampled and boundary rows, including
37 unary and paired-output files plus `atan2`, `hypot`, and `pow`.

With the short-format geometry cases, the medians from three runs with
four, six, and eight correctness processes were 5.71 s, 5.18 s, and
5.15 s on Linux amd64. The runner now allows up to eight processes and
checks binary16 and bfloat16 in separate processes. The benchmark checks
still run after numerical and runtime correctness.

Completing the short-format gamma families raised one local fresh run
to 7.82 s. Three independent groups per short format passed the same
numerical coverage in 5.46 s in a subsequent run.

The checked-conversion and guarded register-frame suite passed in 6.195 s
with Node 24.22.3 on Linux amd64. The prior register-frame baseline took
6.194 s on the same host. Both exceed the runner's five-second execution
budget. In the new run, the binary64 suite had the longest correctness
span at 3.21 s, and the separate benchmark checks took 1.26 s.

Starting the longest checks early and running the benchmark smoke probes
in the same bounded pool reduced the fresh median from **7.112 s to
4.820 s** on the Linux Threadripper 3990X with Node 24.22.3. Three alternating
trials used the same Nix-built artifacts and the same sixteen logical CPUs.
All 39 spans ran and passed in every trial. The new runs took 4.753–4.974 s.
The full `./test` entry point also passed in 3.915 s of fresh execution on
the same host with its default affinity, after five seconds of Nix preparation.
The pool uses up to twelve processes, limited by the available CPU affinity.
The benchmark smoke probes check results and report structure. Published
timings still come from separately run warmed benchmarks.
