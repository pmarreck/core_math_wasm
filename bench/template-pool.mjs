import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createCovariancePaths, fixture, forecastJob, forecastSchema} from '../integration/covariance.mts';
import {loadProduct, loadTemplatePool} from '../integration/product.mjs';

const [product, name, sizes] = process.argv.slice(2);
assert.match(name, /^template_pool_(1|12)$/);
const workers = Number(name.split('_').at(-1));
const [{module, Batch}, {TemplatePool}] = await Promise.all([loadProduct(product), loadTemplatePool(product)]);
const source = readFileSync(new URL('../integration/covariance.forth', import.meta.url), 'utf8');
const order = 32;
const warmups = 4;
const samples = 8;
const paths = createCovariancePaths(module, module, Batch, source);
const pool = await TemplatePool.create(module, source, forecastSchema, {workers});
const labels = {native:'native JavaScript', simd:'serial precompiled Wasm SIMD', pool:`Wasm SIMD (${workers} worker${workers === 1 ? '' : 's'})`};
const rotations = [['native','simd','pool'], ['simd','pool','native'], ['pool','native','simd']];

function result({variance, likelihood, covariance}) {
  return {values:[variance, likelihood], output:covariance};
}

async function measure(size) {
  assert(Number.isInteger(size) && size > 0 && size <= 256);
  const inputs = Array.from({length:size}, (_, i) => fixture(order, i));
  const jobs = inputs.map(forecastJob);
  const expected = inputs.map(input => result(paths.native(input)));
  const timings = Object.fromEntries(Object.keys(labels).map(path => [path, {wall_ns:[], cpu_ns:[]}]));
  for (let round = 0; round < warmups + samples; ++round) {
    for (const path of rotations[round % rotations.length]) {
      const cpuStart = process.cpuUsage();
      const start = process.hrtime.bigint();
      const actual = path === 'pool' ? await pool.run(jobs) : inputs.map(input => result(paths[path](input)));
      const wall = Number(process.hrtime.bigint() - start);
      const cpu = process.cpuUsage(cpuStart);
      for (let i = 0; i < size; ++i) assert.deepEqual(actual[i], expected[i], `${path} input ${i}`);
      if (round >= warmups) {
        timings[path].wall_ns.push(wall);
        timings[path].cpu_ns.push((cpu.user + cpu.system) * 1000);
      }
    }
  }
  return {
    size, path:labels.native, samples:timings.native,
    matrix_products:size * inputs[0].horizon * 2,
    matrix_terms:size * inputs[0].horizon * 2 * order ** 3,
    comparisons:['simd','pool'].map(path => ({label:labels[path], samples:timings[path]})),
  };
}

try {
  const rows = [];
  for (const size of sizes.split(',').map(Number)) rows.push(await measure(size));
  console.log(JSON.stringify({
    schema:'performance-measurement/v1', correct:true, build_mode:'ReleaseFast',
    allocator_coverage:'timing only', warmups, samples, workers, matrix_order:order,
    workload:'six covariance prediction steps, observation variance and Gaussian measurement likelihood per job',
    phase:'steady state, including dispatch, input staging and returned matrices',
    clock_scope:'process CPU summed across threads, monotonic wall, verification outside timing',
    rows,
  }));
} finally {
  await pool.close();
  paths.release();
}
