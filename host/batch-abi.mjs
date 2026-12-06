const names = [
  'ok', 'input_limit', 'syntax', 'nesting', 'instruction_limit', 'storage_full',
  'invalid_handle', 'arity', 'arg_type', 'not_bound', 'underflow', 'overflow',
  'divide_zero', 'conversion', 'loop_limit', 'work_limit', 'final_shape', 'matrix_bounds',
  'missing_seed', 'invalid_template', 'result_limit', 'boolean', 'shift_range', 'exponent_range',
  'expectation_failed', 'unresolved_rounding', 'unsupported_rounding', 'unsupported_kernel', 'type_conflict',
  'invalid_string', 'string_limit', 'echo_length', 'echo_byte', 'echo_limit',
  'text_mode', 'format_syntax', 'format_limit', 'not_lowerable', 'result_shape', 'unsupported_stack_type',
];

export class BatchError extends Error {
  constructor(status, detail) {
    super(detail ?? names[status] ?? `unexpected batch status ${status}`);
    this.name = 'BatchError';
    this.code = names[status];
  }
}

export const cellTags = Object.freeze({i64:1, f64:2, u32:3, f32:4, b16:5, bf16:6, b80:7, b128:8, i32:9, 'auto-int':254, 'auto-float':255});
export const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

export function check(status) {
  if (status !== 0) throw new BatchError(status);
}

export function integerKind(types) {
  return types & 0x100 ? 'i32' : types & 1 ? 'u32' : 'i64';
}

export function i32(value) {
  if (typeof value !== 'number' || (value | 0) !== value) throw new BatchError(8);
  return value;
}

export function i64(value) {
  if (typeof value !== 'bigint' || BigInt.asIntN(64, value) !== value) throw new BatchError(8);
  return value;
}

export function directI32Callable(run, arity, finish) {
  switch (arity) {
    case 1: return function (a) {
      if (arguments.length !== 1) throw new BatchError(7);
      const out = run(i32(a));
      return finish ? finish(out) : out;
    };
    case 2: return function (a,b) {
      if (arguments.length !== 2) throw new BatchError(7);
      const out = run(i32(a), i32(b));
      return finish ? finish(out) : out;
    };
    case 3: return function (a,b,c) {
      if (arguments.length !== 3) throw new BatchError(7);
      const out = run(i32(a), i32(b), i32(c));
      return finish ? finish(out) : out;
    };
    case 4: return function (a,b,c,d) {
      if (arguments.length !== 4) throw new BatchError(7);
      const out = run(i32(a), i32(b), i32(c), i32(d));
      return finish ? finish(out) : out;
    };
    case 5: return function (a,b,c,d,e) {
      if (arguments.length !== 5) throw new BatchError(7);
      const out = run(i32(a), i32(b), i32(c), i32(d), i32(e));
      return finish ? finish(out) : out;
    };
  }
}

export function directI64Callable(run, arity, finish) {
  // Keep a separate call site for each validator. Sharing a wrapper across
  // integer and float validators regresses calls when their workloads mix.
  switch (arity) {
    case 1: return function (a) {
      if (arguments.length !== 1) throw new BatchError(7);
      const out = run(i64(a));
      return finish ? finish(out) : out;
    };
    case 2: return function (a,b) {
      if (arguments.length !== 2) throw new BatchError(7);
      const out = run(i64(a), i64(b));
      return finish ? finish(out) : out;
    };
    case 3: return function (a,b,c) {
      if (arguments.length !== 3) throw new BatchError(7);
      const out = run(i64(a), i64(b), i64(c));
      return finish ? finish(out) : out;
    };
    case 4: return function (a,b,c,d) {
      if (arguments.length !== 4) throw new BatchError(7);
      const out = run(i64(a), i64(b), i64(c), i64(d));
      return finish ? finish(out) : out;
    };
    case 5: return function (a,b,c,d,e) {
      if (arguments.length !== 5) throw new BatchError(7);
      const out = run(i64(a), i64(b), i64(c), i64(d), i64(e));
      return finish ? finish(out) : out;
    };
  }
}
