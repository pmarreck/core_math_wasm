import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadProduct, loadTemplatePool} from '../integration/product.mjs';
import {createRotationRunner, nativeRotation, rotationFixture, rotationSchema} from '../integration/rotation.mts';

const [product, name, sizes] = process.argv.slice(2);
assert.match(name, /^rotation_3d_(1|12)$/);
const workers = Number(name.split('_').at(-1));
const [{module, Batch}, {TemplatePool}] = await Promise.all([loadProduct(product), loadTemplatePool(product)]);
const source = readFileSync(new URL('../integration/rotation.forth', import.meta.url), 'utf8');
const serial = createRotationRunner(module, Batch, source);
const pool = await TemplatePool.create(module, source, rotationSchema, {workers});
const labels = {native:'native JavaScript', simd:'serial precompiled Wasm SIMD',
  pool:`Wasm SIMD (${workers} worker${workers === 1 ? '' : 's'})`};
const order = [['native','simd','pool'], ['simd','pool','native'], ['pool','native','simd']];
const warmups = 4;
const samples = 9;
const sweepsPerSample = 16;

async function measure(size) {
  assert(Number.isInteger(size) && size > 0 && size <= 256);
  const jobs = Array.from({length:size}, (_, i) => rotationFixture(i));
  const expected = jobs.map(nativeRotation);
  const timings = Object.fromEntries(Object.keys(labels).map(key => [key, {wall_ns:[], cpu_ns:[]}]));
  const paths = {native:() => jobs.map(nativeRotation), simd:() => jobs.map(serial.run), pool:() => pool.run(jobs)};
  for (let round = 0; round < warmups + samples; ++round) {
    for (const path of order[round % order.length]) {
      let wall = 0;
      let cpu = 0;
      for (let sweep = 0; sweep < sweepsPerSample; ++sweep) {
        const cpuStart = process.cpuUsage();
        const start = process.hrtime.bigint();
        const actual = path === 'pool' ? await paths.pool() : paths[path]();
        wall += Number(process.hrtime.bigint() - start);
        const usage = process.cpuUsage(cpuStart);
        cpu += (usage.user + usage.system) * 1000;
        assert.deepEqual(actual, expected, `${path}, ${size} objects`);
      }
      if (round >= warmups) {
        timings[path].wall_ns.push(Math.round(wall / sweepsPerSample));
        timings[path].cpu_ns.push(Math.round(cpu / sweepsPerSample));
      }
    }
  }
  return {size, path:labels.native, samples:timings.native, rotated_points:size * 64,
    match_costs:size * 64 * 64, emitted_values:size * 4,
    comparisons:['simd','pool'].map(path => ({label:labels[path], samples:timings[path]}))};
}

try {
  const rows = [];
  for (const size of sizes.split(',').map(Number)) rows.push(await measure(size));
  console.log(JSON.stringify({schema:'performance-measurement/v1', correct:true, build_mode:'ReleaseFast',
    allocator_coverage:'timing only', warmups, samples, workers, sweeps_per_sample:sweepsPerSample, points_per_object:64,
    workload:'3D object rotation, centroid and dense squared-distance scores for point-cloud registration',
    phase:'steady state with dispatch, input staging and returned result arrays and matrices',
    clock_scope:'process CPU summed across threads, monotonic wall, verification outside timing', rows}));
} finally {
  await pool.close();
  serial.close();
}
