import {Batch} from './batch.mjs';

const shader = `
@group(0) @binding(0) var<storage, read> input: array<f32>;
@group(0) @binding(1) var<storage, read_write> output: array<f32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let count = arrayLength(&input) / 2u;
  if (id.x >= count) { return; }
  let x = input[id.x];
  let y = input[id.x + count];
  output[id.x] = (x * 0.75 - y * 0.25) + 2.0;
  output[id.x + count] = (x * 0.25 + y * 0.75) - 1.0;
}
`;
const worth = `
  f32 stacktypes
  rf32_0 0.75 fmul rf32_1 0.25 fmul fsub 2.0 fadd wf32_2
  rf32_0 0.25 fmul rf32_1 0.75 fmul fadd 1.0 fsub wf32_3
`;
const median = times => times.slice().sort((a,b) => a-b)[Math.floor(times.length / 2)];
const warmups = 6, measured = 9;

function inputPoints(count) {
  const input = new Float32Array(2 * count);
  // Multiples of 1/256 keep all intermediate projection values exact in f32.
  for (let i = 0; i < count; ++i) {
    input[i] = ((Math.imul(i, 8191) & 0xffff) - 32768) / 256;
    input[i + count] = ((Math.imul(i, 12289) & 0xffff) - 32768) / 256;
  }
  return input;
}

function cpuPaths(batch, input, count) {
  const output = new Float32Array(input.length);
  const simdOutput = new Float32Array(input.length);
  const js = () => {
    for (let i = 0; i < count; ++i) {
      const x = input[i], y = input[i + count];
      output[i] = (x * 0.75 - y * 0.25) + 2;
      output[i + count] = (x * 0.25 + y * 0.75) - 1;
    }
  };
  const tile = 4096;
  const frame = batch.registerFrame({lanes:tile, banks:['f32']});
  const {rf32_0:x, rf32_1:y, rf32_2:outX, rf32_3:outY} = frame.registers;
  const run = frame.compile(worth);
  if (run.lanes !== 4) throw new Error('f32 SIMD unavailable');
  const tiles = [];
  for (let i = 0; i < count; i += tile) {
    tiles.push({offset:i, east:input.subarray(i, i + tile), north:input.subarray(i + count, i + count + tile)});
  }
  const simd = () => {
    for (const {offset, east, north} of tiles) {
      x.set(east);
      y.set(north);
      run();
      simdOutput.set(outX, offset);
      simdOutput.set(outY, offset + count);
    }
  };
  return {js, simd, output, simdOutput};
}

function gpuPaths(device, pipeline, input, count) {
  const {queue} = device;
  const size = input.byteLength;
  const source = device.createBuffer({size, usage:GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST});
  const output = device.createBuffer({size, usage:GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC});
  const readback = device.createBuffer({size, usage:GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ});
  const bindGroup = device.createBindGroup({layout:pipeline.getBindGroupLayout(0), entries:[
    {binding:0, resource:{buffer:source}}, {binding:1, resource:{buffer:output}},
  ]});
  const writes = device.features.has('timestamp-query') ? {
    querySet:device.createQuerySet({type:'timestamp', count:2}), beginningOfPassWriteIndex:0, endOfPassWriteIndex:1,
  } : undefined;
  const queryBuffer = writes && device.createBuffer({size:16, usage:GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC});
  const queryReadback = writes && device.createBuffer({size:16, usage:GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ});
  function dispatch(encoder, timestampWrites) {
    const pass = encoder.beginComputePass({timestampWrites});
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(Math.ceil(count / 64));
    pass.end();
  }
  const submit = encoder => queue.submit([encoder.finish()]);
  const upload = () => queue.writeBuffer(source, 0, input);
  async function read(encoder) {
    encoder.copyBufferToBuffer(output, 0, readback, 0, size);
    submit(encoder);
    await readback.mapAsync(GPUMapMode.READ);
    const bytes = readback.getMappedRange().slice(0);
    readback.unmap();
    return new Float32Array(bytes);
  }
  return {
    async upload() {
      upload();
      await queue.onSubmittedWorkDone();
    },
    async resident() {
      const encoder = device.createCommandEncoder();
      dispatch(encoder);
      submit(encoder);
      await queue.onSubmittedWorkDone();
    },
    readback() {
      return read(device.createCommandEncoder());
    },
    roundTrip() {
      upload();
      const encoder = device.createCommandEncoder();
      dispatch(encoder);
      return read(encoder);
    },
    async deviceMs() {
      const encoder = device.createCommandEncoder();
      dispatch(encoder, writes);
      encoder.resolveQuerySet(writes.querySet, 0, 2, queryBuffer, 0);
      encoder.copyBufferToBuffer(queryBuffer, 0, queryReadback, 0, 16);
      submit(encoder);
      await queryReadback.mapAsync(GPUMapMode.READ);
      const [start, end] = new BigUint64Array(queryReadback.getMappedRange());
      queryReadback.unmap();
      return Number(end - start) / 1e6;
    },
    hasTimestamps: Boolean(writes),
    close() {
      source.destroy();
      output.destroy();
      readback.destroy();
      writes?.querySet.destroy();
      queryBuffer?.destroy();
      queryReadback?.destroy();
    },
  };
}

function assertBits(actual, expected, label) {
  const a = new Uint32Array(actual.buffer), b = new Uint32Array(expected.buffer);
  for (let i = 0; i < b.length; ++i) {
    if (a[i] !== b[i]) throw new Error(label + ' disagrees at output ' + i);
  }
}

async function measure(batch, device, pipeline, count) {
  const input = inputPoints(count);
  const cpu = cpuPaths(batch, input, count);
  const gpu = gpuPaths(device, pipeline, input, count);
  const reps = 2 ** 20 / count;
  function synchronous(run) {
    const start = performance.now();
    for (let i = 0; i < reps; ++i) run();
    return (performance.now() - start) / reps;
  }
  function wall(run) {
    return async () => {
      const start = performance.now();
      await run();
      return performance.now() - start;
    };
  }
  try {
    cpu.js();
    cpu.simd();
    assertBits(cpu.simdOutput, cpu.output, 'Worth SIMD');
    assertBits(await gpu.roundTrip(), cpu.output, 'WebGPU');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', cpu.output));
    const timings = Object.entries({
      js:() => synchronous(cpu.js), simd:() => synchronous(cpu.simd),
      gpuResident:wall(gpu.resident), gpuUpload:wall(gpu.upload),
      gpuReadback:wall(gpu.readback), gpuRoundTrip:wall(gpu.roundTrip),
      ...(gpu.hasTimestamps ? {gpuDevice:gpu.deviceMs} : {}),
    });
    const samples = Object.fromEntries(timings.map(([name]) => [name, []]));
    for (let i = 0; i < warmups + measured; ++i) {
      for (let j = 0; j < timings.length; ++j) {
        const [name, timing] = timings[(i + j) % timings.length];
        const value = await timing();
        if (i >= warmups) samples[name].push(value);
      }
    }
    assertBits(cpu.simdOutput, cpu.output, 'Worth SIMD after timing');
    assertBits(await gpu.roundTrip(), cpu.output, 'WebGPU after timing');
    return {count, bytes:input.byteLength, cpuRepetitions:reps,
      digest:Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join(''),
      samples, medianMs:Object.fromEntries(Object.entries(samples).map(([name, values]) => [name, median(values)]))};
  } finally {
    gpu.close();
  }
}

export async function run() {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw new Error('no WebGPU adapter found');
  const info = adapter.info;
  if (info.isFallbackAdapter) throw new Error('fallback GPU adapter: ' + JSON.stringify(info));
  const timestampQuery = adapter.features.has('timestamp-query');
  const device = await adapter.requestDevice({requiredFeatures:timestampQuery ? ['timestamp-query'] : []});
  try {
    const batch = new Batch(await WebAssembly.compileStreaming(fetch('./core-math.wasm')));
    const pipeline = await device.createComputePipelineAsync({layout:'auto',
      compute:{module:device.createShaderModule({code:shader}), entryPoint:'main'}});
    const measurements = [];
    for (const count of [4096, 65536, 1048576]) measurements.push(await measure(batch, device, pipeline, count));
    const doubles = [1, 1 + Number.EPSILON];
    return {adapter:{vendor:info.vendor, architecture:info.architecture, description:info.description,
      device:info.device, fallback:info.isFallbackAdapter}, userAgent:navigator.userAgent, timestampQuery,
      warmups, measured, binary64Collision:{inputs:doubles, f32:doubles.map(Math.fround)}, measurements};
  } finally {
    device.destroy();
  }
}
