import type {Batch, BatchError} from '../host/batch.mjs';
import {createPaths, fixtures, input} from '../integration/sine.mts';

function equal(actual: number, expected: number, message: string): void {
  if (!Object.is(actual, expected)) throw new Error(`${message}: ${actual} !== ${expected}`);
}

export function verify(module: WebAssembly.Module, BatchImpl: typeof Batch, ErrorImpl: typeof BatchError): void {
  const batch = new BatchImpl(module);
  const root = batch.compileDirect('$0 sqrt f.', ['f64'], ['f64']);
  const pair = batch.compileDirect('$0 . 2.0 sqrt f.', ['i64'], ['i64','f64']);
  const number: number = root(2);
  const [tag, value]: [bigint, number] = pair(7n);
  equal(number, Math.SQRT2, 'typed scalar result');
  equal(value, number, 'typed tuple float');
  if (tag !== 7n) throw new Error('typed tuple bigint');
  const signedAdd = batch.compileDirect('i32 stacktypes $0 $1 wrap_add .', ['i32', 'i32'], ['i32']);
  const signedResult: number = signedAdd(2147483647, 1);
  equal(signedResult, -2147483648, 'typed signed i32 result');

  const scaleRows = batch.compileRows('f32 stacktypes $0 $1 fmul f.',
    ['f32','f32'], ['f32'], {uniform:[1]});
  const scaled: readonly Float32Array[] = scaleRows(3,[Float32Array.of(-0,2,3),2]);
  equal(scaled[0][0],-0,'typed row negative zero');
  equal(scaled[0][2],6,'typed row scalar tail');

  const frame = batch.registerFrame();
  const {rf64_0: total, ri64_0: bits} = frame.registers;
  const step = frame.compile('rf64_0 2.0 fadd wf64_0 ri64_0 bnot wi64_0');
  total[0] = 4;
  bits[0] = 42n;
  step();
  equal(total[0], 6, 'typed resident float');
  if (bits[0] !== ~42n) throw new Error('typed resident bigint');
  const only64 = batch.registerFrame({banks: ['f64']});
  const repeat = only64.compile('rf64_0 exp wf64_1', {uniform:['rf64_0']});
  repeat();
  equal(only64.registers.rf64_1[0], 1, 'typed f64-only resident kernel');
  const fold = only64.compile('rf64_1 wf64_2', {sum:['rf64_2','rf64_0']});
  const [newSum, existingSum]: [number,number] = fold();
  equal(newSum, 1, 'typed first resident sum');
  equal(existingSum, 0, 'typed second resident sum');
  const snapshot = only64.compile('rf64_1 dump')();
  equal(snapshot?.registers.rf64_1?.[0] ?? NaN, 1, 'typed register snapshot');
  const dump = batch.callable('5 dump');
  try {
    if (dump().dump?.integers[0] !== 5n) throw new Error('typed stack snapshot');
  } finally {
    dump.release();
  }

  const paths = createPaths(module, BatchImpl);
  try {
    // Test rebinding across changing counts, initial values and offsets.
    for (const steps of [0, 1, 2, 16, 64, 128, 256, 512, 65536]) {
      for (const scenario of fixtures(steps)) {
        const expected = paths.native(scenario);
        equal(paths.direct(scenario), expected, 'direct Wasm versus JS');
        equal(paths.compiled(scenario), expected, 'precompiled Wasm versus JS');
      }
    }
    for (const scenario of [input(0, -0, 0.125), input(1, -0, -0), input(1, Infinity, 0)]) {
      const expected = paths.native(scenario);
      equal(paths.direct(scenario), expected, 'direct special value');
      equal(paths.compiled(scenario), expected, 'precompiled special value');
    }
    // Expected sample values derive directly from sinf(0) and the added offset.
    const single = input(1, 0, 0.125);
    for (const evaluate of [paths.native, paths.direct, paths.compiled]) {
      equal(evaluate(single), 0.125, 'one known iteration');
    }
    try {
      paths.compiled(input(65537, 0, 0));
      throw new Error('expected loop_limit from packaged runtime');
    } catch (error) {
      if (!(error instanceof ErrorImpl) || error.code !== 'loop_limit') throw error;
    }
    equal(paths.compiled(single), 0.125, 'rebind after a failed run');
  } finally {
    paths.release();
  }
}
