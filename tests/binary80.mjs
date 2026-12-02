import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {createInterface} from 'node:readline';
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
  {name:'pow',arity:2,sample:5846,full:3548437},
];
const operands=values=>values.flatMap(value=>[value&mask,value>>64n]);
const hex=bits=>bits.toString(16).padStart(20,'0');

const decode=line=>line.split(' ').map(bits=>BigInt('0x'+bits));

if (mode === 'sample') {
  const corpus = join(upstream, 'src/binary80/rsqrt/rsqrtl.wc');
  const rows = run(oracle, ['sqrt', mode, corpus]).toString().trimEnd().split('\n').map(decode);
  assert(rows.length > 2048, 'binary80 sqrt edge cases, upstream inputs, and random inputs');
  for (const batch of batches) {
    const handle = batch.compile('b80 stacktypes $0 sqrt f.', ['b80']);
    for (const [input, expected] of rows) {
      batch.bind(handle, [{kind:'b80', bits:input}]);
      const [output] = batch.run();
      assert.equal(output.kind, 'b80');
      compare('sqrt', output.bits, input, expected, () => 'binary80 sqrt input ' + hex(input));
    }
    batch.release(handle);
  }
  console.log('Worth binary80 sqrt matched MPFR on ' + rows.length + ' inputs across ' + batches.length + ' Wasm builds');
}

async function* readOracle(name,corpus) {
  const args=[name,mode,corpus];
  if (name !== 'pow' || mode === 'sample') {
    yield run(oracle,args).toString().trimEnd().split('\n').map(decode);
    return;
  }
  // Stream the large binary80 power corpus in bounded chunks.
  const child=spawn(oracle,args,{stdio:['ignore','pipe','inherit']});
  const exit=new Promise(resolve=>{
    child.once('error',error=>resolve({error}));
    child.once('close',(status,signal)=>resolve({status,signal}));
  });
  const lines=createInterface({input:child.stdout,crlfDelay:Infinity});
  let rows=[];
  let finished=false;
  try {
    for await (const line of lines) {
      rows.push(decode(line));
      if (rows.length===65536) {
        yield rows;
        rows=[];
      }
    }
    if (rows.length) yield rows;
    finished=true;
  } finally {
    lines.close();
    child.stdout.destroy();
    const result=await exit;
    if (finished) {
      assert.ifError(result.error);
      assert.equal(result.status,0,'binary80 oracle exit '+result.signal);
    }
  }
}

function nativeRows(symbol,arity,rows) {
  const input=Buffer.alloc(rows.length*arity*16);
  for (const [i,row] of rows.entries()) {
    assert.equal(row.length,arity+1,symbol+' row shape');
    for (const [j,limb] of operands(row.slice(0,arity)).entries())
      input.writeBigUInt64LE(limb,(i*arity*2+j)*8);
  }
  const bytes=run(native,['nearest_even',symbol],{input});
  assert.equal(bytes.length,rows.length*16);
  return new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
}

for (const operation of operations) {
  const {name,arity}=operation;
  const symbol='cr_'+name+'l';
  const corpus=join(upstream,'src/binary80',name,name+'l.wc');
  const nativeWitnessesSeen=new Set();
  let nativeDifferences=0;
  let count=0;
  for await (const rows of readOracle(name,corpus)) {
    const reference=nativeRows(symbol,arity,rows);
    for (const [i,row] of rows.entries()) {
      const wanted=row[arity], args=operands(row.slice(0,arity));
      const rowNumber=count+i;
      const nativeBits=read(reference,16*i);
      const witness=name === 'atan2' ? hex(row[0])+':'+hex(row[1]) : undefined;
      if (witness && Object.hasOwn(nativeAngleWitnesses,witness)) {
        const [pinned,correct]=nativeAngleWitnesses[witness];
        assert.equal(hex(nativeBits),pinned,symbol+' pinned rounding witness');
        assert.equal(hex(wanted),correct,symbol+' MPFR rounding witness');
        nativeWitnessesSeen.add(witness);
        nativeDifferences++;
      } else {
        compare(name,nativeBits,row[0],wanted,()=>symbol+' native row '+rowNumber);
      }
      for (const [j,{wasm,offset,output}] of products.entries()) {
        wasm[symbol](...args,offset);
        compare(name,read(output,0),row[0],wanted,()=>symbol+' Wasm profile '+j+' row '+rowNumber);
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
    count+=rows.length;
  }
  assert.equal(count,operation[mode],symbol+' coverage');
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
  const referenceLabel=nativeDifferences > 0
    ? 'MPFR ('+nativeDifferences+' pinned native rounding differences)'
    : 'pinned native C and MPFR';
  console.log(symbol+' matched '+referenceLabel+' on '+count+' inputs across '+products.length+' Wasm builds');
}
