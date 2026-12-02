import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {mock} from 'node:test';
import {pathToFileURL} from 'node:url';

const [baselineProduct, simdProduct] = process.argv.slice(2);
const {Batch, loadBatchModule} = await import(pathToFileURL(join(simdProduct, 'share/core-math/batch.mjs')));
const calls = [];
const loaders = {
  baseline() {
    calls.push('baseline');
    return readFile(join(baselineProduct, 'lib/core-math.wasm'));
  },
  async simd() {
    calls.push('simd');
    const bytes = await readFile(join(simdProduct, 'lib/core-math.wasm'));
    return new Response(bytes, {headers: {'Content-Type': 'application/wasm'}});
  },
};

const compiledSimd = await loadBatchModule(loaders);
assert.deepEqual(calls, ['simd']);

const realValidate = WebAssembly.validate;
const validate = mock.method(WebAssembly, 'validate', bytes => {
  assert(realValidate(bytes), 'the fixed-width SIMD probe must be valid Wasm on this engine');
  const result = spawnSync('wasm-validate', ['--disable-simd', '-'], {input: bytes, encoding: 'utf8'});
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /unexpected opcode: 0xfd/u);
  return result.status === 0;
});
let compiledBaseline;
try {
  compiledBaseline = await loadBatchModule(loaders);
  assert.deepEqual(calls, ['simd', 'baseline']);
  assert.equal(validate.mock.callCount(), 1);
  await loadBatchModule({baseline: loaders.baseline});
  assert.equal(validate.mock.callCount(), 1);
} finally {
  validate.mock.restore();
}

const simd = new Batch(compiledSimd);
const baseline = new Batch(compiledBaseline);
const program = simd.compile('$1 $0 atan2 f. $0 $1 hypot f.', ['f64', 'f64']);
simd.bind(program, [3, 4]);
const installed = baseline.installTemplate(simd.exportTemplate(program));
baseline.bind(installed, [3, 4]);
assert.deepEqual(simd.run(), [0.9272952180016122, 5]);
assert.deepEqual(baseline.run(), simd.run());

await assert.rejects(loadBatchModule({
  ...loaders,
  simd: () => Uint8Array.of(0),
}), WebAssembly.CompileError);
assert.deepEqual(calls, ['simd', 'baseline', 'baseline']);
console.log('SIMD host probing loads one matching module and keeps templates portable');
