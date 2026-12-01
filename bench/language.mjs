import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';

const [baseline, vector, name, sizeText, mode] = process.argv.slice(2);
const {Batch} = await import(pathToFileURL(`${baseline}/share/core-math/batch.mjs`));
function load(product) {
  return new Batch(new WebAssembly.Module(fs.readFileSync(`${product}/lib/core-math.wasm`)));
}

const client = load(baseline);
const kind = name.replace(/_(?:1|12)$/, '');
const counts = {compile:2048, bind:65536, reuse:32768, execute:2048,
  prng:4096, csprng:2048, matrix2:4096, matrix3:4096, matrix4:4096, matrix16:512};
assert(Object.hasOwn(counts,kind));
assert(mode === undefined || mode === 'smoke');
const repetitions = mode === 'smoke' ? 8 : counts[kind];
const warmups = mode === 'smoke' ? 1 : 6;
const secureSeed = Uint8Array.from({length:32}, (_, i) => i);
const seed = {seed:42n, stream:5n, secureSeed};

function prepare(size) {
  if (kind === 'compile') {
    const source = '$0 drop '.repeat(size) + '$1 .';
    const schema = ['i64','i64'];
    const program = client.compile(source, schema);
    client.bind(program, [45n, 78n]);
    assert.deepEqual(client.run(), [78n]);
    client.release(program);
    return {run() {
      for (let i = 0; i < repetitions; ++i) client.release(client.compile(source, schema));
    }};
  }
  if (kind === 'bind') {
    const args = Array.from({length:size}, (_, i) => BigInt(i));
    const program = client.compile(`$${size - 1} .`, args.map(()=>'i64'));
    client.bind(program, args);
    assert.deepEqual(client.run(), [args.at(-1)]);
    return {run() {
      for (let i = 0; i < repetitions; ++i) client.bind(program, args);
    }, verify: () => assert.deepEqual(client.run(), [args.at(-1)]), close: () => client.release(program)};
  }
  if (kind === 'reuse') {
    const source = '0 $0 repeat $1 add end .';
    const schema = ['i64','i64'];
    const args = Array.from({length:repetitions}, (_, i) => [BigInt(size),BigInt(i & 31)]);
    const expected = args.reduce((sum,[count,delta]) => sum + count*delta, 0n);
    const handle = client.compile(source, schema);
    function execute(recompile) {
      let total = 0n;
      for (const values of args) {
        const program = recompile ? client.compile(source, schema) : handle;
        client.bind(program, values);
        total += client.run()[0];
        if (recompile) client.release(program);
      }
      assert.equal(total,expected);
    }
    return {run: () => execute(false), paired: () => execute(true),
      comparison: 'recompile', close: () => client.release(handle)};
  }
  if (kind.startsWith('matrix')) {
    const dimension = Number(kind.slice('matrix'.length));
    const values = Array.from({length:2*dimension*dimension}, (_, i)=>(i*23%59-29)/8);
    const src = `$0 repeat 0 ${dimension**2} ${dimension} ${dimension} ${dimension} matmul drop end 1 .`;
    const other = load(vector);
    const programs = [client,other].map(variant => {
      const dataLength = variant.setData(values);
      const handle = variant.compile(src,['i64']);
      variant.bind(handle,[BigInt(size)]);
      return {variant,handle,options:{dataLength}};
    });
    function run({variant,options}) {
      let result = 0n;
      for (let i=0; i<repetitions; ++i) result += variant.run(options)[0];
      assert.equal(result,BigInt(repetitions));
    }
    return {
      run: () => run(programs[0]),
      paired: () => run(programs[1]),
      comparison: 'SIMD',
      verify: () => assert.deepEqual(client.output(),other.output()),
      close: () => programs.forEach(({variant,handle}) => variant.release(handle)),
    };
  }
  const rng = kind === 'prng' || kind === 'csprng';
  const source = rng ? `0.0 $0 repeat ${kind} fadd end f.` : '0 $0 repeat $1 add end .';
  assert(rng || kind === 'execute');
  const program = client.compile(source, rng ? ['i64'] : ['i64','i64']);
  client.bind(program, rng ? [BigInt(size)] : [BigInt(size),3n]);
  const options = rng ? seed : {};
  const expected = rng ? client.run(options)[0] : BigInt(size)*3n;
  if (rng) assert(expected >= 0 && expected < size);
  return {run() {
    let result = rng ? 0 : 0n;
    for (let i = 0; i < repetitions; ++i) result += client.run(options)[0];
    // Exact sequential sum of per-execution results.
    return result;
  }, verify(result) {
    let sum = rng ? 0 : 0n;
    for (let i = 0; i < repetitions; ++i) sum += expected;
    if (result !== undefined) assert.equal(result,sum);
  }, close: () => client.release(program)};
}

function measure(run) {
  const cpuStart = process.cpuUsage();
  const wallStart = process.hrtime.bigint();
  const result = run();
  const wall = Number(process.hrtime.bigint() - wallStart);
  const cpu = process.cpuUsage(cpuStart);
  return {wall, cpu:(cpu.user+cpu.system)*1000, result};
}

const rows = sizeText.split(',').map(text => {
  const size = Number(text);
  const job = prepare(size);
  for (let i=0; i<warmups; ++i) {
    const result = job.run();
    job.paired?.();
    job.verify?.(result);
  }
  const samples = {wall_ns:[], cpu_ns:[]};
  const comparison_samples = {wall_ns:[], cpu_ns:[]};
  for (let i=0; i<5; ++i) {
    let result;
    let comparison;
    if (job.paired && i % 2) comparison = measure(job.paired);
    result = measure(job.run);
    if (job.paired && !comparison) comparison = measure(job.paired);
    samples.wall_ns.push(result.wall);
    samples.cpu_ns.push(result.cpu);
    if (comparison) {
      comparison_samples.wall_ns.push(comparison.wall);
      comparison_samples.cpu_ns.push(comparison.cpu);
    }
    job.verify?.(result.result);
  }
  job.close?.();
  return {size, samples, ...(job.paired ? {comparison:job.comparison, comparison_samples} : {})};
});

console.log(JSON.stringify({
  schema:'performance-measurement/v1', correct:true, build_mode:'ReleaseFast',
  allocator_coverage:'no heap growth, fixed guest memory',
  repetitions, warmups, samples:5, rows,
  clock_scope:'process CPU and monotonic wall, in-process Wasm calls',
  matrix_scope:'bound program execution and output publication, scalar and SIMD interleaved',
}));
