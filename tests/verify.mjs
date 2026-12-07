import assert from 'node:assert/strict';
import fs from 'node:fs';
import {arithmeticNames, verifyArithmetic} from './scalar-arithmetic.mjs';

const [modulePath, mode = 'good'] = process.argv.slice(2);
const kernels = JSON.parse(fs.readFileSync(new URL('../kernels.json', import.meta.url)));
const bytes = fs.readFileSync(modulePath);
const module = new WebAssembly.Module(bytes);
assert.deepEqual(WebAssembly.Module.imports(module), [], 'module must be import-free');
const exports = WebAssembly.Module.exports(module);
const batching = mode === 'batch';
const scalarNames = kernels.map(k => k.symbol);
const support = batching
  ? JSON.parse(fs.readFileSync(new URL('../batch-exports.json', import.meta.url)))
  : ['cm_sqrt32', 'cm_sqrt64', 'cm_fma32', 'cm_fma64', 'cm_sincos64_buffer', 'cm_sincos32_buffer', 'cm_sincos16_buffer', 'cm_binary128_buffer', 'cm_binary80_buffer'];
const expected = [...scalarNames, ...support, ...arithmeticNames, 'memory'];
// Binary64 kernels are exercised across these same packages in binary64.mjs.
const unary32 = kernels.filter(k => k.precision === 'binary32' && (k.arity ?? 1) === 1 && (k.results ?? 1) === 1);
const numeric = [...unary32.map(k => k.symbol), ...(!batching ? ['cm_fma32', 'cm_fma64'] : [])];
assert.deepEqual(exports.map(e => e.name).sort(), expected.sort(), 'exact export coverage');
assert(!bytes.includes(Buffer.from('/nix/store/')), 'no build-machine store paths');
const wasm = new WebAssembly.Instance(module).exports;
verifyArithmetic(wasm);
for (const input of [0, -0, 2, 4, Number.MIN_VALUE, Number.MAX_VALUE, Infinity, -1, -Infinity, NaN]) {
  assert.equal(wasm.cm_sqrt64(input), Math.sqrt(input), 'binary64 square-root primitive');
  assert.equal(wasm.cm_sqrt32(input), Math.fround(Math.sqrt(Math.fround(input))), 'binary32 square-root primitive');
}
const vectors = fs.readFileSync(0, 'utf8');
assert(vectors.length > 1000, 'oracle must emit actual cases');
const scratch = new DataView(new ArrayBuffer(8));
function fromBits(text, width) {
  if (width === 32) { scratch.setUint32(0, Number(BigInt('0x'+text)), true); return scratch.getFloat32(0,true); }
  scratch.setBigUint64(0, BigInt('0x'+text), true); return scratch.getFloat64(0,true);
}
function bits(value,width) {
  if (width === 32) { scratch.setFloat32(0,value,true); return BigInt(scratch.getUint32(0,true)); }
  scratch.setFloat64(0,value,true); return scratch.getBigUint64(0,true);
}
function isNaNBits(u,width) {
  return width === 32 ? (u & 0x7fffffffn) > 0x7f800000n :
    (u & 0x7fffffffffffffffn) > 0x7ff0000000000000n;
}
const counts = {};
let failures = 0;
const mismatches = {};
for (const line of vectors.trim().split('\n')) {
  const [name,...columns] = line.split(' ');
  if (batching && (name === 'cm_fma32' || name === 'cm_fma64')) continue;
  assert(numeric.includes(name), `undeclared oracle function ${name}`);
  const width = name === 'cm_fma64' ? 64 : 32;
  const expectedBits = BigInt('0x'+columns.pop());
  const inputs = columns.map(c => fromBits(c,width));
  const actualBits = bits(wasm[name](...inputs),width);
  if (actualBits !== expectedBits && !(isNaNBits(actualBits,width) && isNaNBits(expectedBits,width))) {
    mismatches[name] = (mismatches[name] ?? 0) + 1;
    if (failures++ < 8 && mode !== 'broken') console.error(`${name}(${columns}) got=${actualBits.toString(16)} expected=${expectedBits.toString(16)}`);
  }
  counts[name] = (counts[name] ?? 0) + 1;
}
assert.deepEqual(Object.keys(counts).sort(), numeric.sort());
if (mode === 'broken') {
  assert(mismatches.cm_fma32 > 0 && mismatches.cm_fma64 > 0, 'unfused controls must fail at both precisions');
  for (const k of unary32) assert.equal(mismatches[k.symbol] ?? 0,0,'negative control must preserve scalar behavior');
  console.log(`Unfused negative control rejected (${failures} mismatches)`);
} else {
  assert.equal(failures,0,'packaged Wasm numerical results must match MPFR');
  console.log(JSON.stringify({host:process.version,counts,failures}));
}
