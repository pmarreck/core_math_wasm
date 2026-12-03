import assert from 'node:assert/strict';
import fs from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';

async function load(path) {
  const {Batch} = await import(pathToFileURL(resolve(path,'share/core-math/batch.mjs')));
  const module = new WebAssembly.Module(fs.readFileSync(resolve(path,'lib/core-math.wasm')));
  return new Batch(module);
}
const [product, comparison = product] = process.argv.slice(2);
if (product === undefined) throw new Error('usage: node bench/row-rotation.mjs PACKAGE [COMPARISON_PACKAGE]');
const [before, after] = await Promise.all([comparison, product].map(load));
const kind = 'f64', two = [kind,kind], three = Array(3).fill(kind);
const pair = before.compileDirect('$0 sincos f. f.',[kind],two);
const [s,c] = pair(0.4229);
const [sy,cy] = pair(-0.2173);
const twoSource = '$0 $2 fsub $4 fmul $1 $3 fsub $5 fmul fsub $2 fadd f. $0 $2 fsub $5 fmul $1 $3 fsub $4 fmul fadd $3 fadd f.';
const matrix = [cy,-sy*s,sy*c, 0,c,s, -sy,-cy*s,cy*c];
const threeSource = Array.from({length:3},(_,axis)=>{
  const row = 6+axis*3;
  return `$0 $3 fsub $${row} fmul $1 $4 fsub $${row+1} fmul fadd $2 $5 fsub $${row+2} fmul fadd $${axis+3} fadd f.`;
}).join(' ');
const [cx,cy0,cz] = [17.875,-55.8125,4.0625];
function native2(n,source,target) {
  const [x,y,cx,cy,c,s] = source;
  for(let i=0;i<n;++i) {
    const dx=x[i]-cx,dy=y[i]-cy;
    target[0][i]=(dx*c-dy*s)+cx;
    target[1][i]=(dx*s+dy*c)+cy;
  }
}
function native3(n,source,target) {
  const [x,y,z,cx,cy,cz,a,b,c,d,e,f,g,h,k] = source;
  for(let i=0;i<n;++i) {
    const dx=x[i]-cx,dy=y[i]-cy,dz=z[i]-cz;
    target[0][i]=((dx*a+dy*b)+dz*c)+cx;
    target[1][i]=((dx*d+dy*e)+dz*f)+cy;
    target[2][i]=((dx*g+dy*h)+dz*k)+cz;
  }
}
const scalar2=before.compileDirect(twoSource,Array(6).fill(kind),two);
const scalar3=before.compileDirect(threeSource,Array(15).fill(kind),three);
function one2(n,args,target) {
  const [x,y,cx,cy,c,s] = args;
  for(let i=0;i<n;++i) {
    const value=scalar2(x[i],y[i],cx,cy,c,s);
    target[0][i]=value[0];
    target[1][i]=value[1];
  }
}
function one3(n,args,target) {
  const [x,y,z,cx,cy,cz,a,b,c,d,e,f,g,h,k] = args;
  for(let i=0;i<n;++i) {
    const value=scalar3(x[i],y[i],z[i],cx,cy,cz,a,b,c,d,e,f,g,h,k);
    target[0][i]=value[0];
    target[1][i]=value[1];
    target[2][i]=value[2];
  }
}
for (const [caseName,source,outputs,shared,native,one] of [
  ['rotation2d',twoSource,two,[cx,cy0,c,s],native2,one2],
  ['rotation3d',threeSource,three,[cx,cy0,cz,...matrix],native3,one3],
]) {
  const schema=Array(outputs.length+shared.length).fill(kind);
  const uniform=shared.map((_,i)=>i+outputs.length);
  const scalar=after.compileRows(source,schema,outputs,{uniform,simd:false});
  const simd=after.compileRows(source,schema,outputs,{uniform});
  assert.equal(scalar.lanes,1);
  assert.equal(simd.lanes,2);
  for(const size of [32,256,1024,8192]) {
    const points=outputs.map((_,axis)=>Float64Array.from({length:size},(_,i)=>((i*(13+axis*17)+17)%65537 - 32768)/(17+axis*4)));
    const args=[...points,...shared];
    const sweeps=Math.ceil(50000/size), operations=sweeps*size;
    const trials=Object.entries({native,one,scalar,simd}).map(([name,execute])=>{
      const target=outputs.map(()=>new Float64Array(size));
      execute(size,args,target);
      function run() {
        let sum=0;
        for(let i=0;i<sweeps;++i){
          execute(size,args,target);
          sum+=target[0][i%size]+target[1][(i+1)%size];
        }
        return sum;
      }
      return {name,target,run,samples:[]};
    });
    for(const t of trials) assert.deepEqual(t.target,trials[0].target);
    const expected=trials[0].run();
    for(let i=0;i<15;++i) for(let j=0;j<trials.length;++j) {
      const t=trials[(i+j)%trials.length];
      const time=performance.now(), checksum=t.run(), ns=(performance.now()-time)*1e6/operations;
      assert.equal(checksum,expected);
      if(i>=6)t.samples.push(ns);
    }
    console.log(JSON.stringify({caseName,size,operations,node:process.version,warmups:6,
      samples:Object.fromEntries(trials.map(t=>[t.name,t.samples]))}));
  }
}
