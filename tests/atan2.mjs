import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {loadProduct} from '../integration/product.mjs';

const [vectors, native, upstream, fast, safe, broken, batch, batchSafe, simd] = process.argv.slice(2);
const corpus = join(upstream, 'src/binary64/atan2/atan2.wc');
const cases = readFileSync(vectors, 'utf8').trimEnd().split('\n').map(line => {
  const words = line.split(' ');
  assert.equal(words.length, 3);
  return words.map(word => BigInt(`0x${word}`));
});
const corpusCount = readFileSync(corpus, 'utf8').split('\n').filter(line => /^[^#\s]/u.test(line.trimStart())).length;
assert.equal(cases.length, corpusCount + 4096, 'include every pinned hard-case row and the random corpus');
// Quiet Depths recon replay call 4. A directed MPFR interval certified these bits.
const recordedBearing = [0xc0877d9553fb9f75n, 0x4091290ee4d9cf7fn, 0xbfe334e681d829bbn];
cases.push(recordedBearing);

function nativeResult(pairs) {
  const input = Buffer.alloc(pairs.length * 16);
  for (const [i, [y, x]] of pairs.entries()) {
    input.writeBigUInt64LE(y, i * 16);
    input.writeBigUInt64LE(x, i * 16 + 8);
  }
  const result = spawnSync(native, ['nearest_even', 'cr_atan2'], {input, maxBuffer:8 * 1024 * 1024});
  assert.ifError(result.error);
  return result;
}

const pairKey = ([y, x]) => [y, x].map(bits => bits.toString(16).padStart(16, '0')).join(' ');
// The unchanged native kernel terminates on these inputs. Verify the guard
// explicitly, then require a certified result from every Wasm build below.
const guardFile = new URL('./atan2-native-guards.txt', import.meta.url);
const guards = new Set(readFileSync(guardFile, 'utf8').trim().split('\n'));
const nativeCases = cases.filter(pair => !guards.has(pairKey(pair)));
const guardCases = new Map(cases.filter(pair => guards.has(pairKey(pair))).map(pair => [pairKey(pair), pair]));
assert.equal(guardCases.size, guards.size);
for (const [key, pair] of guardCases) {
  const result = nativeResult([pair]);
  assert.equal(result.status, 1, key);
  assert.match(result.stdout.toString(), /Unexpected worst-case found/u, key);
}
const reference = nativeResult(nativeCases);
assert.equal(reference.status, 0, `${reference.stderr}\n${reference.stdout.subarray(-160)}`);
assert.equal(reference.stdout.length, nativeCases.length * 8);

const view = new DataView(new ArrayBuffer(8));
function asNumber(bits) {
  view.setBigUint64(0, bits, true);
  return view.getFloat64(0, true);
}
function asBits(number) {
  view.setFloat64(0, number, true);
  return view.getBigUint64(0, true);
}
function isNaNBits(bits) {
  return (bits & 0x7fffffffffffffffn) > 0x7ff0000000000000n;
}
function same(actual, expected, message) {
  if (actual === expected || (isNaNBits(actual) && isNaNBits(expected))) return;
  assert.equal(actual, expected, message());
}

const scalarPaths = [fast, safe, broken, batch, batchSafe, simd].map(root => {
  const {cr_atan2} = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(join(root, 'lib/core-math.wasm')))).exports;
  assert.equal(typeof cr_atan2, 'function', root);
  return {root, cr_atan2};
});
for (const [i, pair] of nativeCases.entries()) {
  same(reference.stdout.readBigUInt64LE(i * 8), pair[2], () => `native C atan2(${pairKey(pair)})`);
}
for (const pair of cases) {
  const [y, x, expected] = pair;
  const yValue = asNumber(y), xValue = asNumber(x);
  for (const {root, cr_atan2} of scalarPaths) {
    same(asBits(cr_atan2(yValue, xValue)), expected, () => `${root} atan2(${pairKey(pair)})`);
  }
}

for (const root of [batch, batchSafe, simd]) {
  const {Batch, module} = await loadProduct(root);
  const client = new Batch(module);
  const handle = client.compile('$0 $1 atan2 f.', ['f64', 'f64']);
  // Include axes, NaNs, subnormals, and independently selected ordinary pairs.
  for (const [y, x, expected] of [...cases.slice(0, 324), ...guardCases.values(), recordedBearing, ...cases.filter((_, i) => i % 257 === 0)]) {
    client.bind(handle, [asNumber(y), asNumber(x)]);
    const actual = client.run();
    assert.equal(actual.length, 1);
    same(asBits(actual[0]), expected, () => `${root} Forth atan2(${y.toString(16)}, ${x.toString(16)})`);
  }
  client.release(handle);
  const short = client.compile('1.0 atan2 f.');
  client.bind(short);
  assert.throws(() => client.run(), {code:'underflow'});
}
console.log(`Binary64 atan2 matches MPFR on ${cases.length} rows across all six Wasm builds. Pinned native C matches on ${nativeCases.length} rows and hits its rounding guard on ${guards.size} distinct inputs.`);
