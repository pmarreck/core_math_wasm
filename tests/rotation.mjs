import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadProduct, loadTemplatePool} from '../integration/product.mjs';
import {createRotationRunner, nativeRotation, rotationFixture, rotationJob, rotationSchema} from '../integration/rotation.mts';

const [baselineProduct, simdProduct] = process.argv.slice(2);
const [baseline, simd, {TemplatePool}] = await Promise.all([
  loadProduct(baselineProduct), loadProduct(simdProduct), loadTemplatePool(simdProduct),
]);
const source = readFileSync(new URL('../integration/rotation.forth', import.meta.url), 'utf8');
const quarterTurn = rotationJob(17n, [0,-1,0,1,0,0,0,0,1],
  [[1,0,0],[0,2,0],[0,0,3],[1,2,1]], [[-2,0,0],[0,1,0],[0,0,3]]);
const independent = {values:[17n,-1,0.5,1], output:new Float64Array([5,0,13,2,0,5,10,5,10,13,0,9])};
const jobs = [quarterTurn, ...[29,7,61,0].map(rotationFixture)];
const expected = jobs.map(nativeRotation);
assert.deepEqual(expected[0], independent, 'closed-form quarter turn and squared distances');

const pool = await TemplatePool.create(simd.module, source, rotationSchema, {workers:3});
try {
  for (const {module, Batch} of [baseline, simd]) {
    const runner = createRotationRunner(module, Batch, source);
    assert.deepEqual(jobs.map(runner.run), expected);
    runner.close();
  }
  assert.deepEqual(await pool.run(jobs), expected);
} finally {
  await pool.close();
}
console.log('3D rotation and registration arrays agree across native, Wasm scalar, SIMD and workers');
