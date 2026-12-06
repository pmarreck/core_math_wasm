import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {loadProduct} from '../integration/product.mjs';

const [product, prior] = process.argv.slice(2);
if (!product) throw new Error('usage: node bench/integer-direct.mjs PACKAGE [BASELINE_PACKAGE]');

const shape = (mul, add, sub, emit) => `$0 $1 ${mul} $2 ${add} $3 ${sub} ${emit}`;
const checked = 'i32 stacktypes ' + shape('*', '+', '-', '.');
const wrapping = 'i32 stacktypes ' + shape('wrap_mul', 'wrap_add', 'wrap_sub', '.');
const floating = shape('fmul', 'fadd', 'fsub', 'f.');
const i32 = ['i32','i32','i32','i32'];
const f64 = ['f64','f64','f64','f64'];

function lowerRaw(provider, source, kind) {
  const memory = new Uint8Array(provider.memory.buffer);
  const at = provider.batch_buffer(0), tags = provider.batch_buffer(1);
  const bytes = new TextEncoder().encode(source);
  memory.set(bytes, at);
  memory.fill(kind, tags, tags + 4);
  const handle = provider.batch_compile(bytes.length, 4);
  assert.notEqual(handle, 0);
  const size = provider.batch_lower(handle, 1);
  assert.notEqual(size, 0);
  const lowered = new WebAssembly.Module(memory.subarray(at, at + size));
  assert.deepEqual(WebAssembly.Module.imports(lowered), []);
  assert.equal(provider.batch_release(handle), 0);
  return new WebAssembly.Instance(lowered).exports;
}

const {Batch, module} = await loadProduct(product);
const client = new Batch(module);
const provider = new WebAssembly.Instance(module).exports;
const rawChecked = lowerRaw(provider, checked, 9);
const rawWrapped = lowerRaw(provider, wrapping, 9);
const rawF64 = lowerRaw(provider, floating, 2);
function js(a,b,c,d) { return a * b + c - d; }
const paths = {
  js,
  rawF64:rawF64.run,
  worthF64:client.compileDirect(floating, f64, ['f64']),
  rawCheckedI32:rawChecked.run,
  rawWrappingI32:rawWrapped.run,
  worthCheckedI32:client.compileDirect(checked, i32, ['i32']),
  worthWrappingI32:client.compileDirect(wrapping, i32, ['i32']),
};
if (prior) {
  const {Batch, module} = await loadProduct(prior);
  const baseline = new Batch(module);
  paths.priorCheckedI32 = baseline.compileDirect(checked, i32, ['i32']);
  paths.priorWrappingI32 = baseline.compileDirect(wrapping, i32, ['i32']);
}
assert(rawChecked.status instanceof WebAssembly.Global);
assert.equal(rawWrapped.status, undefined);

const data = new Int32Array(4096 * 4);
let seed = 0x7562be9d;
for (let i = 4; i < data.length; ++i) {
  seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
  data[i] = (seed >> 20);
}
for (let i = 0; i < data.length; i += 4) {
  const a = data[i], b = data[i + 1], c = data[i + 2], d = data[i + 3];
  const expected = Number(BigInt(a) * BigInt(b) + BigInt(c) - BigInt(d));
  for (const [name, run] of Object.entries(paths)) assert.equal(run(a,b,c,d), expected, name);
  assert.equal(rawChecked.status.value, 0);
}

const entries = Object.entries(paths);
const samples = Object.fromEntries(entries.map(([name]) => [name, []]));
const warmups = 6, measured = 9, repeats = 128;
function measure(run) {
  let hash = 2166136261;
  const start = performance.now();
  for (let repeat = 0; repeat < repeats; ++repeat) {
    for (let i = 0; i < data.length; i += 4) {
      hash = Math.imul(hash ^ run(data[i], data[i + 1], data[i + 2], data[i + 3]), 16777619);
    }
  }
  return {hash:hash >>> 0, ns:4e6 * (performance.now() - start) / (repeats * data.length)};
}
const {hash} = measure(js);
for (let sample = 0; sample < warmups + measured; ++sample) {
  for (let i = 0; i < entries.length; ++i) {
    const [name, run] = entries[(sample + i) % entries.length];
    const result = measure(run);
    assert.equal(result.hash, hash, name);
    if (sample >= warmups) samples[name].push(result.ns);
  }
}
const medians = Object.fromEntries(Object.entries(samples).map(([name, times]) =>
  [name, times.slice().sort((a,b) => a-b)[Math.floor(measured / 2)]]));
console.log(JSON.stringify({node:process.version, hash, unit:'ns per four-input result', warmups, measured, samples, medians}));
