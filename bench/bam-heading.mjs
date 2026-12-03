import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {loadProduct} from '../integration/product.mjs';

const [product] = process.argv.slice(2);
if (!product) throw new Error('usage: node bench/bam-heading.mjs PACKAGE');
const {Batch, module} = await loadProduct(product);
const batch = new Batch(module);
const source = 'u32 stacktypes $0 $1 wrap_add dup . $2 swap wrap_sub .';
const direct = batch.compileDirect(source, ['u32', 'u32', 'u32'], ['u32', 'u32']);
const directSigned = batch.compileDirect(source.replace('u32', 'i32'), ['i32', 'i32', 'i32'], ['i32', 'i32']);

const provider = new WebAssembly.Instance(module).exports;
const memory = new Uint8Array(provider.memory.buffer);
const sourceOffset = provider.batch_buffer(0), kindsOffset = provider.batch_buffer(1);
const bytes = new TextEncoder().encode(source);
memory.set(bytes, sourceOffset);
memory.fill(3, kindsOffset, kindsOffset + 3); // u32 parameter tags
const handle = provider.batch_compile(bytes.length, 3);
assert.notEqual(handle, 0);
const length = provider.batch_lower(handle, 2); // first two tags are also the result schema
assert.notEqual(length, 0);
const lowered = new WebAssembly.Module(memory.subarray(sourceOffset, sourceOffset + length));
assert.deepEqual(WebAssembly.Module.imports(lowered), []);
assert.equal(provider.batch_release(handle), 0);
const {run: raw, status} = new WebAssembly.Instance(lowered).exports;
assert.equal(status, undefined);

function js(heading, step, target) {
  const next = (heading + step) | 0;
  return [next, (target - next) | 0];
}

function checked(heading, step, target) {
  const [next, errorBits] = direct(BigInt(heading >>> 0), BigInt(step >>> 0), BigInt(target >>> 0));
  return [Number(next), Number(errorBits) | 0];
}

function checkedSigned(heading, step, target) {
  return directSigned(heading | 0, step | 0, target | 0);
}

const turns = 8192;
const steps = new Int32Array(turns), targets = new Uint32Array(turns);
let seed = 0xc0a57;
for (let i = 0; i < turns; i++) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  steps[i] = (seed >> 5) + (i % 511 === 0 ? 0x40000000 : 0);
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  targets[i] = seed;
}

const paths = {nativeJS: js, rawWasm: raw, directWorth: checked, signedWorth: checkedSigned};
let heading = 0xfffffff0;
for (let i = 0; i < turns; i++) {
  const next = BigInt.asUintN(32, BigInt(heading) + BigInt(steps[i]));
  const error = BigInt.asIntN(32, BigInt(targets[i]) - next);
  for (const [name, run] of Object.entries(paths)) {
    const [actualHeading, actualError] = run(heading, steps[i], targets[i]);
    assert.equal(actualHeading >>> 0, Number(next), name);
    assert.equal(actualError, Number(error), name);
  }
  heading = Number(next);
}

function sample(run) {
  let hash = 2166136261;
  const start = performance.now();
  for (let repeat = 0; repeat < 32; repeat++) {
    let current = 0xfffffff0;
    for (let i = 0; i < turns; i++) {
      const [next, error] = run(current, steps[i], targets[i]);
      current = next;
      hash = Math.imul(hash ^ next, 16777619);
      hash = Math.imul(hash ^ error, 16777619);
    }
  }
  return {hash: hash >>> 0, ns: (performance.now() - start) * 1e6 / (32 * turns)};
}

const entries = Object.entries(paths);
const samples = Object.fromEntries(entries.map(([name]) => [name, []]));
const {hash} = sample(js);
for (let round = 0; round < 15; round++) {
  for (let i = 0; i < entries.length; i++) {
    const [name, run] = entries[(i + round) % entries.length];
    const observed = sample(run);
    assert.equal(observed.hash, hash);
    if (round >= 6) samples[name].push(observed.ns);
  }
}
console.log(JSON.stringify({node: process.version, turns, hash, unit: 'ns per heading update and error', samples,
  medians: Object.fromEntries(Object.entries(samples).map(([name, ns]) => [name, [...ns].sort((a, b) => a - b)[4]]))}));
