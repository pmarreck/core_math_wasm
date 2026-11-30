import assert from 'node:assert/strict';
import fs from 'node:fs';
import {runScalar,runBatch} from '../bench/workload.mjs';

const [modulePath,fixturePath] = process.argv.slice(2);
for (const n of [0,1,7,31,256]) for (const reps of [1,2,7]) {
  let total=0;
  const sum=runScalar(x=>{
    assert.equal(x,((total%n)&15)/16);
    return ++total;
  },n,reps);
  assert.equal(total,n*reps,'timed host loop must actually invoke its callee');
  assert.equal(sum,total*(total+1)/2,'host work oracle');
  let batches=0;
  assert.equal(runBatch(count=>{
    assert.equal(count,n);
    return ++batches;
  },n,reps),reps*(reps+1)/2);
  assert.equal(batches,reps,'timed batch loop must invoke each batch');
}
const fixture = new WebAssembly.Module(fs.readFileSync(fixturePath));
assert.deepEqual(WebAssembly.Module.imports(fixture),[{module:'math',name:'cr_sinf',kind:'function'}]);
assert.deepEqual(WebAssembly.Module.exports(fixture),[{name:'batch',kind:'function'}]);
let calls = 0;
const counted = new WebAssembly.Instance(fixture,{math:{cr_sinf:x=>{
  assert.equal(x,(calls%16)/16,'ordered operand sequence');
  return ++calls;
}}}).exports.batch;
for (const n of [0,1,2,3,7,16,31,256,512,1024,2048,4096,8192,16384,65535,65536]) {
  calls=0;
  assert.equal(counted(n),n*(n+1)/2,'independent triangular-sum work oracle');
  assert.equal(calls,n,'linear actual kernel-call count; no skipped work');
}
for (const n of [-1,-2147483648,65537,2147483647]) {
  calls=0;
  assert.throws(()=>counted(n),WebAssembly.RuntimeError);
  assert.equal(calls,0,'reject invalid counts before executing work');
}
const scalar = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(modulePath))).exports.cr_sinf;
const batch = new WebAssembly.Instance(fixture,{math:{cr_sinf:scalar}}).exports.batch;
for (const n of [0,1,31,1024,65536]) {
  let reference=0;
  for (let i=0;i<n;i++) reference+=scalar((i&15)/16);
  assert.equal(batch(n),reference);
}
console.log('Bounded batch fixture: actual call counts, work oracle, errors and packaged-kernel equivalence passed');
