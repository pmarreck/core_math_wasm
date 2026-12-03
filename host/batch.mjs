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

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
const cellTags = Object.freeze({i64:1, f64:2, u32:3, f32:4, b16:5, bf16:6, b80:7, b128:8, 'auto-int':254, 'auto-float':255});
const floatBitWidths = Object.freeze({b16:16, bf16:16, b80:80, b128:128});
const encodedTypes = ['b16', 'bf16', 'b80', 'b128'];
const kinds = [undefined, 'i64', 'f64', 'u32', 'f32', ...encodedTypes];
const floatTypes = ['f64', 'f32', ...encodedTypes];
const maxTemplateBytes = 8 + 64 + 4096 * 17 + 4;

// (module (func (result i32) i32.const 0 i8x16.splat i8x16.extract_lane_u 0))
const simdProbe = Uint8Array.of(
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  0x01, 0x05, 0x01, 0x60, 0x00, 0x01, 0x7f,
  0x03, 0x02, 0x01, 0x00,
  0x0a, 0x0b, 0x01, 0x09, 0x00, 0x41, 0x00, 0xfd, 0x0f, 0xfd, 0x16, 0x00, 0x0b,
);

/** Call only the loader for the build supported by this Wasm engine. */
export async function loadBatchModule({baseline, simd}) {
  const load = simd && WebAssembly.validate(simdProbe) ? simd : baseline;
  const source = await load();
  if (typeof Response !== 'undefined' && source instanceof Response) {
    return WebAssembly.compileStreaming(source);
  }
  return WebAssembly.compile(source);
}

function check(status) {
  if (status !== 0) throw new BatchError(status);
}

function kindOf(value) {
  if (typeof value === 'number') return 2;
  if (typeof value === 'bigint' && BigInt.asIntN(64, value) === value) return 1;
  if (value && typeof value === 'object' && Object.hasOwn(floatBitWidths, value.kind) &&
      typeof value.bits === 'bigint' && BigInt.asUintN(floatBitWidths[value.kind], value.bits) === value.bits) return cellTags[value.kind];
  throw new TypeError('expected a signed 64-bit bigint, number, or typed float bits');
}

function u64(value) {
  if (typeof value === 'bigint' && BigInt.asUintN(64, value) === value) return value;
  throw new TypeError('seed and stream must be unsigned 64-bit bigints');
}

function directFloat(value) {
  if (typeof value !== 'number') throw new BatchError(8);
  return Number.isNaN(value) ? NaN : value;
}

function directFloatCallable(run, arity, finish) {
  switch (arity) {
    case 1: return function (a) {
      if (arguments.length !== 1) throw new BatchError(7);
      const output = run(directFloat(a));
      return finish ? finish(output) : output;
    };
    case 3: return function (a,b,c) {
      if (arguments.length !== 3) throw new BatchError(7);
      const output = run(directFloat(a),directFloat(b),directFloat(c));
      return finish ? finish(output) : output;
    };
    case 4: return function (a,b,c,d) {
      if (arguments.length !== 4) throw new BatchError(7);
      const output = run(directFloat(a),directFloat(b),directFloat(c),directFloat(d));
      return finish ? finish(output) : output;
    };
    case 5: return function (a,b,c,d,e) {
      if (arguments.length !== 5) throw new BatchError(7);
      const output = run(directFloat(a),directFloat(b),directFloat(c),directFloat(d),directFloat(e));
      return finish ? finish(output) : output;
    };
  }
}

function readPair(buffer, offset, tag) {
  if (littleEndian) {
    const ArrayType = tag === cellTags.f64 ? Float64Array : Float32Array;
    const pair = new ArrayType(buffer, offset, 2);
    return () => [pair[0],pair[1]];
  }
  const view = new DataView(buffer, offset);
  return tag === cellTags.f64 ? () => [view.getFloat64(0,true),view.getFloat64(8,true)] :
    () => [view.getFloat32(0,true),view.getFloat32(4,true)];
}

function directCallable({run, status}, schema, results, readResult) {
  const unsigned = results.includes(cellTags.u32);
  const finish = status ? output => {
    check(status.value);
    return readResult ? readResult() : output;
  } : readResult;
  if (!unsigned && schema.every(kind => kind === cellTags.f64 || kind === cellTags.f32)) {
    const fixed = directFloatCallable(run, schema.length, finish);
    if (fixed) return fixed;
  }
  return (...args) => {
    if (args.length !== schema.length) throw new BatchError(7);
    for (let i = 0; i < args.length; ++i) {
      const value = args[i], kind = schema[i];
      if (kind === cellTags.f64 || kind === cellTags.f32) {
        if (typeof value !== 'number') throw new BatchError(8);
        if (Number.isNaN(value)) args[i] = NaN;
      } else if (typeof value !== 'bigint') {
        throw new BatchError(8);
      } else if (kind === cellTags.u32) {
        if (BigInt.asUintN(32, value) !== value) throw new BatchError(8);
        args[i] = Number(value);
      } else if (BigInt.asIntN(64, value) !== value) {
        throw new BatchError(8);
      }
    }
    const raw = run(...args);
    const out = finish ? finish(raw) : raw;
    if (!unsigned) return out;
    if (results.length === 1) return BigInt(out >>> 0);
    for (let i = 0; i < results.length; ++i) {
      if (results[i] === cellTags.u32) out[i] = BigInt(out[i] >>> 0);
    }
    return out;
  };
}

function rowCallable({run, memory, capacity, output, lanes}, ArrayType, uniform, resultCount) {
  const stride = capacity.value;
  const width = ArrayType.BYTES_PER_ELEMENT;
  const view = new DataView(memory.buffer);
  const column = (offset, i) => new ArrayType(memory.buffer, offset + i * stride * width, stride);
  const args = uniform.map((_,i) => column(0,i));
  const results = Array.from({length:resultCount}, (_,i) => column(output.value,i));
  const read = width === 8 ? at => view.getFloat64(at,true) : at => view.getFloat32(at,true);
  const write = width === 8 ? (at,value) => view.setFloat64(at,value,true) : (at,value) => view.setFloat32(at,value,true);
  const overlaps = (a,b,count) => a.buffer === b.buffer &&
    Math.abs(a.byteOffset - b.byteOffset) < count * width;
  const call = (count, inputs, into) => {
    if (!Number.isSafeInteger(count) || count < 0) throw new BatchError(1);
    if (!Array.isArray(inputs) || inputs.length !== args.length) throw new BatchError(7);
    for (let i=0;i<inputs.length;++i) {
      const value = inputs[i];
      if (uniform[i] ? typeof value !== 'number' : !(value instanceof ArrayType) || value.length < count)
        throw new BatchError(8);
    }
    if (into !== undefined) {
      if (!Array.isArray(into) || into.length !== resultCount) throw new BatchError(7);
      for (let i=0;i<into.length;++i) {
        const target = into[i];
        if (!(target instanceof ArrayType) || target.length < count) throw new BatchError(8);
        for (let j=0;j<i;++j) if (overlaps(target,into[j],count)) throw new BatchError(8);
        for (let j=0;j<inputs.length;++j) if (!uniform[j] && overlaps(target,inputs[j],count))
          throw new BatchError(8);
      }
    }
    const targets = into ?? results.map(() => new ArrayType(count));
    for (let i=0;i<inputs.length;++i) if (uniform[i]) write(args[i].byteOffset,directFloat(inputs[i]));
    for (let start=0;start<count;start+=stride) {
      const n = Math.min(stride,count-start);
      for (let i=0;i<inputs.length;++i) {
        if (uniform[i]) continue;
        const input = inputs[i], arg = args[i];
        if (littleEndian) arg.set(start === 0 && n === input.length ? input : input.subarray(start,start+n));
        else for (let j=0;j<n;++j) write(arg.byteOffset+j*width,input[start+j]);
      }
      check(run(n));
      for (let i=0;i<results.length;++i) {
        const result = results[i], target = targets[i];
        if (littleEndian) target.set(n === stride ? result : result.subarray(0,n),start);
        else for (let j=0;j<n;++j) target[start+j] = read(result.byteOffset+j*width);
      }
    }
    return targets;
  };
  Object.defineProperty(call,'lanes',{value:lanes.value});
  return call;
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
    this.#offsets = Array.from({length: 13}, (_, i) => this.#wasm.batch_buffer(i));
    if (littleEndian) {
      this.#data = new Float64Array(this.#view.buffer, this.#offsets[3], 8192);
      this.#matrix = new Float64Array(this.#view.buffer, this.#offsets[5], 4096);
    }
  }

  #entry(program) {
    const entry = this.#handles.get(program);
    if (entry === undefined) throw new BatchError(6);
    return entry;
  }

  #register(handle, schema, types) {
    if (!handle) check(this.#wasm.batch_status());
    const program = Object.freeze({});
    this.#handles.set(program, {handle, schema, types});
    return program;
  }

  #readReference(at) {
    const start = this.#offsets[0] + this.#view.getUint32(at, true);
    const length = this.#view.getUint32(at + 4, true);
    const kind = kinds[this.#view.getUint32(at + 8, true)];
    return {kind, name:length === 0 ? null : decoder.decode(this.#bytes.subarray(start, start + length))};
  }

  #compileDetail(status, info) {
    if (status === 28) {
      const first = this.#readReference(info + 4), second = this.#readReference(info + 16);
      const constraint = second.name ? `${second.name} requires ${second.kind}` : `stacktypes selects ${second.kind}`;
      return `${first.name} requires ${first.kind}, but ${constraint}. A program has one float stack type.`;
    }
    if (status === 2) {
      const kind = this.#view.getUint32(info + 12, true);
      if (kind === 1) {
        return `unrecognized token ${JSON.stringify(this.#readReference(info + 4).name)}.`;
      }
      if (kind === 2) {
        const directive = this.#readReference(info + 4).name;
        const after = JSON.stringify(this.#readReference(info + 16).name);
        return directive === null ? `expected "textmode" after ${after}.` :
          `unrecognized directive ${JSON.stringify(directive)} after ${after}. Expected "textmode".`;
      }
      if (kind === 3) return `expected "else" before ${JSON.stringify(this.#readReference(info + 4).name)} ` +
        `at UTF-8 byte ${this.#view.getUint32(info + 4, true)}.`;
    }
  }

  compile(source, schema = []) {
    if (typeof source !== 'string') throw new TypeError('expected a source string');
    if (source.length > 65536 || schema.length > 64) throw new BatchError(1);
    const offset = this.#offsets[0];
    const {read, written} = encoder.encodeInto(source, this.#bytes.subarray(offset, offset + 65536));
    if (read !== source.length) throw new BatchError(1);
    const tags = new Uint8Array(schema.length);
    for (let i = 0; i < tags.length; ++i) {
      const kind = schema[i];
      if (!Object.hasOwn(cellTags, kind)) throw new BatchError(8);
      tags[i] = cellTags[kind];
    }
    this.#bytes.set(tags, this.#offsets[1]);
    const handle = this.#wasm.batch_compile(written, tags.length);
    const info = this.#offsets[9];
    if (!handle) {
      const status = this.#wasm.batch_status();
      throw new BatchError(status, info ? this.#compileDetail(status, info) : undefined);
    }
    if (handle && tags.some(tag => tag >= 254)) tags.set(this.#bytes.subarray(this.#offsets[1], this.#offsets[1] + tags.length));
    return this.#register(handle, tags, info ? this.#view.getUint32(info, true) : undefined);
  }

  programTypes(program) {
    const types = this.#entry(program).types ?? this.exportTemplate(program)[7];
    return {int:types & 1 ? 'u32' : 'i64', float:floatTypes[(types >> 1) & 7]};
  }

  programTextMode(program) {
    const types = this.#entry(program).types ?? this.exportTemplate(program)[7];
    return types & 0x40 ? 'utf16' : 'utf8';
  }

  callable(source, schema = []) {
    const program = this.compile(source, schema);
    const call = (...args) => {
      this.bind(program, args);
      return this.run();
    };
    call.release = () => this.release(program);
    return call;
  }

  compileDirect(source, schema, results) {
    if (!Array.isArray(results)) throw new TypeError('expected a result type array');
    if (results.length > 64) throw new BatchError(20);
    const resultTags = Uint8Array.from(results, kind => {
      const tag = Object.hasOwn(cellTags, kind) && cellTags[kind];
      if (!tag || tag > cellTags.f32) throw new BatchError(8);
      return tag;
    });
    if (typeof this.#wasm.batch_lower !== 'function') throw new BatchError(37);
    const program = this.compile(source, schema);
    try {
      const entry = this.#entry(program);
      this.#bytes.set(resultTags, this.#offsets[1]);
      const buffered = typeof this.#wasm.batch_lower_pair === 'function' && resultTags.length === 2 &&
        resultTags[0] === resultTags[1] && (resultTags[0] === cellTags.f64 || resultTags[0] === cellTags.f32);
      const lower = buffered ? this.#wasm.batch_lower_pair : this.#wasm.batch_lower;
      const size = lower(entry.handle, resultTags.length);
      if (!size) check(this.#wasm.batch_status());
      const offset = this.#offsets[0];
      const module = new WebAssembly.Module(this.#bytes.subarray(offset, offset + size));
      const instance = new WebAssembly.Instance(module, {math:this.#wasm});
      const readResult = buffered ? readPair(this.#view.buffer, this.#wasm.batch_buffer(13), resultTags[0]) : undefined;
      return directCallable(instance.exports, entry.schema, resultTags, readResult);
    } finally {
      this.release(program);
    }
  }

  compileRows(source, schema, results, {uniform = [], simd = true} = {}) {
    if (typeof this.#wasm.batch_lower_rows !== 'function') throw new BatchError(37);
    if (!Array.isArray(results) || results.length === 0) throw new BatchError(38);
    if (results.length > 64) throw new BatchError(20);
    const kind = results[0];
    if ((kind !== 'f32' && kind !== 'f64') || !results.every(value => value === kind))
      throw new BatchError(38);
    if (!Array.isArray(uniform) || typeof simd !== 'boolean') throw new BatchError(8);
    const program = this.compile(source,schema);
    try {
      const entry = this.#entry(program);
      const shared = Array(entry.schema.length).fill(false);
      let mask = 0n;
      for (const index of uniform) {
        if (!Number.isInteger(index) || index < 0 || index >= shared.length || shared[index])
          throw new BatchError(8);
        shared[index] = true;
        mask |= 1n << BigInt(index);
      }
      this.#bytes.fill(cellTags[kind],this.#offsets[1],this.#offsets[1]+results.length);
      const vector = simd && WebAssembly.validate(simdProbe);
      const size = this.#wasm.batch_lower_rows(entry.handle,results.length,mask,Number(vector));
      if (!size) check(this.#wasm.batch_status());
      const offset = this.#offsets[0];
      const module = new WebAssembly.Module(this.#bytes.subarray(offset,offset+size));
      const {exports} = new WebAssembly.Instance(module);
      return rowCallable(exports,kind === 'f64' ? Float64Array : Float32Array,shared,results.length);
    } finally {
      this.release(program);
    }
  }

  registerFrame({lanes = 1, banks = ['f32','f64','i64']} = {}) {
    if (typeof this.#wasm.batch_lower_registers !== 'function' || !littleEndian) throw new BatchError(37);
    if (!Number.isInteger(lanes) || lanes < 1 || lanes > 4096) throw new BatchError(1);
    const bankTypes = [['f32',Float32Array], ['f64',Float64Array], ['i64',BigInt64Array]];
    let bankMask = 0;
    if (!Array.isArray(banks) || banks.length === 0) throw new BatchError(8);
    for (const kind of banks) {
      const index = bankTypes.findIndex(([name]) => name === kind);
      if (index < 0 || bankMask & (1 << index)) throw new BatchError(8);
      bankMask |= 1 << index;
    }
    const banked = bankMask !== 7;
    if (banked && typeof this.#wasm.batch_lower_registers_banked !== 'function') throw new BatchError(37);
    const stride = Math.ceil(lanes / 4) * 4;
    const selected = bankTypes.filter((_, i) => bankMask & (1 << i));
    const bytesPerLane = selected.reduce((sum, [, ArrayType]) => sum + 8 * ArrayType.BYTES_PER_ELEMENT, 0);
    const pages = Math.ceil(stride * bytesPerLane / 65536);
    const memory = new WebAssembly.Memory({initial:pages, maximum:pages});
    const registers = {};
    const slots = new Map();
    let offset = 0;
    for (const [kind, ArrayType] of selected) {
      const first = bankTypes.findIndex(([name]) => name === kind) * 8;
      for (let i = 0; i < 8; ++i) {
        const name = `r${kind}_${i}`;
        registers[name] = new ArrayType(memory.buffer, offset, lanes);
        slots.set(name, first + i);
        offset += stride * ArrayType.BYTES_PER_ELEMENT;
      }
    }
    const compile = (source, {uniform = [], simd = true} = {}) => {
      if (!Array.isArray(uniform) || typeof simd !== 'boolean') throw new BatchError(8);
      let mask = 0;
      for (const name of uniform) {
        const index = slots.get(name);
        if (index === undefined || (mask & (1 << index))) throw new BatchError(8);
        mask |= 1 << index;
      }
      const program = this.compile(source);
      try {
        const vector = simd && WebAssembly.validate(simdProbe);
        const {handle} = this.#entry(program);
        const size = banked ? this.#wasm.batch_lower_registers_banked(handle, lanes, mask, Number(vector), bankMask) :
          this.#wasm.batch_lower_registers(handle, lanes, mask, Number(vector));
        if (!size) check(this.#wasm.batch_status());
        const offset = this.#offsets[0];
        const module = new WebAssembly.Module(this.#bytes.subarray(offset, offset + size));
        const {run, lanes: group} = new WebAssembly.Instance(module, {frame:{memory}, math:this.#wasm}).exports;
        return Object.defineProperty(run, 'lanes', {value:group.value});
      } finally {
        this.release(program);
      }
    };
    return Object.freeze({lanes, registers:Object.freeze(registers), compile});
  }

  exportTemplate(program) {
    const size = this.#wasm.batch_export_template(this.#entry(program).handle);
    if (!size) check(this.#wasm.batch_status());
    return this.#bytes.slice(this.#offsets[0], this.#offsets[0] + size);
  }

  installTemplate(bytes) {
    if (!(bytes instanceof Uint8Array)) throw new TypeError('expected a Uint8Array template');
    if (bytes.length > maxTemplateBytes) throw new BatchError(1);
    const offset = this.#offsets[0];
    this.#bytes.set(bytes, offset);
    const handle = this.#wasm.batch_install_template(bytes.length);
    // The guest validates the header and all schema bytes before publishing.
    const arity = handle ? this.#bytes[offset + 6] : 0;
    return this.#register(handle, this.#bytes.slice(offset + 8, offset + 8 + arity), this.#bytes[offset + 7]);
  }

  bind(program, args = []) {
    const {handle, schema} = this.#entry(program);
    if (args.length > 64) throw new BatchError(1);
    for (let i = 0; i < args.length; ++i) {
      const value = args[i];
      let kind = kindOf(value);
      if (schema[i] === 3 && kind === 1) {
        if (BigInt.asUintN(32, value) !== value) throw new TypeError('expected an unsigned 32-bit bigint');
        kind = 3;
      } else if (schema[i] === 4 && kind === 2) kind = 4;
      this.#bytes[this.#offsets[1] + i] = kind;
      const at = this.#offsets[2] + 8 * i;
      if (kind === 2) {
        if (Number.isNaN(value)) this.#view.setBigUint64(at, 0x7ff8000000000000n, true);
        else this.#view.setFloat64(at, value, true);
      }
      else if (kind === 1 || kind === 3) this.#view.setBigInt64(at, value, true);
      else if (kind === 4) {
        if (Number.isNaN(value)) this.#view.setUint32(at, 0x7fc00000, true);
        else this.#view.setFloat32(at, value, true);
        this.#view.setUint32(at + 4, 0, true);
      } else {
        this.#view.setBigUint64(at, value.bits, true);
        if (kind >= 7) this.#view.setBigUint64(this.#offsets[7] + 8 * i, value.bits >> 64n, true);
      }
    }
    check(this.#wasm.batch_bind(handle, args.length));
  }

  release(program) {
    check(this.#wasm.batch_release(this.#entry(program).handle));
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
      const kind = this.#bytes[at + 8];
      if (kind === 2) values[i] = this.#view.getFloat64(at, true);
      else if (kind === 1 || kind === 3) values[i] = this.#view.getBigInt64(at, true);
      else if (kind === 4) values[i] = this.#view.getFloat32(at, true);
      else {
        const low = this.#view.getBigUint64(at, true);
        const high = kind >= 7 ? this.#view.getBigUint64(this.#offsets[8] + 8 * i, true) : 0n;
        values[i] = {kind:encodedTypes[kind - 5], bits:low | (high << 64n)};
      }
    }
    return values;
  }

  output() {
    const count = this.#wasm.batch_output_count();
    if (this.#matrix) return this.#matrix.slice(0, count);
    return Float64Array.from({length:count},
      (_, i) => this.#view.getFloat64(this.#offsets[5] + 8 * i, true));
  }

  byteOutput() {
    const counts = this.#wasm.batch_byte_counts?.() ?? 0;
    if (counts === 0) return undefined;
    const stdout = counts & 0xffff, stderr = counts >>> 16;
    const bytes = {};
    if (stdout) bytes.stdout = this.#bytes.slice(this.#offsets[10], this.#offsets[10] + stdout);
    if (stderr) bytes.stderr = this.#bytes.slice(this.#offsets[11], this.#offsets[11] + stderr);
    return bytes;
  }

  stdoutWrites() {
    const size = (this.#wasm.batch_byte_counts?.() ?? 0) & 0xffff;
    const writes = [];
    const start = this.#offsets[10];
    const positions = this.#offsets[12];
    const position = i => this.#view.getUint32(positions + 4 * i, true);
    for (let i = 0; i < size;) {
      const beforeResult = position(i);
      let end = i + 1;
      while (end < size && position(end) === beforeResult) ++end;
      writes.push({beforeResult, bytes:this.#bytes.slice(start + i, start + end)});
      i = end;
    }
    return writes;
  }
}
