export type CellKind = 'i64' | 'u32' | 'f64' | 'f32' | 'b16' | 'bf16' | 'b80' | 'b128';
export type ShortFloat = {readonly kind: 'b16' | 'bf16'; readonly bits: bigint};
export type WideFloat = {readonly kind: 'b80' | 'b128'; readonly bits: bigint};
export type Cell = bigint | number | ShortFloat | WideFloat;
export type ArgumentKind = CellKind | 'auto-int' | 'auto-float';

declare const handle: unique symbol;
export type CompiledProgram = { readonly [handle]: true };

export interface RunOptions {
  dataLength?: number;
  seed?: bigint;
  stream?: bigint;
  secureSeed?: Uint8Array;
}

export interface ByteOutput {
  readonly stdout?: Uint8Array;
  readonly stderr?: Uint8Array;
}

type BatchModuleSource = BufferSource | Response;
type BatchModuleLoader = () => BatchModuleSource | Promise<BatchModuleSource>;
export function loadBatchModule(loaders: {
  baseline: BatchModuleLoader;
  simd?: BatchModuleLoader;
}): Promise<WebAssembly.Module>;

export class BatchError extends Error {
  constructor(status: number, detail?: string);
  readonly code: string | undefined;
}

export class Batch {
  constructor(module: WebAssembly.Module);
  compile(source: string, schema?: readonly ArgumentKind[]): CompiledProgram;
  programTypes(program: CompiledProgram): {int: 'i64' | 'u32'; float: Exclude<CellKind, 'i64' | 'u32'>};
  programTextMode(program: CompiledProgram): 'utf8' | 'utf16';
  callable(source: string, schema?: readonly ArgumentKind[]): ((...args: Cell[]) => Cell[]) & {release(): void};
  /** Internal, runtime-only transport between instances of the same build. */
  exportTemplate(program: CompiledProgram): Uint8Array;
  installTemplate(bytes: Uint8Array): CompiledProgram;
  bind(program: CompiledProgram, args?: readonly Cell[]): void;
  release(program: CompiledProgram): void;
  setData(values: ArrayLike<number>): number;
  run(options?: RunOptions): Cell[];
  output(): Float64Array;
  byteOutput(): ByteOutput | undefined;
  stdoutWrites(): {readonly beforeResult: number; readonly bytes: Uint8Array}[];
}
