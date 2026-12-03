import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadProduct, loadTemplatePool} from '../integration/product.mjs';

const [regularProduct, directedProduct, selectedProduct, scalarProduct, geometryProduct, geometrySimd, worldProduct, worldSimd] = process.argv.slice(2);
const [regular, directed, selected] = await Promise.all([regularProduct,directedProduct,selectedProduct].map(loadProduct));
const scalar = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(join(scalarProduct,'lib/core-math.wasm')))).exports;

const clients = [regular,directed,selected].map(({Batch,module})=>new Batch(module));
const [ordinary, rounded, compact] = clients;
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
for (const [root, simd, world] of [[geometryProduct,false,false],[geometrySimd,true,false],[worldProduct,false,true],[worldSimd,true,true]]) {
  const provenance = JSON.parse(readFileSync(join(root,'share/core-math/provenance.json')));
  assert.equal(provenance.batchPreset,world ? '3d-world' : '3d-essentials');
  assert.equal(provenance.simd128,simd);
  assert.deepEqual(provenance.worthFloatStacks,world ? ['f64'] : ['f64','f32']);
  const kernels = world ? worldSymbols.map(name=>`cr_${name}`) :
    geometrySymbols.flatMap(name=>[`cr_${name}`,`cr_${name}f`]);
  assert.deepEqual(provenance.selectedKernels,kernels.sort());
  const {Batch,module} = await loadProduct(root);
  assert.deepEqual(batchExports(module),batchExports(regular.module));
  const geometry = new Batch(module);
  const program = geometry.installTemplate(geometryTemplate);
  geometry.bind(program,[3,4]);
  const expected = geometry.run();
  geometry.release(program);
  assert.deepEqual(geometry.compileDirect(geometrySource,schema,schema)(3,4),expected);
  const clock = geometry.compileDirect('$0 $1 fmod fdup fround f. 0.0 f< .', schema, ['f64','i64']);
  assert.deepEqual(clock(-360.5, 360), [-0, -1n]);
  assert.deepEqual(clock(-360, 360), [-0, 0n]);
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
