const precisions = {
  binary64:'f64', binary32:'f32', binary16:'b16', binaryb16:'bf16', binary80:'b80', binary128:'b128',
};
const widths = {f64:8, f32:4, b16:2, bf16:2, b80:10, b128:16};
const buffers = {
  f64:'cm_sincos64_buffer', f32:'cm_sincos32_buffer', b16:'cm_sincos16_buffer', bf16:'cm_sincos16_buffer',
  b80:'cm_binary80_buffer', b128:'cm_binary128_buffer',
};
const bits = new DataView(new ArrayBuffer(8));
const arithmeticName = /^cm_(?:add|sub|mul|div)_(f32|f64|i32|u32|i64|u64|b16|bf16|b80|b128)$/u;

/** Get IEEE bits for replay, choosing the positive quiet encoding for NaN. */
export function canonicalF64Bits(value) {
  if (typeof value !== 'number') throw new TypeError('expected an f64 number');
  if (Number.isNaN(value)) return 0x7ff8000000000000n;
  bits.setFloat64(0, value, true);
  return bits.getBigUint64(0, true);
}

/** Round to f32 and get IEEE bits for replay. */
export function canonicalF32Bits(value) {
  if (typeof value !== 'number') throw new TypeError('expected an f32 number');
  if (Number.isNaN(value)) return 0x7fc00000;
  bits.setFloat32(0, value, true);
  return bits.getUint32(0, true);
}

/** Resolve a qualified name once, returning a callable bound to this instance. */
export function bindKernel(instance, inventory, symbol) {
  const entry = inventory.find(kernel => kernel.symbol === symbol);
  const exports = instance.exports;
  const kernel = Object.hasOwn(exports, symbol) ? exports[symbol] : undefined;
  if (typeof kernel === 'function') {
    if (symbol === 'cm_sqrt64') return {kind:'f64', arity:1, call:kernel};
    if (symbol === 'cm_sqrt32') return {kind:'f32', arity:1, call:kernel};
  }
  const arithmetic = arithmeticName.exec(symbol)?.[1];
  if ((!entry && !arithmetic) || typeof kernel !== 'function') throw new RangeError(`unknown or unlinked CORE-MATH kernel ${symbol}`);
  const kind = arithmetic ?? precisions[entry.precision];
  const arity = arithmetic ? 2 : entry.arity ?? 1;
  const results = entry?.results ?? 1;
  if (kind === 'i32' || kind === 'i64') return {kind, arity, call:kernel};
  if (kind === 'u32') {
    const carrier = value => Number(BigInt.asUintN(32, value));
    return {kind, arity, call:(a,b) => BigInt(kernel(carrier(a), carrier(b)) >>> 0)};
  }
  if (kind === 'u64') return {kind, arity, call:(a,b) => BigInt.asUintN(64, kernel(a,b))};
  const native = kind === 'f64' || kind === 'f32';
  if (native && results === 1) return {kind, arity, call:kernel};

  const width = widths[kind];
  const wide = width > 8;
  const encode = value => {
    if (value?.kind !== kind || typeof value.bits !== 'bigint' || BigInt.asUintN(width * 8, value.bits) !== value.bits) {
      throw new TypeError(`expected exact ${kind} bits`);
    }
    return value.bits;
  };
  if (!wide && results === 1) {
    const result = bits => ({kind, bits:BigInt(bits & 0xffff)});
    const call = arity === 1 ? x => result(kernel(Number(encode(x)))) :
      (x, y) => result(kernel(Number(encode(x)), Number(encode(y))));
    return {kind, arity, call};
  }

  const offset = exports[buffers[kind]]();
  const view = new DataView(exports.memory.buffer);
  if (wide) {
    const result = () => ({kind, bits:view.getBigUint64(offset, true) | (view.getBigUint64(offset + 8, true) << 64n)});
    const call = arity === 1 ? x => {
      const a = encode(x);
      kernel(BigInt.asUintN(64, a), a >> 64n, offset);
      return result();
    } : (x, y) => {
      const a = encode(x), b = encode(y);
      kernel(BigInt.asUintN(64, a), a >> 64n, BigInt.asUintN(64, b), b >> 64n, offset);
      return result();
    };
    return {kind, arity, call};
  }

  const read = kind === 'f64' ? at => view.getFloat64(at, true) : kind === 'f32' ? at => view.getFloat32(at, true) :
    at => ({kind, bits:BigInt(view.getUint16(at, true))});
  return {kind, arity, call(x) {
    kernel(native ? x : Number(encode(x)), offset, offset + width);
    return [read(offset), read(offset + width)];
  }};
}
