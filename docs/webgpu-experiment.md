# Experimental WebGPU point projection

For a million points already on the GPU, a binary32 affine transform on an
RTX 3080 Ti took 0.60 ms from dispatch through completion. Worth SIMD took
1.60 ms, including copies into and out of a reusable 4,096-lane CPU frame.
Starting and ending with CPU-visible arrays, the GPU took 19.0 ms. At 65,536
points or fewer the CPU paths led even with GPU-resident input.

## Reproduce

```sh
product=$(nix build .#batch-3d-simd --no-link --print-out-paths)
node bench/experimental/webgpu.mjs "$product" \
  --use-angle=vulkan --enable-features=Vulkan --disable-vulkan-surface \
  --enable-webgpu-developer-features
```

The standalone experiment opens an isolated headless Chromium profile and
prints JSON. Set `CHROMIUM` to select a browser executable. The flags above
select the Linux hardware path and enable more precise GPU timestamps for
the experiment. The runner checks the adapter and rejects a software
fallback. [Chromium hardware setup](https://developer.chrome.com/blog/supercharge-web-ai-testing)
and [timestamp quantization](https://developer.chrome.com/docs/web-platform/webgpu/developer-features).

## Measurements

Chromium 158 on Linux amd64, Threadripper 3990X and RTX 3080 Ti. Each row
is the median of three fresh browser-process medians, each with six warmup
and nine measured samples. CPU counts are the logical CPUs available to
the browser and its child processes. Times are milliseconds per batch.

| CPUs | Points | Native JS | Worth SIMD with copies | GPU pass timestamp | Resident GPU wall | Upload wall | Readback wall | GPU round trip |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 4,096 | 0.0066 | 0.0023 | 0.0051 | 0.30 | 0.20 | 0.40 | 0.40 |
| 1 | 65,536 | 0.131 | 0.0375 | 0.0061 | 0.30 | 0.30 | 2.70 | 2.80 |
| 1 | 1,048,576 | 2.20 | 1.60 | 0.0246 | 0.60 | 7.60 | 11.30 | 19.00 |
| 12 | 4,096 | 0.0117 | 0.0039 | 0.0051 | 0.20 | 0.20 | 0.30 | 0.30 |
| 12 | 65,536 | 0.256 | 0.075 | 0.0061 | 0.20 | 1.60 | 2.80 | 4.20 |
| 12 | 1,048,576 | 4.20 | 1.90 | 0.0246 | 0.40 | 9.80 | 15.40 | 25.90 |

The resident wall time includes command encoding, queue submission and host
notification. The separate upload and readback columns each wait for
completion. Readback includes copying the mapped bytes into a CPU-owned
array. The round trip measures upload, one dispatch, and readback together.
CPU and GPU wall times vary with scheduling. The 0.1 ms browser clock
granularity is visible in the GPU wall times. The headless M4 Max attempt
timed out before it returned a hardware result.

## Numerical scope

The input grid and coefficients are binary fractions that keep this transform
exact in binary32. JavaScript, Worth SIMD and WebGPU matched every output
bit before and after timing, with the same SHA-256 digests across all six
processes. For 1,048,576 points the digest was
`032fb75a146aa5bd48453764fa2bb9f72d47962a878337cbc10822303e69c443`.

WGSL supplies f32 and optional f16. Binary64 values such as `1` and
`1 + 2^-52` both become `1` when converted to f32, so even input conversion
can change a binary64 replay. A GPU implementation for that use would need
binary64 software arithmetic with explicit rounding and differential checks
against CORE-MATH. General f32 programs also require separate verification
because WGSL permits some fusion and subnormal flushing. The experiment is
standalone. Worth programs and replay code run on the CPU.
[WGSL floating-point types](https://www.w3.org/TR/WGSL/#floating-point-types)
and [evaluation rules](https://www.w3.org/TR/WGSL/#floating-point-evaluation).
