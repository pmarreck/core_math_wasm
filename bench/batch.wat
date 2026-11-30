;; Benchmark fixture: call the real scalar Wasm export repeatedly in Wasm.
;; No linear memory, globals, tables, recursion, or host I/O. The sole import
;; is bound directly to the packaged module's Wasm function, not a JS wrapper.
(module
  (import "math" "cr_sinf" (func $sin (param f32) (result f32)))
  ;; Return the f64 sum of count binary32 sine results for x=(index%16)/16.
  ;; Varied operands prevent a constant-input hoist from dominating the result.
  ;; Count is an
  ;; unsigned i32 at most 65536; negative host values and excess counts trap.
  ;; The private remaining counter decreases once for every actual kernel call.
  (func (export "batch") (param $count i32) (result f64)
    (local $remaining i32) (local $sum f64)
    (if (i32.gt_u (local.get $count) (i32.const 65536)) (then unreachable))
    (local.set $remaining (local.get $count))
    (block $done
      (loop $next
        (br_if $done (i32.eqz (local.get $remaining)))
        (local.set $sum (f64.add (local.get $sum)
          (f64.promote_f32 (call $sin
            (f32.mul (f32.convert_i32_u (i32.and
              (i32.sub (local.get $count) (local.get $remaining)) (i32.const 15)))
              (f32.const 0.0625))))))
        (local.set $remaining (i32.sub (local.get $remaining) (i32.const 1)))
        (br $next)))
    (local.get $sum)))
