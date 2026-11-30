import fs from 'node:fs';
import assert from 'node:assert/strict';
import {runScalar,runBatch} from './workload.mjs';

const [modulePath,batchPath,name,sizeText] = process.argv.slice(2);
const module = new WebAssembly.Module(fs.readFileSync(modulePath));
const scalar = new WebAssembly.Instance(module).exports.cr_sinf;
const fixture = new WebAssembly.Module(fs.readFileSync(batchPath));
const batch = new WebAssembly.Instance(fixture,{math:{cr_sinf:scalar}}).exports.batch;
const sizes = sizeText.split(',').map(Number);
const repetitions = 512;
const rows = [];
const isScalar = name.startsWith('scalar');
assert(isScalar || name.startsWith('batch'));
const cycleSum = Array.from({length:16},(_,i)=>scalar(i/16)).reduce((a,b)=>a+b,0);
function run(n) {
  return isScalar ? runScalar(scalar,n,repetitions) : runBatch(batch,n,repetitions);
}
for (const size of sizes) {
  assert(Number.isSafeInteger(size) && size > 0 && size <= 65536 && size%16===0);
  const expected = cycleSum*(size/16)*repetitions;
  for (let warm=0;warm<3;warm++) assert.equal(run(size),expected);
  const cpu_ns=[], wall_ns=[];
  for (let sample=0;sample<5;sample++) {
    const cpu = process.cpuUsage(), wall = process.hrtime.bigint();
    const actual = run(size);
    const elapsedWall = Number(process.hrtime.bigint()-wall);
    const elapsedCpu = process.cpuUsage(cpu);
    assert.equal(actual,expected,'same work and exact checksum');
    wall_ns.push(elapsedWall);
    cpu_ns.push((elapsedCpu.user+elapsedCpu.system)*1000);
  }
  rows.push({size,samples:{cpu_ns,wall_ns,operations:Array(5).fill(size*repetitions)}});
}
console.log(JSON.stringify({schema:'performance-measurement/v1',correct:true,
  build_mode:'ReleaseFast',allocator_coverage:'not measured; fixed no-memory guest fixture',
  clocks:{cpu:'process.cpuUsage, process-wide microseconds converted to ns',wall:'process.hrtime.bigint, monotonic ns'},
  repetitions,warmups:3,samples:5,cores:process.env.PERFORMANCE_CORES,
  process_mode:'warmed steady state, samples back to back; module instances reused',
  normalization:'raw total for size*512 scalar kernel invocations per sample',rows}));
