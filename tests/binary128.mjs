import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {loadProduct} from '../integration/product.mjs';

const [mode,upstream,oracle,native,...roots] = process.argv.slice(2);
assert(mode === 'sample' || mode === 'full');
if (mode === 'sample') assert.equal(roots.length,6);
else assert(roots.length >= 1 && roots.length <= 6);
const products = roots.map(root => {
  const code = readFileSync(join(root,'lib/core-math.wasm'));
  const wasm = new WebAssembly.Instance(new WebAssembly.Module(code)).exports;
  const offset = wasm.cm_binary128_buffer();
  assert.equal(offset % 8,0);
  return {wasm,offset,output:new DataView(wasm.memory.buffer,offset,16)};
});
const batches = mode === 'full' ? [] : await Promise.all(roots.slice(-3).map(async root => {
  const {Batch,module} = await loadProduct(root);
  return new Batch(module);
}));

const quiet = bits => (bits & 0x7fff8000000000000000000000000000n) === 0x7fff8000000000000000000000000000n;
const mask = 0xffffffffffffffffn;
function compare(actual,expected,context) {
  if (actual === expected || (quiet(actual) && quiet(expected))) return;
  assert.equal(actual,expected,context());
}
function run(command,args,options={}) {
  const result = spawnSync(command,args,{maxBuffer:64*1024*1024,...options});
  assert.ifError(result.error);
  assert.equal(result.status,0,result.stderr.toString());
  return result.stdout;
}
function operands(values) {
  return values.flatMap(value => [value&mask,value>>64n]);
}
function outputBits(view) {
  return view.getBigUint64(0,true) | (view.getBigUint64(8,true)<<64n);
}

for (const [operation,arity] of [['sqrt',1],['hypot',2],['cbrt',1],['rsqrt',1],['exp',1],['exp2',1],['exp10',1],['expm1',1],['log',1],['asin',1],['acos',1],['atan',1],['atan2',2],['sin',1],['cos',1],['tan',1]]) {
  const symbol = 'cr_'+operation+'q';
  const path = join(upstream,'src/binary128',operation,operation+'q.wc');
  const data = run(oracle,[operation,mode,path]).toString().trimEnd().split('\n');
  const rows = data.map(line => line.split(' ').map(bits => BigInt('0x'+bits)));
  const expectedCount = mode === 'full'
    ? {sqrt:197181,hypot:16062,cbrt:63088,rsqrt:96574,exp:466335,exp2:123042,exp10:24536,expm1:31494,log:55792,asin:280686,acos:119789,atan:112188,atan2:543278,sin:200148,cos:202036,tan:128078}
    : {sqrt:4431,hypot:4559,cbrt:4299,rsqrt:4332,exp:4694,exp2:4358,exp10:4262,expm1:4268,log:4292,asin:4640,acos:4355,atan:4474,atan2:5202,sin:4562,cos:4562,tan:4490};
  assert.equal(rows.length,expectedCount[operation],symbol+' coverage');
  const input = Buffer.alloc(rows.length*arity*16);
  for (const [i,row] of rows.entries()) {
    assert.equal(row.length,arity+1,symbol);
    for (const [cell,limb] of operands(row.slice(0,arity)).entries())
      input.writeBigUInt64LE(limb,(2*arity*i+cell)*8);
  }
  const reference = run(native,['nearest_even',symbol],{input});
  assert.equal(reference.length,rows.length*16);
  for (const [i,row] of rows.entries()) {
    const wanted = row[arity];
    const got = reference.readBigUInt64LE(i*16) | (reference.readBigUInt64LE(i*16+8)<<64n);
    compare(got,wanted,()=>symbol+' native row '+i);
    const args = operands(row.slice(0,arity));
    for (const [j,{wasm,offset,output}] of products.entries()) {
      wasm[symbol](...args,offset);
      compare(outputBits(output),wanted,()=>symbol+' Wasm profile '+j+' row '+i);
    }
  }
  for (const batch of batches) {
    const handle = batch.compile(`b128 stacktypes $0 ${arity === 2 ? '$1 ' : ''}${operation} f.`,Array(arity).fill('b128'));
    for (const [i,row] of rows.entries()) {
      if (i >= (arity === 2 ? 324 : 18) && i % 277 !== 0) continue;
      batch.bind(handle,row.slice(0,arity).map(bits => ({kind:'b128',bits})));
      const output = batch.run();
      assert.equal(output.length,1);
      assert.equal(output[0].kind,'b128');
      compare(output[0].bits,row[arity],()=>symbol+' batch row '+i);
    }
    batch.release(handle);
  }
  console.log(`${symbol} matched pinned native C and MPFR on ${rows.length} inputs across ${products.length} Wasm builds`);
}
