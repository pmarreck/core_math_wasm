import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createReadStream, readFileSync} from 'node:fs';
import {basename, dirname, join} from 'node:path';
import {createInterface} from 'node:readline';
import {rawBinary64} from './raw-binary64.mjs';

const [product, upstream, oracle, adapterPath, ...requested] = process.argv.slice(2);
const manifest = JSON.parse(readFileSync(join(product, 'share/core-math/kernels.json')));
const binaryCorpora = new Set(['atan2','atan2pi','hypot','pow']);
const available = manifest.filter(k => k.precision === 'binary64' && ((k.arity ?? 1) === 1 || binaryCorpora.has(k.mpfr)));
if (requested.length === 0 || requested.some(name => !available.some(k => k.symbol === name))) {
  console.error('Usage: check-upstream-binary64 KERNEL [KERNEL ...]');
  console.error(`Available kernels: ${available.map(k => k.symbol).join(' ')}`);
  process.exit(2);
}
const code = readFileSync(join(product, 'lib/core-math.wasm'));
const wasm = new WebAssembly.Instance(new WebAssembly.Module(code)).exports;
const adapter = new WebAssembly.Module(readFileSync(adapterPath));
const bits = new DataView(new ArrayBuffer(8));
const isNaN = value => (value & 0x7fffffffffffffffn) > 0x7ff0000000000000n;
const equivalent = (a,b) => a === b || (isNaN(a) && isNaN(b));

async function corpusRows(file) {
  let rows = 0;
  for await (const line of createInterface({input:createReadStream(file),crlfDelay:Infinity})) {
    if (/^[^#\s]/u.test(line.trimStart())) rows++;
  }
  return rows;
}

async function check(kernel) {
  const dir = join(upstream, dirname(kernel.source));
  const operation = basename(dir);
  const path = join(dir, `${operation}.wc`);
  const header = readFileSync(join(dir, 'function_under_test.h'), 'utf8');
  const directives = [...header.matchAll(/^#define (WORST_\w+)/gm)].map(match => match[1]);
  const binary = binaryCorpora.has(operation);
  const callBinary = binary ? rawBinary64(adapter, wasm[kernel.symbol]) : null;
  if (operation === 'pow') {
    assert.deepEqual(directives, []);
  } else if (binary) {
    assert.deepEqual(directives.sort(), ['WORST_SWAP', 'WORST_SYMMETRIC_X', 'WORST_SYMMETRIC_Y']);
    if (operation === 'atan2' || operation === 'atan2pi') assert.match(header, /^#define EXCHANGE_X_Y\b/mu);
  } else {
    assert(directives.every(directive => directive === 'WORST_SYMMETRIC'), `${kernel.symbol} has unsupported corpus directives`);
  }
  const mirror = directives.includes('WORST_SYMMETRIC');
  const pair = kernel.results === 2;
  const offset = pair ? wasm.cm_sincos64_buffer() : 0;
  const pairView = pair ? new DataView(wasm.memory.buffer, offset, 16) : null;
  const upstreamRows = await corpusRows(path);
  const args = binary ? [`--full-${operation}`, path] : ['--full-unary64', operation, path, ...(mirror ? ['--mirror'] : [])];
  const child = spawn(oracle, args, {stdio:['ignore','pipe','inherit']});
  const completed = new Promise(resolve => {
    child.once('error', resolve);
    child.once('close', resolve);
  });
  let rows = 0, failures = 0, first;
  for await (const line of createInterface({input:child.stdout,crlfDelay:Infinity})) {
    ++rows;
    const [input, second, third] = line.split(' ').map(text => BigInt(`0x${text}`));
    const wanted = binary ? third : second;
    bits.setBigUint64(0,input,true);
    const value = bits.getFloat64(0,true);
    if (pair) wasm[kernel.symbol](value,offset,offset+8);
    else if (!binary) bits.setFloat64(0,wasm[kernel.symbol](value),true);
    const actual = callBinary ? callBinary(input, second) : (pairView ?? bits).getBigUint64(0,true);
    if (!equivalent(actual,wanted) || (pair && !equivalent(pairView.getBigUint64(8,true),third))) {
      ++failures;
      first ??= line;
    }
  }
  assert.equal(await completed, 0, `${kernel.symbol} MPFR process`);
  const corpusCases = operation === 'pow' ? 256 + upstreamRows :
    operation === 'atan2pi' ? 256 + 8 * upstreamRows :
    binary ? 8 * upstreamRows : 78 + (mirror ? 2 : 1) * upstreamRows;
  assert.equal(rows, corpusCases + 4096, `${kernel.symbol} corpus coverage`);
  assert.equal(failures, 0, `${kernel.symbol} disagreed with MPFR, first input and expected results: ${first}`);
  console.log(`${kernel.symbol} matched MPFR on ${rows} inputs, including every upstream row and its declared symmetries`);
}

for (const name of requested) await check(available.find(k => k.symbol === name));
