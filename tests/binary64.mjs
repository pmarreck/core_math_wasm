import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {loadProduct, loadTemplatePool} from '../integration/product.mjs';
import {rawBinary64} from './raw-binary64.mjs';

const [vectors, unary64, native, upstream, fast, safe, broken, batch, batchSafe, simd, guardControl, hypotVectors, adapterPath, powVectors, atan2piVectors] = process.argv.slice(2);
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

function nativeResult(symbol, inputs, arity) {
  const input = Buffer.alloc(inputs.length * arity * 8);
  for (const [i, values] of inputs.entries()) {
    for (let j = 0; j < arity; ++j) input.writeBigUInt64LE(values[j], (i * arity + j) * 8);
  }
  const result = spawnSync(native, ['nearest_even', symbol], {input, maxBuffer:8 * 1024 * 1024});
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
  const result = nativeResult('cr_atan2', [pair], 2);
  assert.equal(result.status, 1, key);
  assert.match(result.stdout.toString(), /Unexpected worst-case found/u, key);
}
const reference = nativeResult('cr_atan2', nativeCases, 2);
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

const scalarPaths = [fast, safe, broken, batch, batchSafe, simd].map(root => ({root,
  wasm:new WebAssembly.Instance(new WebAssembly.Module(readFileSync(join(root, 'lib/core-math.wasm')))).exports,
}));
for (const [i, pair] of nativeCases.entries()) {
  same(reference.stdout.readBigUInt64LE(i * 8), pair[2], () => `native C atan2(${pairKey(pair)})`);
}
for (const pair of cases) {
  const [y, x, expected] = pair;
  const yValue = asNumber(y), xValue = asNumber(x);
  for (const {root, wasm} of scalarPaths) {
    same(asBits(wasm.cr_atan2(yValue, xValue)), expected, () => `${root} atan2(${pairKey(pair)})`);
  }
}

for (const root of [batch, batchSafe, simd]) {
  const {Batch, module} = await loadProduct(root);
  const client = new Batch(module);
  const handle = client.compile('$0 $1 atan2 f.', ['f64', 'f64']);
  const direct = client.compileDirect('$0 $1 atan2 f.', ['f64','f64'], ['f64']);
  // Include axes, NaNs, subnormals, and independently selected ordinary pairs.
  for (const [y, x, expected] of [...cases.slice(0, 324), ...guardCases.values(), recordedBearing, ...cases.filter((_, i) => i % 257 === 0)]) {
    client.bind(handle, [asNumber(y), asNumber(x)]);
    const actual = client.run();
    assert.equal(actual.length, 1);
    same(asBits(actual[0]), expected, () => `${root} Forth atan2(${y.toString(16)}, ${x.toString(16)})`);
    same(asBits(direct(asNumber(y),asNumber(x))), expected, () => `${root} direct atan2(${pairKey([y,x])})`);
  }
  client.release(handle);
  const short = client.compile('1.0 atan2 f.');
  client.bind(short);
  assert.throws(() => client.run(), {code:'underflow'});
}
console.log(`Binary64 atan2 matches MPFR on ${cases.length} rows across all six Wasm builds. Pinned native C matches on ${nativeCases.length} rows and hits its rounding guard on ${guards.size} distinct inputs.`);

// The control disables refinement after the real upstream guard. This lets us
// exercise the failure policy even though the shipping fallback solves these cases.
const {Batch: GuardBatch, module: guardModule} = await loadProduct(guardControl);
const {TemplatePool} = await loadTemplatePool(guardControl);
const guardExports = new WebAssembly.Instance(guardModule, {}).exports;
const difficult = [...guardCases.values()].map(([y, x]) => [asNumber(y), asNumber(x)]);
for (const pair of difficult) assert(Number.isNaN(guardExports.cr_atan2(...pair)));
assert.equal(guardExports.cr_atan2(1, 1), Math.PI / 4);

const guardBatch = new GuardBatch(guardModule);
const guardProgram = '1 . $0 $1 atan2 f. 2 .';
const guardSchema = ['f64','f64'];
const directAngle = guardBatch.compileDirect(guardProgram, guardSchema, ['i64','f64','i64']);
const bufferedAngle = guardBatch.compileDirect('$0 $1 atan2 sincos f. f.', guardSchema, guardSchema);
const directNaNAngle = guardBatch.compileDirect('nan atan2_failure $0 $1 atan2 f.', guardSchema, ['f64']);
assert.throws(() => directAngle(...difficult[0]), {code:'unresolved_rounding'});
assert.throws(() => bufferedAngle(...difficult[0]), {code:'unresolved_rounding'});
assert.deepEqual(directAngle(1, 1), [1n, Math.PI / 4, 2n]);
assert.deepEqual(bufferedAngle(-0, 1), [-0, 1]);
assert.deepEqual(bufferedAngle(NaN, 1), [NaN, NaN]);
assert.equal(directNaNAngle(...difficult[0]), NaN);
assert.throws(() => guardBatch.compile('nan atan2_failure error atan2_failure 1 .'), {code:'syntax'});
const explicitError = guardBatch.compile(`error atan2_failure ${guardProgram}`, guardSchema);
guardBatch.bind(explicitError, difficult[0]);
assert.throws(() => guardBatch.run(), {code:'unresolved_rounding'});
guardBatch.bind(explicitError, [NaN, 1]);
assert.deepEqual(guardBatch.run(), [1n, NaN, 2n]);
guardBatch.release(explicitError);
for (const prelude of ['', 'nan atan2_failure u32 f64 stacktypes nearest_even integer_rounding ']) {
  const pool = await TemplatePool.create(guardModule, prelude + guardProgram, guardSchema, {workers:2});
  try {
    const jobs = [{args:[1,1]}, {args:difficult[0]}];
    if (!prelude) await assert.rejects(pool.run(jobs), {jobIndex:1, code:'unresolved_rounding'});
    else assert.deepEqual((await pool.run(jobs)).map(r => r.values), [[1n, Math.PI / 4, 2n], [1n, NaN, 2n]]);
    assert.deepEqual((await pool.run(jobs.slice(0,1)))[0].values, [1n, Math.PI / 4, 2n]);
  } finally {
    await pool.close();
  }
}
console.log('Uncertified atan2 refinement leaves scalar and Node workers alive with the selected policy');

assert(Number.isNaN(guardExports.cr_pow(2, 10)), 'forced power guard returns NaN');
assert.equal(guardExports.cr_pow(3, 2), 9);
const directPower = guardBatch.compileDirect('$0 $1 cr_pow f.', guardSchema, ['f64']);
assert.throws(() => directPower(2, 10), {code:'unresolved_rounding'});
assert.equal(directPower(3, 2), 9);
assert.equal(directPower(-2, 0.5), NaN);
const powerPool = await TemplatePool.create(guardModule, '1 . $0 $1 pow f.', ['f64','f64'], {workers:1});
try {
  await assert.rejects(powerPool.run([{args:[2,10]}]), {jobIndex:0, code:'unresolved_rounding'});
  const result = await powerPool.run([{args:[3,2]},{args:[-2,0.5]}]);
  assert.deepEqual(result.map(job => job.values), [[1n,9],[1n,NaN]]);
} finally {
  await powerPool.close();
}
console.log('Uncertified pow leaves the Node worker usable and reports domain NaNs as values');

for (const {symbol,source,schema,failedArgs,normalArgs,expected} of [
  {symbol:'cr_atan2pi',source:'$0 $1 atan2pi f.',schema:['f64','f64'],failedArgs:[1,3],normalArgs:[1,1],expected:0.25},
  {symbol:'cr_compoundf',source:'f32 stacktypes $0 $1 compound f.',schema:['f32','f32'],failedArgs:[1,2],normalArgs:[0.25,2],expected:1.5625},
]) {
  assert(Number.isNaN(guardExports[symbol](...failedArgs)));
  const pool = await TemplatePool.create(guardModule,source,schema,{workers:1});
  try {
    await assert.rejects(pool.run([{args:failedArgs}]),{jobIndex:0,code:'unresolved_rounding'});
    assert.deepEqual((await pool.run([{args:normalArgs}]))[0].values,[expected]);
  } finally {
    await pool.close();
  }
}
const nanAtan2pi = guardBatch.compile('nan atan2_failure $0 $1 atan2pi f.',['f64','f64']);
guardBatch.bind(nanAtan2pi,[1,3]);
assert.deepEqual(guardBatch.run(),[NaN]);
guardBatch.release(nanAtan2pi);
console.log('Uncertified atan2pi and compound preserve worker availability');

async function verifyBinary(word,vectors,expectedCount,edgeCount) {
  const pairs = readFileSync(vectors, 'utf8').trimEnd().split('\n').map(line => {
    const bits = line.split(' ');
    assert.equal(bits.length, 3);
    return bits.map(word => BigInt(`0x${word}`));
  });
  assert.equal(pairs.length, expectedCount, word);
  const symbol = 'cr_' + word;
  const native = nativeResult(symbol, pairs, 2);
  assert.equal(native.status, 0, native.stderr.toString());
  assert.equal(native.stdout.length, pairs.length * 8);
  const scalar = scalarPaths.map(({root,wasm}) => ({root,call:rawBinary64(adapter,wasm[symbol])}));
  for (const [i, input] of pairs.entries()) {
    const [x,y,expected] = input;
    same(native.stdout.readBigUInt64LE(i * 8), expected, () => `native C ${word}(${pairKey(input)})`);
    for (const {root,call} of scalar) {
      same(call(x,y), expected, () => `${root} ${word}(${pairKey(input)})`);
    }
  }
  for (const root of [batch,batchSafe,simd]) {
    const {Batch,module} = await loadProduct(root);
    const client = new Batch(module);
    const source = `$0 $1 ${word} f.`;
    const handle = client.compile(source, ['f64','f64']);
    const direct = client.compileDirect(source, ['f64','f64'], ['f64']);
    const {exports:raw} = new WebAssembly.Instance(module);
    const staging = new DataView(raw.memory.buffer);
    const program = new TextEncoder().encode(source);
    const kinds = raw.batch_buffer(1);
    const argumentsAt = raw.batch_buffer(2);
    const results = raw.batch_buffer(6);
    new Uint8Array(staging.buffer).set(program,raw.batch_buffer(0));
    staging.setUint8(kinds,2);
    staging.setUint8(kinds+1,2);
    const rawHandle = raw.batch_compile(program.length,2);
    assert.notEqual(rawHandle,0);
    const call = rawBinary64(adapter,raw[symbol]);
    const quietNumber = bits => isNaNBits(bits) ? 0x7ff8000000000000n : bits;
    for (const [x,y,expected] of pairs.filter((_, i) => i < edgeCount || i % 521 === 0)) {
      staging.setBigUint64(argumentsAt,x,true);
      staging.setBigUint64(argumentsAt+8,y,true);
      assert.equal(raw.batch_bind(rawHandle,2),0);
      assert.equal(raw.batch_run(0,0n,0n,0),0);
      assert.equal(raw.batch_result_count(),1);
      assert.equal(staging.getBigUint64(results+8,true),2n);
      same(staging.getBigUint64(results,true),expected,() => `${root} raw Forth ${word}(${pairKey([x,y])})`);
      client.bind(handle,[asNumber(x),asNumber(y)]);
      const values = client.run();
      assert.equal(values.length,1);
      const jsExpected = call(quietNumber(x),quietNumber(y));
      same(asBits(values[0]),jsExpected,() => `${root} JavaScript Forth ${word}(${pairKey([x,y])})`);
      same(asBits(direct(asNumber(x),asNumber(y))),jsExpected,() => `${root} direct ${word}(${pairKey([x,y])})`);
    }
    client.release(handle);
    assert.equal(raw.batch_release(rawHandle),0);
  }
  console.log(`Binary64 ${word} matches MPFR and pinned native C on ${pairs.length} rows across all six Wasm builds`);
}

const adapter = new WebAssembly.Module(readFileSync(adapterPath));
const hypotCorpus = readFileSync(join(upstream,'src/binary64/hypot/hypot.wc'),'utf8');
const hypotCount = hypotCorpus.split('\n').filter(line => /^[^#\s]/u.test(line.trimStart())).length;
await verifyBinary('hypot',hypotVectors,hypotCount+4096,60);
await verifyBinary('pow',powVectors,5462,256);
const atan2piRows = readFileSync(join(upstream,'src/binary64/atan2pi/atan2pi.wc'),'utf8')
  .split('\n').filter(line => /^[^#\s]/u.test(line.trimStart())).length;
const atan2piSamples = Math.min(128,atan2piRows) + Math.floor((atan2piRows-1)/1021);
await verifyBinary('atan2pi',atan2piVectors,256+4096+atan2piSamples,256);

const kernels = JSON.parse(readFileSync(new URL('../kernels.json', import.meta.url)));
const unary = kernels.filter(k => k.precision === 'binary64' && (k.arity ?? 1) === 1 && (k.results ?? 1) === 1);
const rowCounts = {sin:8300, cos:6598, acos:4946, asin:4918, atan:4594, tan:6580, cbrt:4638, rsqrt:4448,
  exp:6642, exp2:4580, expm1:4672, log:4694, log2:4494, log10:4558, log1p:5110,
  acosh:6626, asinh:6730, atanh:4490, cosh:4500, sinh:4998, tanh:4490, erf:4558, exp10:4558,
  exp2m1:4900, exp10m1:4876, log2p1:6904, log10p1:6930, erfc:4662,
  sinpi:4574, cospi:4530, tanpi:4622, asinpi:4544, acospi:4590, atanpi:4654,
  lgamma:7598, tgamma:5498};
for (const {symbol, mpfr:word} of unary) {
  const vectors = readFileSync(join(unary64, `${word}.txt`), 'utf8').trimEnd().split('\n').map(line => {
    const words = line.split(' ');
    assert.equal(words.length, 2);
    return words.map(bits => BigInt(`0x${bits}`));
  });
  assert.equal(vectors.length, rowCounts[word], `${word} checked vector count in the pinned corpus`);
  const native = nativeResult(symbol, vectors, 1);
  assert.equal(native.status, 0, native.stderr.toString());
  assert.equal(native.stdout.length, vectors.length * 8);
  for (const [i,[input, expected]] of vectors.entries()) {
    same(native.stdout.readBigUInt64LE(i * 8), expected, () => `native C ${word}(${input.toString(16)})`);
    const value = asNumber(input);
    for (const {root, wasm} of scalarPaths) {
      same(asBits(wasm[symbol](value)), expected, () => `${root} ${word}(${input.toString(16)})`);
    }
  }
  for (const root of [batch, batchSafe, simd]) {
    const {Batch, module} = await loadProduct(root);
    const client = new Batch(module);
    const handle = client.compile(`$0 ${word} f.`, ['f64']);
    for (const [input, expected] of [...vectors.slice(0, 78), ...vectors.filter((_, i) => i % 257 === 0)]) {
      client.bind(handle, [asNumber(input)]);
      const actual = client.run();
      assert.equal(actual.length, 1);
      same(asBits(actual[0]), expected, () => `${root} Forth ${word}(${input.toString(16)})`);
    }
    client.release(handle);
  }
  console.log(`Binary64 ${word} matches MPFR and pinned native C on ${vectors.length} rows across all six Wasm builds`);
}

const paired = readFileSync(join(unary64, 'sincos.txt'), 'utf8').trimEnd().split('\n').map(line => {
  const words = line.split(' ');
  assert.equal(words.length, 3);
  return words.map(bits => BigInt(`0x${bits}`));
});
const pairCorpus = readFileSync(join(upstream, 'src/binary64/sincos/sincos.wc'), 'utf8').split('\n');
const pairRows = pairCorpus.filter(line => /^[^#\s]/u.test(line.trimStart())).length;
const pairEdgeRows = 90;
assert.equal(paired.length, pairEdgeRows + 2 * pairRows + 4096);
const nativePairs = nativeResult('cr_sincos', paired, 1);
assert.equal(nativePairs.status, 0, nativePairs.stderr.toString());
assert.equal(nativePairs.stdout.length, 16 * paired.length);
const pairedPaths = scalarPaths.map(({root, wasm}) => {
  const offset = wasm.cm_sincos64_buffer();
  assert.equal(offset % 8, 0, root);
  const memory = new DataView(wasm.memory.buffer, offset, 16);
  return {root, wasm, offset, memory};
});
for (const [i, [input, sine, cosine]] of paired.entries()) {
  same(nativePairs.stdout.readBigUInt64LE(i * 16), sine, () => `native sincos sine(${input.toString(16)})`);
  same(nativePairs.stdout.readBigUInt64LE(i * 16 + 8), cosine, () => `native sincos cosine(${input.toString(16)})`);
  const angle = asNumber(input);
  for (const {root, wasm, offset, memory} of pairedPaths) {
    wasm.cr_sincos(angle, offset, offset + 8);
    same(memory.getBigUint64(0, true), sine, () => `${root} sincos sine(${input.toString(16)})`);
    same(memory.getBigUint64(8, true), cosine, () => `${root} sincos cosine(${input.toString(16)})`);
  }
}
for (const root of [batch, batchSafe, simd]) {
  const {Batch, module} = await loadProduct(root);
  const client = new Batch(module);
  const handle = client.compile('$0 sincos f. f.', ['f64']);
  const copy = client.installTemplate(client.exportTemplate(handle));
  client.release(handle);
  for (const [input, sine, cosine] of [...paired.slice(0, pairEdgeRows), ...paired.filter((_, i) => i % 1021 === 0)]) {
    client.bind(copy, [asNumber(input)]);
    const actual = client.run();
    assert.equal(actual.length, 2);
    same(asBits(actual[0]), sine, () => `${root} Forth sincos sine(${input.toString(16)})`);
    same(asBits(actual[1]), cosine, () => `${root} Forth sincos cosine(${input.toString(16)})`);
  }
  client.release(copy);
  for (const [source, code] of [['sincos f. f.', 'underflow'], ['256 repeat 0.0 end sincos', 'overflow']]) {
    const invalid = client.compile(source);
    client.bind(invalid);
    assert.throws(() => client.run(), {code});
    client.release(invalid);
  }
}
console.log(`Binary64 sincos matches MPFR and pinned native C for both outputs on ${paired.length} rows across all six Wasm builds`);
