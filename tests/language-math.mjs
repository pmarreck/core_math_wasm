import assert from 'node:assert/strict';
import {batch, run} from './language.mjs';

function scalar(source, options) {
  const values = run(source, [], options);
  assert.equal(values.length, 1);
  return values[0];
}

for (const [expression, expected] of [
  ['1.0 acosh',0], ['0.0 asinh',0], ['0.0 atanh',0], ['0.0 cosh',1],
  ['0.0 sinh',0], ['0.0 tanh',0], ['0.0 erf',0], ['0.0 erfc',1],
  ['1.0 exp10',10], ['3.0 exp2m1',7], ['2.0 exp10m1',99],
  ['3.0 log2p1',2], ['9.0 log10p1',1],
  ['0.5 sinpi',1], ['1.0 cospi',-1], ['0.25 tanpi',1],
  ['1.0 asinpi',0.5], ['-1.0 acospi',1], ['1.0 atanpi',0.25],
  ['1.0 lgamma',0], ['5.0 tgamma',24], ['1.0 1.0 atan2pi',0.25],
  ['0.25 2.0 compound',1.5625], ['-2.0 0.0 compound',NaN],
]) assert.equal(scalar(`f32 stacktypes ${expression} f.`),expected,expression);

function checkMatrix(m, k, n, a, b) {
  const dataLength = batch.setData([...a, ...b]);
  assert.equal(scalar(`0 ${a.length} ${m} ${k} ${n} matmul .`, {dataLength}), BigInt(m*n));
  // Independent indexing via transposed column slices. This also locks the
  // ascending k evaluation order for fractional and cancellation cases.
  const columns = Array.from({length: n}, (_, col) =>
    b.filter((_, i) => i % n === col));
  const expected = Array.from({length:m}, (_, row) =>
    columns.map(col => col.reduce((sum, val, i) => sum + a[row*k+i]*val, 0))).flat();
  const got = [...batch.output()];
  for (let i = 0; i < got.length; ++i) {
    assert.equal(got[i], expected[i], `matrix ${m}x${k}x${n}, output ${i}`);
  }
  assert.equal(got.length, expected.length);
}

for (const [m,k,n] of [[1,1,1],[2,2,2],[3,3,3],[4,4,4],[3,7,5],[5,3,8],[7,5,1],[64,64,64]]) {
  const a = Array.from({length:m*k}, (_, i) => (i * 13 % 37 - 18)/8);
  const b = Array.from({length:k*n}, (_, i) => (i * 23 % 131 - 67)/16);
  checkMatrix(m,k,n,a,b);
}
checkMatrix(2,3,2,[1e25,1,-1e25,1e25,-1e25,1],Array(6).fill(1));
checkMatrix(2,2,2,[-0,0,Infinity,1],[1,-0,0,2]);
for (const n of [15,16,17,23,24]) {
  const a = [1e25,1,-1e25,-0, Number.MIN_VALUE, -5, 0, Infinity];
  const b = Array.from({length:4*n}, (_, i) => [1,-0,0,1,5,-8,1e-20][i % 7]);
  checkMatrix(2,4,n,a,b);
}

const inputs = [1,2,3,4,5,6,7,8];
let dataLength = batch.setData(inputs);
assert.equal(scalar('0 4 4 dot f.', {dataLength}), 70);
assert.equal(scalar('0 4 2 2 2 matmul drop -1 0 4 dot f.', {dataLength}), 392);
assert.equal(scalar('0 4 2 2 2 matmul drop -1 0 2 2 2 matmul .', {dataLength}), 4n);
assert.deepEqual([...batch.output()], [85,126,193,286]);
assert.deepEqual(run('0 4 2 2 2 matmul drop', [], {dataLength}), []);
assert.deepEqual([...batch.output()], [19,22,43,50]);
run('0 4 2 2 2 matmul . 2', [], {dataLength}, 'final_shape');
assert.equal(batch.output().length, 0);
run('0 4 65 1 1 matmul', [], {dataLength}, 'matrix_bounds');
run('-1 4 2 2 2 matmul', [], {dataLength}, 'matrix_bounds');
run('0 7 2 dot', [], {dataLength}, 'matrix_bounds');
dataLength = batch.setData(new Float64Array(8192));
run('4 repeat 0 4096 64 64 64 matmul drop end 1', [], {dataLength}, 'work_limit');

const seed42 = new Uint8Array(32);
seed42[31] = 42;
// Raw bytes captured from random's independently built drandomz with seed 42.
const secureVectors = [
  0x69dfe2e9b579cf6dn, 0xfe3d71b11024db6en, 0xb49d5b9861505b3en, 0xcfc3d379a6dc8f04n,
  0xb6900db333d20760n, 0x661226da010db589n, 0xc5080aaf5f6068fcn, 0x0874ce62aca36f60n,
  0xbc37918f2d80b165n, 0xde86896c76f7d4d5n,
];
for (const [index, value] of secureVectors.entries()) {
  assert.equal(scalar(`${index} repeat csprng_bits drop end csprng_bits .`, {secureSeed:seed42}),
    BigInt.asIntN(64, value));
}
run('csprng', [], {}, 'missing_seed');
const fastVectors = [0xd0764d4f4476689fn, 0x519e4174576f3791n, 0xfbe07cfb0c24ed8cn, 0xb37d9f600cd835b8n];
for (const [index, value] of fastVectors.entries()) {
  assert.equal(scalar(`${index} repeat prng_bits drop end prng_bits .`, {seed:42n}),
    BigInt.asIntN(64, value));
}
assert.notEqual(scalar('csprng_bits .', {secureSeed:seed42,stream:1n}),
  scalar('csprng_bits .', {secureSeed:seed42,stream:2n}));
for (const secure of [false, true]) {
  const family = secure ? 'csprng' : 'prng';
  const options = {seed:42n, secureSeed:seed42, stream:7n};
  const uniforms = Array.from({length:12}, (_, n) =>
    scalar(`${n} repeat ${family} fdrop end ${family} f.`, options));
  assert(uniforms.every(x => x >= 0 && x < 1));
  assert.equal(scalar(`${family}_triangular f.`, options), (uniforms[0]+uniforms[1])/2);
  assert.equal(scalar(`${family}_beta22 f.`, options), uniforms.slice(0,3).sort((a,b)=>a-b)[1]);
  assert.equal(scalar(`${family}_normal12 f.`, options), uniforms.reduce((a,b)=>a+b)-6);
  assert(scalar(`${family}_exp f.`, options) >= 0);
}
console.log('Bounded language, reusable handles, matrices and both seeded RNG families passed');
