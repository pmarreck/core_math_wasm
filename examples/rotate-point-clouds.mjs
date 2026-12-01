import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {loadProduct, loadTemplatePool} from '../integration/product.mjs';
import {rotationJob, rotationSchema} from '../integration/rotation.mts';

const product = fileURLToPath(new URL('../.nix-out/wasm32-freestanding/BatchSIMD', import.meta.url));
const [{module}, {TemplatePool}] = await Promise.all([loadProduct(product), loadTemplatePool(product)]);
const source = readFileSync(new URL('../integration/rotation.forth', import.meta.url), 'utf8');
const mesh = [[1,0,0],[0,2,0],[0,0,3],[1,2,1]];
const observed = [[-2,0,0],[0,1,0],[0,0,3]];
const jobs = [
  rotationJob(1n, [1,0,0,0,1,0,0,0,1], mesh, observed),
  rotationJob(2n, [0,-1,0,1,0,0,0,0,1], mesh, observed),
];

const pool = await TemplatePool.create(module, source, rotationSchema, {workers:2});
try {
  const results = await pool.run(jobs);
  const poses = results.map(({values:[id, x,y,z], output}) => {
    const nearestSquaredDistances = observed.map((_, row) =>
      Math.min(...output.subarray(row * mesh.length, (row + 1) * mesh.length)));
    return {id:String(id), centroid:[x,y,z], nearestSquaredDistances,
      totalMatchCost:nearestSquaredDistances.reduce((a, b) => a + b, 0)};
  });
  console.log(JSON.stringify(poses, null, 2));
} finally {
  await pool.close();
}
