import {integerKind} from './batch-abi.mjs';

export const encodedTypes = ['b16', 'bf16', 'b80', 'b128'];
export const floatTypes = ['f64', 'f32', ...encodedTypes];
export const kinds = [undefined, 'i64', 'f64', 'u32', 'f32', ...encodedTypes, 'i32'];

export function readCell(view, kind, at, highAt) {
  if (kind === 2) return view.getFloat64(at, true);
  if (kind === 1 || kind === 3) return view.getBigInt64(at, true);
  if (kind === 4) return view.getFloat32(at, true);
  if (kind === 9) return view.getInt32(at, true);
  const low = view.getBigUint64(at, true);
  const high = kind >= 7 ? view.getBigUint64(highAt, true) : 0n;
  return {kind:kinds[kind], bits:low | (high << 64n)};
}

export function readDump(view, at, bytes) {
  const integerKind = view.getUint32(at, true), floatKind = view.getUint32(at + 4, true);
  const ints = at + view.getUint32(at + 16, true), floats = at + view.getUint32(at + 20, true);
  const integers = Array.from({length:view.getUint32(at + 8, true)},
    (_, i) => readCell(view, integerKind, ints + i * 8));
  const values = Array.from({length:view.getUint32(at + 12, true)},
    (_, i) => readCell(view, floatKind, floats + i * 16, floats + i * 16 + 8));
  return {integerKind:kinds[integerKind], floatKind:kinds[floatKind], integers, floats:values, ...bytes, registers:{}};
}

export function instantiateRegisters(module, memory, math, registers, types) {
  const frame = {memory};
  if (!WebAssembly.Module.imports(module).some(entry => entry.module === 'debug')) {
    const {run, lanes} = new WebAssembly.Instance(module, {frame, math}).exports;
    return Object.defineProperty(run, 'lanes', {value:lanes.value});
  }
  let dump;
  const intKind = integerKind(types);
  const floatKind = floatTypes[(types >> 1) & 7];
  const debug = {
    enter(lane) { dump = {lane, integerKind:intKind, floatKind, integers:[], floats:[]}; },
    integer(value) { dump.integers.push(value); },
    float(value) { dump.floats.push(value); },
  };
  const {run, lanes} = new WebAssembly.Instance(module, {frame, math, debug}).exports;
  const inspect = () => {
    dump = undefined;
    run();
    if (dump) dump.registers = Object.fromEntries(Object.entries(registers).map(([name, view]) => [name, view.slice()]));
    return dump;
  };
  return Object.defineProperty(inspect, 'lanes', {value:lanes.value});
}
