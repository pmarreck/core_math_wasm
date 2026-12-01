import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {loadProduct} from '../integration/product.mjs';

const [oracle,native,upstream,...roots] = process.argv.slice(2);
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
const kernels = JSON.parse(readFileSync(new URL('../kernels.json',import.meta.url)));
const unaryInput = Buffer.alloc(65536*2);
for (let bits=0; bits<65536; ++bits) unaryInput.writeUInt16LE(bits,bits*2);

function binaryInputs(edges, reference, name, kind) {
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

for (const {symbol,mpfr,source,precision,arity=1,results=1} of kernels) {
  if (!(precision in formats) || results !== 1) continue;
  assert(arity === 1 || arity === 2,symbol);
  const {kind,one,infinity,quiet} = formats[precision];
  const edges = [0,1,0x2000,one,0x4000,0x4200,0x4400,0x8000,0x8001,
    one|0x8000,infinity-1,infinity,infinity+1,quiet,infinity|0x8000,0xffff];
  const two = arity === 2;
  const {pairs,input} = two ? binaryInputs(edges,source,mpfr,kind) : {input:unaryInput};
  const count = input.length / (2*arity);
  const oracleResult = spawnSync(oracle,[two ? '--short-binary' : '--short-unary',kind,mpfr],two ? {input} : {});
  assert.ifError(oracleResult.error);
  assert.equal(oracleResult.status,0,oracleResult.stderr.toString());
  assert.equal(oracleResult.stdout.length,count*2);
  function compare(index,actual) {
    const expected = oracleResult.stdout.readUInt16LE(index*2);
    const valid = (expected & 0x7fff) > infinity ?
      (actual & quiet) === quiet && actual <= 65535 : actual === expected;
    if (!valid) {
      const bits = two ? pairs[index] : [index];
      assert.equal(actual,expected,`${symbol}(${bits.map(value => '0x'+value.toString(16)).join(', ')})`);
    }
  }
  const nativeResult = spawnSync(native,['nearest_even',symbol],{input});
  assert.ifError(nativeResult.error);
  assert.equal(nativeResult.status,0,nativeResult.stderr.toString());
  assert.equal(nativeResult.stdout.length,count*2);
  for (let i=0; i<count; ++i) compare(i,nativeResult.stdout.readUInt16LE(i*2));
  for (const wasm of packages) {
    const call = wasm[symbol];
    if (two) {
      for (const [i,[a,b]] of pairs.entries()) compare(i,call(a,b));
      compare(0,call(0xffff0000,0xffff0000));
    } else {
      for (let bits=0; bits<65536; ++bits) compare(bits,call(bits));
      compare(0,call(0xffff0000));
    }
  }
  for (const batch of batches) {
    const handle = batch.compile(`${kind} stacktypes $0 ${two ? '$1 ' : ''}${mpfr} f.`,two ? [kind,kind] : [kind]);
    const indices = two ? edges.map((_,i) => i*edges.length+(edges.length-1-i)) : edges;
    for (const index of indices) {
      const values = two ? pairs[index] : [index];
      batch.bind(handle,values.map(bits => ({kind,bits:BigInt(bits)})));
      const results = batch.run();
      assert.equal(results.length,1);
      assert.equal(results[0].kind,kind);
      compare(index,Number(results[0].bits));
    }
    batch.release(handle);
  }
  console.log(`${symbol} matched native CORE-MATH and MPFR on ${two ? count + ' input pairs' : 'all 65,536 input encodings'} across ${roots.length} Wasm builds`);
}
