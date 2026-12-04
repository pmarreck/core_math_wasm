import assert from 'node:assert/strict';
import {loadProduct, loadTemplatePool} from '../integration/product.mjs';
import {canonicalF32Bits, canonicalF64Bits} from '../host/scalar.mjs';

const [baselinePath, safePath, simdPath] = process.argv.slice(2);
const [baseline, safe, simd, {TemplatePool}] = await Promise.all([
  ...[baselinePath, safePath, simdPath].map(loadProduct), loadTemplatePool(simdPath),
]);
const source = String.raw`": ; ( ) {0} $63 cr_sinf \n\t\"\\\0" echo >&2 "雪🙂" Echo fd1 37 .`;
const expected = Buffer.from(': ; ( ) {0} $63 cr_sinf \n\t"\\\0');
const compiler = new baseline.Batch(baseline.module);
const template = compiler.exportTemplate(compiler.compile(source));

const constants = ['pi', 'tau', 'e', 'sqrt2', 'inv_sqrt2', 'ln2', 'ln10'];
// MPFR, rounded independently at each target's significand precision.
const constantBits = {
  f64: '400921fb54442d18 401921fb54442d18 4005bf0a8b145769 3ff6a09e667f3bcd 3fe6a09e667f3bcd 3fe62e42fefa39ef 40026bb1bbb55516',
  f32: '40490fdb 40c90fdb 402df854 3fb504f3 3f3504f3 3f317218 40135d8e',
  b16: '4248 4648 4170 3da8 39a8 398c 409b',
  bf16: '4049 40c9 402e 3fb5 3f35 3f31 4013',
  b80: '4000c90fdaa22168c235 4001c90fdaa22168c235 4000adf85458a2bb4a9b 3fffb504f333f9de6484 3ffeb504f333f9de6484 3ffeb17217f7d1cf79ac 4000935d8dddaaa8ac17',
  b128: '4000921fb54442d18469898cc51701b8 4001921fb54442d18469898cc51701b8 40005bf0a8b1457695355fb8ac404e7a 3fff6a09e667f3bcc908b2fb1366ea95 3ffe6a09e667f3bcc908b2fb1366ea95 3ffe62e42fefa39ef35793c7673007e6 400026bb1bbb5551582dd4adac5705a6',
};

for (const {Batch, module} of [baseline, safe, simd]) {
  const batch = new Batch(module);
  for (const simd of [false, true]) {
    const frame = batch.registerFrame({lanes: 7});
    const {rf64_0: x, rf64_1: y, rf64_7: result, rf32_0: small,
      rf32_7: squared, ri64_0: flags, ri64_7: masked} = frame.registers;
    assert(x instanceof Float64Array);
    assert(small instanceof Float32Array);
    assert(flags instanceof BigInt64Array);
    assert.equal(x.length, 7);
    assert.equal(x.buffer, flags.buffer);

    const add = frame.compile(': update rf64_0 rf64_1 fadd wf64_0 ; update rf64_0 wf64_7',
      {simd, uniform: ['rf64_1']});
    const chain = frame.compile('rf64_7 2.0 fmul wf64_7', {simd});
    assert.equal(add.lanes, simd ? 2 : 1);
    x.set([1, 2, 3, 4, 5, 6, 7]);
    y.fill(99);
    y[0] = 1.5;
    add();
    chain();
    assert.deepEqual([...x], [2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5]);
    assert.deepEqual([...result], [5, 7, 9, 11, 13, 15, 17]);
    y[0] = -1.5;
    add();
    assert.deepEqual([...result], [1, 2, 3, 4, 5, 6, 7]);

    const narrow = frame.compile('f32 stacktypes rf32_0 fdup fmul wf32_7', {simd});
    small.set([-0, 0.1, 0.5, 2, 3, -5, 7]);
    assert.equal(narrow.lanes, simd ? 4 : 1);
    narrow();
    assert.deepEqual(squared, small.map(value => Math.fround(value * value)));
    flags.set([-1n, 2n, 3n, 4n, -5n, 6n, -9223372036854775808n]);
    const bits = frame.compile('ri64_0 7 band wi64_7', {simd});
    assert.equal(bits.lanes, simd ? 2 : 1);
    bits();
    assert.deepEqual(masked, flags.map(value => value & 7n));
    const wrapped = frame.compile('ri64_0 9223372036854775807 wrap_add 7 wrap_mul 5 wrap_sub wi64_7', {simd});
    assert.equal(wrapped.lanes, simd ? 2 : 1);
    wrapped();
    assert.deepEqual(masked, flags.map(value => BigInt.asIntN(64, (value + 9223372036854775807n) * 7n - 5n)));

    const mixed = frame.compile('f32 stacktypes ri64_0 wi64_7 rf32_0 wf32_7', {simd});
    assert.equal(mixed.lanes, 1);
    mixed();
    assert.deepEqual(masked, flags);
    assert.deepEqual(squared, small);
    assert(Object.is(squared[0], -0));
    const narrowDump = frame.compile('f32 stacktypes rf32_0 sin dump')();
    assert.equal(narrowDump.floatKind, 'f32');
    assert.deepEqual(narrowDump.floats, [-0]);
    assert.deepEqual(narrowDump.integers, []);
    assert.equal(frame.compile('u32 stacktypes dump')().integerKind, 'u32');
    for (const [kind, count] of [['f64',5], ['f32',5]]) {
      const waves = batch.registerFrame({lanes:count, banks:[kind]});
      const phase = waves.registers[`r${kind}_0`];
      phase.set([-0, 0.375, -9.25, 1e20, Infinity]);
      const prefix = `${kind} stacktypes `;
      const paired = waves.compile(prefix + `r${kind}_0 sincos w${kind}_1 w${kind}_2 r${kind}_0 cos w${kind}_3`, {simd});
      assert.equal(paired.lanes, simd ? (kind === 'f64' ? 2 : 4) : 1);
      paired();
      const reference = batch.compileDirect(prefix + '$0 sin f. $0 cos f.', [kind], [kind,kind]);
      const expected = [...phase].map(referencePhase => reference(referencePhase));
      assert.deepEqual([...waves.registers[`r${kind}_1`]], expected.map(([sine]) => sine));
      assert.deepEqual([...waves.registers[`r${kind}_2`]], expected.map(([,cosine]) => cosine));
      assert.deepEqual(waves.registers[`r${kind}_3`], waves.registers[`r${kind}_2`]);
    }
    const isolated = batch.registerFrame({lanes: 7});
    assert.deepEqual(isolated.registers.rf64_7, new Float64Array(7));

    assert.throws(() => frame.compile('rf64_0 wf64_1', {uniform: ['rf64_1']}), {code:'arg_type'});
    assert.throws(() => frame.compile('f32 stacktypes rf64_0 wf32_0'), {code:'arg_type'});
    assert.throws(() => frame.compile('u32 stacktypes ri64_0 wi64_1'), {code:'arg_type'});
    assert.throws(() => frame.compile('wf64_0'), {code:'underflow'});
    assert.throws(() => frame.compile('rf64_0'), {code:'result_shape'});
    assert.throws(() => frame.compile('1 repeat rf64_0 wf64_1 end'), {code:'not_lowerable'});
    assert.throws(() => frame.compile('rf64_8 wf64_0'), {code:'syntax'});
    assert.throws(() => batch.registerFrame({lanes: 0}), {code:'input_limit'});

    const terrain = batch.registerFrame({lanes: 7, banks: ['f64']});
    const {rf64_0: coords, rf64_1: temporary, rf64_2: depth, rf64_3: copied, rf64_4: untouched} = terrain.registers;
    const values = [-3, -0.1, -0, 0, 0.625, 2, NaN];
    coords.set(values);
    temporary.fill(7);
    untouched.fill(42);
    const guard = terrain.compile(`
      rf64_1 rf64_0 0.0 f<
      if rf64_0 fneg exp wf64_1 rf64_1
      else rf64_0 sin wf64_1 rf64_1 9.0 wf64_4
      then fadd wf64_2 rf64_1 wf64_3
    `, {simd});
    guard();
    const kernel = batch.callable('$0 fdup sin f. fneg exp f.', ['f64']);
    try {
      const expected = values.map(value => {
        const [sin, exp] = kernel(value);
        return value < 0 ? exp : sin;
      });
      assert.equal(guard.lanes, 1);
      assert.deepEqual([...copied], expected);
      assert.deepEqual([...depth], expected.map(value => 7 + value));
      assert.deepEqual([...untouched], [42, 42, 9, 9, 9, 9, 9]);

      const select = terrain.compile('rf64_0 fneg exp rf64_0 sin rf64_0 0.0 f< fselect wf64_2', {simd});
      select();
      assert.equal(select.lanes, simd ? 2 : 1);
      assert.deepEqual([...depth], expected);
    } finally {
      kernel.release();
    }
    assert.throws(() => terrain.compile('ri64_0 wi64_1'), {code:'arg_type'});
    assert.throws(() => terrain.compile('rf64_0 0.0 f< if 3.0 else then wf64_1'), {code:'result_shape'});
    assert.throws(() => terrain.compile('(雪) : guard true ?? 0.0 wf64_0 ;; ; guard'),
      {code:'syntax', message:'expected "else" before ";;" at UTF-8 byte 33.'});

    const debug = terrain.compile('rf64_0 0.0 f< if 11.0 else rf64_0 42 dump then wf64_6');
    const snapshot = debug();
    assert.equal(debug.lanes, 1);
    assert.equal(snapshot.lane, 2);
    assert.deepEqual(snapshot.integers, [42n]);
    assert.deepEqual(snapshot.floats, [-0]);
    assert.deepEqual(snapshot.registers.rf64_6, new Float64Array([11, 11, 0, 0, 0, 0, 0]));
    terrain.registers.rf64_6[0] = 17;
    assert.equal(snapshot.registers.rf64_6[0], 11);
    const conditionalDump = terrain.compile('rf64_0 0.0 f< if rf64_0 dump else 9.0 then wf64_7');
    assert.equal(conditionalDump().lane, 0);
    coords.fill(0);
    assert.equal(conditionalDump(), undefined);
    assert.deepEqual(terrain.registers.rf64_7, new Float64Array(7).fill(9));
  }
  const sum = batch.registerFrame({lanes: 5, banks: ['f64']});
  const {rf64_0:xSum, rf64_1:ySum, rf64_2:copySum} = sum.registers;
  xSum.set([1e20, 1, -1e20, 2, 3]);
  ySum.fill(-0);
  for (const simd of [false, true]) {
    const evaluate = sum.compile('rf64_0 wf64_2', {sum:['rf64_1', 'rf64_2', 'rf64_0'], simd});
    assert.equal(evaluate.lanes, simd ? 2 : 1);
    const result = evaluate();
    assert.deepEqual(result, [0, 5, 5]);
    assert.deepEqual(copySum, xSum);
    assert.deepEqual(sum.compile('rf64_0 wf64_2', {sum:['rf64_2'], simd})(), [5]);
    assert.deepEqual(sum.compile('rf64_0 wf64_2 1.0 wf64_2', {sum:['rf64_2'], simd})(), [5]);
    xSum[4] = 4;
    assert.deepEqual(evaluate(), [0, 6, 6]);
    assert.deepEqual(result, [0, 5, 5]);
    xSum[4] = 3;
  }
  assert.deepEqual(sum.compile('0 drop', {sum:['rf64_1']})(), [0]);
  assert.deepEqual(sum.compile('rf64_1 wf64_2', {sum:['rf64_2']})(), [0]);
  copySum.fill(2);
  assert.deepEqual(sum.compile('rf64_0 0.0 f< if 7.0 wf64_2 else then', {sum:['rf64_2']})(), [15]);
  assert.throws(() => sum.compile('dump', {sum:['rf64_0']}), {code:'not_lowerable'});
  for (const columns of [[], ['rf32_0'], ['rf64_8'], ['rf64_0','rf64_0']])
    assert.throws(() => sum.compile('0 drop', {sum:columns}), {code:'arg_type'});
  const wideSum = batch.registerFrame({lanes:4095});
  const wideInput = wideSum.registers.rf64_7;
  wideInput.set([1e20, 1, -1e20, 2, 3]);
  wideInput[wideInput.length - 1] = -1;
  assert.deepEqual(wideSum.compile('0 drop', {sum:['rf64_7']})(), [4]);
  assert.deepEqual(wideSum.compile('rf64_7 wf64_6', {sum:['rf64_6']})(), [4]);
  assert.deepEqual(wideSum.compile('-0.0 wf64_6', {sum:['rf64_6']})(), [0]);
  assert.deepEqual(wideSum.compile('rf64_7 wf64_6 1.0 wf64_6', {sum:['rf64_6']})(), [4095]);
  const all = batch.registerFrame({banks:['f64']});
  const columns = Object.keys(all.registers);
  for (const [i, name] of columns.entries()) all.registers[name][0] = i;
  assert.deepEqual(all.compile('0 drop', {sum:columns})(), [0, 1, 2, 3, 4, 5, 6, 7]);
  const betweenPages = batch.registerFrame({lanes: 512, banks: ['f64']});
  assert.deepEqual(Object.keys(betweenPages.registers),
    Array.from({length: 8}, (_, i) => 'rf64_' + i));
  assert.equal(betweenPages.registers.rf64_0.buffer.byteLength, 65536);
  assert.equal(betweenPages.registers.rf64_0.byteOffset, 0);
  assert.equal(batch.registerFrame({lanes: 512}).registers.rf64_0.buffer.byteLength, 131072);
  for (const banks of [[], ['f64','f64'], ['u32']]) assert.throws(() => batch.registerFrame({banks}), {code:'arg_type'});
  for (const [kind,ArrayType,lanes] of [['f64',Float64Array,2],['f32',Float32Array,4]]) {
    const source = `${kind} stacktypes $0 $2 fsub $1 fmul f. $0 f. $1 sqrt f.`;
    const schema = [kind,kind,kind], outputs = [kind,kind,kind];
    const options = {uniform:[2]};
    const packed = batch.compileRows(source,schema,outputs,options);
    const scalar = batch.compileRows(source,schema,outputs,{...options,simd:false});
    const direct = batch.compileDirect(source,schema,outputs);
    assert.equal(packed.lanes,lanes);
    assert.equal(scalar.lanes,1);
    const count = 1501;
    const x = ArrayType.from({length:count}, (_,i) => i === 0 ? -0 : (i - 750) / 71);
    const y = ArrayType.from({length:count}, (_,i) => i % 5 ? i / 53 : -0.125);
    const args = [x,y,3 / 7];
    const target = outputs.map(() => new ArrayType(count));
    const actual = packed(count,args,target);
    assert.deepEqual(actual,scalar(count,args));
    assert.equal(actual[0],target[0]);
    for(let i=0;i<count;++i) assert.deepEqual(actual.map(column=>column[i]),direct(x[i],y[i],args[2]));
    assert.deepEqual(packed(0,args),outputs.map(()=>new ArrayType(0)));
    assert.throws(()=>packed(1,args,[x,target[1],target[2]]),{code:'arg_type'});
    assert.throws(()=>packed(count+1,args),{code:'arg_type'});
    assert.throws(()=>batch.compileRows(`${kind} stacktypes $0 sin f.`,[kind],[kind]),{code:'not_lowerable'});
    assert.throws(()=>batch.compileRows(`${kind} stacktypes fadd f.`,[],[kind]),{code:'underflow'});
    const rotate = batch.compileRows(
      `${kind} stacktypes $0 $2 fsub $4 fmul $1 $3 fsub $5 fmul fsub $2 fadd f.
       $0 $2 fsub $5 fmul $1 $3 fsub $4 fmul fadd $3 fadd f.`,
      Array(6).fill(kind),[kind,kind],{uniform:[2,3,4,5]},
    );
    const rotated = rotate(3,[new ArrayType([11,10,9]),new ArrayType([20,21,20]),10,20,0,1]);
    assert.deepEqual(rotated,[new ArrayType([10,9,10]),new ArrayType([21,20,19])]);
  }
  const handle = batch.installTemplate(template);
  batch.bind(handle);
  assert.deepEqual(batch.run(), [37n]);
  assert.deepEqual(Buffer.from(batch.byteOutput().stdout), expected);
  assert.deepEqual(Buffer.from(batch.byteOutput().stderr), Buffer.from('雪🙂'));
  batch.bind(handle);
  assert.equal(batch.byteOutput(), undefined);
  batch.release(handle);

  const debug = batch.callable('u32 b128 stacktypes 99 . 7 23 1.0 -0.0 "left" echo fd2 "right" echo dump 0 0 div .');
  try {
    const result = debug();
    assert.deepEqual(result, [99n]);
    assert.deepEqual(result.dump, {integerKind:'u32', floatKind:'b128', integers:[7n, 23n], floats:[
      {kind:'b128', bits:0x3fff0000000000000000000000000000n}, {kind:'b128', bits:0x80000000000000000000000000000000n},
    ], stdout:Uint8Array.of(108, 101, 102, 116), stderr:Uint8Array.of(114, 105, 103, 104, 116), registers:{}});
    const normal = batch.callable('true if 7 . else dump then');
    try {
      assert.equal(normal().dump, undefined);
      assert.equal(result.dump.integers[0], 7n);
    } finally {
      normal.release();
    }
  } finally {
    debug.release();
  }
  assert.throws(() => batch.compileDirect('dump', [], []), {code:'not_lowerable'});

  function run(program, code) {
    const handle = batch.compile(program);
    try {
      batch.bind(handle);
      if (code) assert.throws(() => batch.run(), {code});
      else return batch.run();
    } finally {
      batch.release(handle);
    }
  }

  for (const [kind, encodings] of Object.entries(constantBits)) {
    const bits = encodings.split(' ').map(hex => BigInt('0x' + hex));
    const view = new DataView(new ArrayBuffer(8));
    const expected = bits.map(raw => {
      if (kind === 'f64') {
        view.setBigUint64(0, raw);
        return view.getFloat64(0);
      }
      if (kind === 'f32') {
        view.setUint32(0, Number(raw));
        return view.getFloat32(0);
      }
      return {kind, bits:raw};
    });
    const body = constants.map(word => word + ' f.').join(' ');
    assert.deepEqual(run(`${kind} stacktypes ${body}`), expected, kind);
  }
  assert.deepEqual(run(': diagonal SQRT2 ; diagonal f. Pi f.'), [Math.SQRT2, Math.PI]);
  assert.deepEqual(run('sqrt2 f. 0.0 cr_sinf f.'), [Math.fround(Math.SQRT2), 0]);
  assert.throws(() => batch.compile(': Sqrt2 1.0 ; Sqrt2 f.'), {code:'syntax'});
  assert.deepEqual(run(': sQrT2 1.0 ; sQrT2 f.'), [1]);

  assert.deepEqual(run('nan f. NaN f. NAN f.'), [NaN, NaN, NaN]);
  assert.deepEqual(run('b16 stacktypes nan f.'), [{kind:'b16', bits:0x7e00n}]);
  assert.deepEqual(run('b80 stacktypes nan f.'), [{kind:'b80', bits:0x7fffc000000000000000n}]);
  assert.throws(() => batch.compile('Nan f.'), {code:'syntax'});
  const encodedNan = batch.compile('f32 stacktypes nan f.');
  const installedNan = batch.installTemplate(batch.exportTemplate(encodedNan));
  batch.bind(installedNan);
  assert.deepEqual(batch.run(), [NaN]);
  batch.release(encodedNan);
  batch.release(installedNan);

  const unary = [
    ['$0 sqrt f.', ['f64']],
    ['$0 sqrt fdup f. sin fdup f. cos f.', ['f64','f64','f64']],
    ['f32 stacktypes $0 sqrt fdup ln2 fsub log f. 2.0 fmul 3.0 fdiv f.', ['f32','f32']],
  ];
  for (const [program, outputs] of unary) {
    const interpreted = batch.callable(program, ['auto-float']);
    const direct = batch.compileDirect(program, ['auto-float'], outputs);
    for (const value of [2, 0, -0, -1, Number.MIN_VALUE, Infinity, NaN]) {
      const expected = interpreted(value);
      assert.deepEqual(direct(value), outputs.length === 1 ? expected[0] : expected, program);
    }
    assert.throws(() => direct(), {code:'arity'});
    assert.throws(() => direct(2n), {code:'arg_type'});
    interpreted.release();
  }
  for (const kind of ['f32','f64']) {
    const results = [kind,kind];
    const pair = batch.compileDirect(`${kind} stacktypes $0 sincos f. f.`, [kind], results);
    const retained = pair(-0);
    assert.deepEqual(retained, [-0,1]);
    assert.deepEqual(pair(Infinity), [NaN,NaN]);
    assert.deepEqual(retained, [-0,1]);
    assert.throws(() => pair(), {code:'arity'});
    assert.throws(() => pair(1n), {code:'arg_type'});

    // A second paired call overwrites its scratch buffer. Both earlier results
    // must already live in locals, in Worth's original stack order.
    const program = `${kind} stacktypes $0 sincos $1 sincos f. f. f. f. $0 cos f.`;
    const interpreted = batch.callable(program, [kind,kind]);
    const direct = batch.compileDirect(program, [kind,kind], Array(5).fill(kind));
    assert.deepEqual(direct(0,-0), [-0,1,0,1,1]);
    for (const inputs of [[0.375,1.25], [Infinity,-1], [NaN,-Infinity], [1e30,-1e-30]]) {
      assert.deepEqual(direct(...inputs), interpreted(...inputs), kind);
    }
    interpreted.release();
  }
  const raw = new WebAssembly.Instance(module).exports;
  const sourceAt = raw.batch_buffer(0);
  const kindsAt = raw.batch_buffer(1);
  const pairAt = raw.batch_buffer(13);
  const memory = new Uint8Array(raw.memory.buffer);
  const output = new DataView(memory.buffer, pairAt, 16);
  const pairSource = new TextEncoder().encode('$0 fdup f. f.');
  memory.set(pairSource, sourceAt);
  memory[kindsAt] = 2;
  const rawPair = raw.batch_compile(pairSource.length, 1);
  assert.notEqual(rawPair, 0);
  memory.set([2,2], kindsAt);
  assert.equal(raw.batch_lower_pair(rawPair, 1), 0);
  for (const [lower, expected] of [[raw.batch_lower_pair,undefined],[raw.batch_lower,[-0,-0]]]) {
    const size = lower(rawPair, 2);
    assert.notEqual(size, 0);
    const fn = new WebAssembly.Instance(new WebAssembly.Module(memory.subarray(sourceAt,sourceAt+size)), {math:raw}).exports.run;
    assert.deepEqual(fn(-0), expected);
  }
  assert(Object.is(output.getFloat64(0,true), -0));
  assert(Object.is(output.getFloat64(8,true), -0));
  const bulkSize = raw.batch_lower_rows(rawPair,2,0n,1);
  assert.notEqual(bulkSize,0);
  const bulk = new WebAssembly.Instance(new WebAssembly.Module(memory.subarray(sourceAt,sourceAt+bulkSize))).exports;
  const bulkMemory = new DataView(bulk.memory.buffer);
  bulkMemory.setFloat64(0,-0,true);
  bulkMemory.setFloat64(8,3,true);
  assert.equal(bulk.run(2),0);
  assert.equal(bulk.run(-1),1);
  assert.equal(bulk.run(bulk.capacity.value+1),1);
  assert.equal(bulkMemory.getFloat64(bulk.output.value,true),-0);
  assert.equal(bulkMemory.getFloat64(bulk.output.value+8,true),3);
  assert.equal(raw.batch_release(rawPair), 0);
  for (const [word, input, expected] of [
    ['atan2',[-0,-1],-Math.PI], ['hypot',[3,4],5], ['cr_pow',[2,3],8],
    ['cr_atan2f',[1,1],Math.fround(Math.PI / 4)], ['cr_hypotf',[3,4],5], ['cr_powf',[2,3],8],
  ]) {
    const kind = word.endsWith('f') ? 'f32' : 'f64';
    const direct = batch.compileDirect(`$0 $1 ${word} f.`, ['auto-float','auto-float'], [kind]);
    assert.equal(direct(...input), expected, word);
  }
  for (const [word,input] of [
    ['asin',0.625], ['atan',1.75], ['expm1',2 ** -55], ['tanh',0.625],
    ['acos',0.5], ['tan',0.625], ['log2',7.25], ['log10',7.25],
  ]) {
    for (const [kind,suffix] of [['f64',''],['f32','f']]) {
      const source = `$0 cr_${word}${suffix} f.`;
      const interpreted = batch.callable(source, [kind]);
      const direct = batch.compileDirect(source, ['auto-float'], [kind]);
      for (const sample of [input,-0,Infinity,NaN]) assert.equal(direct(sample),interpreted(sample)[0],source);
      interpreted.release();
    }
  }
  for (const arity of [3,4,5]) {
    const inputs = Array.from({length:arity}, (_, i) => i + 1);
    const terms = inputs.slice(1).map((_, i) => '$' + (i + 1) + ' fadd').join(' ');
    const sum = batch.compileDirect('$0 ' + terms + ' f.', Array(arity).fill('f64'), ['f64']);
    assert.equal(sum(...inputs), inputs.reduce((a,b) => a+b));
    assert.equal(sum(NaN,...inputs.slice(1)), NaN);
    assert.throws(() => sum(...inputs,0), {code:'arity'});
    assert.throws(() => sum(...inputs.slice(1)), {code:'arity'});
    assert.throws(() => sum(1n,...inputs.slice(1)), {code:'arg_type'});
  }
  const mixed = batch.compileDirect('u32 stacktypes $0 dup . drop $1 f. 4294967295 .',
    ['u32','f64'], ['u32','f64','u32']);
  assert.deepEqual(mixed(4294967295n, -0), [4294967295n, -0, 4294967295n]);
  assert.throws(() => mixed(-1n, 0), {code:'arg_type'});
  assert.equal(batch.compileDirect('-9223372036854775808 .', [], ['i64'])(), -(1n << 63n));
  assert.equal(batch.compileDirect('0 drop', [], [])(), undefined);
  assert.throws(() => batch.compileDirect('$0 sqrt f.', ['f64'], ['i64']), {code:'result_shape'});
  assert.throws(() => batch.compileDirect('$0 sqrt', ['f64'], []), {code:'result_shape'});
  assert.throws(() => batch.compileDirect('sqrt f.', [], ['f64']), {code:'underflow'});
  assert.throws(() => batch.compileDirect('42 1 + .', [], ['i64']), {code:'not_lowerable'});

  // Test the same edge cases through the VM and the independently lowered function.
  for (const kind of ['f64', 'f32']) {
    const narrow = kind === 'f32' ? Math.fround : value => value;
    const prefix = `${kind} stacktypes `;
    function checkControl(source, inputs, outputs, vectors, expected) {
      const direct = batch.compileDirect(prefix + source, inputs, outputs);
      const interpreted = batch.callable(prefix + source, inputs);
      try {
        for (const args of vectors) {
          const result = expected(...args);
          assert.deepEqual(interpreted(...args), result, source);
          assert.deepEqual(direct(...args), outputs.length === 1 ? result[0] : result, source);
        }
      } finally {
        interpreted.release();
      }
    }
    const belowHalf = kind === 'f32' ? 0.5 - 2 ** -25 : 0.5 - 2 ** -54;
    const unary = [
      -Infinity, -3.5, -2.5, -1.5, -1, -0.5, -belowHalf, -0, 0, belowHalf,
      0.5, 1.5, 2.5, kind === 'f32' ? 8388609 : 4503599627370497, Infinity, NaN,
    ].map(x => [x]);
    for (const [word, operation] of [
      ['fneg', x => -x], ['fabs', Math.abs], ['floor', Math.floor],
      ['ceil', Math.ceil], ['ftrunc', Math.trunc], ['fround', Math.round],
      ['fnearest', x => {
        const whole = Math.trunc(x);
        return Math.abs(x - whole) === 0.5 ? (whole % 2 === 0 ? whole : whole + Math.sign(x)) : Math.round(x);
      }],
    ]) checkControl(`$0 ${word} f.`, [kind], [kind], unary, x => [operation(x)]);
    const flag = value => value ? -1n : 0n;
    checkControl('$0 fisnan . $0 fisfinite .', [kind], ['i64', 'i64'], unary,
      x => [flag(Number.isNaN(x)), flag(Number.isFinite(x))]);
    const binary = [
      [-8, 4], [7, -4], [-7, -4], [-7, 4], [4, 4], [-0, 0], [0, -0],
      [-0, 2], [2, -0], [-2, Infinity], [Infinity, 2], [Infinity, Infinity],
      [5, NaN], [NaN, 5], [NaN, NaN], [2, 3], [3, 2],
      kind === 'f32' ? [narrow(3.4e38), 3 * 2 ** -149] : [Number.MAX_VALUE, 3 * Number.MIN_VALUE],
      kind === 'f32' ? [-3 * 2 ** -149, 2 ** -149] : [-3 * Number.MIN_VALUE, Number.MIN_VALUE],
    ];
    for (const [word, operation] of [['fmod', (x,y) => x % y], ['fmin', Math.min], ['fmax', Math.max]])
      checkControl(`$0 $1 ${word} f.`, [kind, kind], [kind], binary, (x,y) => [narrow(operation(x,y))]);
    for (const [word, comparison] of [
      ['f<', (x,y) => x < y], ['f<=', (x,y) => x <= y], ['f>', (x,y) => x > y],
      ['f>=', (x,y) => x >= y], ['f=', (x,y) => x === y], ['f<>', (x,y) => x !== y],
    ]) checkControl(`$0 $1 $0 $1 ${word} dup . fselect f.`, [kind, kind], ['i64', kind], binary,
      (x,y) => [flag(comparison(x,y)), comparison(x,y) ? x : y]);
    checkControl('$0 $1 $2 fselect f.', [kind, kind, 'i64'], [kind], [[1,2,0n], [1,2,1n << 40n]],
      (x,y,condition) => [condition ? x : y]);
    checkControl('42 7 $0 $1 f< select .', [kind, kind], ['i64'], binary,
      (x,y) => [x < y ? 42n : 7n]);
    assert.equal(batch.compileDirect(`u32 ${kind} stacktypes $0 $1 f< .`, [kind,kind], ['u32'])(1,2), 4294967295n);
  }

  assert.deepEqual(run('"ab" . . .'), [2n,97n,98n]);
  const text = 'A\u00e9🙂\0';
  assert.throws(() => batch.compile('UtF16 textmode "bad" echo'), {code:'syntax'});
  run(String.raw`U32 Stacktypes UTF16 Textmode : label "A\xE9\uD83D\uDE42\0" ; label echo`);
  assert.deepEqual(Buffer.from(batch.byteOutput().stdout), Buffer.from(text, 'utf16le'));
  run('"" echo');
  assert.equal(batch.byteOutput(), undefined);

  assert.throws(() => batch.compile(String.raw`"bad\q" echo`), {code:'invalid_string'});
  assert.throws(() => batch.compile(String.raw`"\uD800" echo`), {code:'invalid_string'});
  assert.throws(() => batch.compile('"unterminated'), {code:'syntax'});
  assert.throws(() => batch.compile('"' + 'a'.repeat(256) + '" echo'), {code:'string_limit'});
  assert.throws(() => batch.compile('utf8 textmode utf16 textmode "x" echo'), {code:'syntax'});
  assert.throws(() => batch.compile('0 . utf16 textmode "x" echo'), {code:'syntax'});
  run('"' + 'a'.repeat(255) + '" echo');
  assert.equal(batch.byteOutput().stdout.length, 255);
  const label = ': label "' + 'a'.repeat(255) + '" echo ; ';
  run(label + 'label '.repeat(15));
  assert.equal(batch.byteOutput().stdout.length, 3825);
  assert.throws(() => batch.compile(label + 'label '.repeat(16)), {code:'instruction_limit'});
  run('1 "' + 'a'.repeat(255) + '" echo drop', 'overflow');
  run('-1 echo', 'echo_length');
  run('1 echo', 'underflow');
  run('256 1 echo', 'echo_byte');
  run('fd2 "failure" echo 1', 'final_shape');
  assert.equal(batch.byteOutput(), undefined);
  run('4096 repeat "a" echo end fd2 4096 repeat "b" echo end');
  assert.deepEqual(Buffer.from(batch.byteOutput().stdout), Buffer.alloc(4096, 97));
  assert.deepEqual(Buffer.from(batch.byteOutput().stderr), Buffer.alloc(4096, 98));
  run('4097 repeat "x" echo end', 'echo_limit');
  assert.equal(batch.byteOutput(), undefined);
  run('fd2 4097 repeat "x" echo end', 'echo_limit');
  assert.equal(batch.byteOutput(), undefined);

  run('"a=" echo 1 . "b=" echo 2 . "\\n" echo');
  assert.deepEqual(batch.stdoutWrites().map(({beforeResult, bytes}) => [beforeResult, Buffer.from(bytes).toString()]),
    [[0,'a='], [1,'b='], [2,'\n']]);
}

const payload = new DataView(new ArrayBuffer(8));
payload.setBigUint64(0, 0xfff8000000000001n);
assert.equal(canonicalF64Bits(payload.getFloat64(0)), 0x7ff8000000000000n);
assert.equal(canonicalF32Bits(payload.getFloat64(0)), 0x7fc00000);
assert.equal(canonicalF64Bits(-0), 0x8000000000000000n);
assert.equal(canonicalF32Bits(-0), 0x80000000);

const pool = await TemplatePool.create(simd.module, '$0 if "out" echo else fd2 "err" echo $0 dump then', ['i64'], {workers:2});
try {
  const results = await pool.run([{args:[-1n]}, {args:[0n]}, {args:[-1n]}]);
  assert.deepEqual(results.map(result => [Buffer.from(result.stdout ?? []).toString(), Buffer.from(result.stderr ?? []).toString()]),
    [['out',''], ['', 'err'], ['out','']]);
  assert.deepEqual(results.map(result => result.dump?.integers), [undefined, [0n], undefined]);
  assert.equal(Buffer.from(results[1].dump.stderr).toString(), 'err');
} finally {
  await pool.close();
}
console.log('Worth verifies literal layout, Unicode streams, binary limits, reset, and worker transport');
