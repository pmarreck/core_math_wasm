export function rawBinary64(adapter, kernel) {
  const call = new WebAssembly.Instance(adapter, {kernel:{call:kernel}}).exports.call;
  return (first,second) => BigInt.asUintN(64, call(first,second));
}
