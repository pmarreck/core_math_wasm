import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {loadProduct} from '../integration/product.mjs';
import {rawF32Shaped} from './raw-f32.mjs';

const [upstream, oracle, native, mode, ...args] = process.argv.slice(2);
assert(['sample','full'].includes(mode));
const full = mode === 'full';
const roots = full ? args.slice(0,1) : args;
const requested = full ? args.slice(1) : [];
const kernels = JSON.parse(readFileSync(new URL('../kernels.json', import.meta.url)));
const shaped = kernels.filter(k => k.precision === 'binary32' && (k.arity === 2 || k.results === 2));
assert(roots.length === (full ? 1 : 6));
assert(requested.every(name => shaped.some(k => k.symbol === name)), 'unknown binary32 kernel');
const selected = requested.length ? shaped.filter(k => requested.includes(k.symbol)) : shaped;
const packages = roots.map(root => {
  const module = new WebAssembly.Module(readFileSync(join(root,'lib/core-math.wasm')));
  return {root, wasm:new WebAssembly.Instance(module).exports};
});

function run(command,args,options) {
  const result = spawnSync(command,args,{maxBuffer:32*1024*1024,...options});
  assert.ifError(result.error);
  assert.equal(result.status,0,result.stderr.toString());
  return result.stdout;
}

const scratch = new DataView(new ArrayBuffer(4));
const isNaNBits = bits => (bits & 0x7fffffff) > 0x7f800000;
const quiet = bits => isNaNBits(bits) ? 0x7fc00000 : bits;
function number(bits) {
  scratch.setUint32(0,bits,true);
  return scratch.getFloat32(0,true);
}
function bits(value) {
  scratch.setFloat32(0,value,true);
  return scratch.getUint32(0,true);
}
function compare(actual,expected,context) {
  if (actual === expected || (isNaNBits(actual) && isNaNBits(expected))) return;
  assert.equal(actual,expected,context());
}

function corpus(word,kernel,pair) {
  if (pair) return {path:'-', rows:16+4096};
  const folder = join(upstream,'src/binary32',word);
  const path = join(folder,kernel.symbol.slice(3)+'.wc');
  const header = readFileSync(join(folder,'function_under_test.h'),'utf8');
  const directives = [...header.matchAll(/^#define (WORST_\w+)/gm)].map(m => m[1]).sort();
  if (word === 'hypot') assert.deepEqual(directives,['WORST_SWAP','WORST_SYMMETRIC_X','WORST_SYMMETRIC_Y']);
  else assert.deepEqual(directives,[]);
  const count = readFileSync(path,'utf8').split('\n').filter(line => /^[^#\s]/u.test(line.trimStart())).length;
  const samples = Math.min(128,count) + Math.floor((count-1)/1021);
  return {path,rows:256+4096+(full ? count * (directives.length ? 8 : 1) : samples)};
}

for (const kernel of selected) {
  const {symbol} = kernel;
  const pair = kernel.results === 2;
  const arity = kernel.arity ?? 1;
  const word = pair ? 'sincos' : kernel.mpfr;
  const {path,rows} = corpus(word,kernel,pair);
  const vectors = run(oracle,['--shaped32',word,path,mode]).toString().trimEnd().split('\n').map(line => {
    const values = line.split(' ').map(field => parseInt(field,16));
    assert.equal(values.length,3,symbol);
    return values;
  });
  assert.equal(vectors.length,rows,symbol);
  const input = Buffer.alloc(rows * arity * 4);
  for (const [i,args] of vectors.entries()) {
    for (let k=0; k<arity; ++k) input.writeUInt32LE(args[k],(i*arity+k)*4);
  }
  const results = run(native,['nearest_even',symbol],{input});
  const width = pair ? 2 : 1;
  assert.equal(results.length,rows*width*4,symbol);
  const calls = packages.map(({root,wasm}) => ({root,call:rawF32Shaped(wasm,symbol,pair)}));
  for (const [i,[first,second,third]] of vectors.entries()) {
    const actuals = calls.map(({call}) => call(first,second));
    for (let k=0; k<width; ++k) {
      const expected = pair && k===0 ? second : third;
      compare(results.readUInt32LE((i*width+k)*4),expected,() => `native ${symbol} at row ${i}, output ${k}`);
      for (const [j,{root}] of calls.entries()) {
        compare(actuals[j][k],expected,() => `${root} ${symbol} at row ${i}, output ${k}`);
      }
    }
  }
  if (!full) for (const {root,call} of calls.slice(-3)) {
    const {Batch,module} = await loadProduct(root);
    const batch = new Batch(module);
    const body = pair ? '$0 sincos f. f.' : `$0 $1 ${word} f.`;
    const handle = batch.compile(`f32 stacktypes ${body}`,Array(arity).fill('f32'));
    for (const [i, vector] of vectors.entries()) {
      if (i >= (pair ? 16 : 256) && i%419 !== 0) continue;
      const args = vector.slice(0,arity);
      batch.bind(handle,args.map(number));
      const got = batch.run().map(bits);
      assert.equal(got.length,width);
      const expected = call(...args.map(quiet));
      for (let k=0; k<width; ++k) compare(got[k],expected[k],() => `batch ${symbol} at row ${i}, output ${k}`);
    }
    batch.release(handle);
  }
  console.log(`${symbol} matched native CORE-MATH and MPFR on ${rows} inputs across ${roots.length} Wasm builds`);
}
