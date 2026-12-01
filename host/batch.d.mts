export type CellKind = 'i64' | 'f64';
export type Cell = bigint | number;

declare const handle: unique symbol;
export type CompiledProgram = { readonly [handle]: true };

export interface RunOptions {
  dataLength?: number;
  seed?: bigint;
  stream?: bigint;
  secureSeed?: Uint8Array;
}

export class BatchError extends Error {
  constructor(status: number);
  readonly code: string | undefined;
}

export class Batch {
  constructor(module: WebAssembly.Module);
  compile(source: string, schema?: readonly CellKind[]): CompiledProgram;
  bind(program: CompiledProgram, args?: readonly Cell[]): void;
  release(program: CompiledProgram): void;
  setData(values: ArrayLike<number>): number;
  run(options?: RunOptions): Cell;
  output(): Float64Array;
}
