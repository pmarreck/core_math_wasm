import {Batch} from './batch.mjs';
import {program} from "./program.mjs";

// @big_o O(points) time and space. Both paths share the same resident inputs.
export function experiment(module, points, math = new WebAssembly.Instance(module).exports) {
  if (!Number.isInteger(points) || points < 1 || points > 4096) throw new RangeError('Choose 1 to 4096 points');
  const frame = new Batch(module).registerFrame({lanes:points, banks:['f64']});
  const {rf64_0:x, rf64_1:y, rf64_2:tx, rf64_3:ty, rf64_4:c, rf64_5:s,
    rf64_6:outX, rf64_7:outY} = frame.registers;
  for (let i = 0; i < points; i++) {
    x[i] = ((i * 37) % 101 - 50) / 7;
    y[i] = ((i * 19) % 97 - 48) / 11;
  }
  tx[0] = 7;
  ty[0] = -3;
  c[0] = Math.cos(0.42);
  s[0] = Math.sin(0.42);
  const left = new Float64Array(points);
  const right = new Float64Array(points);
  const {cm_add_f64:add, cm_mul_f64:mul, cm_sub_f64:sub} = math;
  // @big_o O(points), exactly eight exported arithmetic calls per point.
  function scalar() {
    const dx = tx[0], dy = ty[0], cos = c[0], sin = s[0];
    for (let i = 0; i < points; i++) {
      const a = x[i], b = y[i];
      left[i] = sub(add(dx, mul(a,cos)), mul(b,sin));
      right[i] = add(add(dy, mul(a,sin)), mul(b,cos));
    }
  }
  const started = performance.now();
  const worth = frame.compile(program, {uniform:['rf64_2','rf64_3','rf64_4','rf64_5']});
  return {inputs:[x,y,tx,ty,c,s], a:[left,right], b:[outX,outY], scalar, worth,
    compileMs:performance.now()-started};
}

// @big_o O(points) time, O(1) scratch. Compare each value before reducing.
export function compare(a,b) {
  let mismatch = null, left = 0, right = 0;
  for (let i = 0; i < a[0].length; i++) {
    for (let axis = 0; axis < 2; axis++) {
      const x = a[axis][i], y = b[axis][i];
      if (mismatch === null && (!Number.isFinite(x) || !Object.is(x,y))) mismatch = i;
      left += x;
      right += y;
    }
  }
  return {mismatch,left,right};
}

// @big_o O(passes * points). Vary the translation to require fresh output.
function sample(run,tx,passes) {
  const start = performance.now();
  for (let i = 0; i < passes; i++) {
    tx[0] = 7 + i / 1024;
    run();
  }
  return performance.now() - start;
}

// @big_o O(points * passes) time per trial, O(points) space.
export function benchmark(module, points) {
  const start = performance.now();
  const {inputs,a,b,scalar,worth,compileMs} = experiment(module,points);
  const setupMs = performance.now() - start - compileMs;
  const passes = Math.ceil(262144 / points);
  const trials = [];
  for (let i = 0; i < 12; i++) {
    const trial = {};
    const order = i % 2 ? ['worth','scalar'] : ['scalar','worth'];
    for (const path of order) trial[path] = sample(path === 'scalar' ? scalar : worth,inputs[2],passes);
    const check = compare(a,b);
    if (check.mismatch !== null || check.left !== check.right) return {...check, round:i+1};
    if (i >= 2) trials.push(trial);
  }
  return {...compare(a,b),trials,passes,points,compileMs,setupMs};
}
