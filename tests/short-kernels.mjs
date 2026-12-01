import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {loadProduct} from '../integration/product.mjs';

const [targetPrecision,group,groups,oracle,native,upstream,...roots] = process.argv.slice(2);
const modules = roots.map(root => new WebAssembly.Module(readFileSync(join(root,'lib/core-math.wasm'))));
const packages = modules.map(module => new WebAssembly.Instance(module).exports);
const batches = await Promise.all(roots.slice(-3).map(async root => {
  const {Batch,module} = await loadProduct(root);
  return new Batch(module);
}));
const formats = {
  binary16:{kind:'b16',one:0x3c00,infinity:0x7c00,quiet:0x7e00},
  binaryb16:{kind:'bf16',one:0x3f80,infinity:0x7f80,quiet:0x7fc0},
};
assert(Object.hasOwn(formats,targetPrecision), 'unsupported short float precision');
const kernels = JSON.parse(readFileSync(new URL('../kernels.json',import.meta.url)));
const selected = kernels.filter(kernel => kernel.precision === targetPrecision)
  .filter((_,i) => i % Number(groups) === Number(group));
assert(selected.length > 0, 'empty short-format test group');
const unaryInput = Buffer.alloc(65536*2);
for (let bits=0; bits<65536; ++bits) unaryInput.writeUInt16LE(bits,bits*2);

function binaryInputs(edges, reference, name, kind, infinity) {
  const pairs = edges.flatMap(a => edges.map(b => [a,b]));
  if (name === 'pow' && kind === 'b16') {
    const source = readFileSync(join(upstream,reference),'utf8');
    const hard = Array.from(source.matchAll(/vx\.u == (0x[0-9a-f]+) && vy\.u == (0x[0-9a-f]+)/g),
      ([,a,b]) => [Number(a),Number(b)]);
    assert(hard.length > 0,'pinned binary16 pow hard cases');
    pairs.push(...hard);
  }
  if (name === 'pow' && kind === 'bf16') {
    // Upstream exp_accurate documents these midpoint-sensitive pairs.
    pairs.push([0x2010,0x3fc0],[0x2c10,0x4020]);
  }
  if (name === 'atan2' || name === 'atan2pi') {
    for (let magnitude=1; magnitude<infinity; magnitude+=31) {
      pairs.push([magnitude,magnitude+1],[magnitude+1,magnitude],
        [1,magnitude],[1,magnitude|0x8000],[0x8001,magnitude],[0x8001,magnitude|0x8000]);
    }
  }
  let state = 0x69b38c4d;
  function next() {
    state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
    return state & 0xffff;
  }
  for (let i=0; i<32768; ++i) pairs.push([next(),next()]);
  const input = Buffer.alloc(pairs.length*4);
  for (const [i,[left,right]] of pairs.entries()) {
    input.writeUInt16LE(left,i*4);
    input.writeUInt16LE(right,i*4+2);
  }
  return {pairs,input};
}

for (const {symbol,mpfr,source,precision,arity=1,results=1} of selected) {
  assert(arity === 1 || arity === 2,symbol);
  assert(results === 1 || (arity === 1 && results === 2 && mpfr === 'sincos'),symbol);
  const {kind,one,infinity,quiet} = formats[precision];
  const edges = [0,1,0x2000,one,0x4000,0x4200,0x4400,0x8000,0x8001,
    one|0x8000,infinity-1,infinity,infinity+1,quiet,infinity|0x8000,0xffff];
  const two = arity === 2;
  const {pairs,input} = two ? binaryInputs(edges,source,mpfr,kind,infinity) : {input:unaryInput};
  const count = input.length / (2*arity);
  const oracleResults = (results === 2 ? ['sin','cos'] : [mpfr]).map(word => {
    const output = spawnSync(oracle,[two ? '--short-binary' : '--short-unary',kind,word],two ? {input} : {});
    assert.ifError(output.error);
    assert.equal(output.status,0,output.stderr.toString());
    assert.equal(output.stdout.length,count*2);
    return output.stdout;
  });
  function compare(index,actual,which=0) {
    const expected = oracleResults[which].readUInt16LE(index*2);
    const valid = (expected & 0x7fff) > infinity ?
      (actual & quiet) === quiet && actual <= 65535 : actual === expected;
    if (!valid) {
      const bits = two ? pairs[index] : [index];
      assert.equal(actual,expected,`${symbol}(${bits.map(value => '0x'+value.toString(16)).join(', ')}) output ${which}`);
    }
  }
  const nativeResult = spawnSync(native,['nearest_even',symbol],{input});
  assert.ifError(nativeResult.error);
  assert.equal(nativeResult.status,0,nativeResult.stderr.toString());
  assert.equal(nativeResult.stdout.length,count*results*2);
  for (let i=0; i<count; ++i) for (let j=0; j<results; ++j) {
    compare(i,nativeResult.stdout.readUInt16LE((i*results+j)*2),j);
  }
  for (const wasm of packages) {
    const call = wasm[symbol];
    if (two) {
      for (const [i,[a,b]] of pairs.entries()) compare(i,call(a,b));
      compare(0,call(0xffff0000,0xffff0000));
    } else if (results === 2) {
      const offset = wasm.cm_sincos16_buffer();
      const view = new DataView(wasm.memory.buffer,offset,4);
      function checkPair(bits) {
        call(bits,offset,offset+2);
        compare(bits&0xffff,view.getUint16(0,true),0);
        compare(bits&0xffff,view.getUint16(2,true),1);
      }
      for (let bits=0; bits<65536; ++bits) checkPair(bits);
      checkPair(0xffff0000);
    } else {
      for (let bits=0; bits<65536; ++bits) compare(bits,call(bits));
      compare(0,call(0xffff0000));
    }
  }
  for (const batch of batches) {
    const handle = batch.compile(`${kind} stacktypes $0 ${two ? '$1 ' : ''}${mpfr}${' f.'.repeat(results)}`,two ? [kind,kind] : [kind]);
    const indices = two ? edges.map((_,i) => i*edges.length+(edges.length-1-i)) : edges;
    for (const index of indices) {
      const values = two ? pairs[index] : [index];
      batch.bind(handle,values.map(bits => ({kind,bits:BigInt(bits)})));
      const output = batch.run();
      assert.equal(output.length,results);
      for (const [i,value] of output.entries()) {
        assert.equal(value.kind,kind);
        compare(index,Number(value.bits),i);
      }
    }
    batch.release(handle);
  }
  console.log(`${symbol} matched native CORE-MATH and MPFR on ${two ? count + ' input pairs' : 'all 65,536 input encodings'} across ${roots.length} Wasm builds`);
}
