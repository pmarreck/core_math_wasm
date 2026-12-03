import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {loadProduct} from '../integration/product.mjs';

const [product, mode] = process.argv.slice(2);
if (!product || (mode !== undefined && mode !== 'smoke'))
  throw new Error('usage: node bench/contact-crossover.mjs PACKAGE [smoke]');
const {Batch, module} = await loadProduct(product);
const batch = new Batch(module);
const source = '$2 $4 $5 fadd fmul $0 fadd f. $3 $4 $5 fadd fmul $1 fadd f.';
const schema = Array(6).fill('f64'), results = ['f64', 'f64'];
const direct = batch.compileDirect(source, schema, results);
const copied = batch.compileRows(source, schema, results, {uniform:[5]});
assert.equal(copied.lanes, 2, 'use a SIMD batch package for this comparison');

const sizes = mode === 'smoke' ? [1, 3, 32] : [1, 2, 4, 8, 12, 16, 24, 32, 64, 256];
const warmups = mode === 'smoke' ? 1 : 6;
const retained = mode === 'smoke' ? 1 : 9;
const ticks = Array.from({length: 16}, (_, i) => i / 16);

function inputs(count, phase) {
  // x/y fix positions, east/north velocities, and per-contact age at the first tick.
  return Array.from({length: 5}, (_, column) => Float64Array.from({length:count}, (_, i) => {
    const value = (((i + phase * 11) * (97 + column * 18) + column * 321) % 9083 - 4541) / (3 + column * 13);
    return column === 4 ? Math.abs(value) : value;
  }));
}

function nativeProjection(count, [x, y, vx, vy, age, tick], [east, north]) {
  for (let i = 0; i < count; ++i) {
    const seconds = age[i] + tick;
    east[i] = vx[i] * seconds + x[i];
    north[i] = vy[i] * seconds + y[i];
  }
}

function scalarProjection(count, [x, y, vx, vy, age, tick], [east, north]) {
  for (let i = 0; i < count; ++i) {
    const point = direct(x[i], y[i], vx[i], vy[i], age[i], tick);
    east[i] = point[0];
    north[i] = point[1];
  }
}

function registerPath(count, initial, refill, simd) {
  const frame = batch.registerFrame({lanes:count, banks:['f64']});
  const {rf64_0:x, rf64_1:y, rf64_2:vx, rf64_3:vy, rf64_4:age, rf64_5:tick,
    rf64_6:east, rf64_7:north} = frame.registers;
  const inputs = [x, y, vx, vy, age];
  const call = frame.compile(`
    rf64_4 rf64_5 fadd fdup rf64_2 fmul rf64_0 fadd wf64_6
    rf64_3 fmul rf64_1 fadd wf64_7
  `, {uniform:['rf64_5'], simd});
  assert.equal(call.lanes, simd && count > 1 ? 2 : 1);
  function load(source) {
    for (let i = 0; i < inputs.length; ++i) inputs[i].set(source[i]);
  }
  load(initial);
  return {name:simd ? 'simdFrame' : 'scalarFrame', output:[east, north], apply(source) {
    if (refill) load(source);
    tick[0] = source[5];
    call();
  }};
}

function median(samples) {
  return [...samples].sort((a, b) => a - b)[Math.floor(samples.length / 2)];
}

for (const count of sizes) {
  const base = inputs(count, 0);
  for (const refill of [false, true]) {
    const scenes = ticks.map((tick, i) => [...(refill ? inputs(count, i) : base), tick]);
    const columns = () => [new Float64Array(count), new Float64Array(count)];
    const paths = Object.entries({nativeJS:nativeProjection, directWorth:scalarProjection, copyingRows:copied})
      .map(([name, run]) => {
        const output = columns();
        return {name, output, apply:scene => run(count, scene, output)};
      });
    for (const simd of [false, true]) paths.push(registerPath(count, scenes[0], refill, simd));
    const reference = columns();
    const hash = createHash('sha256');
    for (const scene of scenes) {
      nativeProjection(count, scene, reference);
      for (const path of paths) {
        path.apply(scene);
        assert.deepEqual(path.output, reference, path.name);
      }
      for (const column of paths.at(-1).output) hash.update(Buffer.from(column.buffer, column.byteOffset, column.byteLength));
    }
    const digest = hash.digest('hex');

    const runs = mode === 'smoke' ? 16 : Math.max(8192, Math.ceil(80000 / count));
    function sample({apply, output:[east, north]}) {
      let sum = 0;
      const cpuStart = process.cpuUsage();
      const start = performance.now();
      for (let i = 0; i < runs; ++i) {
        apply(scenes[i % scenes.length]);
        for (let j = 0; j < count; ++j) sum += east[j] + north[j];
      }
      const ns = (performance.now() - start) * 1e6 / runs;
      const {user, system} = process.cpuUsage(cpuStart);
      return {sum, ns, cpuNs:(user + system) * 1e3 / runs};
    }

    const expected = sample(paths[0]).sum;
    const samples = Object.fromEntries(paths.map(({name}) => [name, []]));
    const cpuSamples = Object.fromEntries(paths.map(({name}) => [name, []]));
    for (let round = 0; round < warmups + retained; ++round) {
      for (let j = 0; j < paths.length; ++j) {
        const path = paths[(round + j) % paths.length];
        const {sum, ns, cpuNs} = sample(path);
        assert.equal(sum, expected, path.name);
        if (round >= warmups) {
          samples[path.name].push(ns);
          cpuSamples[path.name].push(cpuNs);
        }
      }
    }
    console.log(JSON.stringify({count, staging:refill ? 'refill' : 'resident', node:process.version, runs, warmups, digest,
      unit:'ns per contact batch', samples, cpuSamples,
      medians:Object.fromEntries(Object.entries(samples).map(([name, ns]) => [name, median(ns)]))}));
  }
}
