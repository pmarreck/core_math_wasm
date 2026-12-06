import {BatchError, cellTags, check, directI32Callable, directI64Callable, i32, i64, littleEndian} from './batch-abi.mjs';

export function directFloat(value) {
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
    case 2: return function (a,b) {
      if (arguments.length !== 2) throw new BatchError(7);
      const output = run(directFloat(a),directFloat(b));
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

export function readPair(buffer, offset, tag) {
  if (littleEndian) {
    const ArrayType = tag === cellTags.f64 ? Float64Array : Float32Array;
    const pair = new ArrayType(buffer, offset, 2);
    return () => [pair[0],pair[1]];
  }
  const view = new DataView(buffer, offset);
  return tag === cellTags.f64 ? () => [view.getFloat64(0,true),view.getFloat64(8,true)] :
    () => [view.getFloat32(0,true),view.getFloat32(4,true)];
}

export function directCallable({run, status, status_if_zero}, schema, results, readResult) {
  const unsigned = results.includes(cellTags.u32);
  const finish = status_if_zero ? output => {
    if (output === 0) check(status_if_zero.value);
    return output;
  } : status ? output => {
    check(status.value);
    return readResult ? readResult() : output;
  } : readResult;
  if (!unsigned && schema.every(kind => kind === cellTags.f64 || kind === cellTags.f32)) {
    const fixed = directFloatCallable(run, schema.length, finish);
    if (fixed) return fixed;
  }
  if (schema.every(kind => kind === cellTags.i32)) {
    const fixed = directI32Callable(run, schema.length, finish);
    if (fixed) return fixed;
  }
  if (!unsigned && schema.every(kind => kind === cellTags.i64)) {
    const fixed = directI64Callable(run, schema.length, finish);
    if (fixed) return fixed;
  }
  return (...args) => {
    if (args.length !== schema.length) throw new BatchError(7);
    for (let i = 0; i < args.length; ++i) {
      const value = args[i], kind = schema[i];
      if (kind === cellTags.f64 || kind === cellTags.f32) {
        if (typeof value !== 'number') throw new BatchError(8);
        if (Number.isNaN(value)) args[i] = NaN;
      } else if (kind === cellTags.i32) i32(value);
      else if (kind === cellTags.u32) {
        if (typeof value !== 'bigint' || BigInt.asUintN(32, value) !== value) throw new BatchError(8);
        args[i] = Number(value);
      } else i64(value);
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
