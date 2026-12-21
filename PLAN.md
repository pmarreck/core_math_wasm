# PLAN

Intent: INTENT.md. Design and evidence: docs/scalar-contract.md, docs/batch-runtime.md, docs/verification.md, docs/boundary-benchmark.md.
Coverage and ABI design: docs/scalar-contract.md#full-library-coverage.

## Integer stack types


- [x] Add a signed i32 stack with checked arithmetic, comparisons, typed CLI, ABI and worker templates, and benchmark the numeric direct adapter. (context: docs/boundary-benchmark.md#signed-i32-javascript-adapter, done: 2026-12-03T17:20:00-05:00, commit: fcc8a6d, id: 01a23dfe36807000801473a86a06e77e)

## Batching runtime

- [x] Migrated both interactive README URLs to Elm and verified the local CLI, plots and benchmark from 320 to 3440 px. (context: README.md#worth, impact: 10, exposure: 5, upfront: 8, carrying: 3, id: 01a295138bac7bcfb2c12c9db65dbb25, done: 2026-12-20T18:18:50.909470995-05:00, commit: 6583aad)
- [x] Published the interactive README with three binary64 kernels and verified the Worth benchmark on desktop and narrow layouts. (commit: c17fba7, context: README.md#worth, impact: 10, exposure: 5, upfront: 5, carrying: 2, id: 01a293d751977f0cb91f06c421acfb93, done: 2026-12-20T09:43:55.287948267-05:00)
- [x] Pinned the shared Elm line editor and Ghostty cursor from 2a8de03. Verified cursor placement, paste, history, wrap, focus and scrolled selection on the published page. (context: README.md#worth, impact: 10, exposure: 5, upfront: 4, carrying: 2, id: 01a2953485c9784bb65b69258a46e559, done: 2026-12-20T19:40:56.792003509-05:00, commit: 7f30bb1)
- [x] Publish the anchored terminal from b598aa2 and verify a real drag on the deployed page after the queued Pages check. The frontend maintainer owns the release. (context: README.md#worth, impact: 5, exposure: 5, upfront: 1, carrying: 1, id: 01a2953486127bae8d17fa304e4fc68f, done: 2026-12-20T16:21:10.625714364-05:00)
- Separate the Wasm compilation from the Git revision metadata for ordinary Nix builds, as the content-addressed build already does. Verify identical Wasm and correct revision labels after UI-only changes. (context: flake.nix, impact: 5, exposure: 5, upfront: 3, carrying: 1, id: 01a295c22fd37870afd7bf5de4aa4692)


## CORE-MATH coverage in priority order


## Game workload performance

- [x] Add ordered binary64 sums over resident register columns and qualify the five-wave Quiet Depths calculation and 25,080 exact replay calls. (context: docs/boundary-benchmark.md#ordered-sums-from-resident-registers, done: 2026-12-03T20:09:00-05:00, commit: aaef564, id: 01a23e98efe07000801fbd9271c2e7be)
- [x] Lower paired sincos in Worth register frames and prove exact five-wave heave, pitch, and roll on Linux, M4 Max, and Quiet Depths hull poses. (context: docs/boundary-benchmark.md#five-wave-hull-response-with-paired-sine-and-cosine, done: 2026-12-03T17:31:00-05:00, commit: 5a894f8, id: 01a23e0848a0700080009ac490fda44a)
- [x] Profile and prototype guarded SIMD: exact sonar lines ran in 0.454 ms versus 0.449 ms with scalar guards on one CPU, so the compiler keeps scalar guards. (context: docs/boundary-benchmark.md#guarded-simd-experiment-on-complete-sonar-lines, done: 2026-12-03T17:46:00-05:00, commit: a44450d, id: 01a23e1604407000801f144fb2b3d93b)

- [x] Measure the resident contact crossover across Linux, Apple Silicon, and recorded game clocks. (context: docs/boundary-benchmark.md#resident-contact-batches, done: 2026-12-03T17:05:00-05:00, commit: 7d210b1, id: 01a23df07ae07000801f73c8d40d1ccd)
- [x] Benchmark WebGPU in a standalone experiment: at one million points the resident binary32 dispatch took 0.60 ms and the round trip took 19 ms; binary64 replay requires software arithmetic. (context: docs/webgpu-experiment.md, done: 2026-12-03T17:46:00-05:00, commit: a44450d, id: 01a23e1604407000801781accc60977d)


## Test feedback

- [x] Restore fresh test execution below five seconds with all 39 spans and report the matched before and after trials. (context: docs/verification.md#fresh-suite-timing, done: 2026-12-03T17:05:00-05:00, commit: 7d210b1, id: 01a23df07ae07000801be9abcc64737c)
- At the next benchmark or gate review, move the four elapsed growth verdicts and 40 elapsed absolute verdicts in ./bm to verified work counts, scoped CPU time or retired instructions. Keep the same workloads and every adjacent size ratio, and establish separate baselines by CPU and measurement scope. Keep wall time as the hang watchdog. (owner: core_math_wasm, context: profiling.json, impact: 5, exposure: 10, upfront: 5, carrying: 2, id: 01a2843b83a47c7ea40d54428d484797)

## Rounding and replay

- [x] Re-pin CORE-MATH to 2c5c3189 and rebase the Wasm patches. The four corrected asinpi results and the full corpora for seven binary64 kernels matched MPFR. (owner: core_math_wasm, context: docs/scalar-contract.md#build-and-evidence-paths, impact: 10, exposure: 1, upfront: 5, carrying: 2, id: 01a28440166c71bcbac2ad4a5b538a54, done: 2026-12-17T09:38:41.184755374-05:00, commit: cdfb3f2)
- [x] Added opt-in direct arithmetic matched to the Worth float stacks, with all native integer arithmetic retained. 3D Essentials SIMD and 3D World baseline saved 5,328 and 5,673 gzip bytes, respectively. Both matched the full builds on exact binary64 geometry results. (context: docs/batch-runtime.md#choosing-kernels-and-rounding, impact: 5, exposure: 5, upfront: 3, carrying: 1, id: 01a284e743447d6a9cdbcf664dfb72d6, done: 2026-12-17T11:57:18.885350368-05:00, commit: 891a5b9)
