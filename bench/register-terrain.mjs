import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {loadProduct} from '../integration/product.mjs';

const [product] = process.argv.slice(2);
if (!product) throw new Error('usage: node bench/register-terrain.mjs PACKAGE');
const {Batch, module} = await loadProduct(product);
const batch = new Batch(module);
const raw = new WebAssembly.Instance(module).exports;
const exact = {sin: raw.cr_sin, cos: raw.cr_cos, exp: raw.cr_exp};

// Two depth banks and the guarded offshore shelf of a binary64 chart.
const source = `
  : x rf64_0 ;
  : y rf64_1 ;
  : square fdup fmul ;
  230.0 30.0 x 1100.0 fdiv sin fmul y 900.0 fdiv cos fmul fadd
  155.0 x 1900.0 fsub square y 700.0 fsub square fadd fneg 470000.0 fdiv exp fmul fsub
  460.0 x 3800.0 fadd square y 4000.0 fsub square fadd fneg 1900000.0 fdiv exp fmul fsub
  wf64_4
  x fabs 4500.0 f< y 5600.0 f< band y -4500.0 f> band
  if rf64_4 else
    rf64_4
    243.0 33.0 x 3700.0 fdiv y 5900.0 fdiv rf64_2 fadd sin fadd sin fmul fadd
    24.0 y 3100.0 fdiv x 7600.0 fdiv fadd rf64_3 fadd cos fmul fadd rf64_4 fsub
    1.0 0.0 x fabs 4500.0 fsub 2800.0 fdiv fmax
    y 5600.0 fsub 2600.0 fdiv fmax y fneg 4500.0 fsub 2600.0 fdiv fmax fmin
    fmul fadd
  then wf64_7
`;

function depth(x, y, phase, second, {sin, cos, exp}) {
  const reefX = x - 1900, reefY = y - 700;
  const bankX = x + 3800, bankY = y - 4000;
  const reef = 155 * exp(-(reefX * reefX + reefY * reefY) / 470000);
  const greybank = 460 * exp(-(bankX * bankX + bankY * bankY) / 1900000);
  const old = 230 + 30 * sin(x / 1100) * cos(y / 900) - reef - greybank;
  const absX = Math.abs(x);
  if (absX < 4500 && y < 5600 && y > -4500) return old;
  const blend = Math.min(1, Math.max(0, (absX - 4500) / 2800, (y - 5600) / 2600, (-y - 4500) / 2600));
  const shelf = 243 + 33 * sin(x / 3700 + sin(y / 5900 + phase)) + 24 * cos(y / 3100 + x / 7600 + second);
  return old + (shelf - old) * blend;
}

const iterations = 512, warmups = 6, retained = 9;
const phases = Array.from({length: 16}, (_, i) => [0.3 + i * 0.047, -0.23 - i * 0.026]);
for (const rows of [384, 512]) {
  const frame = batch.registerFrame({lanes: rows, banks:['f64']});
  const {rf64_0: x, rf64_1: y, rf64_2: phase, rf64_3: second, rf64_7: resident} = frame.registers;
  for (let i = 0; i < rows; ++i) {
    x[i] = ((i * 97) % 17011) - 8505;
    y[i] = ((i * 331) % 19001) - 9500;
  }
  const run = frame.compile(source, {uniform:['rf64_2','rf64_3']});
  assert.equal(run.lanes, 1);
  const expected = new Float64Array(rows), native = new Float64Array(rows);
  function compute(kernels, result, [a, b]) {
    for (let i = 0; i < rows; ++i) result[i] = depth(x[i], y[i], a, b, kernels);
  }
  function framed([a, b]) {
    phase[0] = a;
    second[0] = b;
    run();
  }
  let nativeMismatches = 0, maxNativeDifference = 0;
  for (const args of phases) {
    framed(args);
    compute(exact, expected, args);
    compute(Math, native, args);
    assert.deepEqual(resident, expected, 'resident depth versus scalar CORE-MATH reference');
    for (let i = 0; i < rows; ++i) {
      if (!Object.is(native[i], expected[i])) ++nativeMismatches;
      maxNativeDifference = Math.max(maxNativeDifference, Math.abs(native[i] - expected[i]));
    }
  }
  const paths = [
    {name:'nativeJS', output:native, apply:args => compute(Math, native, args)},
    {name:'scalarKernelCalls', output:expected, apply:args => compute(exact, expected, args)},
    {name:'registerFrame', output:resident, apply:framed},
  ];
  function sample({apply, output}) {
    let sum = 0;
    const start = performance.now();
    for (let i = 0; i < iterations; ++i) {
      apply(phases[i % phases.length]);
      sum += output[i % rows];
    }
    return {sum, ns: (performance.now() - start) * 1e6 / iterations};
  }
  const samples = Object.fromEntries(paths.map(path => [path.name, []]));
  const checksums = paths.map(path => sample(path).sum);
  for (let i = 0; i < warmups + retained; ++i) {
    for (let j = 0; j < paths.length; ++j) {
      const k = (i + j) % paths.length;
      const path = paths[k];
      const {sum, ns} = sample(path);
      assert.equal(sum, checksums[k]);
      if (i >= warmups) samples[path.name].push(ns);
    }
  }
  console.log(JSON.stringify({rows, node:process.version, unit:'ns per strip', nativeMismatches, maxNativeDifference,
    samples, medians:Object.fromEntries(Object.entries(samples).map(([name, ns]) =>
      [name, [...ns].sort((a, b) => a - b)[Math.floor(retained / 2)]]))}));
}
