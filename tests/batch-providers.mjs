import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadProduct, loadTemplatePool} from '../integration/product.mjs';
import {verifyDirectSignatures} from './direct-signatures.mjs';
import {arithmeticNames, arithmeticNamesFor, verifyArithmetic} from './scalar-arithmetic.mjs';

const [regularProduct, directedProduct, selectedProduct, scalarProduct, geometryProduct, geometrySimd, worldProduct, worldSimd,
  geometryStackArithmetic, worldStackArithmetic] = process.argv.slice(2);
const [regular, directed, selected] = await Promise.all([regularProduct,directedProduct,selectedProduct].map(loadProduct));
const scalar = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(join(scalarProduct,'lib/core-math.wasm')))).exports;

const clients = [regular,directed,selected].map(({Batch,module})=>new Batch(module));
const [ordinary, rounded, compact] = clients;
verifyDirectSignatures(ordinary);
const angle = 2 ** -30;
const buffer = new DataView(new ArrayBuffer(4));
function f32(bits) {
  buffer.setUint32(0,bits,true);
  return buffer.getFloat32(0,true);
}
function evaluate(batch, source, schema = [], args = []) {
  const program = batch.compile(source,schema);
  try {
    batch.bind(program,args);
    return batch.run();
  } finally {
    batch.release(program);
  }
}

for (const [kind, width, values, wrap] of [
  ['u32', 32, [0n, 1n, 0x40000000n, 0x7fffffffn, 0x80000000n, 0xffffffffn], BigInt.asUintN],
  ['i64', 64, [0n, 1n, -1n, 0x7fffffffffffffffn, -0x8000000000000000n], BigInt.asIntN],
]) {
  const source = `${kind} stacktypes $0 $1 wrap_add . $0 $1 WRAP_SUB . $0 $1 Wrap_mul .`;
  const schema = [kind, kind];
  const handle = ordinary.compile(source, schema);
  const template = ordinary.exportTemplate(handle);
  ordinary.release(handle);
  const direct = ordinary.compileDirect(source, schema, [kind, kind, kind]);
  for (const batch of clients) {
    const installed = batch.installTemplate(template);
    for (const a of values) for (const b of values) {
      const expected = [a + b, a - b, a * b].map(value => wrap(width, value));
      batch.bind(installed, [a, b]);
      assert.deepEqual(batch.run(), expected);
      assert.deepEqual(direct(a, b), expected);
    }
    batch.release(installed);
  }
}
for (const [word, a, b] of [['+', 0xffffffffn, 1n], ['-', 0n, 1n], ['*', 0x80000000n, 2n]]) {
  assert.throws(() => evaluate(ordinary, `u32 stacktypes $0 $1 ${word} .`, ['u32', 'u32'], [a, b]), {code:'overflow'});
}
const turnError = ordinary.compileDirect('u32 stacktypes $0 $1 wrap_sub .', ['u32', 'u32'], ['u32']);
const oneDegree = 11930465n, lastDegree = 4283036831n;
assert.equal(BigInt.asIntN(32, turnError(oneDegree, lastDegree)), 23860930n);
assert.equal(BigInt.asIntN(32, turnError(lastDegree, oneDegree)), -23860930n);
assert.equal(BigInt.asIntN(32, turnError(0x80000000n, 0n)), -0x80000000n);

const signed32 = 'i32 stacktypes $0 $1 < . $0 $1 wrap_add . $0 S>F f.';
const signedTypes = ['i32','i32'];
const signedHandle = ordinary.compile(signed32, signedTypes);
assert.deepEqual(ordinary.programTypes(signedHandle), {int:'i32', float:'f64'});
const signedTemplate = ordinary.exportTemplate(signedHandle);
ordinary.release(signedHandle);
assert.equal(signedTemplate[6], 0x80 | signedTypes.length);
const conflictingIntegerTypes = signedTemplate.slice();
conflictingIntegerTypes[7] |= 1;
assert.throws(() => ordinary.installTemplate(conflictingIntegerTypes), {code:'invalid_template'});
for (const batch of clients) {
  const handle = batch.installTemplate(signedTemplate);
  batch.bind(handle, [-2147483648, -1]);
  assert.deepEqual(batch.run(), [-1, 2147483647, -2147483648]);
  assert.deepEqual(batch.resultKinds(), ['i32','i32','f64']);
  assert.throws(() => batch.bind(handle, [2147483648, 0]), {code:'arg_type'});
  batch.release(handle);
  assert.deepEqual(evaluate(batch, 'i32 stacktypes 100000 100000 100000 */ . -7 1 >> .'), [100000, -4]);
  assert.throws(() => evaluate(batch, 'i32 stacktypes -2147483648 -1 / .'), {code:'overflow'});
  assert.throws(() => evaluate(batch, 'i32 stacktypes 1 32 << .'), {code:'shift_range'});
  assert.deepEqual(evaluate(batch, 'i32 f32 stacktypes -2 S>F f. 2147483520.0 F>S .'), [-2, 2147483520]);
  assert.deepEqual(evaluate(batch, 'i32 b128 stacktypes -2147483648 S>F F>S .'), [-2147483648]);
  assert.throws(() => evaluate(batch, 'i32 stacktypes 2147483648.0 >i .'), {code:'conversion'});
}
const directI32 = ordinary.compileDirect(signed32, signedTypes, ['i32','i32','f64']);
assert.deepEqual(directI32(-2147483648, -1), [-1, 2147483647, -2147483648]);
assert.throws(() => directI32(1.5, 0), {code:'arg_type'});
assert.throws(() => directI32(1n, 0), {code:'arg_type'});
const checkedI32 = ordinary.compileDirect('i32 stacktypes $0 $1 + . $0 $1 - . $0 $1 * .', signedTypes, Array(3).fill('i32'));
assert.throws(() => checkedI32(2147483647, 1), {code:'overflow'});
assert.throws(() => checkedI32(-2147483648, 1), {code:'overflow'});
assert.throws(() => checkedI32(65536, 65536), {code:'overflow'});
assert.deepEqual(checkedI32(-3, 4), [1, -7, -12]);
const divideI32 = ordinary.compileDirect('i32 stacktypes $0 $1 / .', signedTypes, ['i32']);
assert.throws(() => divideI32(-2147483648, -1), {code:'overflow'});
assert.throws(() => divideI32(1, 0), {code:'divide_zero'});
assert.equal(divideI32(-3, 2), -1);
const arithmetic4 = 'i32 stacktypes $0 $1 * $2 + $3 - .';
const kind4 = Array(4).fill('i32');
const checked4 = ordinary.compileDirect(arithmetic4, kind4, ['i32']);
for (const args of [[1073741824,2,0,0], [2147483647,1,1,0], [-2147483648,1,0,1]]) {
  assert.throws(() => checked4(...args), {code:'overflow'});
  assert.equal(checked4(1,2,3,5), 0);
  assert.equal(checked4(1,2,3,4), 1);
}
assert.throws(() => checked4(1,2,3), {code:'arity'});
assert.throws(() => checked4(1,2,3,4.5), {code:'arg_type'});
const wrapped5 = ordinary.compileDirect('i32 stacktypes $0 $1 wrap_mul $2 wrap_add $3 wrap_sub $4 wrap_add .',
  Array(5).fill('i32'), ['i32']);
assert.equal(wrapped5(65536,65536,3,4,5), 4);
assert.throws(() => wrapped5(1,2,3,4,2147483648), {code:'arg_type'});
assert.throws(() => wrapped5(1,2,3,4,5,6), {code:'arity'});

const rawArithmetic = new WebAssembly.Instance(regular.module).exports;
const rawSource = new TextEncoder().encode(arithmetic4);
const rawBytes = new Uint8Array(rawArithmetic.memory.buffer);
const rawAt = rawArithmetic.batch_buffer(0), rawTags = rawArithmetic.batch_buffer(1);
rawBytes.set(rawSource, rawAt);
rawBytes.fill(9, rawTags, rawTags + kind4.length);
const rawHandle = rawArithmetic.batch_compile(rawSource.length, kind4.length);
assert.notEqual(rawHandle, 0);
const rawSize = rawArithmetic.batch_lower(rawHandle, 1);
assert.notEqual(rawSize, 0);
const zeroStatus = new WebAssembly.Instance(new WebAssembly.Module(rawBytes.subarray(rawAt, rawAt + rawSize))).exports;
assert(zeroStatus.status_if_zero instanceof WebAssembly.Global);
zeroStatus.status_if_zero.value = 42;
assert.equal(zeroStatus.status.value, 42);
assert.equal(zeroStatus.run(1073741824,2,0,0), 0);
assert.equal(zeroStatus.status.value, 11);
assert.equal(zeroStatus.status_if_zero.value, 11);
assert.equal(zeroStatus.run(1,2,3,5), 0);
assert.equal(zeroStatus.status.value, 0);
assert.equal(rawArithmetic.batch_release(rawHandle), 0);
const roundI32 = ordinary.compileDirect('i32 stacktypes nearest_even integer_rounding $0 to_i .', ['f64'], ['i32']);
assert.equal(roundI32(-2.5), -2);
assert.throws(() => roundI32(2147483647.5), {code:'conversion'});
assert.throws(() => roundI32(NaN), {code:'conversion'});
assert.equal(roundI32(-2147483648), -2147483648);

const portable = ordinary.compile('f32 stacktypes $0 sin f.', ['f32']);
const encoded = ordinary.exportTemplate(portable);
for (const batch of clients) {
  const installed = batch.installTemplate(encoded);
  batch.bind(installed,[angle]);
  assert.deepEqual(batch.run(),[angle]);
  assert.deepEqual(batch.exportTemplate(installed),encoded);
  batch.release(installed);
}
ordinary.release(portable);

for (const [id,mode] of ['nearest_even','downward','upward','toward_zero'].entries()) {
  assert.equal(scalar.cm_fesetround(id),0);
  const program = rounded.compile(`${mode} c_rounding f32 stacktypes $0 sin f.`,['f32']);
  assert.equal(rounded.exportTemplate(program)[7],2 + (id << 4));
  const installed = compact.installTemplate(rounded.exportTemplate(program));
  for (const [batch,handle] of [[rounded,program],[compact,installed]]) {
    for (const bits of [0x30800000,0xb0800000,0x3fc00000,0x00800000]) {
      batch.bind(handle,[f32(bits)]);
      assert.deepEqual(batch.run(),[f32(scalar.cm_sinf_bits(bits)>>>0)]);
    }
    batch.release(handle);
  }
}

const downward = 'f32 stacktypes downward c_rounding $0 sin f.';
const down = rounded.compile(downward,['f32']);
assert.throws(()=>ordinary.compile(downward,['f32']),{code:'unsupported_rounding'});
assert.throws(()=>ordinary.installTemplate(rounded.exportTemplate(down)),{code:'unsupported_rounding'});
rounded.release(down);
assert.throws(()=>rounded.compile('downward c_rounding 0.0 sin f.'),{code:'arg_type'});
assert.throws(()=>rounded.compile('f32 stacktypes downward c_rounding upward c_rounding 1 .'),{code:'syntax'});

const arithmetic = '$0 $1 fadd f. $0 $1 fsub f. 2.0 sqrt f. 16777217 to_float f.';
const operands = [1,2 ** -24];
assert.deepEqual(evaluate(rounded,`upward c_rounding f32 stacktypes ${arithmetic}`,['f32','f32'],operands),
  [f32(0x3f800001),1 - 2 ** -24,f32(0x3fb504f4),16777218]);
assert.deepEqual(evaluate(rounded,`downward c_rounding f32 stacktypes ${arithmetic}`,['f32','f32'],operands),
  [1,1 - 2 ** -24,f32(0x3fb504f3),16777216]);

const wasm = new WebAssembly.Instance(directed.module).exports;
function rawCompile(source) {
  const bytes = new TextEncoder().encode(source);
  new Uint8Array(wasm.memory.buffer,wasm.batch_buffer(0),bytes.length).set(bytes);
  const handle = wasm.batch_compile(bytes.length,0);
  assert.notEqual(handle,0);
  assert.equal(wasm.batch_bind(handle,0),0);
  return handle;
}
assert.equal(wasm.cm_fesetround(2),0);
for (const [source,status] of [['f32 stacktypes 1.0 sin f.',0],['f32 stacktypes downward c_rounding 1.0 sin',16]]) {
  const handle = rawCompile(source);
  assert.equal(wasm.batch_run(0,0n,0n,0),status);
  assert.equal(wasm.cm_fegetround(),2);
  assert.equal(wasm.batch_release(handle),0);
}

for (const source of [
  '3.0 4.0 hypot f. 1.0 1.0 atan2 sincos f. f.',
  '1.0 sin32 f.', 'b16 stacktypes 4.0 sqrt f.', 'bf16 stacktypes 0.5 sincos f. f.',
  'b80 stacktypes 1.5 exp2 f.', 'b128 stacktypes 1.0 1.0 atan2 f.',
]) assert.deepEqual(evaluate(compact,source),evaluate(rounded,source));
for (const source of ['1.0 sin f.', 'b128 stacktypes 1.0 exp2 f.', 'prng_exp f.',
  ': unsupported sin ; false if 1.0 unsupported f. else 1 . then']) {
  assert.throws(()=>compact.compile(source),{code:'unsupported_kernel'});
  const compiled = rounded.compile(source);
  assert.throws(()=>compact.installTemplate(rounded.exportTemplate(compiled)),{code:'unsupported_kernel'});
  rounded.release(compiled);
}

const {TemplatePool} = await loadTemplatePool(selectedProduct);
const signedPool = await TemplatePool.create(selected.module, signed32, signedTypes, {workers:1});
try {
  const [job] = await signedPool.run([{args:[-2147483648, -1]}]);
  assert.deepEqual(job.values, [-1, 2147483647, -2147483648]);
  assert.deepEqual(job.kinds, ['i32','i32','f64']);
} finally {
  await signedPool.close();
}
const pool = await TemplatePool.create(selected.module,downward,['f32'],{workers:2});
try {
  const jobs = [angle,-angle,angle].map(value=>({args:[value]}));
  assert.deepEqual((await pool.run(jobs)).map(result=>result.values),[[f32(0x307fffff)],[-angle],[f32(0x307fffff)]]);
} finally {
  await pool.close();
}
console.log('Batch providers agree on portable templates, selected kernels, directed f32 operations, and worker results');

const batchExports = module => WebAssembly.Module.exports(module).filter(entry => entry.name.startsWith('batch_'));
const geometrySource = '$0 $1 atan2 sincos f. f.';
const schema = ['f64','f64'];
const standardGeometry = ordinary.compile(geometrySource, schema);
const geometryTemplate = ordinary.exportTemplate(standardGeometry);
ordinary.release(standardGeometry);
const extended = ordinary.compile('b128 stacktypes 2.0 f.');
const wideTemplate = ordinary.exportTemplate(extended);
ordinary.release(extended);
const worldSymbols = ['asin','atan','atan2','cbrt','cos','exp','expm1','hypot','pow','sin','sincos','tanh'];
const geometrySymbols = [...worldSymbols,'acos','log','log2','log10','tan'];
const geometryProfiles = [
  [geometryStackArithmetic, true, false, 'stacks'],
  [worldStackArithmetic, false, true, 'stacks'],
  [geometryProduct, false, false, 'all'],
  [geometrySimd, true, false, 'all'],
  [worldProduct, false, true, 'all'],
  [worldSimd, true, true, 'all'],
];
for (const [root, simd, world, arithmetic] of geometryProfiles) {
  const provenance = JSON.parse(readFileSync(join(root,'share/core-math/provenance.json')));
  assert.equal(provenance.batchPreset,world ? '3d-world' : '3d-essentials');
  assert.equal(provenance.simd128,simd);
  const floatTypes = world ? ['f64'] : ['f64', 'f32'];
  assert.deepEqual(provenance.worthFloatStacks, floatTypes);
  const kernels = world ? worldSymbols.map(name=>`cr_${name}`) :
    geometrySymbols.flatMap(name=>[`cr_${name}`,`cr_${name}f`]);
  assert.deepEqual(provenance.selectedKernels,kernels.sort());
  const {Batch,module} = await loadProduct(root);
  assert.deepEqual(batchExports(module),batchExports(regular.module));
  const exports = WebAssembly.Module.exports(module).map(entry => entry.name);
  const expectedArithmetic = arithmeticNamesFor(arithmetic === 'stacks' ? floatTypes : undefined);
  assert.deepEqual(exports.filter(name => arithmeticNames.includes(name)).sort(), expectedArithmetic.sort());
  assert.equal(provenance.directArithmetic, arithmetic);
  if (arithmetic === 'stacks') verifyArithmetic(new WebAssembly.Instance(module).exports, floatTypes);
  const geometry = new Batch(module);
  if (!world) verifyDirectSignatures(geometry);
  const program = geometry.installTemplate(geometryTemplate);
  geometry.bind(program,[3,4]);
  const expected = geometry.run();
  geometry.release(program);
  assert.deepEqual(geometry.compileDirect(geometrySource,schema,schema)(3,4),expected);
  const clock = geometry.compileDirect('$0 $1 fmod fdup fround f. 0.0 f< .', schema, ['f64','i64']);
  assert.deepEqual(clock(-360.5, 360), [-0, -1n]);
  assert.deepEqual(clock(-360, 360), [-0, 0n]);
  for (const float of world ? ['f64'] : ['f64', 'f32']) {
    for (const int of ['i64', 'u32']) {
      const prefix = `${int} ${float} stacktypes `;
      const toFloat = geometry.compileDirect(prefix + '$0 >f f.', [int], [float]);
      for (const input of [0n, 4294967295n, ...(int === 'i64' ? [-(2n ** 63n), 2n ** 63n - 1n] : [])]) {
        assert.equal(toFloat(input), evaluate(geometry, prefix + '$0 to_float f.', [int], [input])[0]);
      }
      for (const mode of ['', 'floor', 'ceil', 'nearest_even']) {
        const policy = mode ? `${mode} integer_rounding ` : '';
        const source = policy + prefix + '$0 ' + (int === 'i64' ? '>i' : '>u') + ' .';
        const toInt = geometry.compileDirect(source, [float], [int]);
        for (const input of [NaN, Infinity, -Infinity, -(2 ** 63), 2 ** 63, 4294967295.5, 4294967296,
          -2.5, -1.5, -0.6, -0.5, -0, 0, 1.5, 2.5, 42.75, 2 ** 63 - 1024]) {
          let expected;
          try {
            expected = evaluate(geometry, policy + prefix + '$0 to_int .', [float], [input])[0];
          } catch (error) {
            assert.equal(error.code, 'conversion');
            assert.throws(() => toInt(input), {code:'conversion'});
            continue;
          }
          assert.equal(toInt(input), expected);
        }
        assert.equal(toInt(1), 1n);
      }
    }
  }
  assert.equal(geometry.compileDirect('u32 stacktypes $0 to_unsigned .', ['f64'], ['u32'])(42.75), 42n);
  assert.equal(geometry.compileDirect('$0 to_i .', ['f64'], ['i64'])(42.75), 42n);
  assert.equal(geometry.compileDirect('$0 to_f f.', ['i64'], ['f64'])(42n), 42);
  assert.deepEqual(geometry.compileDirect('floor integer_rounding $0 F>S . $0 >i .',
    ['f64'], ['i64','i64'])(-2.75), [-2n, -3n]);
  assert.equal(geometry.compileDirect('$0 S>F f.', ['i64'], ['f64'])(-42n), -42);
  assert.equal(geometry.compileDirect('ceil integer_rounding $0 f>s .', ['f64'], ['i64'])(2.75), 2n);
  for (const source of ['0.0 >u .', '0.0 to_u .', '0.0 to_unsigned .', 'u32 stacktypes 0.0 >i .',
    'u32 stacktypes 0.0 to_i .']) assert.throws(() => geometry.compile(source), {code:'arg_type'});
  if (world) {
    assert.throws(() => geometry.compile('u32 f32 stacktypes 1.0 f.'), {code:'unsupported_stack_type'});
    assert.throws(() => geometry.compile('1.0 cr_log10 f.'), {code:'unsupported_kernel'});
  } else {
    assert.deepEqual(evaluate(geometry,'u32 f32 stacktypes 3.0 4.0 cr_hypotf f. true .'),[5,4294967295n]);
    assert.equal(geometry.compileDirect('$0 log10 f.', ['f64'], ['f64'])(100),2);
  }
  const decay = geometry.compileDirect('$0 fdup exp f. expm1 f.', ['f64'],schema);
  assert.deepEqual(decay(2 ** -55),[1,2 ** -55]);
  assert.throws(() => geometry.compile('1.0 cr_acospi f.'), {code:'unsupported_kernel'});
  assert.throws(() => geometry.compile('1.0 cr_sinf16 f.'), {code:'unsupported_stack_type'});
  assert.throws(() => geometry.installTemplate(wideTemplate), {code:'unsupported_stack_type'});
}
