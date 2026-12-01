import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const [fast,safe,broken,oracle,upstream,batch,lang,langSafe,langSimd,cli,nativeReference,atan2Vectors] = process.argv.slice(2);
const start = process.hrtime.bigint();
const spans = [];
let failed = false;
for (const [name,script,args] of [
  ['ReleaseFast','verify.mjs',[`${fast}/lib/core-math.wasm`,oracle,upstream]],
  ['ReleaseSafe','verify.mjs',[`${safe}/lib/core-math.wasm`,oracle,upstream]],
  ['unfused-control','verify.mjs',[`${broken}/lib/core-math.wasm`,oracle,upstream,'broken']],
  ['scalar-rounding-reference','native-rounding.mjs',[`${fast}/lib/core-math.wasm`,nativeReference,oracle,upstream]],
  ['binary64-atan2','atan2.mjs',[atan2Vectors,nativeReference,upstream,fast,safe,broken,lang,langSafe,langSimd]],
  ['structure-and-wasmtime','structure.mjs',[fast]],
  ['bounded-batch-fixture','batch.mjs',[`${fast}/lib/core-math.wasm`,batch]],
  ...[lang,langSafe,langSimd].flatMap((product,i) => [
    [`language-${i}`,'language-math.mjs',[product,...(i === 2 ? ['simd'] : [])]],
    [`language-kernels-${i}`,'verify.mjs',[`${product}/lib/core-math.wasm`,oracle,upstream,'batch']],
  ]),
  ['benchmark-paths','benchmark.mjs',[lang,langSimd]],
  ['node-typescript','typescript-consumer.mjs',[lang,langSafe,langSimd]],
  ['covariance-program','covariance.mjs',[lang,langSimd]],
  ['template-workers','template-pool.mjs',[lang,langSafe,langSimd]],
  ['rotation-3d','rotation.mjs',[lang,langSimd]],
  ['expression-packing','packing.mjs',[lang,langSimd]],
  ['cli-contract','cli.mjs',[cli]],
]) {
  const before = process.hrtime.bigint();
  // A loop regression must fail the threaded case even if a worker never replies.
  const timeout = name === 'template-workers' ? 15000 : undefined;
  const child = spawnSync(process.execPath,[fileURLToPath(new URL(script,import.meta.url)),...args],{stdio:'inherit',timeout});
  if (child.error) console.error(`${name}:`, child.error);
  const passed = child.status === 0 && !child.error;
  if (!passed) failed = true;
  spans.push({name,passed,milliseconds:Number(process.hrtime.bigint()-before)/1e6});
}
const milliseconds = Number(process.hrtime.bigint()-start)/1e6;
console.log(JSON.stringify({fresh:true,passed:!failed,milliseconds,spans}));
if (milliseconds > 5000) console.error('Test execution exceeded the 5s budget; timings require investigation.');
process.exitCode = failed ? 1 : 0;
