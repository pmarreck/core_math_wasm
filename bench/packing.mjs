import assert from 'node:assert/strict';
import {loadProduct} from '../integration/product.mjs';

const [unpackedProduct, genericProduct, shortProduct, name, sizes] = process.argv.slice(2);
const [, single, kind] = /^packing_(f32_)?(simple|pipeline|compile)_(1|12)$/.exec(name);
const precision = single ? 'f32' : 'f64';
const round = single ? Math.fround : value => value;
const products = await Promise.all([unpackedProduct, genericProduct, shortProduct].map(loadProduct));
const clients = products.map(({module, Batch}) => new Batch(module));
const names = ['scalar interpreter', 'generic SIMD pairing', 'SIMD pairing with short fast path'];
const warmups = 4;
const samples = 9;
const sweepsPerSample = 8;
const repetitions = kind === 'compile' ? 512 : 4096;

function input(size) {
  const args = Array.from({length:2 * size}, (_, i) => round((i % 11 - 7) * (i + 1) / (single ? 13 : 16)));
  const source = [];
  const expected = [];
  for (let i = 0; i < size; ++i) {
    const [raw, reference] = args.slice(2 * i, 2 * i + 2);
    if (kind === 'simple') {
      source.push(`$${2 * i} $${2 * i + 1} fsub f.`);
      expected.push(round(raw - reference));
    } else {
      const gain = 1.125 + (i % 5) / 64;
      const residual = round(round(round(raw * gain) + 0.25) - reference);
      source.push(`$${2 * i} ${gain} fmul 0.25 fadd $${2 * i + 1} fsub fdup fmul f.`);
      expected.push(round(residual * residual));
    }
  }
  return {source:(single ? 'f32 stacktypes\n' : '') + source.join('\n'), schema:args.map(() => precision), args, expected};
}

function measure(size) {
  assert(Number.isInteger(size) && size >= 2 && size <= 32);
  const {source, schema, args, expected} = input(size);
  const handles = clients.map(client => {
    const handle = client.compile(source, schema);
    client.bind(handle, args);
    assert.deepEqual(client.run(), expected);
    return handle;
  });
  const timings = names.map(() => ({wall_ns:[], cpu_ns:[]}));
  let expectedSum = 0;
  for (let i = 0; i < repetitions; ++i) expectedSum += expected[i % size];
  for (let round = 0; round < warmups + samples; ++round) {
    for (let variant = 0; variant < clients.length; ++variant) {
      const index = (round + variant) % clients.length;
      const client = clients[index];
      let wall = 0;
      let cpu = 0;
      for (let sweep = 0; sweep < sweepsPerSample; ++sweep) {
        const cpuStart = process.cpuUsage();
        const start = process.hrtime.bigint();
        let sum = 0;
        if (kind === 'compile') {
          for (let i = 0; i < repetitions; ++i) client.release(client.compile(source, schema));
        } else {
          for (let i = 0; i < repetitions; ++i) sum += client.run()[i % size];
        }
        wall += Number(process.hrtime.bigint() - start);
        const usage = process.cpuUsage(cpuStart);
        cpu += (usage.user + usage.system) * 1000;
        if (kind !== 'compile') assert.equal(sum, expectedSum);
        assert.deepEqual(client.run(), expected);
      }
      if (round >= warmups) {
        timings[index].wall_ns.push(Math.round(wall / sweepsPerSample));
        timings[index].cpu_ns.push(Math.round(cpu / sweepsPerSample));
      }
    }
  }
  clients.forEach((client, index) => client.release(handles[index]));
  return {size, path:names[0], samples:timings[0], comparisons:names.slice(1).map((label, i) => ({label, samples:timings[i + 1]}))};
}

console.log(JSON.stringify({schema:'performance-measurement/v1', correct:true, build_mode:'ReleaseFast',
  allocator_coverage:'timing only', warmups, samples, repetitions, sweeps_per_sample:sweepsPerSample, runtime:process.version, precision,
  platform:process.platform, arch:process.arch, phase:kind === 'compile' ? 'compile and release' : 'execute and read all results',
  workload:kind === 'simple' ? 'independent per-channel differences' : 'calibration and squared residual per channel',
  rows:sizes.split(',').map(text => measure(Number(text)))}));
