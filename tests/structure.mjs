import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {verifyArithmeticLowering} from './scalar-arithmetic.mjs';

const [product] = process.argv.slice(2);
const modulePath = path.join(product,'lib/core-math.wasm');
const share = path.join(product,'share/core-math');
const wat = fs.readFileSync(path.join(share,'module.wat'),'utf8');
const llvm = fs.readFileSync(path.join(share,'root.ll'),'utf8');
assert(!wat.includes('(import '), 'software FMA must not import a host implementation');
assert(!wat.includes('relaxed_'), 'relaxed SIMD is not an acceptable FMA implementation');
assert(wat.includes('f64.nearest'), 'binary64 trig range reduction must lower to Wasm nearest');
const sqrtFunction = wat.match(/\(export "cm_sqrt64" \(func (\d+)\)\)/u)?.[1];
assert(sqrtFunction, 'scalar square-root export');
assert.match(wat, new RegExp(String.raw`\(func \(;${sqrtFunction};\) [^\n]+\n\s+local\.get 0\n\s+f64\.sqrt\)`),
  'direct square root lowers to a single numeric instruction');
verifyArithmeticLowering(wat);
assert(llvm.includes('@llvm.fma.f32') && llvm.includes('@llvm.fma.f64'), 'inspect actual LLVM FMA lowering');
assert(!/\b(?:fadd|fmul) fast\b/.test(llvm), 'strict FP lowering');
const memory = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(modulePath))).exports.memory;
assert.equal(memory.buffer.byteLength,18 * 65536);
assert.throws(()=>memory.grow(1),RangeError,'linear memory must have a fixed ceiling');
const provenance = JSON.parse(fs.readFileSync(path.join(share,'provenance.json')));
assert.equal(provenance.zig,'0.17.1');
assert.equal(provenance.target,'wasm32-freestanding');
assert.match(provenance.upstreamRevision,/^[0-9a-f]{40}$/);
const inventory = JSON.parse(fs.readFileSync(path.join(share,'upstream-inventory.json')));
const kernels = JSON.parse(fs.readFileSync(new URL('../kernels.json', import.meta.url)));
assert.equal(kernels.length,193,'complete pinned CORE-MATH manifest');
assert(inventory.every(k=>k.selected),'the default package must select every declaration');
assert.deepEqual(inventory.filter(k=>k.selected).map(k=>k.symbol).sort(), kernels.map(k=>k.symbol).sort());
assert.deepEqual(inventory.reduce((counts, row) => {
  const shape = `${row.arity}→${row.results}`;
  counts[shape] = (counts[shape] ?? 0) + 1;
  return counts;
}, {}), {'1→1':165,'2→1':24,'1→2':4}, 'pinned upstream signature coverage');
for (const file of ['CORE-MATH.txt','Zig.txt','musl.txt', ...kernels.flatMap(k => [
  `${k.symbol}.c`, ...(k.headers ?? []).map(header => `${k.symbol}-${path.basename(header)}`),
  ...(k.wasmPatch ? [`${k.symbol}-wasm.patch`] : []),
])]) {
  assert(fs.statSync(path.join(share,'licenses',file)).size > 100,`license/source ${file}`);
}
const cases = [
  ['cr_sinf',['1'],'0.84147096'],
  ['cr_cosf',['0'],'1'],
  ['cr_expf',['0'],'1'],
  ['cr_logf',['1'],'0'],
  ['cr_atan2',['1','-1'],'2.356194490192345'],
  ['cr_sin',['1'],'0.8414709848078965'],
  ['cr_cos',['1'],'0.5403023058681398'],
  ['cr_hypot',['3','4'],'5'],
  ['cr_rsqrt',['16'],'0.25'],
  ['cm_sqrt64',['4'],'2'],
  ['cm_add_f64',['1.25','2.5'],'3.75'],
  ['cm_div_i32',['-7','3'],'-2'],
  ['cr_pow',['2','10'],'1024'],
  ['cm_fma64',['1.0000000000000002','0.9999999999999998','-1'],'-4.930380657631324e-32'],
];
const invoke = promisify(execFile);
for (let start = 0; start < cases.length; start += 4) {
  await Promise.all(cases.slice(start, start + 4).map(async ([name,args,expected]) => {
    const {stdout} = await invoke('wasmtime',['run','-C','cache=n','--invoke',name,modulePath,...args]);
    assert.equal(Number(stdout.trim()),Number(expected),`Wasmtime ${name}`);
  }));
}
console.log('LLVM/Wasm structure, fixed memory, provenance, licenses, and Wasmtime smoke checks passed');
