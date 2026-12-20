import {Batch} from './batch.mjs';
import {program} from './program.mjs';

const lanes = 4096;

// @big_o O(points) time and space. Both paths share the same resident inputs.
function prepareFrame(batch, offset, points, math) {
  const frame = batch.registerFrame({lanes:points, banks:['f64']});
  const {rf64_0:x, rf64_1:y, rf64_2:tx, rf64_3:ty, rf64_4:c, rf64_5:s,
    rf64_6:outX, rf64_7:outY} = frame.registers;
  for (let i = 0; i < points; i++) {
    x[i] = (((offset+i) * 37) % 101 - 50) / 7;
    y[i] = (((offset+i) * 19) % 97 - 48) / 11;
  }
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
export function compare(a,b,offset=0,totals={mismatch:null,left:0,right:0}) {
  for (let i = 0; i < a[0].length; i++) {
    for (let axis = 0; axis < 2; axis++) {
      const x = a[axis][i], y = b[axis][i];
      if (totals.mismatch === null && (!Number.isFinite(x) || !Object.is(x,y))) totals.mismatch = offset+i;
      totals.left += x;
      totals.right += y;
    }
  }
  return totals;
}

// @big_o O(points) setup, execution and verification. Keep every frame resident.
export function experiment(module, points, math = new WebAssembly.Instance(module).exports) {
  if (!Number.isInteger(points) || points < 1 || points > 16384) throw new RangeError('Choose 1 to 16384 points');
  const batch = new Batch(module);
  const frames = [];
  for (let offset = 0; offset < points; offset += lanes)
    frames.push(prepareFrame(batch, offset, Math.min(lanes,points-offset), math));
  return {
    frames,
    compileMs:frames.reduce((ms,f)=>ms+f.compileMs,0),
    scalar(dx) {
      for (const f of frames) { f.inputs[2][0] = dx; f.scalar(); }
    },
    worth(dx) {
      for (const f of frames) { f.inputs[2][0] = dx; f.worth(); }
    },
    check() {
      return frames.reduce((totals,f,i)=>compare(f.a,f.b,i*lanes,totals),undefined);
    }
  };
}

// Replay the same translations on both paths, even with different timing windows.
// @big_o O(copies * passes * points) with one clock interval for the whole window.
function sample(run,passes,copies) {
  const start = performance.now();
  for (let j = 0; j < copies; j++)
    for (let i = 0; i < passes; i++) run(7 + i / 1024);
  return performance.now() - start;
}

// @big_o O(copies) total work in base sequences, bounded even if the clock stalls.
export function calibrate(measure) {
  let copies = 1;
  // Confirm the interval so one scheduling pause cannot end calibration early.
  while (copies < 128 && (measure(copies) < 4 || measure(copies) < 4)) copies *= 2;
  return copies;
}

// @big_o O(n log n) for n paired trials, always ten in the demo.
export function medianUs(trials,path,passes) {
  const times = trials.map(t=>t[path]).sort((a,b)=>a-b);
  const mid = Math.floor(times.length/2);
  return (times[mid]+times[times.length-1-mid])*500/passes;
}

// @big_o O(points * passes) time per trial, O(points) space.
export function benchmark(module, points) {
  const start = performance.now();
  const cloud = experiment(module,points);
  const setupMs = performance.now() - start - cloud.compileMs;
  const sequence = Math.ceil(262144 / points);
  const copies = {scalar:1,worth:1};
  const trials = [];
  let check;
  for (let i = 0; i < 12; i++) {
    const trial = {};
    const order = i % 2 ? ['worth','scalar'] : ['scalar','worth'];
    for (const path of order) {
      const measure = count => sample(cloud[path],sequence,count);
      if (i === 1) copies[path] = calibrate(measure);
      else trial[path] = measure(copies[path]);
    }
    check = cloud.check();
    if (check.mismatch !== null || check.left !== check.right) return {...check, round:i+1};
    if (i >= 2) trials.push(trial);
  }
  const passes = {scalar:sequence*copies.scalar,worth:sequence*copies.worth};
  const median = {scalar:medianUs(trials,'scalar',passes.scalar),worth:medianUs(trials,'worth',passes.worth)};
  return {...check,trials,passes,median,points,batchCalls:cloud.frames.length,compileMs:cloud.compileMs,setupMs};
}
