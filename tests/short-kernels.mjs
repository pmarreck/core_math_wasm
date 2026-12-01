import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {loadProduct} from '../integration/product.mjs';

const [oracle,native,...roots] = process.argv.slice(2);
const modules = roots.map(root => new WebAssembly.Module(readFileSync(join(root,'lib/core-math.wasm'))));
const packages = modules.map(module => new WebAssembly.Instance(module).exports);
const batches = await Promise.all(roots.slice(-3).map(async root => {
  const {Batch,module} = await loadProduct(root);
  return new Batch(module);
}));
const formats = {
  binary16:{kind:'b16',infinity:0x7c00,quiet:0x7e00},
  binaryb16:{kind:'bf16',infinity:0x7f80,quiet:0x7fc0},
};
const kernels = JSON.parse(readFileSync(new URL('../kernels.json',import.meta.url)));
const input = Buffer.alloc(65536*2);
for (let bits=0; bits<65536; ++bits) input.writeUInt16LE(bits,bits*2);

for (const {symbol,mpfr,precision,arity=1,results=1} of kernels) {
  if (!(precision in formats) || arity !== 1 || results !== 1) continue;
  const {kind,infinity,quiet} = formats[precision];
  const oracleResult = spawnSync(oracle,['--short-unary',kind,mpfr]);
  assert.ifError(oracleResult.error);
  assert.equal(oracleResult.status,0,oracleResult.stderr.toString());
  assert.equal(oracleResult.stdout.length,65536*2);
  function compare(input,actual) {
    const expected = oracleResult.stdout.readUInt16LE(input*2);
    const valid = (expected & 0x7fff) > infinity ?
      (actual & quiet) === quiet && actual <= 65535 : actual === expected;
    if (!valid) assert.equal(actual,expected,`${symbol}(0x${input.toString(16)})`);
  }
  const nativeResult = spawnSync(native,['nearest_even',symbol],{input});
  assert.ifError(nativeResult.error);
  assert.equal(nativeResult.status,0,nativeResult.stderr.toString());
  assert.equal(nativeResult.stdout.length,input.length);
  for (let bits=0; bits<65536; ++bits) compare(bits,nativeResult.stdout.readUInt16LE(bits*2));
  for (const wasm of packages) {
    const unary = wasm[symbol];
    for (let bits=0; bits<65536; ++bits) compare(bits,unary(bits));
    compare(0,unary(0xffff0000));
  }
  for (const batch of batches) {
    const handle = batch.compile(`${kind} stacktypes $0 ${mpfr} f.`,[kind]);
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
