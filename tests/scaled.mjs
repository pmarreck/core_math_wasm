import assert from 'node:assert/strict';
import {loadProduct} from '../integration/product.mjs';

const {module, Batch} = await loadProduct(process.argv[2]);
const client = new Batch(module);
const modes = ['toward_zero', 'floor', 'ceil', 'nearest_even'];

function reference(a, b, d, mode) {
  const product = a * b;
  let quotient = product / d;
  const delta = product - quotient * d;
  if (delta !== 0n) {
    const away = (product < 0n) === (d < 0n) ? 1n : -1n;
    if (mode === 'floor' && away === -1n) --quotient;
    if (mode === 'ceil' && away === 1n) ++quotient;
    if (mode === 'nearest_even') {
      const twice = 2n * (delta < 0n ? -delta : delta);
      const denominator = d < 0n ? -d : d;
      if (twice > denominator || (twice === denominator && quotient % 2n !== 0n)) quotient += away;
    }
  }
  return [quotient, product - quotient * d];
}

for (const [type, fits, edge] of [
  ['i64', n => BigInt.asIntN(64, n) === n, [-(1n << 63n), -5n, -2n, 0n, 1n, 3n, (1n << 63n) - 1n]],
  ['u32', n => BigInt.asUintN(32, n) === n, [0n, 1n, 2n, 5n, (1n << 32n) - 1n]],
]) {
  for (const mode of modes) {
    const prelude = `${type} stacktypes ${mode} integer_rounding`;
    const schema = [type, type, type];
    const quotientOnly = client.compile(`${prelude} $0 $1 $2 */ .`, schema);
    const withRemainder = client.compile(`${prelude} $0 $1 $2 */mod . .`, schema);
    for (const a of edge) for (const b of edge) for (const d of edge) {
      const args = [a, b, d];
      const expected = d === 0n ? null : reference(a, b, d, mode);
      for (const [handle, arity] of [[quotientOnly, 1], [withRemainder, 2]]) {
        client.bind(handle, args);
        if (expected === null) assert.throws(() => client.run(), {code:'divide_zero'});
        else {
          const values = expected.slice(0, arity);
          if (values.every(fits)) assert.deepEqual(client.run(), values, `${type} ${mode} ${args}`);
          else assert.throws(() => client.run(), {code:'overflow'});
        }
      }
    }
    client.release(quotientOnly);
    client.release(withRemainder);
  }
}
const short = client.compile('1 2 */');
client.bind(short);
assert.throws(() => client.run(), {code:'underflow'});
client.release(short);
const compiled = client.compile('Nearest_even Integer_rounding 1999 825 10000 */Mod . .');
const installed = client.installTemplate(client.exportTemplate(compiled));
client.bind(installed);
assert.deepEqual(client.run(), [165n, -825n]);
client.release(installed);
client.release(compiled);
console.log('Widened integer division matches a BigInt reference for all four program rounding modes');
