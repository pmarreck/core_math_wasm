import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {loadProduct} from '../integration/product.mjs';

const [oracle,native,...roots] = process.argv.slice(2);
const modules = roots.map(root => new WebAssembly.Module(readFileSync(join(root,'lib/core-math.wasm'))));
const packages = modules.map(module => new WebAssembly.Instance(module).exports);
const formats = [
  {kind:'b16',symbol:'cr_sqrtf16',infinity:0x7c00,quiet:0x7e00},
  {kind:'bf16',symbol:'cr_sqrt_bf16',infinity:0x7f80,quiet:0x7fc0},
];

for (const {kind,symbol,infinity,quiet} of formats) {
  const oracleResult = spawnSync(oracle,['--sqrt16',kind]);
  assert.ifError(oracleResult.error);
  assert.equal(oracleResult.status,0,oracleResult.stderr.toString());
  assert.equal(oracleResult.stdout.length,65536*2);
  function compare(input,actual) {
    const expected = oracleResult.stdout.readUInt16LE(input*2);
    const valid = (expected & 0x7fff) > infinity ?
      (actual & quiet) === quiet && actual <= 65535 : actual === expected;
    if (!valid) assert.equal(actual,expected,`${symbol}(0x${input.toString(16)})`);
  }
  const input = Buffer.alloc(65536*2);
  for (let bits=0; bits<65536; ++bits) input.writeUInt16LE(bits,bits*2);
  const nativeResult = spawnSync(native,['nearest_even',symbol],{input});
  assert.ifError(nativeResult.error);
  assert.equal(nativeResult.status,0,nativeResult.stderr.toString());
  assert.equal(nativeResult.stdout.length,input.length);
  for (let bits=0; bits<65536; ++bits) compare(bits,nativeResult.stdout.readUInt16LE(bits*2));
  for (const wasm of packages) {
    const sqrt = wasm[symbol];
    for (let bits=0; bits<65536; ++bits) compare(bits,sqrt(bits));
    assert.equal(sqrt(0xffff0000),0,'only the low 16 input bits are used');
  }
  for (const root of roots.slice(-3)) {
    const {Batch,module} = await loadProduct(root);
    const batch = new Batch(module);
    const handle = batch.compile(`${kind} stacktypes $0 sqrt f.`,[kind]);
    for (const bits of [0,1,0x2000,0x3c00,0x4000,0x8000,0x8001,infinity,infinity+1,quiet,0xffff]) {
      batch.bind(handle,[{kind,bits:BigInt(bits)}]);
      const results = batch.run();
      assert.equal(results.length,1);
      assert.equal(results[0].kind,kind);
      compare(bits,Number(results[0].bits));
    }
    batch.release(handle);
  }
  console.log(`${symbol} matched native CORE-MATH and MPFR on all 65,536 input encodings across ${roots.length} Wasm builds`);
}
