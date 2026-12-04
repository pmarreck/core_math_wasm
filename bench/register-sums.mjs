import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {loadProduct} from '../integration/product.mjs';

const [product] = process.argv.slice(2);
if (!product) throw new Error('usage: node bench/register-sums.mjs PACKAGE');
const {Batch, module} = await loadProduct(product);
const batch = new Batch(module);
const source = `
  rf64_0 rf64_1 fmul wf64_3
  rf64_0 2.0 fmul rf64_2 fadd wf64_4
  rf64_2 rf64_1 fsub wf64_5
`;
const warmups = 6, measured = 9;

for (const lanes of [5, 512, 4095]) {
  const frame = batch.registerFrame({lanes, banks:['f64']});
  const {rf64_0:x, rf64_1:y, rf64_2:z, rf64_3:products, rf64_4:adjusted, rf64_5:deltas} = frame.registers;
  const expected = [0, 0, 0];
  for (let i = 0; i < lanes; ++i) {
    x[i] = (i * 13 % 89) / 8;
    y[i] = (i * 17 % 83) / 16 - 2.5;
    z[i] = (i * 19 % 97) / 32;
    expected[0] += x[i] * y[i];
    expected[1] += x[i] * 2 + z[i];
    expected[2] += z[i] - y[i];
  }
  const transform = frame.compile(source);
  const worth = frame.compile(source, {sum:['rf64_3','rf64_4','rf64_5']});
  function js() {
    transform();
    let dot = 0, total = 0, delta = 0;
    for (let i = 0; i < lanes; ++i) {
      dot += products[i];
      total += adjusted[i];
      delta += deltas[i];
    }
    return [dot, total, delta];
  }
  const paths = Object.entries({js, worth});
  const samples = {js:[], worth:[]};
  const iterations = Math.max(128, Math.floor(256 * 1024 / lanes));
  for (const [, run] of paths) assert.deepEqual(run(), expected);
  for (let sample = 0; sample < warmups + measured; ++sample) {
    const checksums = [];
    for (let j = 0; j < paths.length; ++j) {
      const [name, run] = paths[(sample + j) % paths.length];
      let total = 0;
      const start = performance.now();
      for (let i = 0; i < iterations; ++i) {
        const [dot, sum, delta] = run();
        total += dot + sum + delta;
      }
      if (sample >= warmups) samples[name].push(1e6 * (performance.now() - start) / iterations);
      checksums.push(total);
    }
    assert.equal(checksums[0], checksums[1]);
  }
  console.log(JSON.stringify({node:process.version, lanes, expected, warmups, iterations, unit:'ns per call', samples,
    medians:Object.fromEntries(Object.entries(samples).map(([name, times]) => [name, times.slice().sort((a,b) => a-b)[4]]))}));
}
