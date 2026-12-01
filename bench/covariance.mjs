import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createCovariancePaths, fixture} from '../integration/covariance.mts';
import {loadProduct} from '../integration/product.mjs';

const [scalarProduct, simdProduct, name, sizeText, mode] = process.argv.slice(2);
assert.match(name, /^covariance_(1|12)$/);
assert(mode === undefined || mode === 'smoke');
const executions = mode === 'smoke' ? 3 : 128;
const warmups = mode === 'smoke' ? 1 : 16;
const samplesPerPath = mode === 'smoke' ? 4 : 8;
const [baseline, simd] = await Promise.all([scalarProduct,simdProduct].map(loadProduct));
const source = readFileSync(new URL('../integration/covariance.forth', import.meta.url), 'utf8');
const paths = createCovariancePaths(baseline.module, simd.module, baseline.Batch, source);
const labels = {
  native:'native JavaScript', direct:'direct Wasm scalars + JS matrices',
  scalar:'precompiled Wasm baseline', simd:'precompiled Wasm SIMD',
};
const orders = [
  ['native','direct','scalar','simd'], ['direct','simd','native','scalar'],
  ['scalar','native','simd','direct'], ['simd','scalar','direct','native'],
];

function matchesForecast(actual, expected) {
  if (!Object.is(actual.variance, expected.variance) || !Object.is(actual.likelihood, expected.likelihood)) return false;
  const matrix = actual.covariance;
  if (!(matrix instanceof Float64Array) || matrix.length !== expected.covariance.length) return false;
  for (let i=0; i<matrix.length; ++i) if (!Object.is(matrix[i], expected.covariance[i])) return false;
  return true;
}

function measure(size) {
  assert(Number.isInteger(size) && size > 0 && size <= 40);
  const inputs = Array.from({length:executions},(_,id)=>fixture(size,id));
  const expected = inputs.map(paths.native);
  const output = new Array(executions);
  const timings = Object.fromEntries(Object.keys(labels).map(path=>[path,{wall_ns:[],cpu_ns:[]}]));
  for (let round=0;round<warmups+samplesPerPath;++round) {
    for (const path of orders[round % orders.length]) {
      const evaluate = paths[path];
      const cpuStart = process.cpuUsage();
      const start = process.hrtime.bigint();
      for (let i=0;i<executions;++i) output[i] = evaluate(inputs[i]);
      const wall = Number(process.hrtime.bigint()-start);
      const cpu = process.cpuUsage(cpuStart);
      for (let i=0;i<executions;++i) {
        if (round === 0) assert.deepEqual(output[i],expected[i],`${path} input ${i}`);
        else if (!matchesForecast(output[i],expected[i])) assert.fail(`${path} input ${i} changed after its first verified execution`);
      }
      if (round >= warmups) {
        timings[path].wall_ns.push(wall);
        timings[path].cpu_ns.push((cpu.user+cpu.system)*1000);
      }
    }
  }
  return {
    size, path:labels.native, samples:timings.native,
    matrix_products:executions*inputs[0].horizon*2,
    matrix_terms:executions*inputs[0].horizon*2*size**3,
    comparisons:['direct','scalar','simd'].map(path=>({label:labels[path],samples:timings[path]})),
  };
}

try {
  console.log(JSON.stringify({
    schema:'performance-measurement/v1', correct:true, build_mode:'ReleaseFast',
    allocator_coverage:'timing only',
    executions, warmups, samples:samplesPerPath, phase:'steady state, including staging and returned matrix',
    workload:'six covariance prediction steps, observation variance and Gaussian measurement likelihood',
    clock_scope:'process CPU and monotonic wall, verification outside timing',
    rows:sizeText.split(',').map(text=>measure(Number(text))),
  }));
} finally {
  paths.release();
}
