import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {loadProduct} from '../integration/product.mjs';

const [product, mode] = process.argv.slice(2);
if (!product || (mode !== undefined && mode !== 'smoke'))
  throw new Error('usage: node bench/register-waves.mjs PACKAGE [smoke]');
const {Batch, module} = await loadProduct(product);
const batch = new Batch(module);
const {cr_sin:sin, cr_cos:cos, batch_lower_registers_sum:sumExport} = new WebAssembly.Instance(module).exports;
const directPair = batch.compileDirect('$0 sincos f. f.', ['f64'], ['f64','f64']);
const sums = ['rf64_0', 'rf64_1', 'rf64_2'];
const waves = [
  [0.023, 0, 0.85, 1.1],
  [0, 0.038, 1.1, 0.65],
  [0.065, 0.065, -1.3, 0.24],
  [0.14, 0.06, 1.8, 0.3],
  [0, 0.31, -2.3, 0.11],
];
const count = waves.length, pitchArm = 23, radius = 5;
const foldSource = sums.map((_, col) => '0.0 ' + Array.from({length:count}, (_, lane) =>
  '$' + (col * count + lane) + ' fadd').join(' ') + ' f.').join(' ');
const stackFold = batch.compileDirect(foldSource, Array(count * sums.length).fill('f64'), Array(sums.length).fill('f64'));
const lags = Float64Array.from(waves, ([,,omega]) => 1.25 * omega * 0.95);
const scales = Float64Array.from(waves, ([,,,amplitude], i) => amplitude * 0.85 / (1 + lags[i] * lags[i]));
const poses = Array.from({length:384}, (_, i) => {
  const x = (i * 271 % 13001) - 6500, y = (i * 151 % 9701) - 4800;
  const phase = i * 0.717 - 25;
  const heading = i * 0.035 - 1;
  const east = sin(heading), north = cos(heading);
  const phases = new Float64Array(count), heave = phases.slice(), pitch = phases.slice(), roll = phases.slice();
  for (const [j, [kx,ky,omega]] of waves.entries()) {
    phases[j] = x * kx + y * ky + phase * omega;
    const forward = kx * east + ky * north;
    const starboard = kx * north - ky * east;
    heave[j] = 1 + cos(forward * pitchArm);
    pitch[j] = sin(forward * pitchArm);
    roll[j] = sin(starboard * radius);
  }
  return {phases, heave, pitch, roll};
});

function scalar({phases, heave, pitch, roll}, trig) {
  let h = 0, p = 0, r = 0;
  for (let i = 0; i < count; ++i) {
    const [s, c] = trig(phases[i]);
    const height = scales[i] * (s - lags[i] * c);
    const slope = scales[i] * (c + lags[i] * s);
    h += height * heave[i] / 2;
    p += slope * pitch[i] / pitchArm;
    r += slope * roll[i] / radius;
  }
  return [h, p, r];
}

function framePath(trig, simd, fold = 'js') {
  const frame = batch.registerFrame({lanes:count, banks:['f64']});
  const {rf64_0:phase, rf64_1:pitchOut, rf64_2:rollOut, rf64_3:lag, rf64_4:scale,
    rf64_5:heaveFactor, rf64_6:pitchFactor, rf64_7:rollFactor} = frame.registers;
  lag.set(lags);
  scale.set(scales);
  const run = frame.compile(trig + `
    rf64_4 rf64_1 rf64_3 rf64_2 fmul fsub fmul rf64_5 fmul 2.0 fdiv wf64_0
    rf64_4 rf64_2 rf64_3 rf64_1 fmul fadd fmul fdup
    rf64_6 fmul ${pitchArm}.0 fdiv wf64_1
    rf64_7 fmul ${radius}.0 fdiv wf64_2
  `, {simd, sum:fold === 'fused' ? sums : undefined});
  assert.equal(run.lanes, simd ? 2 : 1);
  const separateFold = fold === 'separate' ? frame.compile('0 drop', {sum:sums}) : undefined;
  function fromJS() {
    let h = 0, p = 0, r = 0;
    for (let i = 0; i < count; ++i) {
      h += phase[i];
      p += pitchOut[i];
      r += rollOut[i];
    }
    return [h, p, r];
  }
  const foldResults = separateFold ?? (fold === 'copied' ? () => stackFold(
      phase[0], phase[1], phase[2], phase[3], phase[4],
      pitchOut[0], pitchOut[1], pitchOut[2], pitchOut[3], pitchOut[4],
      rollOut[0], rollOut[1], rollOut[2], rollOut[3], rollOut[4]) : fromJS);
  const evaluate = fold === 'fused' ? run : () => {
    run();
    return foldResults();
  };
  return ({phases, heave, pitch, roll}) => {
    phase.set(phases);
    heaveFactor.set(heave);
    pitchFactor.set(pitch);
    rollFactor.set(roll);
    return evaluate();
  };
}

const separate = phase => [sin(phase), cos(phase)];
const paired = 'rf64_0 sincos wf64_1 wf64_2';
const paths = Object.entries({
  scalarCalls: pose => scalar(pose, separate),
  directPairs: pose => scalar(pose, directPair),
  separateFrame: framePath('rf64_0 sin wf64_1 rf64_0 cos wf64_2', true),
  pairedScalarFrame: framePath(paired, false),
  pairedSIMDFrame: framePath(paired, true),
  copiedFold: framePath(paired, true, 'copied'),
  ...(sumExport ? {
    separateResidentFold: framePath(paired, true, 'separate'),
    fusedResidentFold: framePath(paired, true, 'fused'),
  } : {}),
});
const hash = createHash('sha256');
const bits = Buffer.alloc(24);
for (const pose of poses) {
  const expected = scalar(pose, separate);
  for (const [name, run] of paths) assert.deepEqual(run(pose), expected, name);
  for (let i = 0; i < expected.length; ++i) bits.writeDoubleLE(expected[i], 8 * i);
  hash.update(bits);
}

const warmups = mode === 'smoke' ? 1 : 6, retained = mode === 'smoke' ? 1 : 9;
const iterations = mode === 'smoke' ? 128 : 32768;
function measure(run) {
  let sum = 0;
  const first = performance.now();
  for (let i = 0; i < iterations; ++i) {
    const [heave, pitchSlope, rollSlope] = run(poses[i % poses.length]);
    sum += heave + pitchSlope + rollSlope;
  }
  return {sum, ns:(performance.now() - first) * 1e6 / iterations};
}
const {sum} = measure(paths[0][1]);
const samples = Object.fromEntries(paths.map(([name]) => [name, []]));
for (let i = 0; i < warmups + retained; ++i) {
  for (let j = 0; j < paths.length; ++j) {
    const [name, run] = paths[(i + j) % paths.length];
    const observed = measure(run);
    assert.equal(observed.sum, sum);
    if (i >= warmups) samples[name].push(observed.ns);
  }
}
console.log(JSON.stringify({node:process.version, waves:count, poses:poses.length, digest:hash.digest('hex'),
  unit:'ns per wave aggregate', warmups, iterations, samples,
  medians:Object.fromEntries(Object.entries(samples).map(([name, ns]) => [name, [...ns].sort((a,b) => a-b)[Math.floor(retained / 2)]]))}));
