import type {Batch} from '../host/batch.mjs';

export interface Input {
  readonly steps: number;
  readonly initial: number;
  readonly delta: number;
  readonly args: readonly [bigint, number, number];
}

export function input(steps: number, initial: number, delta: number): Input {
  return {steps, initial, delta, args: [BigInt(steps), initial, delta]};
}

export function fixtures(steps: number): Input[] {
  return Array.from({length: 32}, (_, index) =>
    input(steps, (index - 16) / 32, (index % 7 - 3) / 128));
}

export function native(input: Input): number {
  let value = input.initial;
  for (let i = 0; i < input.steps; ++i) {
    value = Math.fround(Math.sin(Math.fround(value))) + input.delta;
  }
  return value;
}

export function createPaths(module: WebAssembly.Module, implementation: typeof Batch) {
  const {cr_sinf} = new WebAssembly.Instance(module, {}).exports;
  if (typeof cr_sinf !== 'function') throw new TypeError('expected a cr_sinf export');
  const sin = cr_sinf as (value: number) => number;
  const client = new implementation(module);
  const program = client.compile('$1 $0 repeat sin32 $2 fadd end f.', ['i64', 'f64', 'f64']);

  return {
    native,
    direct(input: Input): number {
      let value = input.initial;
      for (let i = 0; i < input.steps; ++i) {
        value = sin(value) + input.delta;
      }
      return value;
    },
    compiled(input: Input): number {
      client.bind(program, input.args);
      const values = client.run();
      const [result] = values;
      if (values.length !== 1 || typeof result !== 'number') throw new TypeError('expected one floating result');
      return result;
    },
    release() {
      client.release(program);
    },
  };
}
