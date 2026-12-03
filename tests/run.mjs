import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {availableParallelism} from 'node:os';

const [fast,safe,broken,oracle,upstream,batch,lang,langSafe,langSimd,cli,nativeReference,atan2Vectors,unary64Vectors,roundingGuardControl,hypotVectors,rawBinary64,powVectors,productError,atan2piVectors,binary128Vectors,binary80Vectors,selectedPatrol,selectedPrecision,cRounding,languageCRounding,languageSelected,language3d,language3dSimd,languageWorld,languageWorldSimd] = process.argv.slice(2);
const start = process.hrtime.bigint();
const kernels = JSON.parse(readFileSync(new URL('../kernels.json', import.meta.url)));
const candidates = kernels.filter(k => k.precision === 'binary32' && (k.arity ?? 1) === 1 && (k.results ?? 1) === 1);
const vectors = spawnSync(oracle, [upstream, ...candidates.flatMap(k => [k.symbol,k.mpfr,k.source])], {maxBuffer:16*1024*1024});
assert.ifError(vectors.error);
assert.equal(vectors.status, 0, vectors.stderr.toString());
assert(vectors.stdout.length > 1000, 'independent oracle must emit actual cases');
const spans = [{name:'scalar-mpfr-vectors',passed:true,milliseconds:Number(process.hrtime.bigint()-start)/1e6}];
let failed = false;
const shortGroups = 3;
const checks = [
  ['ReleaseFast','verify.mjs',[`${fast}/lib/core-math.wasm`]],
  ['ReleaseSafe','verify.mjs',[`${safe}/lib/core-math.wasm`]],
  ['unfused-control','verify.mjs',[`${broken}/lib/core-math.wasm`,'broken']],
  ['scalar-rounding-reference','native-rounding.mjs',[`${fast}/lib/core-math.wasm`,nativeReference,oracle,upstream,productError]],
  ['binary32-shaped-kernels','binary32-shaped.mjs',[upstream,oracle,nativeReference,'sample',fast,safe,broken,lang,langSafe,langSimd]],
  ...['binary16','binaryb16'].flatMap(precision =>
    Array.from({length:shortGroups},(_,group) => [
      `${precision}-kernels-${group}`,'short-kernels.mjs',
      [precision,String(group),String(shortGroups),oracle,nativeReference,upstream,fast,safe,broken,lang,langSafe,langSimd],
    ])),
  ['binary64-kernels','binary64.mjs',[atan2Vectors,unary64Vectors,nativeReference,upstream,fast,safe,broken,lang,langSafe,langSimd,roundingGuardControl,hypotVectors,rawBinary64,powVectors,atan2piVectors]],
  ['binary128-kernels','binary128.mjs',['sample',upstream,binary128Vectors,nativeReference,fast,safe,broken,lang,langSafe,langSimd]],
  ['binary80-kernels','binary80.mjs',['sample',upstream,binary80Vectors,nativeReference,fast,safe,broken,lang,langSafe,langSimd]],
  ['structure-and-wasmtime','structure.mjs',[fast]],
  ['source-selected-scalar','selected-package.mjs',[fast,selectedPatrol,selectedPrecision]],
  ['batch-providers','batch-providers.mjs',[langSimd,languageCRounding,languageSelected,cRounding,language3d,language3dSimd,languageWorld,languageWorldSimd]],
  ['qualified-kernels','qualified-kernels.mjs',[fast,lang,langSimd,languageSelected]],
  ['worth-text','worth.mjs',[lang,langSafe,langSimd]],
  ['worth-format','worth-format.mjs',[langSafe,langSimd]],
  ['batch-simd-loader','batch-loader.mjs',[lang,langSimd]],
  ['standalone-c-rounding','c-rounding.mjs',[cRounding,nativeReference,oracle,upstream,'sample']],
  ['c-rounding-binary32-kernels','c-rounding-kernels.mjs',[cRounding,nativeReference,oracle,upstream,'sample']],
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
  ['expression-packing','packing.mjs',[lang,langSimd,languageCRounding]],
  ['cli-contract','cli.mjs',[cli]],
];

function runCheck([name,script,args]) {
  return new Promise(resolve => {
    const before = process.hrtime.bigint();
    const verify = script === 'verify.mjs';
    // Fail the threaded case even if a worker never replies.
    const timeout = name === 'template-workers' ? 15000 : undefined;
    const child = spawn(process.execPath,[fileURLToPath(new URL(script, import.meta.url)),...args],{
      stdio:[verify ? 'pipe' : 'inherit','inherit','inherit'],
      timeout,
    });
    let childFailed = false;
    function report(error) {
      childFailed = true;
      console.error(`${name}:`,error);
    }
    child.on('error',report);
    if (verify && child.stdin) {
      child.stdin.on('error',report);
      child.stdin.end(vectors.stdout);
    }
    child.on('close',(code,signal) => {
      if (signal) report(`terminated by ${signal}`);
      const passed = code === 0 && !childFailed;
      failed ||= !passed;
      spans.push({name,passed,milliseconds:Number(process.hrtime.bigint()-before)/1e6});
      resolve();
    });
  });
}

// Run measured paths after the other checks. Correctness cases have independent state.
const correctness = checks.filter(([name]) => name !== 'benchmark-paths');
let next = 0;
async function runCorrectness() {
  while (next < correctness.length) await runCheck(correctness[next++]);
}
await Promise.all(Array.from({length:Math.min(8, availableParallelism())},runCorrectness));
await runCheck(checks.find(([name]) => name === 'benchmark-paths'));
const milliseconds = Number(process.hrtime.bigint()-start)/1e6;
console.log(JSON.stringify({fresh:true,passed:!failed,milliseconds,spans}));
if (milliseconds > 5000) console.error('Test execution exceeded the 5s budget; timings require investigation.');
process.exitCode = failed ? 1 : 0;
