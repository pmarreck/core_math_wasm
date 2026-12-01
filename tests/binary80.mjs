import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {loadProduct} from '../integration/product.mjs';

const [mode,upstream,oracle,native,...roots] = process.argv.slice(2);
assert(mode === 'sample' || mode === 'full');
if (mode === 'sample') assert.equal(roots.length,6);
else assert(roots.length >= 1 && roots.length <= 6);
const mask=0xffffffffffffffffn;
const nativeAngleWitnesses=JSON.parse(readFileSync(new URL('./binary80-atan2-native-witnesses.json',import.meta.url)));
const positiveNaN=0x7fff8000000000000000n;
const payload=0x3fffffffffffffffn;
function run(command,args,options={}) {
  const result=spawnSync(command,args,{maxBuffer:64*1024*1024,...options});
  assert.ifError(result.error);
  assert.equal(result.status,0,String(result.stderr));
  return result.stdout;
}
function read(view,offset) {
  return view.getBigUint64(offset,true) | (view.getBigUint64(offset+8,true)<<64n);
}
const quiet=bits=>(bits&0x7fffc000000000000000n) === 0x7fffc000000000000000n;
function compare(operation,actual,input,expected,context) {
  if (operation === 'rsqrt' && (input&~payload) === positiveNaN && (input&payload)) {
    assert(quiet(expected));
    assert.equal(actual,input,context());
  } else if (actual !== expected && !(quiet(actual) && quiet(expected))) {
    assert.equal(actual,expected,context());
  }
}
const products=roots.map(root=>{
  const wasm=new WebAssembly.Instance(new WebAssembly.Module(readFileSync(join(root,'lib/core-math.wasm')))).exports;
  const offset=wasm.cm_binary80_buffer();
  assert.equal(offset%8,0);
  return {wasm,offset,output:new DataView(wasm.memory.buffer,offset,16)};
});
const batches=mode === 'full' ? [] : await Promise.all(roots.slice(-3).map(async root=>{
  const {Batch,module}=await loadProduct(root);
  return new Batch(module);
}));
const operations=[
  {name:'rsqrt',arity:1,sample:2885,full:240775},
  {name:'cbrt',arity:1,sample:2940,full:888086},
  {name:'hypot',arity:2,sample:2510,full:141742},
  {name:'atan2',arity:2,sample:3126,full:280257},
  {name:'exp',arity:1,sample:2862,full:322534},
  {name:'exp2',arity:1,sample:2912,full:373396},
  {name:'log2',arity:1,sample:2739,full:195981},
];
const operands=values=>values.flatMap(value=>[value&mask,value>>64n]);
const hex=bits=>bits.toString(16).padStart(20,'0');

for (const operation of operations) {
  const {name,arity}=operation;
  const symbol='cr_'+name+'l';
  const corpus=join(upstream,'src/binary80',name,name+'l.wc');
  const vectors=run(oracle,[name,mode,corpus]);
  const rows=vectors.toString().trimEnd().split('\n').map(line=>line.split(' ').map(bits=>BigInt('0x'+bits)));
  assert.equal(rows.length,operation[mode],symbol+' coverage');
  const input=Buffer.alloc(rows.length*arity*16);
  for (const [i,row] of rows.entries()) {
    assert.equal(row.length,arity+1,symbol+' row shape');
    for (const [j,limb] of operands(row.slice(0,arity)).entries())
      input.writeBigUInt64LE(limb,(i*arity*2+j)*8);
  }
  const bytes=run(native,['nearest_even',symbol],{input});
  assert.equal(bytes.length,rows.length*16);
  const reference=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const nativeWitnessesSeen=new Set();
  let nativeDifferences=0;
  for (const [i,row] of rows.entries()) {
    const wanted=row[arity], args=operands(row.slice(0,arity));
    const nativeBits=read(reference,16*i);
    const witness=name === 'atan2' ? hex(row[0])+':'+hex(row[1]) : undefined;
    if (witness && Object.hasOwn(nativeAngleWitnesses,witness)) {
      const [pinned,correct]=nativeAngleWitnesses[witness];
      assert.equal(hex(nativeBits),pinned,symbol+' pinned rounding witness');
      assert.equal(hex(wanted),correct,symbol+' MPFR rounding witness');
      nativeWitnessesSeen.add(witness);
      nativeDifferences++;
    } else {
      compare(name,nativeBits,row[0],wanted,()=>symbol+' native row '+i);
    }
    for (const [j,{wasm,offset,output}] of products.entries()) {
      wasm[symbol](...args,offset);
      compare(name,read(output,0),row[0],wanted,()=>symbol+' Wasm profile '+j+' row '+i);
    }
  }
  if (name === 'atan2') {
    if (mode === 'full') {
      assert.equal(nativeDifferences,25);
      assert.equal(nativeWitnessesSeen.size,Object.keys(nativeAngleWitnesses).length);
    } else assert(nativeDifferences >= 1,'sample must replay a native rounding discrepancy');
  }
  for (const {wasm,offset,output} of products) {
    for (const [low,high] of [[0x8000000000000000n,0n],[1n,1n],[0n,0x10000n]]) {
      wasm[symbol](low,high,...(arity === 2 ? [0n,0n] : []),offset);
      assert(quiet(read(output,0)),symbol+' rejects noncanonical first operand');
      if (arity === 2) {
        wasm[symbol](0n,0n,low,high,offset);
        assert(quiet(read(output,0)),symbol+' rejects noncanonical second operand');
      }
    }
  }
  for (const batch of batches) {
    const parameters=Array.from({length:arity},(_,i)=>'$'+i).join(' ');
    const handle=batch.compile('b80 stacktypes '+parameters+' '+name+' f.',Array(arity).fill('b80'));
    for (const [i,row] of rows.entries()) {
      if (i >= (arity === 2 ? 324 : 18) && i%53) continue;
      batch.bind(handle,row.slice(0,arity).map(bits=>({kind:'b80',bits})));
      const outputs=batch.run();
      assert.equal(outputs.length,1);
      const [output]=outputs;
      assert.equal(output.kind,'b80');
      compare(name,output.bits,row[0],row[arity],()=>symbol+' batch row '+i);
    }
    batch.release(handle);
  }
  const referenceLabel=nativeDifferences > 0
    ? 'MPFR ('+nativeDifferences+' pinned native rounding differences)'
    : 'pinned native C and MPFR';
  console.log(symbol+' matched '+referenceLabel+' on '+rows.length+' inputs across '+products.length+' Wasm builds');
}
