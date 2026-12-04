export type IntegerKind = 'i64' | 'u32' | 'i32';
export type CellKind = IntegerKind | 'f64' | 'f32' | 'b16' | 'bf16' | 'b80' | 'b128';
export type ShortFloat = {readonly kind: 'b16' | 'bf16'; readonly bits: bigint};
export type WideFloat = {readonly kind: 'b80' | 'b128'; readonly bits: bigint};
export type Cell = bigint | number | ShortFloat | WideFloat;
export type ArgumentKind = CellKind | 'auto-int' | 'auto-float';
export type DirectResultKind = IntegerKind | 'f64' | 'f32';
type DirectValue<K> = K extends 'i64' | 'u32' ? bigint : number;
type DirectValues<K extends readonly DirectResultKind[]> = { -readonly [I in keyof K]: DirectValue<K[I]> };
type DirectResult<K extends readonly DirectResultKind[]> =
  K extends readonly [] ? undefined : K extends readonly [infer One] ? DirectValue<One> :
  number extends K['length'] ? number | bigint | (number | bigint)[] | undefined : DirectValues<K>;

type RowKind = 'f64' | 'f32';
type RowColumn<K extends RowKind> = K extends 'f64' ? Float64Array : Float32Array;
export interface RowProgram<K extends RowKind> {
  (count: number, inputs: readonly (number | RowColumn<K>)[], into?: readonly RowColumn<K>[]): readonly RowColumn<K>[];
  readonly lanes: 1 | 2 | 4;
}

type Slot = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type RegisterBank = 'f32' | 'f64' | 'i64';
export type RegisterColumns<K extends RegisterBank = RegisterBank> = Readonly<
  ('f32' extends K ? Record<`rf32_${Slot}`, Float32Array> : {}) &
  ('f64' extends K ? Record<`rf64_${Slot}`, Float64Array> : {}) &
  ('i64' extends K ? Record<`ri64_${Slot}`, BigInt64Array> : {})
>;
export interface RegisterProgram {
  (): WorthDump | undefined;
  readonly lanes: 1 | 2 | 4;
}
type RegisterFrameOptions<K extends RegisterBank> = {uniform?: readonly (keyof RegisterColumns<K>)[]; simd?: boolean};
type FloatSumColumn<K extends RegisterBank> = Extract<keyof RegisterColumns<K>, `rf64_${Slot}`>;
export interface RegisterSumProgram<C extends readonly string[]> {
  (): { -readonly [I in keyof C]: number };
  readonly lanes: 1 | 2 | 4;
}
export interface RegisterFrame<K extends RegisterBank = RegisterBank> {
  readonly lanes: number;
  readonly registers: RegisterColumns<K>;
  compile<const C extends readonly FloatSumColumn<K>[]>(source: string,
    options: RegisterFrameOptions<K> & {sum: C}): RegisterSumProgram<C>;
  compile(source: string, options?: RegisterFrameOptions<K>): RegisterProgram;
}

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

export interface WorthDump extends ByteOutput {
  readonly integerKind: IntegerKind;
  readonly floatKind: Exclude<CellKind, IntegerKind>;
  readonly integers: readonly (bigint | number)[];
  readonly floats: readonly (number | ShortFloat | WideFloat)[];
  readonly registers: Readonly<Partial<RegisterColumns>>;
  readonly lane?: number;
}
export type RunResult = Cell[] & {readonly dump?: WorthDump};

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
  programTypes(program: CompiledProgram): {int: IntegerKind; float: Exclude<CellKind, IntegerKind>};
  programTextMode(program: CompiledProgram): 'utf8' | 'utf16';
  callable(source: string, schema?: readonly ArgumentKind[]): ((...args: Cell[]) => RunResult) & {release(): void};
  compileDirect<const K extends readonly DirectResultKind[]>(source: string, schema: readonly ArgumentKind[],
    results: K): (...args: (number | bigint)[]) => DirectResult<K>;
  compileRows<K extends RowKind>(source: string, schema: readonly (K | 'auto-float')[],
    results: readonly K[], options?: {uniform?: readonly number[]; simd?: boolean}): RowProgram<K>;
  registerFrame(options?: {lanes?: number}): RegisterFrame;
  registerFrame<const K extends RegisterBank>(options: {lanes?: number; banks: readonly K[]}): RegisterFrame<K>;
  /** Internal, runtime-only transport between instances of the same build. */
  exportTemplate(program: CompiledProgram): Uint8Array;
  installTemplate(bytes: Uint8Array): CompiledProgram;
  bind(program: CompiledProgram, args?: readonly Cell[]): void;
  release(program: CompiledProgram): void;
  setData(values: ArrayLike<number>): number;
  run(options?: RunOptions): RunResult;
  resultKinds(): CellKind[];
  output(): Float64Array;
  byteOutput(): ByteOutput | undefined;
  stdoutWrites(): {readonly beforeResult: number; readonly bytes: Uint8Array}[];
}
