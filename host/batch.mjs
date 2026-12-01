const names = [
  'ok', 'input_limit', 'syntax', 'nesting', 'instruction_limit', 'storage_full',
  'invalid_handle', 'arity', 'arg_type', 'not_bound', 'underflow', 'overflow',
  'divide_zero', 'conversion', 'loop_limit', 'work_limit', 'final_shape', 'matrix_bounds',
  'missing_seed', 'invalid_template', 'result_limit', 'boolean', 'shift_range', 'exponent_range',
  'expectation_failed',
];

export class BatchError extends Error {
  constructor(status) {
    super(names[status] ?? `unexpected batch status ${status}`);
    this.name = 'BatchError';
    this.code = names[status];
  }
}

const encoder = new TextEncoder();
const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

function check(status) {
  if (status !== 0) throw new BatchError(status);
}

function kindOf(value) {
  if (typeof value === 'number') return 2;
  if (typeof value === 'bigint' && BigInt.asIntN(64, value) === value) return 1;
  throw new TypeError('expected a signed 64-bit bigint or a binary64 number');
}

function u64(value) {
  if (typeof value === 'bigint' && BigInt.asUintN(64, value) === value) return value;
  throw new TypeError('seed and stream must be unsigned 64-bit bigints');
}

/** One client owns one fresh, serial Wasm instance and its opaque handles. */
export class Batch {
  #handles = new WeakMap();
  #wasm;
  #view;
  #bytes;
  #offsets;
  #data;
  #matrix;

  constructor(module) {
    this.#wasm = new WebAssembly.Instance(module, {}).exports;
    this.#view = new DataView(this.#wasm.memory.buffer);
    this.#bytes = new Uint8Array(this.#view.buffer);
    this.#offsets = Array.from({length: 7}, (_, i) => this.#wasm.batch_buffer(i));
    if (littleEndian) {
      this.#data = new Float64Array(this.#view.buffer, this.#offsets[3], 8192);
      this.#matrix = new Float64Array(this.#view.buffer, this.#offsets[5], 4096);
    }
  }

  #handle(program) {
    const handle = this.#handles.get(program);
    if (handle === undefined) throw new BatchError(6);
    return handle;
  }

  #register(handle) {
    if (!handle) check(this.#wasm.batch_status());
    const program = Object.freeze({});
    this.#handles.set(program, handle);
    return program;
  }

  compile(source, schema = []) {
    if (typeof source !== 'string') throw new TypeError('expected a source string');
    if (source.length > 65536 || schema.length > 64) throw new BatchError(1);
    const offset = this.#offsets[0];
    const {read, written} = encoder.encodeInto(source, this.#bytes.subarray(offset, offset + 65536));
    if (read !== source.length) throw new BatchError(1);
    for (let i = 0; i < schema.length; ++i) {
      const tag = schema[i] === 'i64' ? 1 : schema[i] === 'f64' ? 2 : 0;
      if (!tag) throw new BatchError(8);
      this.#bytes[this.#offsets[1] + i] = tag;
    }
    return this.#register(this.#wasm.batch_compile(written, schema.length));
  }

  exportTemplate(program) {
    const size = this.#wasm.batch_export_template(this.#handle(program));
    if (!size) check(this.#wasm.batch_status());
    return this.#bytes.slice(this.#offsets[0], this.#offsets[0] + size);
  }

  installTemplate(bytes) {
    if (!(bytes instanceof Uint8Array)) throw new TypeError('expected a Uint8Array template');
    if (bytes.length > 65536) throw new BatchError(1);
    this.#bytes.set(bytes, this.#offsets[0]);
    return this.#register(this.#wasm.batch_install_template(bytes.length));
  }

  bind(program, args = []) {
    const handle = this.#handle(program);
    if (args.length > 64) throw new BatchError(1);
    for (let i = 0; i < args.length; ++i) {
      const value = args[i];
      const kind = kindOf(value);
      this.#bytes[this.#offsets[1] + i] = kind;
      const at = this.#offsets[2] + 8 * i;
      if (kind === 1) this.#view.setBigInt64(at, value, true);
      else this.#view.setFloat64(at, value, true);
    }
    check(this.#wasm.batch_bind(handle, args.length));
  }

  release(program) {
    check(this.#wasm.batch_release(this.#handle(program)));
    this.#handles.delete(program);
  }

  setData(values) {
    if (values.length > 8192) throw new BatchError(1);
    if (this.#data && values instanceof Float64Array) {
      this.#data.set(values);
      return values.length;
    }
    for (let i = 0; i < values.length; ++i) this.#view.setFloat64(this.#offsets[3] + 8 * i, values[i], true);
    return values.length;
  }

  run({dataLength = 0, seed = 0n, stream = 0n, secureSeed} = {}) {
    if (!Number.isInteger(dataLength) || dataLength < 0 || dataLength > 8192) throw new BatchError(1);
    seed = u64(seed);
    stream = u64(stream);
    if (secureSeed !== undefined) {
      if (!(secureSeed instanceof Uint8Array) || secureSeed.length !== 32) throw new BatchError(1);
      this.#bytes.set(secureSeed, this.#offsets[4]);
    }
    check(this.#wasm.batch_run(dataLength, seed, stream, secureSeed === undefined ? 0 : 32));
    const count = this.#wasm.batch_result_count();
    const values = new Array(count);
    for (let i = 0; i < count; ++i) {
      const at = this.#offsets[6] + 16 * i;
      values[i] = this.#bytes[at + 8] === 1
        ? this.#view.getBigInt64(at, true) : this.#view.getFloat64(at, true);
    }
    return values;
  }

  output() {
    const count = this.#wasm.batch_output_count();
    if (this.#matrix) return this.#matrix.slice(0, count);
    return Float64Array.from({length:count},
      (_, i) => this.#view.getFloat64(this.#offsets[5] + 8 * i, true));
  }
}
