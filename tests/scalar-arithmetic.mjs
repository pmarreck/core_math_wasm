import assert from 'node:assert/strict';

const operations = {
  add: (a,b) => a + b,
  sub: (a,b) => a - b,
  mul: (a,b) => a * b,
  div: (a,b) => a / b,
};
const nativeFloats = ['f32','f64'];
const integers = ['i32','u32','i64','u64'];
const formats = {b16:[11,15,false], bf16:[8,127,false], b80:[64,16383,true], b128:[113,16383,false]};
const allFloats = [...nativeFloats, ...Object.keys(formats)];
const symbol = (op, kind) => `cm_${op}_${kind}`;

export function arithmeticNamesFor(floatTypes = allFloats) {
  return [...integers, ...floatTypes].flatMap(kind => Object.keys(operations).map(op => symbol(op, kind)));
}

export const arithmeticNames = arithmeticNamesFor();

export function verifyArithmetic(wasm, floatTypes = allFloats) {
  for (const kind of nativeFloats.filter(kind => floatTypes.includes(kind))) {
    const round = kind === 'f32' ? Math.fround : n => n;
    const tiny = kind === 'f32' ? 2 ** -149 : Number.MIN_VALUE;
    const huge = kind === 'f32' ? Math.fround(3.4028234663852886e38) : Number.MAX_VALUE;
    for (const [op, ref] of Object.entries(operations)) {
      const run = wasm[symbol(op, kind)];
      for (const [a,b] of [[7.25,2.5], [-0,0], [-0,-0], [1,-0], [tiny,2], [huge,2], [Infinity,0], [NaN,3]]) {
        assert.equal(run(a,b), round(ref(round(a),round(b))), symbol(op, kind));
      }
    }
  }

  for (const kind of integers) {
    const width = Number(kind.slice(1));
    const signed = kind[0] === 'i';
    const truncate = signed ? BigInt.asIntN : BigInt.asUintN;
    const min = signed ? -(1n << BigInt(width - 1)) : 0n;
    const max = (1n << BigInt(signed ? width - 1 : width)) - 1n;
    const carrier = n => width === 32 ? Number(n) : n;
    for (const [op, ref] of Object.entries(operations)) {
      const run = wasm[symbol(op, kind)];
      const pairs = [[max,2n], [max,max], [min,2n], [min,1n], [signed ? -7n : 7n,3n]];
      if (op === 'div') {
        assert.throws(() => run(carrier(1n),carrier(0n)), WebAssembly.RuntimeError);
        if (signed) assert.throws(() => run(carrier(min),carrier(-1n)), WebAssembly.RuntimeError);
      }
      for (const [a,b] of pairs) {
        assert.equal(truncate(width, BigInt(run(carrier(a),carrier(b)))), truncate(width, ref(a,b)), symbol(op, kind));
      }
    }
  }

  const view = new DataView(wasm.memory.buffer);
  for (const [kind, [precision,bias,explicit]] of Object.entries(formats)) {
    if (!floatTypes.includes(kind)) continue;
    const fractionBits = BigInt(precision - 1);
    const exponent = BigInt(precision - Number(!explicit));
    const normal = (e, fraction = 0n) => (BigInt(e + bias) << exponent) | fraction | (explicit ? 1n << fractionBits : 0n);
    const one = normal(0), two = normal(1), three = normal(1,1n << (fractionBits - 1n));
    const six = normal(2,1n << (fractionBits - 1n));
    const wide = precision >= 64;
    const offset = wide ? wasm[kind === 'b80' ? 'cm_binary80_buffer' : 'cm_binary128_buffer']() : 0;
    const run = (op, a, b) => {
      const call = wasm[symbol(op, kind)];
      if (!wide) return BigInt(call(Number(a),Number(b)));
      view.setBigUint64(offset + 8, 0xffffffffffffffffn, true);
      call(BigInt.asUintN(64,a), a >> 64n, BigInt.asUintN(64,b), b >> 64n, offset);
      return view.getBigUint64(offset, true) | (view.getBigUint64(offset + 8, true) << 64n);
    };
    for (const [op, expected] of Object.entries({add:normal(3), sub:normal(2), mul:normal(3,1n << (fractionBits - 1n)), div:three})) {
      assert.equal(run(op, six, two), expected, symbol(op, kind));
    }
    assert.equal(run('add', one, normal(-precision)), one, `${kind} nearest-even midpoint`);
    assert.equal(run('mul', 1n, two), 2n, `${kind} subnormal multiply`);
    assert.equal(run('div', 3n, two), 2n, `${kind} subnormal divide midpoint`);
    if (kind === 'b80') assert.throws(() => run('add', 0x3fff0000000000000000n, two), WebAssembly.RuntimeError);
  }
}

export function verifyArithmeticLowering(wat) {
  for (const kind of [...nativeFloats, ...integers]) for (const op of Object.keys(operations)) {
    const name = symbol(op, kind);
    const fn = wat.match(new RegExp(`\\(export "${name}" \\(func (\\d+)\\)\\)`))?.[1];
    assert(fn, name);
    const width = kind.replace(/^u/u,'i');
    const instruction = op === 'div' && width[0] === 'i' ? `div_${kind[0] === 'u' ? 'u' : 's'}` : op;
    const body = wat.match(new RegExp(String.raw`\(func \(;${fn};\) [^\n]+\n\s+local\.get ([01])\n\s+local\.get ([01])\n\s+${width}\.${instruction}\)`));
    assert(body, `${name} must use two argument loads and one ${width}.${instruction}`);
    assert.deepEqual(body.slice(1).sort(), ['0','1'], name);
    if (op === 'sub' || op === 'div') assert.equal(body[1], '0', name);
  }
}
