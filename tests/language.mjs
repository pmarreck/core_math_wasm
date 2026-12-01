import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';

const [product, simd] = process.argv.slice(2);
const {Batch, BatchError} = await import(pathToFileURL(`${product}/share/core-math/batch.mjs`));
const module = new WebAssembly.Module(fs.readFileSync(`${product}/lib/core-math.wasm`));
const wasm = new WebAssembly.Instance(module, {}).exports;
const wat = fs.readFileSync(`${product}/share/core-math/module.wat`, 'utf8');
assert(!wat.includes('relaxed_'));
assert.equal(wat.includes('f64x2.mul'), simd === 'simd', 'verify actual standard SIMD lowering');
assert.equal(wasm.memory.buffer.byteLength, 61 * 65536);
assert.throws(() => wasm.memory.grow(1), RangeError);

const batch = new Batch(module);
function err(code) {
  return e => e instanceof BatchError && e.code === code;
}

function run(source, args = [], options, expectedError) {
  const program = batch.compile(source, args.map(v => typeof v === 'bigint' ? 'i64' : 'f64'));
  try {
    batch.bind(program, args);
    if (expectedError) return assert.throws(() => batch.run(options), err(expectedError));
    return batch.run(options);
  } finally {
    batch.release(program);
  }
}

const reusable = batch.compile('0 $0 repeat $1 add end .', ['i64', 'i64']);
const other = new Batch(module);
const otherProgram = other.compile('23 .');
assert.throws(() => other.bind(reusable, [1n, 2n]), err('invalid_handle'));
assert.throws(() => batch.bind(otherProgram), err('invalid_handle'));
assert.throws(() => batch.bind(reusable, [1n]), err('arity'));
assert.throws(() => batch.bind(reusable, [1, 2n]), err('arg_type'));
assert.throws(() => batch.run(), err('not_bound'));
assert.throws(() => batch.bind(reusable, [1n << 63n, 2n]), TypeError);
for (const [count, increment] of [[0n, 999n], [1n, -3n], [7n, 9n], [65536n, 1n]]) {
  batch.bind(reusable, [count, increment]);
  assert.deepEqual(batch.run(), [count * increment]);
  assert.deepEqual(batch.run(), [count * increment]);
}
batch.release(reusable);
assert.throws(() => batch.bind(reusable, [1n, 2n]), err('invalid_handle'));
assert.throws(() => batch.run(), err('not_bound'));
other.release(otherProgram);

for (const [source, expected] of [
  ['false . true . 2 7 < . 2 7 > . 2 7 <> . 7 7 != . 7 7 = .', [0n,-1n,-1n,0n,-1n,0n,-1n]],
  ['true false && . true false || . true false ^^ . true !! . false 0= . 8 0<> . 0 0!= .', [0n,-1n,-1n,0n,-1n,-1n,0n]],
  ['true true and . false false or . true true xor . false not .', [-1n,0n,0n,-1n]],
  ['6 3 band . 6 3 & . 6 3 bor . 6 3 | . 6 3 bxor . 6 3 ^ . 6 bnot . 6 ! .', [2n,2n,7n,7n,5n,5n,-7n,-7n]],
  ['3 2* . -3 2/ . -1 63 << . -12 2 >> . -2 63 ** . 0 0 ** . 2 10 ** .', [6n,-2n,-(1n<<63n),-3n,-(1n<<63n),1n,1024n]],
  ['9 4 true select . 9 4 false select . -0.0 5.0 true fselect f. 5.0 -0.0 false fselect f.', [9n,4n,-0,-0]],
  [': verify-seven 7 expect ; 3 7 verify-seven 7 expect . .', [7n,3n]],
  ['true if 1 else 0 0 div then . 0 if 0 0 div else 2 then .', [1n,2n]],
  [': choice ( flag -- n ) ?? 10 :: 20 ;; ; true choice . false choice .', [10n,20n]],
  ['0 begin 1 + dup 3 = until .', [3n]],
  ['0 begin dup 3 < while 1 + repeat .', [3n]],
  ['0 begin 1 + dup 65536 = until . 0 begin dup 65536 < while 1 + repeat .', [65536n,65536n]],
  ['0 begin false while 0 0 div repeat .', [0n]],
  ['0 begin dup 2 < while 2 times dup . end 1 + repeat .', [0n,0n,1n,1n,2n]],
  [': twice 2 repeat dup . end ; 0 begin dup 2 < while twice 1 + repeat .', [0n,0n,1n,1n,2n]],
  [': index i ; 2 0 do index . loop', [0n,1n]],
  ['4 1 do i . loop 7 1 do i . 2 +loop 0 4 do i . -2 +loop', [1n,2n,3n,1n,3n,5n,4n,2n,0n]],
  ['3 1 do 2 repeat i . end 2 0 do i . loop i . loop', [1n,1n,0n,1n,1n,2n,2n,0n,1n,2n]],
  ['65536 0 do i drop loop 65536 0 do i drop 1 +loop 1 .', [1n]],
  ['-9223372036854775808 9223372036854775807 do i . loop 2 2 do i . -1 +loop', [(1n<<63n)-1n,2n]],
]) assert.deepEqual(run(source), expected, source);

for (const [source, error] of [
  ['1 true and .', 'boolean'], ['1 false or .', 'boolean'], ['1 true xor .', 'boolean'], ['1 not .', 'boolean'],
  ['true and .', 'underflow'], ['not .', 'underflow'], ['1 2 select .', 'underflow'], ['1.0 true fselect f.', 'underflow'],
  ['4611686018427387904 2* .', 'overflow'], ['1 63 << .', 'overflow'], ['-1 64 >> .', 'shift_range'],
  ['1 -1 << .', 'shift_range'], ['2 63 ** .', 'overflow'], ['2 -1 ** .', 'exponent_range'],
  ['expect', 'underflow'], ['7 expect', 'underflow'], ['1 . 7 8 expect .', 'expectation_failed'],
  ['if else then', 'underflow'], ['begin until', 'underflow'], ['begin while repeat', 'underflow'],
  ['begin false until', 'loop_limit'], ['begin true while repeat', 'loop_limit'], ['2 0 do 0 +loop', 'loop_limit'],
  ['65537 0 do loop', 'loop_limit'], ['65536 repeat begin false until end', 'loop_limit'],
  ['0 0 do loop', 'loop_limit'],
  ['65536 repeat 100 0 do loop end', 'work_limit'],
]) run(source, [], {}, error);
run('$0 true and .', [1n], {}, 'boolean');

for (const [checked, bitwise] of [['true false and .', 'true false band .'], ['1 2 < dup xor .', '1 2 < dup bxor .'],
  ['2 7 = not .', '2 7 = bnot .']]) {
  const a = batch.compile(checked);
  const b = batch.compile(bitwise);
  assert.deepEqual(batch.exportTemplate(a), batch.exportTemplate(b), checked);
  batch.release(a);
  batch.release(b);
}

for (const source of ['true if 1 then .', 'true if 1 else 2 else 3 then .', 'then', 'begin repeat',
  'begin while until', 'do end', 'loop', 'i', '?? 1 ;; .', ': bad true if 1 then ; 2 .']) {
  assert.throws(() => batch.compile(source), err('syntax'), source);
}

assert.deepEqual(run('12 5 swap sub .'), [-7n]);
assert.deepEqual(run('0 4 repeat 3 repeat 1 add end end .'), [12n]);
assert.deepEqual(run('4 0 repeat drop drop end .'), [4n]);
assert.deepEqual(run('8 7 dup mul swap add .'), [57n]);
assert.deepEqual(run('-17 4 div .'), [-4n]);
for (const [mode, positive, negative, tie] of [
  ['toward_zero', 2n, -2n, 3n], ['floor', 2n, -3n, 3n],
  ['ceil', 3n, -2n, 4n], ['nearest_even', 2n, -2n, 4n],
]) {
  const prefix = `${mode} integer_rounding`;
  for (const [numerator, denominator, expected] of [[5n, 2n, positive], [5n, -2n, negative], [7n, 2n, tie]]) {
    assert.deepEqual(run(`${prefix} $0 $1 div .`, [numerator, denominator]), [expected]);
    assert.deepEqual(run(`${prefix} $0 to_int .`, [Number(numerator) / Number(denominator)]), [expected]);
  }
  run(`${prefix} 1 0 div`, [], {}, 'divide_zero');
  run(`${prefix} -9223372036854775808 -1 div`, [], {}, 'overflow');
  for (const invalid of [2 ** 63, Infinity, NaN]) run(`${prefix} $0 to_int`, [invalid], {}, 'conversion');
}
assert.deepEqual(run('1 -9223372036854775808 div_floor .'), [-1n]);
assert.deepEqual(run('9223372036854775807 -9223372036854775808 div_nearest_even .'), [-1n]);
assert.deepEqual(run('-4611686018427387904 -9223372036854775808 div_nearest_even .'), [0n]);
assert.deepEqual(run('9223372036854775807 2 div_nearest_even .'), [4611686018427387904n]);
assert.deepEqual(run('4503599627370495.5 to_int_nearest_even .'), [4503599627370496n]);
assert.deepEqual(run('-4503599627370495.5 to_int_nearest_even .'), [-4503599627370496n]);
assert.deepEqual(run('2.5000000000000004 to_int_nearest_even .'), [3n]);
assert.deepEqual(run('-2.4999999999999996 to_int_nearest_even .'), [-2n]);
assert.deepEqual(run('floor ( select rounding ) integer_rounding 2.25 to_int_ceil .'), [3n]);
assert.deepEqual(run('integer_rounding floor -2.25 to_int .'), [-3n]);
assert.deepEqual(run('( ordinary text, even : ; $63 and 🧮 )\r\n:square ( n -- n² ) dup *;\t9 square .'), [81n]);
assert.deepEqual(run(': square dup * ; : fourth square square ; $0 fourth . $1 square .', [3n, -2n]), [81n, 4n]);
assert.deepEqual(run('nearest_even integer_rounding : emit-half 2 div . ; 3 repeat 7 emit-half end'), [4n, 4n, 4n]);
assert.deepEqual(run(': twice 2 repeat 4 . end ; 3 repeat twice end'), Array(6).fill(4n));
assert.deepEqual(run(':noop; :double-noop noop noop ; 5 double-noop .'), [5n]);
assert.deepEqual(run('1(comment touching both words).'), [1n]);
assert.deepEqual(run(`: pair 1 . ; ${'pair '.repeat(2048)}`), Array(2048).fill(1n));
assert.deepEqual(run(`${'1 . '.repeat(2048)}( trailing comment )`), Array(2048).fill(1n));
const explicit = batch.compile('$0 dup mul .', ['i64']);
const inlined = batch.compile(': square ( x -- x² ) dup * ; $0 square .', ['i64']);
assert.deepEqual(batch.exportTemplate(inlined), batch.exportTemplate(explicit), 'definitions emit existing bytecode');
batch.release(inlined);
batch.release(explicit);
const doubling = ': d0 1 . ; ' + Array.from({length:40}, (_, i) => `: d${i + 1} d${i} d${i} ;`).join(' ');
assert.deepEqual(run(`${doubling} 2 .`), [2n]);
assert.throws(() => batch.compile(`${doubling} d40`), err('instruction_limit'));
const chain = ': w0 9 ; ' + Array.from({length:3000}, (_, i) => `: w${i + 1} w${i} ;`).join(' ');
assert.deepEqual(run(`${chain} w3000 .`), [9n]);
assert.deepEqual(run('1 . '.padEnd(65531, ' ') + ':a 2;'), [1n]);
assert.deepEqual(run('9223372036854775807 . -9223372036854775808 .'), [9223372036854775807n, -9223372036854775808n]);
assert.deepEqual(run('3 to_float 1.5 fdup fadd fmul f.'), [9]);
assert.deepEqual(run(': Two 2 ; : two 20 ; Two two ADD . 5 1 DO I . 2 +LOOP'), [22n,1n,3n]);
assert.deepEqual(run(': AtAn2 1 ; AtAn2 . 1.0 1.0 ATAN2 f.'), [1n,Math.PI / 4]);
assert.deepEqual(run('TRUE If 1.0 1.0 Atan2 f. Else 0.0 f. Then 4 1 Do I . 2 +Loop'), [Math.PI / 4, 1n, 3n]);
assert.deepEqual(run('F32 U32 STACKTYPES TRUE IF 7 4 SUB ELSE FALSE THEN .'), [3n]);
assert.deepEqual(run('NEAREST_EVEN INTEGER_ROUNDING 7 2 DIV .'), [4n]);
assert.deepEqual(run('U32 Stacktypes Nearest_even Integer_rounding True If 7 2 Div Else False Then .'), [4n]);
const canonicalPolicy = batch.compile('nan atan2_failure 1.0 1.0 atan2 f.');
for (const spelling of ['NaN', 'NAN']) {
  const alias = batch.compile(`${spelling} ATAN2_FAILURE 1.0 1.0 ATAN2 f.`);
  assert.deepEqual(batch.exportTemplate(alias), batch.exportTemplate(canonicalPolicy));
  batch.release(alias);
}
batch.release(canonicalPolicy);
for (const source of ['1.0 1.0 AtAn2 f.', 'nAn atan2_failure 1 .', 'Nan Atan2_failure 1 .', ': ATAN2 1 ; 1 .',
  ': Atan2 1 ; 1 .', ': Two 2 ; TWO .', 'TRUE iF 1 ELSE 2 THEN .', '4 1 DO I . 2 +LoOp']) {
  assert.throws(() => batch.compile(source), err('syntax'), source);
}
assert.deepEqual(run('31.95 2e0 fswap fdiv to_int .'), [0n]);
assert.deepEqual(run('-0.0 f.'), [-0]);
assert.deepEqual(run('1.0 0.0 fdiv f.'), [Infinity]);
assert.deepEqual(run('0.0 0.0 fdiv f.'), [NaN]);
for (const name of ['sin', 'cos', 'exp', 'log']) {
  for (const x of [1.25, -0, 1.1, 1e38, -1]) {
    assert.deepEqual(run(`$0 ${name}32 f.`, [x]), [wasm[`cr_${name}f`](x)]);
  }
}
for (const [source, status] of [
  ['1', 'final_shape'], ['1 2', 'final_shape'], ['1 2.0', 'final_shape'],
  ['1 . 2.0', 'final_shape'], ['1.0 f. 2', 'final_shape'], ['.', 'underflow'], ['f.', 'underflow'],
  ['1.5 .', 'underflow'], ['1 f.', 'underflow'],
  ['1.0 2.0', 'final_shape'], ['1 add', 'underflow'], ['fdup', 'underflow'],
  ['1 0 div', 'divide_zero'], ['9223372036854775807 1 add', 'overflow'],
  ['-9223372036854775808 -1 mul', 'overflow'], ['-9223372036854775808 -1 div', 'overflow'],
  ['9.223372036854776e18 to_int', 'conversion'], ['0.0 0.0 fdiv to_int', 'conversion'],
  ['65537 repeat end 1', 'loop_limit'], ['-1 repeat end 1', 'loop_limit'],
  ['65536 repeat 65536 repeat end end 1', 'work_limit'],
  [`1 ${'dup '.repeat(256)}`, 'overflow'], [`1.0 ${'fdup '.repeat(256)}`, 'overflow'],
]) run(source, [], {}, status);
assert.deepEqual(run('1 drop'), []);
assert.deepEqual(run('1 2.5 . f. -3 . -0.0 f.'), [1n, 2.5, -3n, -0]);
assert.deepEqual(run('3 repeat 1 . 2.0 f. end'), [1n, 2, 1n, 2, 1n, 2]);
assert.deepEqual(run('65536 repeat -7 . end'), new Array(65536).fill(-7n));
run('32769 repeat 1 . 2.0 f. end', [], {}, 'result_limit');
assert.deepEqual(run('1 .'), [1n]);

assert.deepEqual(run('u32 f32 stacktypes true . false . 16777216.0 1.0 fadd 16777216.0 fsub f.'),
  [4294967295n, 0n, 0]);
assert.deepEqual(run('f32 stacktypes 1.0000000596046447753906250000000001 f.'), [1.0000001192092896]);
assert.deepEqual(run('u32 stacktypes 4294967295 31 >> . 1 2 < true and . 7 0 do i . 2 +loop'),
  [1n, 4294967295n, 0n, 2n, 4n, 6n]);
assert.deepEqual(run('nearest_even integer_rounding f32 u32 stacktypes 7 2 / . 4.5 to_int .'), [4n, 4n]);
assert.deepEqual(run('u32 stacktypes 0 4 2 2 2 matmul drop 4294967295 4294967295 2 dot f.', [],
  {dataLength:batch.setData(Float64Array.of(1,2,3,4,5,6,7,8))}), [845]);
run('u32 stacktypes 4294967295 1 + .', [], {}, 'overflow');
run('u32 stacktypes 1 32 << .', [], {}, 'shift_range');
run('u32 stacktypes -1.0 to_int .', [], {}, 'conversion');
assert.deepEqual(run('f32 stacktypes 1.0 1.0 atan2 f.'), [Math.fround(Math.PI / 4)]);
run('b80 stacktypes 1.0 1.0 atan2pi f.', [], {}, 'arg_type');
for (const source of ['u32 i64 stacktypes 1 .', 'f64 f32 stacktypes 1 .', 'u32 stacktypes f32 stacktypes 1 .',
  '1 u32 stacktypes .', 'u32 stacktypes -1 .', 'u32 stacktypes 4294967296 .', 'f32 stacktypes 1e39 f.']) {
  assert.throws(() => batch.compile(source), err('syntax'), source);
}
assert.throws(() => batch.compile('u32 stacktypes $0 .', ['i64']), err('arg_type'));
assert.throws(() => batch.compile('f32 stacktypes $0 f.', ['f64']), err('arg_type'));
const typed = batch.compile('f32 u32 stacktypes $0 true = . $1 sincos f. f.', ['u32','f32']);
const installed = batch.installTemplate(batch.exportTemplate(typed));
assert.throws(() => batch.bind(installed, [-1n, 0]), TypeError);
assert.throws(() => batch.bind(installed, [0n, 0n]), err('arg_type'));
batch.bind(installed, [4294967295n, 0.25]);
assert.deepEqual(batch.run(), [4294967295n, wasm.cr_sinf(0.25), wasm.cr_cosf(0.25)]);
batch.release(installed);
batch.release(typed);

const bits = (kind, value) => ({kind, bits:BigInt(value)});
assert.deepEqual(run('b16 stacktypes 1.000488281250000000000000001 f. 1.00048828125 f. 1.0 3.0 fdiv f. 0x8001 2.0 fdiv f.'),
  [bits('b16',0x3c01), bits('b16',0x3c00), bits('b16',0x3555), bits('b16',0x8000)]);
assert.deepEqual(run('bf16 stacktypes 1.00390625000000000000000000001 f. 1.00390625 f. 1.0 3.0 fdiv f.'),
  [bits('bf16',0x3f81), bits('bf16',0x3f80), bits('bf16',0x3eab)]);
const aboveTie = (1n << 62n) + (1n << 54n) + 1n;
assert.deepEqual(run(`bf16 stacktypes ${aboveTie} to_float f. -${aboveTie} to_float f. 4.5 to_int .`),
  [bits('bf16',0x5e81), bits('bf16',0xde81), 4n]);
assert.deepEqual(run('b16 stacktypes 0x7d42 0x8000 true fselect fdup f. f.'),
  [bits('b16',0x7d42), bits('b16',0x7d42)]);
assert.deepEqual(run('bf16 stacktypes 0.0 sin32 f. 0.0 cos32 f.'), [bits('bf16',0), bits('bf16',0x3f80)]);
run('b80 stacktypes 0.0 sincos f. f.', [], {}, 'arg_type');
assert.throws(() => batch.compile('b16 stacktypes 65520.0 f.'), err('syntax'));
assert.throws(() => batch.compile('bf16 stacktypes 0x3f_0 f.'), err('syntax'));
for (const kind of ['b16','bf16']) {
  const handle = batch.compile(`${kind} stacktypes $0 f.`, [kind]);
  const template = batch.exportTemplate(handle);
  const workerHandle = batch.installTemplate(template);
  for (const n of [0x0001,0x8000,0x7fd3,0xffff]) {
    const argument = bits(kind,n);
    batch.bind(workerHandle, [argument]);
    assert.deepEqual(batch.run(), [argument]);
  }
  assert.throws(() => batch.bind(workerHandle, [1]), err('arg_type'));
  assert.throws(() => batch.bind(workerHandle, [bits(kind,0x10000)]), TypeError);
  batch.release(workerHandle);
  batch.release(handle);
}

const one80 = 0x3fff8000000000000000n;
const one128 = 0x3fffn << 112n;
const ulp80 = 0x3fc08000000000000000n;
const ulp128 = 0x3f8fn << 112n;
assert.deepEqual(run('b80 stacktypes 1.0000000000000000001 f. 9223372036854775807.5 to_int .'),
  [bits('b80', one80 + 1n), 9223372036854775807n]);
assert.deepEqual(run('b128 stacktypes 1.0000000000000000000000000000000002 f. 9223372036854775807.875 to_int .'),
  [bits('b128', one128 + 1n), 9223372036854775807n]);
run('nearest_even integer_rounding b80 stacktypes 9223372036854775807.5 to_int .', [], {}, 'conversion');
run('ceil integer_rounding b128 stacktypes 9223372036854775807.125 to_int .', [], {}, 'conversion');
assert.deepEqual(run('nearest_even integer_rounding b128 stacktypes -1.5 to_int . -2.5 to_int .'), [-2n,-2n]);
assert.deepEqual(run('b80 stacktypes 0x80000000000000000001 0x00007fffffffffffffff fdiv f. ' +
  '0x80000000000000000001 0x3ffeffffffffffffffff fmul f.'),
  [bits('b80',0xbfc08000000000000001n), bits('b80',0x80000000000000000001n)]);
assert.deepEqual(run('b128 stacktypes 0xf2ecffffffffffffffffffffffffffff 0x15e0ffffffffffffffffffffffffffff fmul f. ' +
  '0x8000562e42fda9282ae1bcbfe9311557 0xbffdd61c8e416a9ad62c05e1306ba461 fdiv f.'),
  [bits('b128',0xc8cefffffffffffffffffffffffffffen), bits('b128',0x0000bbb82920b1bbd6bb2c2f32463bc1n)]);
for (const [kind, one, ulp] of [['b80', one80, ulp80], ['b128', one128, ulp128]]) {
  const handle = batch.compile(`${kind} stacktypes $0 $1 fadd f. $0 1.0 fsub f.`, [kind,kind]);
  const installedWide = batch.installTemplate(batch.exportTemplate(handle));
  batch.bind(installedWide, [bits(kind, one + 1n),bits(kind, ulp)]);
  assert.deepEqual(batch.run(), [bits(kind,one + 2n),bits(kind,ulp)]);
  batch.release(installedWide);
  batch.release(handle);
  const identity = batch.compile(`${kind} stacktypes $0 fdup f. f.`, [kind]);
  const nan = kind === 'b80' ? 0x7fffc000000000001235n : 0x7fff8000000000000000000000001235n;
  for (const word of [1n, 1n << BigInt(kind === 'b80' ? 79 : 127), nan]) {
    const argument = bits(kind, word);
    batch.bind(identity,[argument]);
    assert.deepEqual(batch.run(),[argument,argument]);
  }
  if (kind === 'b80') assert.throws(() => batch.bind(identity,[bits(kind,1n << 63n)]), err('arg_type'));
  batch.release(identity);
}
assert.throws(() => batch.compile('b80 stacktypes 0x00008000000000000000 f.'), err('syntax'));
const longWide = batch.compile('b128 stacktypes ' + '1.0 '.repeat(4096));
const largestTemplate = batch.exportTemplate(longWide);
assert.equal(largestTemplate.length, 8 + 17 * 4096);
const installedLarge = batch.installTemplate(largestTemplate);
batch.bind(installedLarge);
assert.throws(() => batch.run(), err('overflow'));
assert.throws(() => batch.installTemplate(largestTemplate.subarray(0,-1)), err('invalid_template'));
batch.release(installedLarge);
batch.release(longWide);

for (const [source, status] of [
  ['', 'syntax'], ['end', 'syntax'], ['1 repeat', 'syntax'], ['blah', 'syntax'],
  ['2.1.1', 'syntax'], ['1e999', 'syntax'], ['0x10', 'syntax'], ['1\0', 'syntax'],
  ['+9223372036854775808', 'syntax'], ['$0', 'arity'], ['integer_rounding', 'syntax'],
  ['integer_rounding bankers 5 2 div', 'syntax'], ['1 integer_rounding ceil', 'syntax'],
  ['bankers integer_rounding 5 2 div .', 'syntax'], ['1 floor integer_rounding .', 'syntax'],
  ['( unclosed', 'syntax'], ['1 ) .', 'syntax'], ['( comment only )', 'syntax'],
  ['square : square dup * ;', 'syntax'], [': recurse recurse ; 1 .', 'syntax'],
  [': a b ; : b a ; 1 .', 'syntax'], [': a 1 ; : a 2 ; a .', 'syntax'],
  [': dup 1 ; 1 .', 'syntax'], [': floor 1 ; 1 .', 'syntax'], [': zero ; zero', 'syntax'],
  [': open 1 repeat ; 1 .', 'syntax'], [': invalid nonsense ; 1 .', 'syntax'],
  [': lone 1 .', 'syntax'], ['1 ; .', 'syntax'], [': a : b 1 ; ; 1 .', 'syntax'],
  [`: pair 1 . ; ${'pair '.repeat(2049)}`, 'instruction_limit'],
  [`: inner 1 repeat end ; ${'1 repeat '.repeat(16)} inner ${'end '.repeat(16)}`, 'nesting'],
  ['repeat '.repeat(17) + 'end '.repeat(17), 'nesting'],
  ['1 '.repeat(4097), 'instruction_limit'], [' '.repeat(65537), 'input_limit'],
]) assert.throws(() => batch.compile(source), err(status));

const handles = Array.from({length: 8}, () => batch.compile('1'));
assert.throws(() => batch.compile('1'), err('storage_full'));
for (const handle of handles) batch.release(handle);

// Direct ABI checks treat offsets as foreign input and verify stale-generation rejection.
const source = new Uint8Array(wasm.memory.buffer);
const raw = new TextEncoder().encode('-123 . -0.0 f.');
source.set(raw, wasm.batch_buffer(0));
assert.equal(wasm.batch_compile(65537, 0), 0);
assert.equal(wasm.batch_compile(raw.length, 65), 0);
const stale = wasm.batch_compile(raw.length, 0);
assert.equal(wasm.batch_release(stale), 0);
const fresh = wasm.batch_compile(raw.length, 0);
assert.notEqual(stale, fresh);
assert.notEqual(wasm.batch_bind(stale, 0), 0);
assert.equal(wasm.batch_bind(fresh, 0), 0);
assert.notEqual(wasm.batch_run(8193, 0n, 0n, 0), 0);
assert.notEqual(wasm.batch_run(0, 0n, 0n, 31), 0);
assert.equal(wasm.batch_run(0, 0n, 0n, 0), 0);
assert.equal(wasm.batch_result_count(), 2);
const resultOffset = wasm.batch_buffer(6);
const memory = new DataView(wasm.memory.buffer);
assert.equal(memory.getBigInt64(resultOffset, true), -123n);
assert.equal(memory.getBigUint64(resultOffset + 8, true), 1n);
assert.equal(memory.getBigUint64(resultOffset + 16, true), 0x8000000000000000n);
assert.equal(memory.getBigUint64(resultOffset + 24, true), 2n);
assert.notEqual(wasm.batch_run(0, 0n, 0n, 31), 0);
assert.equal(wasm.batch_result_count(), 0);
const incomplete = new TextEncoder().encode('1 . 2.0');
source.set(incomplete, wasm.batch_buffer(0));
assert.equal(wasm.batch_bind(wasm.batch_compile(incomplete.length, 0), 0), 0);
assert.notEqual(wasm.batch_run(0, 0n, 0n, 0), 0);
assert.equal(wasm.batch_result_count(), 0);

export {batch, run};
