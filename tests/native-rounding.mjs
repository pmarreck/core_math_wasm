import assert from 'node:assert/strict';
import {execFile, spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {promisify} from 'node:util';
import {assertQuietNaNs, rawF32} from './raw-f32.mjs';

const [modulePath, nativeReference, oracle, upstream, productError] = process.argv.slice(2);
const kernels = JSON.parse(readFileSync(new URL('../kernels.json', import.meta.url)))
  .filter(k => k.precision === 'binary32' && (k.arity ?? 1) === 1 && (k.results ?? 1) === 1);
const wasm = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(modulePath)), {}).exports;
const symbols = kernels.map(k => k.symbol);
const raw = rawF32(wasm, symbols);

function run(command, args, options) {
  const result = spawnSync(command, args, {maxBuffer:16*1024*1024, ...options});
  assert.ifError(result.error);
  assert.equal(result.status, 0, String(result.stderr));
  return result.stdout;
}

const isNaNBits = u => (u & 0x7fffffff) > 0x7f800000;
const equivalent = (a, b) => a === b || (isNaNBits(a) && isNaNBits(b));
const nearest = new Map();
const directions = ['nearest_even', 'downward', 'upward', 'toward_zero'];
const args = [upstream, ...kernels.flatMap(k => [k.symbol, k.mpfr, k.source])];
const generate = promisify(execFile);
const references = await Promise.all(directions.map(async mode => {
  const {stdout} = await generate(oracle, ['--round-scalar', mode, ...args], {maxBuffer:16*1024*1024});
  return [mode, stdout];
}));
let passed = 0;
for (const [mode, reference] of references) {
  const vectors = new Map(kernels.map(k => [k.symbol, []]));
  for (const line of reference.trim().split('\n')) {
    const [symbol, input, expected] = line.split(' ');
    vectors.get(symbol).push([Number.parseInt(input, 16), Number.parseInt(expected, 16)]);
  }
  let differences = 0;
  for (const [symbol, values] of vectors) {
    assert(values.length > 4096, `${mode}: empty corpus for ${symbol}`);
    const input = Buffer.alloc(values.length * 4);
    values.forEach(([pattern], i) => input.writeUInt32LE(pattern, i * 4));
    const output = run(nativeReference, [mode, symbol], {input});
    assert.equal(output.length, input.length);
    const previous = nearest.get(symbol);
    if (mode === 'nearest_even') nearest.set(symbol, {values, output});
    else assert.equal(values.length, previous.values.length);
    for (const [i, [pattern, expected]] of values.entries()) {
      const actual = output.readUInt32LE(i * 4);
      if (!equivalent(actual, expected)) {
        assert.fail(`${mode} ${symbol}(${pattern.toString(16)}): got ${actual.toString(16)}, expected ${expected.toString(16)}`);
      }
      if (mode === 'nearest_even') {
        if (!equivalent(raw[symbol](pattern) >>> 0, actual)) {
          assert.fail(`Wasm nearest-even mismatch for ${symbol}(${pattern.toString(16)})`);
        }
      } else {
        assert.equal(pattern, previous.values[i][0]);
        if (!equivalent(actual, previous.output.readUInt32LE(i * 4))) ++differences;
      }
      ++passed;
    }
  }
  if (mode !== 'nearest_even') assert(differences > 0, `${mode} must differ from nearest-even on real cases`);
}

const witness = Buffer.alloc(4);
witness.writeUInt32LE(0x30800000);
assert.equal(run(nativeReference, ['downward', 'cr_sinf'], {input:witness}).readUInt32LE(), 0x307fffff);
console.log(`${passed} native CORE-MATH comparisons against MPFR across all four rounding modes; Wasm checked at nearest-even`);
console.log(`${assertQuietNaNs(raw, symbols)} signaling binary32 NaNs quieted by the packaged Wasm across all selected unary kernels`);
process.stdout.write(run(productError,[]));
