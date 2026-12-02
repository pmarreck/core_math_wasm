import assert from 'node:assert/strict';
import {loadProduct, loadTemplatePool} from '../integration/product.mjs';

const [baselinePath, safePath, simdPath] = process.argv.slice(2);
const [baseline, safe, simd, {TemplatePool}] = await Promise.all([
  ...[baselinePath, safePath, simdPath].map(loadProduct), loadTemplatePool(simdPath),
]);
const source = String.raw`": ; ( ) {0} $63 cr_sinf \n\t\"\\\0" echo >&2 "雪🙂" Echo fd1 37 .`;
const expected = Buffer.from(': ; ( ) {0} $63 cr_sinf \n\t"\\\0');
const compiler = new baseline.Batch(baseline.module);
const template = compiler.exportTemplate(compiler.compile(source));

for (const {Batch, module} of [baseline, safe, simd]) {
  const batch = new Batch(module);
  const handle = batch.installTemplate(template);
  batch.bind(handle);
  assert.deepEqual(batch.run(), [37n]);
  assert.deepEqual(Buffer.from(batch.byteOutput().stdout), expected);
  assert.deepEqual(Buffer.from(batch.byteOutput().stderr), Buffer.from('雪🙂'));
  batch.bind(handle);
  assert.equal(batch.byteOutput(), undefined);
  batch.release(handle);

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

const pool = await TemplatePool.create(simd.module, '$0 if "out" echo else fd2 "err" echo then', ['i64'], {workers:2});
try {
  const results = await pool.run([{args:[-1n]}, {args:[0n]}, {args:[-1n]}]);
  assert.deepEqual(results.map(result => [Buffer.from(result.stdout ?? []).toString(), Buffer.from(result.stderr ?? []).toString()]),
    [['out',''], ['', 'err'], ['out','']]);
} finally {
  await pool.close();
}
console.log('Worth verifies literal layout, Unicode streams, binary limits, reset, and worker transport');
