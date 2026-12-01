;; Calls a scalar Wasm kernel with exact IEEE operand encodings. The adapter
;; has no memory. Only the integer operands and result cross into JavaScript.
(module
  (import "kernel" "call" (func $kernel (param f64 f64) (result f64)))

  ;; Reinterpret each i64 as f64 inside Wasm, preserving signaling NaNs.
  (func (export "call") (param $first i64) (param $second i64) (result i64)
    local.get $first
    f64.reinterpret_i64
    local.get $second
    f64.reinterpret_i64
    call $kernel
    i64.reinterpret_f64))
