export interface KernelInfo {
  readonly symbol: string;
  readonly precision: 'binary64' | 'binary32' | 'binary16' | 'binaryb16' | 'binary80' | 'binary128';
  readonly arity?: number;
  readonly results?: number;
}

type EncodedFloat = {readonly kind: 'b16' | 'bf16' | 'b80' | 'b128'; readonly bits: bigint};
type Float = number | EncodedFloat;

export function bindKernel(instance: WebAssembly.Instance, inventory: readonly KernelInfo[], symbol: string): {
  readonly kind: 'f64' | 'f32' | EncodedFloat['kind'];
  readonly arity: number;
  readonly call: (...args: Float[]) => Float | [Float, Float];
};
export function canonicalF64Bits(value: number): bigint;
export function canonicalF32Bits(value: number): number;
