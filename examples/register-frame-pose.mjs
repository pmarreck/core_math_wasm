import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {loadProduct} from '../integration/product.mjs';

const [product, flag] = process.argv.slice(2);
if (!product || (flag !== undefined && flag !== '--benchmark'))
  throw new Error('usage: node examples/register-frame-pose.mjs PACKAGE [--benchmark]');

const {Batch, module} = await loadProduct(product);
const batch = new Batch(module);
const xy = ['f64', 'f64'];
const sincos = batch.compileDirect('$0 sincos f. f.', ['f64'], xy);

function pose(angle, tx, ty) {
  const [sin, cos] = sincos(angle);
  return {tx, ty, sin, cos};
}

function registerTransform(x, y, simd = true) {
  const frame = batch.registerFrame({lanes: x.length});
  const {rf64_0: pointsX, rf64_1: pointsY, rf64_2: tx, rf64_3: ty,
    rf64_4: cos, rf64_5: sin, rf64_6: worldX, rf64_7: worldY} = frame.registers;
  const transform = frame.compile(`
    rf64_2 rf64_0 rf64_4 fmul fadd rf64_1 rf64_5 fmul fsub wf64_6
    rf64_3 rf64_0 rf64_5 fmul fadd rf64_1 rf64_4 fmul fadd wf64_7
  `, {uniform: ['rf64_2', 'rf64_3', 'rf64_4', 'rf64_5'], simd});

  pointsX.set(x);
  pointsY.set(y);
  return {
    lanes: transform.lanes,
    output: [worldX, worldY],
    apply(next) {
      tx[0] = next.tx;
      ty[0] = next.ty;
      cos[0] = next.cos;
      sin[0] = next.sin;
      transform();
    },
  };
}

function nativeTransform(x, y, {tx, ty, cos, sin}, [worldX, worldY]) {
  for (let i = 0; i < x.length; ++i) {
    worldX[i] = (tx + x[i] * cos) - y[i] * sin;
    worldY[i] = (ty + x[i] * sin) + y[i] * cos;
  }
}

function benchmark() {
  // Positional inputs are x, y, tx, ty, cosine, and sine.
  const source = `
    $2 $0 $4 fmul fadd $1 $5 fmul fsub f.
    $3 $0 $5 fmul fadd $1 $4 fmul fadd f.
  `;
  const schema = Array(6).fill('f64');
  const direct = batch.compileDirect(source, schema, xy);
  const copyRows = batch.compileRows(source, schema, xy, {uniform: [2, 3, 4, 5]});
  const poses = Array.from({length: 32}, (_, i) => pose(i * 0.027 - 0.41, 25 + i / 8, -12 - i / 16));
  const runs = 8192;
  const warmups = 6;
  const samples = 9;

  for (const count of [31, 512]) {
    const x = Float64Array.from({length: count}, (_, i) => (i - count / 2) / 13);
    const y = Float64Array.from({length: count}, (_, i) => (i % 23 - 11) / 7);
    const outputColumns = () => [new Float64Array(count), new Float64Array(count)];
    const native = outputColumns(), point = outputColumns(), rows = outputColumns();
    const inputs = [x, y, 0, 0, 0, 0];
    const scalar = registerTransform(x, y, false);
    const auto = registerTransform(x, y);
    const paths = [
      {name: 'nativeJS', output: native, apply: next => nativeTransform(x, y, next, native)},
      {name: 'directWorth', output: point, apply({tx, ty, cos, sin}) {
        for (let i = 0; i < count; ++i) {
          const [east, north] = direct(x[i], y[i], tx, ty, cos, sin);
          point[0][i] = east;
          point[1][i] = north;
        }
      }},
      {name: 'copyingRows', output: rows, apply({tx, ty, cos, sin}) {
        inputs[2] = tx;
        inputs[3] = ty;
        inputs[4] = cos;
        inputs[5] = sin;
        copyRows(count, inputs, rows);
      }},
      {name: 'scalarFrame', ...scalar},
      {name: 'autoFrame', ...auto},
    ];
    for (const next of poses) {
      for (const path of paths) {
        path.apply(next);
        assert.deepEqual(path.output, native, path.name);
      }
    }

    function sample({apply, output: [worldX, worldY]}) {
      let sum = 0;
      const start = performance.now();
      for (let i = 0; i < runs; ++i) {
        apply(poses[i % poses.length]);
        sum += worldX[i % count] + worldY[(i + 1) % count];
      }
      return {sum, ns: (performance.now() - start) * 1e6 / runs};
    }

    const expected = sample(paths[0]).sum;
    const timings = Object.fromEntries(paths.map(({name}) => [name, []]));
    for (let i = 0; i < warmups + samples; ++i) {
      for (let j = 0; j < paths.length; ++j) {
        const path = paths[(i + j) % paths.length];
        const {sum, ns} = sample(path);
        assert.equal(sum, expected, path.name);
        if (i >= warmups) timings[path.name].push(ns);
      }
    }
    const medians = Object.fromEntries(Object.entries(timings).map(([name, ns]) =>
      [name, [...ns].sort((a, b) => a - b)[Math.floor(samples / 2)]]));
    console.log(JSON.stringify({points: count, node: process.version, unit: 'ns per pose',
      rowLanes: copyRows.lanes, frameLanes: auto.lanes, runs, warmups, samples: timings, medians}));
  }
}

if (flag === '--benchmark') {
  benchmark();
} else {
  const x = Float64Array.of(1, 0, -1);
  const y = Float64Array.of(0, 2, 0);
  const next = pose(0.4, 5, -3);
  const {apply, output} = registerTransform(x, y);
  apply(next);
  const expected = [new Float64Array(x.length), new Float64Array(x.length)];
  nativeTransform(x, y, next, expected);
  assert.deepEqual(output, expected);
  console.log(JSON.stringify({worldX: [...output[0]], worldY: [...output[1]]}));
}
