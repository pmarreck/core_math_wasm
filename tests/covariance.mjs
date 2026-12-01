import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createCovariancePaths, fixture, pack} from '../integration/covariance.mts';
import {loadProduct} from '../integration/product.mjs';

const [baseline, simd] = await Promise.all(process.argv.slice(2).map(loadProduct));
const source = readFileSync(new URL('../integration/covariance.forth', import.meta.url), 'utf8');
const paths = createCovariancePaths(baseline.module, simd.module, baseline.Batch, source);
try {
  const diagonal = pack(2, 2, [0.5,0,0,1], [4,0,0,9], [1,0.5], 0.25, 0.5);
  const variance = 2.75;
  const likelihood = Math.fround(Math.exp(Math.fround(-0.5 * (
    Math.fround(Math.log(variance)) + 0.25 / variance
  ))));
  const expected = {variance, likelihood, covariance:new Float64Array([0.25,0,0,9])};
  for (const key of ['native','direct','scalar','simd']) {
    assert.deepEqual(paths[key](diagonal), expected, key + ' closed-form diagonal forecast');
  }
  for (const size of [8,16,24,32]) {
    for (const id of [0, 1, 7, 19, 37, 53]) {
      const input = fixture(size,id);
      const native = paths.native(input);
      for (const key of ['direct','scalar','simd']) {
        assert.deepEqual(paths[key](input), native, `${key}, size=${size}, id=${id}`);
      }
    }
  }
} finally {
  paths.release();
}
console.log('Covariance forecast and likelihood agree on all four paths');
