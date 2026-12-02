import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {loadProduct} from '../integration/product.mjs';

const [scalarPath, batchPath, simdPath, selectedPath] = process.argv.slice(2);
const share = join(scalarPath, 'share/core-math');
const inventory = JSON.parse(readFileSync(join(share, 'kernels.json')));
const {bindKernel} = await import(pathToFileURL(join(share, 'scalar.mjs')));
const scalar = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(join(scalarPath, 'lib/core-math.wasm'))));
const [normal, simd, selected] = await Promise.all([batchPath, simdPath, selectedPath].map(loadProduct));
const batch = new normal.Batch(normal.module);
const simdBatch = new simd.Batch(simd.module);
const half = {
  f64:0.5, f32:0.5, b16:{kind:'b16', bits:0x3800n}, bf16:{kind:'bf16', bits:0x3f00n},
  b80:{kind:'b80', bits:0x3ffe8000000000000000n}, b128:{kind:'b128', bits:0x3ffe0000000000000000000000000000n},
};
assert.equal(inventory.length, 193);
for (const entry of inventory) {
  const {kind, arity, call} = bindKernel(scalar, inventory, entry.symbol);
  const args = Array(arity).fill(half[kind]);
  const source = args.map((_, i) => `$${i}`).join(' ') + ` ${entry.symbol}` + ' f.'.repeat(entry.results ?? 1);
  const handle = batch.compile(source, args.map(() => 'auto-float'));
  assert.deepEqual(batch.programTypes(handle), {int:'i64', float:kind}, entry.symbol);
  batch.bind(handle, args);
  const expected = call(...args);
  assert.deepEqual(batch.run(), Array.isArray(expected) ? expected : [expected], entry.symbol);
  batch.release(handle);
}

const source = ': dormant 0x3800 cr_sinf16 ; : trig cr_sincosf ; : again trig ; uhoh';
assert.throws(() => batch.compile(source), {code:'syntax'});
const usable = source.replace('uhoh', '$0 again f. f.');
const handle = batch.compile(usable, ['auto-float']);
const installed = simdBatch.installTemplate(batch.exportTemplate(handle));
assert.deepEqual(simdBatch.programTypes(installed), {int:'i64', float:'f32'});
simdBatch.bind(installed, [0]);
assert.deepEqual(simdBatch.run(), [0, 1]);
simdBatch.release(installed);
batch.release(handle);

const run = batch.callable('u32 stacktypes (cr_sin) $1 . $0 cr_cosf f.', ['auto-float', 'auto-int']);
assert.deepEqual(run(0, 0xffffffffn), [0xffffffffn, 1]);
assert.deepEqual(run(0, 7n), [7n, 1]);
run.release();
assert.throws(() => run(0, 7n), {code:'invalid_handle'});
assert.throws(() => batch.compile('f64 stacktypes 0.0 cr_sinf f.'), {
  code:'type_conflict', message:/cr_sinf requires f32, but stacktypes selects f64/,
});
assert.throws(() => batch.compile(': a cr_sinf ; 0.0 a f. 0.0 cr_cos f.'), {
  code:'type_conflict', message:/cr_sinf requires f32, but cr_cos requires f64/,
});
assert.throws(() => batch.compile(': a cr_sinf cr_cos ; : b a ; 0.0 b f.'), {code:'type_conflict'});
assert.throws(() => batch.compile('0.0 cr_sinf f. $0 f.', ['f64']), {code:'arg_type'});

const compact = new selected.Batch(selected.module);
assert.deepEqual(compact.callable('3.0 4.0 cr_hypot f.')(), [5]);
assert.throws(() => compact.compile('0.0 cr_cosf f.'), {code:'unsupported_kernel'});
assert.throws(() => bindKernel(scalar, inventory, 'toString'), /unknown or unlinked/);
console.log('All 193 qualified scalar and program kernels agree, with inferred types and compile-time conflicts');
