import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {loadProduct} from '../integration/product.mjs';

const [mode,upstream,oracle,native,...roots] = process.argv.slice(2);
assert(mode === 'sample' || mode === 'full');
if (mode === 'sample') assert.equal(roots.length,6);
else assert(roots.length >= 1 && roots.length <= 6);
const mask=0xffffffffffffffffn;
const symbol='cr_rsqrtl';
const positiveNaN=0x7fff8000000000000000n;
const payload=0x3fffffffffffffffn;
function run(command,args,options={}) {
  const result=spawnSync(command,args,{maxBuffer:16*1024*1024,...options});
  assert.ifError(result.error);
  assert.equal(result.status,0,String(result.stderr));
  return result.stdout;
}
function read(view,offset) {
  return view.getBigUint64(offset,true) | (view.getBigUint64(offset+8,true)<<64n);
}
const quiet=bits=>(bits&0x7fffc000000000000000n) === 0x7fffc000000000000000n;
function compare(actual,input,expected,context) {
  if ((input&~payload) === positiveNaN && (input&payload)) {
    assert(quiet(expected));
    assert.equal(actual,input,context());
  } else if (actual !== expected && !(quiet(actual) && quiet(expected))) {
    assert.equal(actual,expected,context());
  }
}
const products=roots.map(root=>{
  const wasm=new WebAssembly.Instance(new WebAssembly.Module(readFileSync(join(root,'lib/core-math.wasm')))).exports;
  const offset=wasm.cm_binary80_buffer();
  assert.equal(offset%8,0);
  return {wasm,offset,output:new DataView(wasm.memory.buffer,offset,16)};
});
const vectors=run(oracle,[mode,join(upstream,'src/binary80/rsqrt/rsqrtl.wc')]);
const rows=vectors.toString().trimEnd().split('\n').map(line=>line.split(' ').map(bits=>BigInt('0x'+bits)));
assert.equal(rows.length,mode === 'full' ? 240775 : 2885,symbol+' coverage');
const input=Buffer.alloc(rows.length*16);
for (const [i,[bits]] of rows.entries()) {
  input.writeBigUInt64LE(bits&mask,i*16);
  input.writeBigUInt64LE(bits>>64n,i*16+8);
}
const bytes=run(native,['nearest_even',symbol],{input});
assert.equal(bytes.length,input.length);
const reference=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
for (const [i,[bits,expected]] of rows.entries()) {
  compare(read(reference,16*i),bits,expected,()=>symbol+' native row '+i);
  for (const [j,{wasm,offset,output}] of products.entries()) {
    wasm[symbol](bits&mask,bits>>64n,offset);
    compare(read(output,0),bits,expected,()=>symbol+' Wasm profile '+j+' row '+i);
  }
}
for (const {wasm,offset,output} of products) {
  for (const [low,high] of [[0x8000000000000000n,0n],[1n,1n],[0n,0x10000n]]) {
    wasm[symbol](low,high,offset);
    assert(quiet(read(output,0)),symbol+' rejects noncanonical encoding');
  }
}
if (mode === 'sample') for (const root of roots.slice(-3)) {
  const {Batch,module}=await loadProduct(root);
  const batch=new Batch(module);
  const handle=batch.compile('b80 stacktypes $0 rsqrt f.',['b80']);
  for (const [i,[bits,expected]] of rows.entries()) {
    if (i>=18 && i%53) continue;
    batch.bind(handle,[{kind:'b80',bits}]);
    const outputs=batch.run();
    assert.equal(outputs.length,1);
    const [output]=outputs;
    assert.equal(output.kind,'b80');
    compare(output.bits,bits,expected,()=>symbol+' batch row '+i);
  }
  batch.release(handle);
}
console.log(`${symbol} matched pinned native C and MPFR on ${rows.length} inputs across ${products.length} Wasm builds`);
