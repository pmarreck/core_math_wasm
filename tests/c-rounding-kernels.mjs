import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';

const [root,native,oracle,upstream,mode] = process.argv.slice(2);
assert(['sample','full'].includes(mode));
const share = join(root,'share/core-math');
const kernels = JSON.parse(readFileSync(join(share,'kernels.json')));
assert.equal(kernels.length,42);
assert(kernels.every(k=>k.precision === 'binary32'));
const wasm = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(join(root,'lib/core-math.wasm')))).exports;
const directions = ['nearest_even','downward','upward','toward_zero'];
const nan = bits => (bits & 0x7fffffff) > 0x7f800000;

function run(program,args,input) {
  const result = spawnSync(program,args,{input,maxBuffer:16*1024*1024});
  assert.ifError(result.error);
  assert.equal(result.status,0,String(result.stderr));
  return result.stdout;
}

const edge = [0,1,0x7fffff,0x800000,0x30800000,0x3effffff,0x3f000000,0x3f7fffff,0x3f800000,0x3f800001,0x40000000,
  0x7f7fffff,0x7f800000,0x7f800001,0x7fbfffff,0x7fc00000,0x7fffffff].flatMap(bits=>[bits,(bits|0x80000000)>>>0]);
let rng = 0xacfb2a01;
function random() {
  rng ^= rng << 13;
  rng ^= rng >>> 17;
  rng ^= rng << 5;
  return rng >>> 0;
}
const count = mode === 'full' ? 65536 : 128;
const rows = {
  1:[...edge.map(a=>[a]),...Array.from({length:count},()=>[random()])],
  2:[...edge.flatMap(a=>edge.map(b=>[a,b])),...Array.from({length:count},()=>[random(),random()])],
};

function callKernel(kernel) {
  const call = wasm[`cm_${kernel.symbol.slice(3)}_bits`];
  assert.equal(typeof call,'function',kernel.symbol);
  if (kernel.results !== 2) return operands=>[call(...operands)>>>0];
  const offset = wasm.cm_sincos32_buffer();
  const buffer = new DataView(wasm.memory.buffer,offset,8);
  return ([bits])=>{
    call(bits,offset,offset+4);
    return [buffer.getUint32(0,true),buffer.getUint32(4,true)];
  };
}

function verifyShaped(kernel, direction, call) {
  const pair = kernel.results === 2;
  const width = pair ? 2 : 1;
  const arity = pair ? 1 : 2;
  const path = pair ? '-' : join(upstream,kernel.source.replace(/\.c$/,'.wc'));
  const sourceRows = pair ? 0 : readFileSync(path,'utf8').split('\n').filter(line=>/^[^#\s]/u.test(line.trimStart())).length;
  const count = 4096 + (pair ? 16 : 256) + sourceRows * (kernel.mpfr === 'hypot' ? 8 : 1);
  const stdout = run(oracle,['--shaped32',pair?'sincos':kernel.mpfr,path,'full',direction]);
  const vectors = stdout.toString().trim().split('\n');
  assert.equal(vectors.length,count,kernel.symbol);
  const input = Buffer.allocUnsafe(vectors.length*arity*4);
  const cases = vectors.map((line,i)=>{
    const fields = line.split(' ').map(field=>parseInt(field,16));
    assert.equal(fields.length,3,kernel.symbol);
    for (let j=0;j<arity;j++) input.writeUInt32LE(fields[j],4*(i*arity+j));
    return fields;
  });
  const expected = run(native,[direction,kernel.symbol],input);
  assert.equal(expected.length,vectors.length*width*4);
  for (const [i,fields] of cases.entries()) {
    for (const [j,value] of call(fields.slice(0,arity)).entries()) {
      const nativeValue = expected.readUInt32LE(4*(i*width+j));
      if (value!==nativeValue) assert.equal(value,nativeValue,`${kernel.symbol} ${direction} native ${vectors[i]}`);
      const mpfrValue = fields[arity+j];
      if (value!==mpfrValue && !(nan(value)&&nan(mpfrValue))) {
        assert.equal(value,mpfrValue,`${kernel.symbol} ${direction} MPFR ${vectors[i]}`);
      }
    }
  }
  return vectors.length*width;
}

let nativeCount = 0;
let independentCount = 0;
for (const kernel of kernels) {
  const arity = kernel.arity ?? 1;
  const width = kernel.results ?? 1;
  const operands = rows[arity];
  const buffer = Buffer.allocUnsafe(4*arity*operands.length);
  for (const [i,values] of operands.entries()) for (const [j,bits] of values.entries()) {
    buffer.writeUInt32LE(bits,4*(i*arity+j));
  }
  const call = callKernel(kernel);
  for (const [id,direction] of directions.entries()) {
    assert.equal(wasm.cm_fesetround(id),0);
    const expected = run(native,[direction,kernel.symbol],buffer);
    assert.equal(expected.length,4*width*operands.length);
    for (const [i,values] of operands.entries()) for (const [j,value] of call(values).entries()) {
      const bits = expected.readUInt32LE(4*(i*width+j));
      if (value!==bits) assert.equal(value,bits,`${kernel.symbol} ${direction} raw ${values.map(x=>x.toString(16))} result ${j}`);
    }
    nativeCount += operands.length*width;
    if (mode === 'full' && (arity === 2 || width === 2)) independentCount += verifyShaped(kernel,direction,call);
  }
}
console.log(`All 42 binary32 kernels matched ${nativeCount+independentCount} native C result encodings across four rounding modes`);
if (mode === 'full') console.log(`The shaped kernels matched ${independentCount} directed MPFR results, including the full pinned corpora`);
