import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [fast,safe,broken,oracle,upstream,batch,lang,langSafe,langSimd,cli,nativeReference,atan2Vectors,unary64Vectors,roundingGuardControl,hypotVectors,rawBinary64,powVectors] = process.argv.slice(2);
const start = process.hrtime.bigint();
const kernels = JSON.parse(readFileSync(new URL('../kernels.json', import.meta.url)));
const candidates = kernels.filter(k => k.precision === 'binary32');
const vectors = spawnSync(oracle, [upstream, ...candidates.flatMap(k => [k.symbol,k.mpfr,k.source])], {maxBuffer:16*1024*1024});
assert.ifError(vectors.error);
assert.equal(vectors.status, 0, vectors.stderr.toString());
assert(vectors.stdout.length > 1000, 'independent oracle must emit actual cases');
const spans = [{name:'scalar-mpfr-vectors',passed:true,milliseconds:Number(process.hrtime.bigint()-start)/1e6}];
let failed = false;
const checks = [
  ['ReleaseFast','verify.mjs',[`${fast}/lib/core-math.wasm`]],
  ['ReleaseSafe','verify.mjs',[`${safe}/lib/core-math.wasm`]],
  ['unfused-control','verify.mjs',[`${broken}/lib/core-math.wasm`,'broken']],
  ['scalar-rounding-reference','native-rounding.mjs',[`${fast}/lib/core-math.wasm`,nativeReference,oracle,upstream]],
  ['binary64-kernels','binary64.mjs',[atan2Vectors,unary64Vectors,nativeReference,upstream,fast,safe,broken,lang,langSafe,langSimd,roundingGuardControl,hypotVectors,rawBinary64,powVectors]],
  ['structure-and-wasmtime','structure.mjs',[fast]],
  ['bounded-batch-fixture','batch.mjs',[`${fast}/lib/core-math.wasm`,batch]],
  ...[lang,langSafe,langSimd].flatMap((product,i) => [
    [`language-${i}`,'language-math.mjs',[product,...(i === 2 ? ['simd'] : [])]],
    [`language-kernels-${i}`,'verify.mjs',[`${product}/lib/core-math.wasm`,'batch']],
  ]),
  ['benchmark-paths','benchmark.mjs',[lang,langSimd]],
  ['node-typescript','typescript-consumer.mjs',[lang,langSafe,langSimd]],
  ['covariance-program','covariance.mjs',[lang,langSimd]],
  ['widened-integer-division','scaled.mjs',[langSafe]],
  ['template-workers','template-pool.mjs',[lang,langSafe,langSimd]],
  ['rotation-3d','rotation.mjs',[lang,langSimd]],
  ['expression-packing','packing.mjs',[lang,langSimd]],
  ['cli-contract','cli.mjs',[cli]],
];

// The native/MPFR numeric sweeps use separate processes and artifacts. Finish
// both before timing any of the benchmark paths later in this suite.
const concurrent = new Set(['scalar-rounding-reference', 'binary64-kernels']);
await Promise.all(checks.filter(([name]) => concurrent.has(name)).map(([name, script, args]) =>
  new Promise(resolve => {
    const before = process.hrtime.bigint();
    const child = spawn(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), ...args], {stdio:'inherit'});
    child.on('error', error => console.error(`${name}:`, error));
    child.on('close', code => {
      const passed = code === 0;
      if (!passed) failed = true;
      spans.push({name,passed,milliseconds:Number(process.hrtime.bigint()-before)/1e6});
      resolve();
    });
  })));

for (const [name,script,args] of checks) {
  if (concurrent.has(name)) continue;
  const before = process.hrtime.bigint();
  // A loop regression must fail the threaded case even if a worker never replies.
  const timeout = name === 'template-workers' ? 15000 : undefined;
  const checkScalar = script === 'verify.mjs';
  const child = spawnSync(process.execPath,[fileURLToPath(new URL(script,import.meta.url)),...args],{
    stdio:[checkScalar ? 'pipe' : 'inherit','inherit','inherit'],
    input:checkScalar ? vectors.stdout : undefined,
    timeout,
  });
  if (child.error) console.error(`${name}:`, child.error);
  const passed = child.status === 0 && !child.error;
  if (!passed) failed = true;
  spans.push({name,passed,milliseconds:Number(process.hrtime.bigint()-before)/1e6});
}
const milliseconds = Number(process.hrtime.bigint()-start)/1e6;
console.log(JSON.stringify({fresh:true,passed:!failed,milliseconds,spans}));
if (milliseconds > 5000) console.error('Test execution exceeded the 5s budget; timings require investigation.');
process.exitCode = failed ? 1 : 0;
