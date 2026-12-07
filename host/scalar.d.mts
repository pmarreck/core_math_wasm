export interface KernelInfo {
  readonly symbol: string;
  readonly precision: 'binary64' | 'binary32' | 'binary16' | 'binaryb16' | 'binary80' | 'binary128';
  readonly arity?: number;
  readonly results?: number;
}

type EncodedFloat = {readonly kind: 'b16' | 'bf16' | 'b80' | 'b128'; readonly bits: bigint};
type Float = number | EncodedFloat;
type Scalar = Float | bigint;

export function bindKernel(instance: WebAssembly.Instance, inventory: readonly KernelInfo[], symbol: string): {
  readonly kind: 'f64' | 'f32' | 'i32' | 'u32' | 'i64' | 'u64' | EncodedFloat['kind'];
  readonly arity: number;
  readonly call: (...args: Scalar[]) => Scalar | [Float, Float];
};
export function canonicalF64Bits(value: number): bigint;
export function canonicalF32Bits(value: number): number;
