import type {ArgumentKind, ByteOutput, Cell, CellKind, RunOptions, WorthDump} from './batch.mjs';

export interface TemplateJob extends Omit<RunOptions, 'dataLength'> {
  readonly args?: readonly Cell[];
  readonly data?: Float64Array | readonly number[];
}

export interface TemplateResult extends ByteOutput {
  readonly values: Cell[];
  readonly output: Float64Array;
  readonly kinds?: CellKind[];
  readonly dump?: WorthDump;
}

export class TemplateJobError extends Error {
  readonly jobIndex: number;
  readonly code: string | undefined;
}

export class TemplatePool {
  private constructor();
  static create(module: WebAssembly.Module, source: string, schema?: readonly ArgumentKind[],
    options?: {workers?: number}): Promise<TemplatePool>;
  run(jobs: readonly TemplateJob[]): Promise<TemplateResult[]>;
  close(): Promise<void>;
}
