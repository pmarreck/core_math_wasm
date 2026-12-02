import assert from 'node:assert/strict';
import {readFileSync, statSync} from 'node:fs';
import {join} from 'node:path';

const [fullRoot, patrolRoot, precisionRoot] = process.argv.slice(2);
function load(root) {
  const bytes = readFileSync(join(root, 'lib/core-math.wasm'));
  const provenance = JSON.parse(readFileSync(join(root, 'share/core-math/provenance.json')));
  const wasm = new WebAssembly.Module(bytes);
  assert.deepEqual(WebAssembly.Module.imports(wasm), []);
  return {size:bytes.length, provenance, ...new WebAssembly.Instance(wasm).exports};
}

const full = load(fullRoot);
const patrol = load(patrolRoot);
const precision = load(precisionRoot);
assert(patrol.size < full.size / 4, 'source selection must exclude unrelated code');
assert.equal(patrol.provenance.upstreamRevision, full.provenance.upstreamRevision);
assert.equal(precision.provenance.zig, full.provenance.zig);
const linkedOnly = precision.provenance.linkedKernels.filter(name => !precision.provenance.selectedKernels.includes(name)).sort();
assert.deepEqual(linkedOnly, ['cr_exp2q','cr_expq','cr_logq','cr_sin_bf16','cr_sinf16']);
for (const name of linkedOnly) {
  assert(!Object.hasOwn(precision, name), `dependency ${name} must stay internal`);
  assert(statSync(join(precisionRoot, 'share/core-math/licenses', `${name}.c`)).size > 100);
}

const inputPairs = [[0,-1], [-0,-1], [0.5,2.1], [-0.5,-7], [1,1], [Number.MIN_VALUE,0], [Infinity,NaN]];
for (const symbol of patrol.provenance.selectedKernels) {
  const binary = symbol === 'cr_hypot' || symbol === 'cr_atan2';
  for (const [a,b] of inputPairs) {
    const args = binary ? [a,b] : [a];
    assert.equal(patrol[symbol](...args), full[symbol](...args), symbol);
  }
}

function paired(wasm, symbol, buffer, width, input) {
  const offset = wasm[buffer]();
  wasm[symbol](input, offset, offset + width);
  return new Uint8Array(wasm.memory.buffer, offset, width * 2).slice();
}
for (const x of [0,-0,0.5,1,64.5]) {
  assert.deepEqual(paired(precision,'cr_sincos','cm_sincos64_buffer',8,x), paired(full,'cr_sincos','cm_sincos64_buffer',8,x));
}
for (const x of [0,0x8000,0x3800,0x3f00,0x4100]) {
  assert.deepEqual(paired(precision,'cr_sincos_bf16','cm_sincos16_buffer',2,x), paired(full,'cr_sincos_bf16','cm_sincos16_buffer',2,x));
  for (const symbol of ['cr_tanf16','cr_cos_bf16','cr_tan_bf16']) assert.equal(precision[symbol](x), full[symbol](x));
}

function wide(wasm, symbol, args) {
  const offset = wasm.cm_binary80_buffer();
  wasm[symbol](...args, offset);
  return new BigUint64Array(wasm.memory.buffer, offset, 2).slice();
}
for (const symbol of ['cr_expl','cr_exp2l','cr_log2l','cr_atan2l']) {
  for (const input of [[0n,0n], [0x8000000000000000n,0x3fffn], [0x8000000000000001n,0x3fffn]]) {
    const args = symbol === 'cr_atan2l' ? [...input,0x8000000000000000n,0x3fffn] : input;
    assert.deepEqual(wide(precision,symbol,args), wide(full,symbol,args), symbol);
  }
}
console.log('Source-selected scalar exports, private link dependencies, licenses, and raw results passed');
