import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

export function loadTemplatePool(product) {
  return import(pathToFileURL(join(product, 'share/core-math/template-pool.mjs')));
}

export async function loadProduct(product) {
  const module = new WebAssembly.Module(readFileSync(join(product, 'lib/core-math.wasm')));
  const {Batch, BatchError} = await import(pathToFileURL(join(product, 'share/core-math/batch.mjs')));
  return {module, Batch, BatchError};
}
