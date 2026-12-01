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
