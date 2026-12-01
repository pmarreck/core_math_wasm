import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {forecastJob, forecastSchema, pack} from '../integration/covariance.mts';
import {loadProduct, loadTemplatePool} from '../integration/product.mjs';

const product = fileURLToPath(new URL('../.nix-out/wasm32-freestanding/BatchSIMD', import.meta.url));
const [{module}, {TemplatePool}] = await Promise.all([loadProduct(product), loadTemplatePool(product)]);
const source = readFileSync(new URL('../integration/covariance.forth', import.meta.url), 'utf8');

// State is [position, velocity], advancing one second per step. The sensor
// observes position only, with measurement error variance of 0.25.
const observation = 11;
const transition = [1, 1, 0, 1];
const tracks = [
  {id:'track-1', position:4, velocity:3, age:2, covariance:[1, 0, 0, 4]},
  {id:'track-2', position:1, velocity:1, age:2, covariance:[1, 0, 0, 1]},
  {id:'track-3', position:7, velocity:2, age:1, covariance:[0.25, 0, 0, 0.25]},
];
const predictedPositions = tracks.map(track => track.position + track.age * track.velocity);
const jobs = tracks.map((track, i) => forecastJob(pack(
  2, track.age, transition, track.covariance, [1, 0], 0.25, observation - predictedPositions[i],
)));

const pool = await TemplatePool.create(module, source, forecastSchema, {workers:3});
try {
  const results = await pool.run(jobs);
  const ranked = results.map(({values:[variance, likelihood], output}, i) => ({
    track:tracks[i].id,
    predictedPosition:predictedPositions[i],
    observationVariance:variance,
    likelihood,
    covariance:[...output],
  })).sort((a, b) => b.likelihood - a.likelihood);
  console.log(JSON.stringify({observation, bestMatch:ranked[0].track, candidates:ranked}, null, 2));
} finally {
  await pool.close();
}
