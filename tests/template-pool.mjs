import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createCovariancePaths, fixture, forecastJob, forecastSchema} from '../integration/covariance.mts';
import {loadProduct, loadTemplatePool} from '../integration/product.mjs';

const [baselineProduct, safeProduct, simdProduct] = process.argv.slice(2);
const [baseline, safe, simd, {TemplatePool, TemplateJobError}] = await Promise.all([
  ...[baselineProduct, safeProduct, simdProduct].map(loadProduct), loadTemplatePool(simdProduct),
]);
const compiler = new baseline.Batch(baseline.module);
const literal = compiler.compile('0 $0 repeat 2 repeat -9223372036854775808 drop 1 add end end to_float -0.125 fadd f.', ['i64']);
const encoded = compiler.exportTemplate(literal);
compiler.release(literal);
assert.throws(() => compiler.exportTemplate(literal), {code:'invalid_handle'});
const flowHandle = compiler.compile('$0 if 3 1 do i . loop else 2 begin dup . 1 - dup 0<> not until drop then', ['i64']);
const encodedFlow = compiler.exportTemplate(flowHandle);
compiler.release(flowHandle);

for (const {Batch, module} of [baseline, safe, simd]) {
  const client = new Batch(module);
  const edit = (at, value) => {
    const copy = encoded.slice();
    copy[at] = value;
    return copy;
  };
  for (const malformed of [encoded.subarray(0,-1), edit(3,1), edit(4,0), edit(6,65), edit(7,16),
    edit(8,9), edit(9,255), edit(19,1), edit(27,5), edit(28,1)]) {
    assert.throws(() => client.installTemplate(malformed), {code:'invalid_template'});
  }
  const nonfinite = compiler.exportTemplate(compiler.compile('0.5'));
  new DataView(nonfinite.buffer).setFloat64(9, Infinity, true);
  assert.throws(() => client.installTemplate(nonfinite), {code:'invalid_template'});

  const control = client.installTemplate(encodedFlow);
  client.bind(control, [-1n]);
  assert.deepEqual(client.run(), [1n,2n]);
  client.bind(control, [0n]);
  assert.deepEqual(client.run(), [2n,1n]);
  client.release(control);
  const controls = Array.from({length: (encodedFlow.length - 9) / 9}, (_, i) => 9 + i * 9)
    .filter(offset => encodedFlow[offset] === 6);
  assert(controls.length >= 7);
  const badControl = encodedFlow.slice();
  badControl[controls[0] + 8] = 1;
  assert.throws(() => client.installTemplate(badControl), {code:'invalid_template'});
  const missingElse = encodedFlow.slice();
  const elseAt = controls[4];
  assert.equal(missingElse[elseAt + 1], 3);
  missingElse.fill(0, elseAt, elseAt + 9);
  assert.throws(() => client.installTemplate(missingElse), {code:'invalid_template'});

  const slots = Array.from({length:8}, () => client.installTemplate(encoded));
  assert.throws(() => client.installTemplate(encoded), {code:'storage_full'});
  const program = slots[0];
  assert.deepEqual(client.exportTemplate(program), encoded);
  for (const count of [0n, 1n, 11n]) {
    client.bind(program, [count]);
    assert.deepEqual(client.run(), [2 * Number(count) - 0.125]);
  }
  client.release(program);
  const replacement = client.installTemplate(encoded);
  assert.throws(() => client.exportTemplate(program), {code:'invalid_handle'});
  client.bind(replacement, [17n]);
  assert.deepEqual(client.run(), [33.875]);
}

await assert.rejects(TemplatePool.create(simd.module, '1', [], {workers:0}), RangeError);
await assert.rejects(TemplatePool.create(simd.module, 'end'), {code:'syntax'});
const source = readFileSync(new URL('../integration/covariance.forth', import.meta.url), 'utf8');
const paths = createCovariancePaths(baseline.module, simd.module, baseline.Batch, source);
const pool = await TemplatePool.create(simd.module, source, forecastSchema, {workers:3});
try {
  const inputs = [8,32,16,24,32,3,4,2,32,8].map((size,id) => fixture(size,id));
  const jobs = inputs.map(forecastJob);
  const expected = inputs.map(input => {
    const {variance, likelihood, covariance} = paths.native(input);
    return {values:[variance, likelihood], output:covariance};
  });
  assert.deepEqual(await pool.run([]), []);
  await assert.rejects(pool.run(new Array(257)), RangeError);
  const first = pool.run(jobs);
  await assert.rejects(pool.run(jobs), /already running/);
  assert.deepEqual(await first, expected);
  const bad = jobs.slice();
  bad[4] = {...jobs[4], args:[]};
  await assert.rejects(pool.run(bad), error => error instanceof TemplateJobError &&
    error.jobIndex === 4 && error.code === 'arity');
  bad[4] = {args:jobs[4].args};
  await assert.rejects(pool.run(bad), {jobIndex:4, code:'matrix_bounds'});
  const final = pool.run(jobs.slice().reverse());
  const closed = pool.close();
  assert.equal(pool.close(), closed);
  assert.deepEqual(await final, expected.slice().reverse());
  await closed;
  await assert.rejects(pool.run(jobs), /closed/);
} finally {
  await pool.close();
  paths.release();
}

const rngSource = 'csprng prng fadd f. prng f.';
const halfPool = await TemplatePool.create(simd.module, 'bf16 stacktypes $0 1.0 fadd f. $0 f.', ['bf16'], {workers:2});
try {
  const value = bits => ({kind:'bf16', bits});
  const jobs = [{args:[value(0x3f80n)]}, {args:[value(0x4000n)]}];
  assert.deepEqual((await halfPool.run(jobs)).map(result => result.values),
    [[value(0x4000n),value(0x3f80n)], [value(0x4040n),value(0x4000n)]]);
} finally {
  await halfPool.close();
}
const widePool = await TemplatePool.create(simd.module, 'b128 stacktypes $0 1.0 fsub f. $0 f.', ['b128'], {workers:2});
try {
  const value = bits => ({kind:'b128', bits});
  const one = 0x3fffn << 112n;
  const epsilon = 0x3f8fn << 112n;
  const jobs = [{args:[value(one + 1n)]}, {args:[value(one + 2n)]}];
  assert.deepEqual((await widePool.run(jobs)).map(result => result.values),
    [[value(epsilon),value(one + 1n)], [value(epsilon + (1n << 112n)),value(one + 2n)]]);
} finally {
  await widePool.close();
}
const typedPool = await TemplatePool.create(simd.module, 'u32 f32 stacktypes $0 1 + . $1 1.0 fadd f.',
  ['u32', 'f32'], {workers:2});
try {
  const jobs = [{args:[1n, 16777216]}, {args:[4294967294n, -1]}];
  assert.deepEqual((await typedPool.run(jobs)).map(result => result.values), [[2n, 16777216], [4294967295n, 0]]);
} finally {
  await typedPool.close();
}
const replay = await TemplatePool.create(simd.module, rngSource, [], {workers:3});
try {
  const secureSeed = new Uint8Array(32).fill(71);
  // Each draw depends on the logical stream, independent of which worker runs it.
  const inputs = Array.from({length:13}, (_, i) => ({seed:7n, stream:BigInt(i), secureSeed}));
  const rng = new baseline.Batch(baseline.module);
  rng.bind(rng.compile(rngSource));
  const expected = inputs.map(options => ({values:rng.run(options), output:new Float64Array()}));
  assert.equal(new Set(expected.map(result => result.values[0])).size, inputs.length);
  assert.deepEqual(await replay.run(inputs), expected);
  assert.deepEqual(await replay.run(inputs.slice(4)), expected.slice(4));
} finally {
  await replay.close();
}

const stacks = await TemplatePool.create(simd.module,
  '$0 repeat 0.0 end $1 repeat 0 end drop $2 repeat drop end $0 repeat fdrop end 7 .',
  ['i64', 'i64', 'i64'], {workers:2});
const value = n => ({values:[n], output:new Float64Array()});
try {
  // Fill both stacks simultaneously, then drop an integer to make room for
  // the next loop counter. The third argument is the remaining integer count.
  const full = {args:[256n, 256n, 255n]};
  assert.deepEqual(await stacks.run([full, {args:[1n, 1n, 0n]}]), [value(7n), value(7n)]);
  for (const args of [[256n, 257n, 256n], [257n, 1n, 0n]]) {
    await assert.rejects(stacks.run([full, {args}]), {jobIndex:1, code:'overflow'});
  }
  assert.deepEqual(await stacks.run([full]), [value(7n)]);
} finally {
  await stacks.close();
}

const loops = await TemplatePool.create(simd.module, '$0 repeat $1 repeat end end 1 .', ['i64', 'i64'], {workers:2});
try {
  const valid = [{args:[0n, 65537n]}, {args:[1n, 65536n]}, {args:[1000n, 996n]}];
  assert.deepEqual(await loops.run(valid), [value(1n), value(1n), value(1n)]);
  for (const count of [-1n, 65537n]) {
    await assert.rejects(loops.run([{args:[1n, count]}]), {jobIndex:0, code:'loop_limit'});
  }
  await assert.rejects(loops.run([valid[0], {args:[1000n, 997n]}]), {jobIndex:1, code:'work_limit'});
  assert.deepEqual(await loops.run(valid), [value(1n), value(1n), value(1n)]);
} finally {
  await loops.close();
}

const bankers = await TemplatePool.create(simd.module,
  'nearest_even integer_rounding : rounded ( a b -- q ) div ; $0 $1 rounded .', ['i64', 'i64'], {workers:2});
try {
  const jobs = [{args:[7n, 2n]}, {args:[-7n, 2n]}, {args:[9n, 2n]}];
  assert.deepEqual(await bankers.run(jobs), [value(4n), value(-4n), value(4n)]);
} finally {
  await bankers.close();
}
console.log('Compiled template validation, ordered worker results, and job isolation agree');
