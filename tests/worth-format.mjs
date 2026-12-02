import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadProduct} from '../integration/product.mjs';

const [baselinePath, simdPath] = process.argv.slice(2);
const [base, simd] = await Promise.all([baselinePath, simdPath].map(loadProduct));
const source = 'utf16 textmode auto_bom "A🙂" . . . .';
const compiler = new base.Batch(base.module);
const template = compiler.exportTemplate(compiler.compile(source));
for (const {Batch, module} of [base, simd]) {
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  const client = new Batch(module);
  const handle = client.installTemplate(template);
  assert.equal(client.programTextMode(handle), 'utf16');
  client.bind(handle);
  assert.deepEqual(client.run(), [8n, 0xfeffn, 65n, 0x1f642n]);
  client.release(handle);
  function run(source, code) {
    const program = client.compile(source);
    try {
      client.bind(program);
      if (code) assert.throws(() => client.run(), {code});
      else return client.run();
    } finally {
      client.release(program);
    }
  }
  assert.deepEqual(run('bom "" .'), [0n]);
  assert.deepEqual(run('utf16 textmode bom . "" .'), [0xfeffn, 0n]);
  assert.deepEqual(run('utf16 textmode auto_bom "" . .'), [2n, 0xfeffn]);
  assert.deepEqual(run('utf16 textmode "雪🙂" . . .'), [6n, 38634n, 0x1f642n]);
  assert.deepEqual(run('utf16 textmode 128578 4 echo'), []);
  assert.deepEqual(Buffer.from(client.byteOutput().stdout), Buffer.from('🙂', 'utf16le'));
  run('utf16 textmode 128578 2 echo', 'echo_length');

  assert.deepEqual(run('456 23 2.5 "%04d %.2f %#x %%" printf . . f.'), [23n,456n,2.5]);
  assert.equal(Buffer.from(client.byteOutput().stdout).toString(), '0023 2.50 0x1c8 %');
  assert.deepEqual(run('utf16 textmode 2026 "雪🙂" "year %s %d\n" wprintf echo .'), [2026n]);
  assert.deepEqual(Buffer.from(client.byteOutput().stdout), Buffer.from('year 雪🙂 2026\n雪🙂', 'utf16le'));
  assert.deepEqual(run('utf16 textmode auto_bom "x" wprintf'), []);
  assert.deepEqual(Buffer.from(client.byteOutput().stdout), Buffer.from('\uFEFFx', 'utf16le'));
  assert.deepEqual(run('2 7 1.25 "%*.*f" printf drop drop f.'), [1.25]);
  assert.equal(Buffer.from(client.byteOutput().stdout).toString(), '   1.25');
  run('0.000001 "%.1e" printf f.');
  assert.equal(Buffer.from(client.byteOutput().stdout).toString(), '1.0e-06');
  run('b128 stacktypes 1.25 "%.4g" printf f.');
  assert.equal(Buffer.from(client.byteOutput().stdout).toString(), '1.25');
  run('2.675 0.1 "%.20f %.2f" printf fdrop fdrop');
  assert.equal(Buffer.from(client.byteOutput().stdout).toString(), '0.10000000000000000555 2.67');
  run('128578 "%c" printf .');
  assert.equal(Buffer.from(client.byteOutput().stdout).toString(), '🙂');
  run('"" "%s" printf drop');
  assert.equal(client.byteOutput(), undefined);
  run('"%d" printf', 'underflow');
  run('"prefix%n" printf', 'format_syntax');
  assert.equal(client.byteOutput(), undefined);
  run('4 "%257d" printf .', 'format_limit');
  run('"x" wprintf', 'text_mode');
  run('utf16 textmode "x" printf', 'text_mode');
  run('utf16 textmode 2 0 output_limits 123 "%d" wprintf .', 'echo_limit');
  run('utf16 textmode 2 0 output_limits 55296 2 echo', 'invalid_string');
  run('utf16 textmode 2 0 output_limits 5 "%d" wprintf .');
  assert.deepEqual(Buffer.from(client.byteOutput().stdout), Buffer.from('5', 'utf16le'));
  const constrained = client.compile('2 0 output_limits "abc" echo');
  const encoded = client.exportTemplate(constrained);
  const copied = client.installTemplate(encoded);
  client.bind(copied);
  assert.throws(() => client.run(), {code:'echo_limit'});
  encoded[encoded.length - 1] = 255;
  assert.throws(() => client.installTemplate(encoded), {code:'invalid_template'});
  client.release(copied);
  client.release(constrained);
}

const program = readFileSync(new URL('../examples/utf16-bottles.worth', import.meta.url), 'utf8');
const client = new simd.Batch(simd.module);
client.bind(client.compile(program));
assert.deepEqual(client.run(), []);
const verses = Array.from({length:99}, (_, i) => {
  const n = 198 - i * 2;
  return `${n} bytes of utf16LE on the stack, ${n} bytes of utf16LE.\nTake one down, echo it out, ${n - 2} bytes of utf16LE on the stack.\n\n`;
}).join('');
assert.deepEqual(Buffer.from(client.byteOutput().stdout), Buffer.from('\uFEFF' + verses, 'utf16le'));
console.log('Worth format and UTF-16 output match exact expected bytes across both Wasm profiles and all 99 verses');
