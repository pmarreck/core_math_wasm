import assert from 'node:assert/strict';
import {loadProduct} from '../integration/product.mjs';
import {createPaths, fixtures} from '../integration/sine.mts';

const [product, name, sizeText, mode] = process.argv.slice(2);
assert.match(name, /^typescript_three_path_(1|12)$/);
assert(mode === undefined || mode === 'smoke');
const executions = mode === 'smoke' ? 32 : 4096;
const warmups = mode === 'smoke' ? 1 : 6;
const {module, Batch} = await loadProduct(product);
const paths = createPaths(module, Batch);
const labels = {native:'native JavaScript', direct:'direct Wasm', compiled:'precompiled Wasm'};

function row(size) {
  assert(Number.isSafeInteger(size) && size > 0 && size <= 65536);
  const inputs = fixtures(size);
  const expected = inputs.map(paths.native);
  const output = new Float64Array(executions);
  const mask = inputs.length - 1;
  assert.equal(inputs.length & mask,0);
  const samples = Object.fromEntries(Object.keys(labels).map(key => [key,{wall_ns:[],cpu_ns:[]}]));
  // Cover every ordering to spread tiering and host-load effects across paths.
  const orders = [
    ['native','direct','compiled'], ['direct','compiled','native'], ['compiled','native','direct'],
    ['compiled','direct','native'], ['native','compiled','direct'], ['direct','native','compiled'],
  ];
  for (let round = 0; round < warmups + orders.length; ++round) {
    for (const key of orders[round % orders.length]) {
      const evaluate = paths[key];
      const cpuStart = process.cpuUsage();
      const wallStart = process.hrtime.bigint();
      for (let i = 0; i < executions; ++i) output[i] = evaluate(inputs[i & mask]);
      const wall = Number(process.hrtime.bigint() - wallStart);
      const cpu = process.cpuUsage(cpuStart);
      for (let i = 0; i < executions; ++i) {
        assert.equal(output[i], expected[i & mask], `${key}, size=${size}, case=${i & mask}`);
      }
      if (round >= warmups) {
        samples[key].wall_ns.push(wall);
        samples[key].cpu_ns.push((cpu.user + cpu.system) * 1000);
      }
    }
  }
  return {
    size, operations:executions * size, path:labels.native, samples:samples.native,
    comparisons:['direct','compiled'].map(key => ({label:labels[key],samples:samples[key]})),
  };
}

try {
  const rows = sizeText.split(',').map(text => row(Number(text)));
  console.log(JSON.stringify({
    schema:'performance-measurement/v1', correct:true, build_mode:'ReleaseFast',
    allocator_coverage:'timing only',
    executions, warmups, samples:6, phase:'steady-state with per-call binding',
    workload:'x = binary32(sin(binary32(x))) + delta',
    clock_scope:'process CPU and monotonic wall, verification outside timing',
    rows,
  }));
} finally {
  paths.release();
}
