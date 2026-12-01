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
assert.equal(wasm.memory.buffer.byteLength, 2097152);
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

assert.deepEqual(run('12 5 swap sub .'), [-7n]);
assert.deepEqual(run('0 4 repeat 3 repeat 1 add end end .'), [12n]);
assert.deepEqual(run('4 0 repeat drop drop end .'), [4n]);
assert.deepEqual(run('8 7 dup mul swap add .'), [57n]);
assert.deepEqual(run('-17 4 div .'), [-4n]);
for (const [mode, positive, negative, tie] of [
  ['toward_zero', 2n, -2n, 3n], ['floor', 2n, -3n, 3n],
  ['ceil', 3n, -2n, 4n], ['nearest_even', 2n, -2n, 4n],
]) {
  const prefix = `integer_rounding ${mode}`;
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
assert.deepEqual(run('integer_rounding floor 2.25 to_int_ceil .'), [3n]);
assert.deepEqual(run('9223372036854775807 . -9223372036854775808 .'), [9223372036854775807n, -9223372036854775808n]);
assert.deepEqual(run('3 to_float 1.5 fdup fadd fmul f.'), [9]);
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

for (const [source, status] of [
  ['', 'syntax'], ['end', 'syntax'], ['1 repeat', 'syntax'], ['blah', 'syntax'],
  ['2.1.1', 'syntax'], ['1e999', 'syntax'], ['0x10', 'syntax'], ['1\0', 'syntax'],
  ['+9223372036854775808', 'syntax'], ['$0', 'arity'], ['integer_rounding', 'syntax'],
  ['integer_rounding bankers 5 2 div', 'syntax'], ['1 integer_rounding ceil', 'syntax'],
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
