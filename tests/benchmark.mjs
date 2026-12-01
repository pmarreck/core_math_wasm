import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const [baseline, vector] = process.argv.slice(2);
const probe = fileURLToPath(new URL('../bench/language.mjs',import.meta.url));
for (const [name,size,comparison] of [
  ['compile_1',8], ['bind_1',8], ['execute_1',8], ['reuse_1',8,'recompile'],
  ['prng_1',8], ['csprng_1',8], ['matrix2_1',8,'SIMD'],
]) {
  const child = spawnSync(process.execPath,[probe,baseline,vector,name,String(size),'smoke'],{encoding:'utf8'});
  assert.equal(child.status,0,child.stderr);
  const record = JSON.parse(child.stdout);
  assert.equal(record.correct,true);
  assert.equal(record.rows.length,1);
  const row = record.rows[0];
  assert.equal(row.size,size);
  assert.equal(row.samples.wall_ns.length,5);
  assert.equal(row.comparison,comparison);
  if (comparison) assert.equal(row.comparison_samples.wall_ns.length,5);
}
console.log('Benchmark compile, bind, execution, reuse, generator and paired matrix paths passed');

const typedProbe = fileURLToPath(new URL('../bench/typescript.mjs',import.meta.url));
const typedChild = spawnSync(process.execPath,[typedProbe,baseline,'typescript_three_path_1','8','smoke'],{encoding:'utf8'});
assert.equal(typedChild.status,0,typedChild.stderr);
const typed = JSON.parse(typedChild.stdout);
assert.equal(typed.correct,true);
assert.equal(typed.rows.length,1);
const [typedRow] = typed.rows;
assert.equal(typedRow.size,8);
assert.equal(typedRow.operations,8 * 32);
assert.equal(typedRow.path,'native JavaScript');
assert.deepEqual(typedRow.comparisons.map(({label}) => label),['direct Wasm','precompiled Wasm']);
for (const {samples} of [typedRow,...typedRow.comparisons]) {
  assert.equal(samples.wall_ns.length,6);
  assert.equal(samples.cpu_ns.length,6);
}
console.log('Three-path TypeScript benchmark verifies results and records all three distributions');

const covarianceProbe = fileURLToPath(new URL('../bench/covariance.mjs',import.meta.url));
const covarianceChild = spawnSync(process.execPath,[covarianceProbe,baseline,vector,'covariance_1','8','smoke'],{encoding:'utf8'});
assert.equal(covarianceChild.status,0,covarianceChild.stderr);
const covariance = JSON.parse(covarianceChild.stdout);
assert.equal(covariance.correct,true);
assert.equal(covariance.rows.length,1);
const [covarianceRow] = covariance.rows;
assert.equal(covarianceRow.matrix_products,36);
assert.equal(covarianceRow.matrix_terms,36 * 8**3);
assert.equal(covarianceRow.samples.wall_ns.length,4);
assert.deepEqual(covarianceRow.comparisons.map(({label})=>label),[
  'direct Wasm scalars + JS matrices','precompiled Wasm baseline','precompiled Wasm SIMD',
]);
assert(covarianceRow.comparisons.every(({samples})=>samples.wall_ns.length===4));
console.log('Covariance benchmark records native, direct, baseline and SIMD measurements');
