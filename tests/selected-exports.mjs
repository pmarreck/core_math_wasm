import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {arithmeticNamesFor} from './scalar-arithmetic.mjs';

const [root, batchExports] = process.argv.slice(2);
const share = join(root, 'share/core-math');
const kernels = JSON.parse(readFileSync(join(share, 'kernels.json')));
const inventory = JSON.parse(readFileSync(join(share, 'upstream-inventory.json')));
const provenance = JSON.parse(readFileSync(join(share, 'provenance.json')));
const wasm = new WebAssembly.Module(readFileSync(join(root, 'lib/core-math.wasm')));

const symbols = kernels.map(kernel => kernel.symbol);
assert.deepEqual(symbols, symbols.toSorted());
assert.deepEqual(provenance.selectedKernels, symbols);
assert.deepEqual(inventory.filter(row => row.selected).map(row => row.symbol).sort(), symbols);
assert.deepEqual(WebAssembly.Module.imports(wasm), []);
const buffers = new Set(provenance.batching ? JSON.parse(readFileSync(batchExports)) : []);
buffers.add('cm_sqrt64');
buffers.add('cm_sqrt32');
buffers.add('cm_binary80_buffer');
buffers.add('cm_binary128_buffer');
assert(['all', 'stacks'].includes(provenance.directArithmetic));
const arithmeticFloats = provenance.directArithmetic === 'stacks' ? provenance.worthFloatStacks : undefined;
for (const symbol of arithmeticNamesFor(arithmeticFloats)) buffers.add(symbol);
if (provenance.cRounding) {
  buffers.add('cm_fesetround');
  buffers.add('cm_fegetround');
  for (const {symbol, precision} of kernels) {
    if (precision === 'binary32') buffers.add(`cm_${symbol.slice(3)}_bits`);
  }
}
for (const {symbol, precision, results} of kernels) {
  if (results === 2) {
    const width = precision === 'binary64' ? 64 : precision === 'binary32' ? 32 : 16;
    assert(symbol.startsWith('cr_sincos'));
    buffers.add(`cm_sincos${width}_buffer`);
  }
}
const expected = [...symbols, ...buffers].sort().map(name => ({name,kind:'function'}));
expected.push({name:'memory',kind:'memory'});
const exports = WebAssembly.Module.exports(wasm).sort((a,b) => a.name.localeCompare(b.name));
assert.deepEqual(exports, expected.sort((a,b) => a.name.localeCompare(b.name)));
