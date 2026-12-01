import {loadProduct} from '../integration/product.mjs';
import {verify} from './typescript-consumer.mts';

for (const path of process.argv.slice(2)) {
  const {module, Batch, BatchError} = await loadProduct(path);
  verify(module, Batch, BatchError);
}
console.log('Typed Node consumer matched native JS, direct Wasm and precompiled Wasm across all batch profiles');
