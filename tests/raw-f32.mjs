import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

function assemble(source) {
  const result = spawnSync('wat2wasm', ['-', '-o', '-'], {input:source});
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr.toString());
  return new WebAssembly.Module(result.stdout);
}

// An isolated Wasm guest deliberately returns an unquieted input. Calling it
// through the same imports proves the bridge preserves signaling bits.
const identity = '(module (func (export "control") (param f32) (result f32) local.get 0))';
const first = 0x7f800001;
const stop = 0x7fc00000;
const sign = 0x80000000;

export function rawF32(wasm, symbols) {
  const control = new WebAssembly.Instance(assemble(identity)).exports.control;
  const names = ['control', ...symbols];
  for (const name of names) assert.match(name, /^\w+$/u);
  const imports = names.map((name, i) =>
    `(import "product" "${name}" (func $kernel${i} (param f32) (result f32)))`);
  const calls = names.map((name, i) => `
  (func (export "${name}") (param $bits i32) (result i32)
    (i32.reinterpret_f32 (call $kernel${i} (f32.reinterpret_i32 (local.get $bits)))))
  ;; Every signaling NaN must produce a quiet NaN. The first failing encoding
  ;; is returned to the host so the sign and payload are available in errors.
  (func (export "${name}_first_unquiet") (param $bits i32) (param $stop i32) (result i32)
    (block $done
      (loop $next
        (br_if $done (i32.ge_u (local.get $bits) (local.get $stop)))
        (if (i32.ne
              (i32.and (i32.reinterpret_f32 (call $kernel${i} (f32.reinterpret_i32 (local.get $bits))))
                       (i32.const 0x7fc00000))
              (i32.const 0x7fc00000))
          (then (return (local.get $bits))))
        (local.set $bits (i32.add (local.get $bits) (i32.const 1)))
        (br $next)))
    (i32.const 0))`);
  const adapter = assemble(`(module\n${imports.join('\n')}\n${calls.join('\n')}\n)`);
  const exports = new WebAssembly.Instance(adapter, {product:{...wasm, control}}).exports;
  assert.equal(exports.control(first), first, 'Wasm boundary must preserve signaling NaN bits');
  assert.equal(exports.control_first_unquiet(first, stop), first, 'upstream quieting check must reject the control');
  return exports;
}

export function assertQuietNaNs(raw, symbols) {
  for (const symbol of symbols) for (const offset of [0, sign]) {
    const failed = raw[`${symbol}_first_unquiet`](first + offset, stop + offset) >>> 0;
    assert.equal(failed, 0, `${symbol} did not quiet input 0x${failed.toString(16)}`);
  }
  return symbols.length * 2 * (stop - first);
}

let binaryAdapter, pairAdapter;

export function rawF32Shaped(wasm, symbol, pair) {
  if (pair) {
    pairAdapter ??= assemble(`(module
      (import "product" "kernel" (func $kernel (param f32 i32 i32)))
      (func (export "call") (param $input i32) (param $out i32)
        (call $kernel (f32.reinterpret_i32 (local.get $input)) (local.get $out)
          (i32.add (local.get $out) (i32.const 4)))))`);
    const call = new WebAssembly.Instance(pairAdapter, {product:{kernel:wasm[symbol]}}).exports.call;
    const offset = wasm.cm_sincos32_buffer();
    const buffer = new DataView(wasm.memory.buffer, offset, 8);
    return input => {
      call(input,offset);
      return [buffer.getUint32(0,true),buffer.getUint32(4,true)];
    };
  }
  binaryAdapter ??= assemble(`(module
    (import "product" "kernel" (func $kernel (param f32 f32) (result f32)))
    (func (export "call") (param $a i32) (param $b i32) (result i32)
      (i32.reinterpret_f32 (call $kernel (f32.reinterpret_i32 (local.get $a))
        (f32.reinterpret_i32 (local.get $b))))))`);
  const call = new WebAssembly.Instance(binaryAdapter, {product:{kernel:wasm[symbol]}}).exports.call;
  return (a,b) => [call(a,b) >>> 0];
}
