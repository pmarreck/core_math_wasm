import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {loadProduct} from '../integration/product.mjs';

const [product, shape, baseline] = process.argv.slice(2);
const programs = {
  f32: ['$0 $1 fadd f.', 'f32', 2],
  f64: ['$0 $1 fadd f.', 'f64', 2],
  'i64-2': ['$0 $1 wrap_add .', 'i64', 2],
  'i64-4': ['$0 $1 wrap_mul $2 wrap_add $3 wrap_sub .', 'i64', 4],
};
if (!product || !Object.hasOwn(programs, shape)) {
  throw new Error('usage: node bench/direct-signatures.mjs PACKAGE {f32|f64|i64-2|i64-4} [BASELINE_PACKAGE]');
}
const [body, kind, arity] = programs[shape];
const schema = Array(arity).fill(kind);
const integer = kind === 'i64';
const rows = Array.from({length:2048}, (_, i) => {
  const a = i - 1024, b = (i * 7) & 1023, c = i & 255, d = (i * 11) & 511;
  return integer ? [BigInt(a) * 0x1000000000013n, BigInt(b), BigInt(c), BigInt(d)] : [a / 3, b / 7];
});
const paths = {};
for (const [name, path] of [['current', product], ['baseline', baseline]]) {
  if (!path) continue;
  const {Batch, module} = await loadProduct(path);
  paths[name] = new Batch(module).compileDirect(`${kind} stacktypes ${body}`, schema, [kind]);
}
for (const [a,b,c,d] of rows) {
  const expected = integer ? BigInt.asIntN(64, arity === 4 ? a*b+c-d : a+b) :
    kind === 'f32' ? Math.fround(Math.fround(a) + Math.fround(b)) : a+b;
  for (const run of Object.values(paths)) assert.equal(arity === 4 ? run(a,b,c,d) : run(a,b), expected);
}

const warmups = 6, measured = 9, repeats = 128;
function measure(run) {
  let hash = 2166136261;
  const start = performance.now();
  for (let repeat = 0; repeat < repeats; ++repeat) {
    for (const row of rows) {
      const value = arity === 4 ? run(row[0],row[1],row[2],row[3]) : run(row[0],row[1]);
      hash = Math.imul(hash ^ Number(value), 16777619);
    }
  }
  return {hash:hash >>> 0, ns:1e6 * (performance.now() - start) / (repeats * rows.length)};
}

const entries = Object.entries(paths);
const samples = Object.fromEntries(entries.map(([name]) => [name, []]));
const {hash} = measure(paths.current);
for (let sample = 0; sample < warmups + measured; ++sample) {
  for (let side = 0; side < entries.length; ++side) {
    const [name, run] = entries[(sample + side) % entries.length];
    const result = measure(run);
    assert.equal(result.hash, hash, name);
    if (sample >= warmups) samples[name].push(result.ns);
  }
}
const medians = Object.fromEntries(Object.entries(samples).map(([name, times]) =>
  [name, times.slice().sort((a,b) => a-b)[Math.floor(measured / 2)]]));
console.log(JSON.stringify({node:process.version, shape, hash, unit:'ns per call', warmups, measured, samples, medians}));
