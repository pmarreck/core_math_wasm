import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [root, native, oracle, upstream, mode] = process.argv.slice(2);
assert(['sample','full'].includes(mode));
const module = new WebAssembly.Module(readFileSync(join(root,'lib/core-math.wasm')));
assert.deepEqual(WebAssembly.Module.imports(module), []);
const wasm = new WebAssembly.Instance(module).exports;
const independent = new WebAssembly.Instance(module).exports;
const directions = ['nearest_even','downward','upward','toward_zero'];
const kernels = {
  sin:4686,
  cos:4686,
  exp:4452,
  log:5160,
};
const nan = bits => (bits & 0x7fffffff) > 0x7f800000;

assert.equal(wasm.cm_fegetround(),0);
assert.equal(wasm.cm_sinf_bits(0x30800000)>>>0,0x30800000);
assert.equal(wasm.cm_fesetround(1),0);
assert.equal(wasm.cm_sinf_bits(0x30800000)>>>0,0x307fffff);
assert.equal(wasm.cm_sub_f32(1, 2 ** -25), 1, 'direct binary32 arithmetic still rounds to nearest');
assert.equal(wasm.cm_sub_f64(1, 2 ** -54), 1, 'direct binary64 arithmetic still rounds to nearest');
assert.equal(wasm.cm_fesetround(4),1);
assert.equal(wasm.cm_fesetround(-1),1);
assert.equal(wasm.cm_fegetround(),1);
assert.equal(independent.cm_fegetround(),0);

function run(program,args,input) {
  const result = spawnSync(program,args,{input,maxBuffer:16*1024*1024});
  assert.ifError(result.error);
  assert.equal(result.status,0,result.stderr.toString());
  return result.stdout;
}

let rng = 0x82b40e3f;
function random() {
  rng ^= rng << 13;
  rng ^= rng >>> 17;
  rng ^= rng << 5;
  return rng >>> 0;
}
const extra = mode === 'full' ? Array.from({length:524288}, random) : [];
for (const x of [0,1,0x7fffff,0x800000,0x30800000,0x3f800000,0x7f7fffff,0x7f800000,0x7f800001,0x7fbfffff,0x7fc00000,0x7fffffff]) {
  extra.push(x,(x|0x80000000)>>>0);
}

let nativeCount = 0;
let mpfrCount = 0;
for (const [word,oracleRows] of Object.entries(kernels)) {
  const symbol = `cr_${word}f`;
  const call = wasm[`cm_${word}f_bits`];
  for (const [id,direction] of directions.entries()) {
    assert.equal(wasm.cm_fesetround(id),0);
    assert.equal(wasm.cm_fegetround(),id);
    const stdout = run(oracle,['--round-scalar',direction,upstream,symbol,word,`src/binary32/${word}/${word}f.c`]);
    const mpfr = stdout.toString().trim().split('\n').map(line => line.split(' ').slice(1).map(field => parseInt(field,16)));
    assert.equal(mpfr.length,oracleRows,symbol);
    const input = Buffer.allocUnsafe((mpfr.length+extra.length)*4);
    for (const [i,[bits]] of mpfr.entries()) input.writeUInt32LE(bits,i*4);
    for (const [i,bits] of extra.entries()) input.writeUInt32LE(bits,(mpfr.length+i)*4);
    const expected = run(native,[direction,symbol],input);
    assert.equal(expected.length,input.length);
    for (let i=0;i<input.length;i+=4) {
      const bits = input.readUInt32LE(i);
      const value = call(bits)>>>0;
      const reference = expected.readUInt32LE(i);
      const context = () => `${symbol} ${direction} input 0x${bits.toString(16)}`;
      if (value !== reference) assert.equal(value,reference,context());
      const independent = mpfr[i/4]?.[1];
      if (independent !== undefined && value !== independent && !(nan(value) && nan(independent))) {
        assert.equal(value,independent,`${context()} MPFR`);
      }
    }
    mpfrCount += mpfr.length;
    nativeCount += input.length/4;
  }
}
console.log(`Standalone C rounding matched ${nativeCount} pinned C results by raw bits and ${mpfrCount} directed MPFR results across four modes`);
