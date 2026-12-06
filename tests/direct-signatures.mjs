import assert from 'node:assert/strict';

export function verifyDirectSignatures(batch) {
  const min = -(1n << 63n), max = (1n << 63n) - 1n;
  const inputs = [max, 1n, min, 3n, -4n, 0n];
  for (let arity = 1; arity <= inputs.length; ++arity) {
    const args = inputs.slice(0, arity);
    const terms = args.map((_, index) => `$${index} wrap_add`).join(' ');
    const call = batch.compileDirect(`i64 stacktypes 0 ${terms} .`, Array(arity).fill('auto-int'), ['i64']);
    assert.equal(call(...args), BigInt.asIntN(64, args.reduce((a,b) => a + b, 0n)));
    assert.throws(() => call(...args.slice(1)), {code:'arity'});
    assert.throws(() => call(...args, 0n), {code:'arity'});
    for (const bad of [1, min - 1n, max + 1n]) {
      assert.throws(() => call(...args.slice(0, -1), bad), {code:'arg_type'});
    }
  }
  const checked = batch.compileDirect('$0 S>F $1 S>F f/ to_i .', ['i64','i64'], ['i64']);
  assert.throws(() => checked(1n, 0n), {code:'conversion'});
  assert.equal(checked(0n, 1n), 0n);
  const mixed = batch.compileDirect('$0 S>F $1 f+ f.', ['i64','f64'], ['f64']);
  assert.equal(mixed(42n, 0.5), 42.5);

  for (const kind of ['f32','f64']) {
    const schema = [kind, kind];
    const add = batch.compileDirect(`${kind} stacktypes $0 $1 f+ f.`, schema, [kind]);
    const a = 1 + 2 ** -25, b = 2 ** -25;
    assert.equal(add(a, b), kind === 'f32' ? 1 : a + b);
    assert.equal(add(-0, -0), -0);
    assert(Number.isNaN(add(NaN, 1)));
    assert.throws(() => add(1), {code:'arity'});
    assert.throws(() => add(1, 2, 3), {code:'arity'});
    assert.throws(() => add(1, 2n), {code:'arg_type'});
    const pair = batch.compileDirect(`${kind} stacktypes $0 $1 f+ f. $0 $1 f- f.`, schema, schema);
    assert.deepEqual(pair(5, 2), [7, 3]);
    const unsigned = batch.compileDirect(`u32 ${kind} stacktypes $0 $1 f+ to_unsigned .`, schema, ['u32']);
    assert.equal(unsigned(4, 3), 7n);
  }
}
