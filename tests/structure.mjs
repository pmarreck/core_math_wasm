import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const [product] = process.argv.slice(2);
const modulePath = path.join(product,'lib/core-math.wasm');
const share = path.join(product,'share/core-math');
const wat = fs.readFileSync(path.join(share,'module.wat'),'utf8');
const llvm = fs.readFileSync(path.join(share,'root.ll'),'utf8');
assert(!wat.includes('(import '), 'software FMA must not import a host implementation');
assert(!wat.includes('relaxed_'), 'relaxed SIMD is not an acceptable FMA implementation');
assert(llvm.includes('@llvm.fma.f32') && llvm.includes('@llvm.fma.f64'), 'inspect actual LLVM FMA lowering');
assert(!/\b(?:fadd|fmul) fast\b/.test(llvm), 'strict FP lowering');
const memory = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(modulePath))).exports.memory;
assert.equal(memory.buffer.byteLength,131072);
assert.throws(()=>memory.grow(1),RangeError,'linear memory must have a fixed ceiling');
const provenance = JSON.parse(fs.readFileSync(path.join(share,'provenance.json')));
assert.equal(provenance.zig,'0.17.1');
assert.equal(provenance.target,'wasm32-freestanding');
assert.match(provenance.upstreamRevision,/^[0-9a-f]{40}$/);
const inventory = JSON.parse(fs.readFileSync(path.join(share,'upstream-inventory.json')));
assert.equal(inventory.filter(k=>k.selected).length,5);
assert(inventory.some(k=>k.symbol === 'cr_atan2' && k.selected && k.precision === 'binary64'));
for (const file of ['CORE-MATH.txt','Zig.txt','musl.txt','cr_sinf.c','cr_cosf.c','cr_expf.c','cr_logf.c','cr_atan2.c','cr_atan2-tint.h','cr_atan2-wasm.patch']) {
  assert(fs.statSync(path.join(share,'licenses',file)).size > 100,`license/source ${file}`);
}
for (const [name,args,expected] of [
  ['cr_sinf',['1'],'0.84147096'],
  ['cr_cosf',['0'],'1'],
  ['cr_expf',['0'],'1'],
  ['cr_logf',['1'],'0'],
  ['cr_atan2',['1','-1'],'2.356194490192345'],
  ['cm_fma64',['1.0000000000000002','0.9999999999999998','-1'],'-4.930380657631324e-32'],
]) {
  const r = spawnSync('wasmtime',['run','-C','cache=n','--invoke',name,modulePath,...args],{encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
  assert.equal(Number(r.stdout.trim()),Number(expected),`Wasmtime ${name}`);
}
console.log('LLVM/Wasm structure, fixed memory, provenance, licenses, and Wasmtime smoke checks passed');
