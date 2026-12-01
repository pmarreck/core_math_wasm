import type {Batch} from '../host/batch.mjs';
import type {TemplateJob} from '../host/template-pool.mjs';

export interface ForecastInput {
  readonly order: number;
  readonly horizon: number;
  readonly noise: number;
  readonly residual: number;
  readonly data: Float64Array;
}

export interface Forecast {
  readonly variance: number;
  readonly likelihood: number;
  readonly covariance: Float64Array;
}

type Scalar = (value: number) => number;
type Evaluate = (input: ForecastInput) => Forecast;

export const forecastSchema = ['i64','i64','i64','i64','i64','f64','f64'] as const;

export function forecastJob(input: ForecastInput) {
  const {order, horizon, data, noise, residual} = input;
  const n = BigInt(order);
  const cells = n * n;
  return {
    args: [n, cells, 2n * cells, 3n * cells, BigInt(horizon), noise, residual],
    data,
  } satisfies TemplateJob;
}

export function pack(
  order: number, horizon: number, transition: ArrayLike<number>,
  covariance: ArrayLike<number>, observation: ArrayLike<number>, noise: number, residual: number,
): ForecastInput {
  // Reserve enough guest work and data space for both products at every step.
  if (!Number.isInteger(order) || order < 1 || order > 40 ||
      !Number.isInteger(horizon) || horizon < 1 || horizon > 6) {
    throw new RangeError('expected matrix order 1–40 and horizon 1–6');
  }
  const cells = order * order;
  if (transition.length !== cells || covariance.length !== cells || observation.length !== order) {
    throw new RangeError('forecast inputs must match the matrix order');
  }
  if (!Number.isFinite(noise) || noise <= 0 || !Number.isFinite(residual)) {
    throw new RangeError('expected positive finite observation noise and a finite residual');
  }
  const data = new Float64Array(4 * cells);
  data.set(transition, 0);
  data.set(covariance, cells);
  for (let row = 0; row < order; ++row) {
    for (let col = 0; col < order; ++col) {
      data[2 * cells + row * order + col] = transition[col * order + row];
      data[3 * cells + row * order + col] = observation[row] * observation[col];
    }
  }
  return {order, horizon, noise, residual, data};
}

export function fixture(order: number, id: number): ForecastInput {
  // A near-identity transition, positive-definite covariance, and observation
  // direction. Deterministic dyadic inputs vary across every hypothesis.
  const transition = new Float64Array(order * order);
  const covariance = new Float64Array(transition.length);
  const direction = Float64Array.from({length:order}, (_, i) => ((i * 13 + id * 5) % 17 - 8) / 32);
  const observation = Float64Array.from({length:order}, (_, i) => ((i * 7 + id * 11) % 19 - 9) / 64);
  for (let row = 0; row < order; ++row) {
    for (let col = 0; col < order; ++col) {
      const i = row * order + col;
      const diagonal = row === col;
      transition[i] = diagonal ? 0.875 + ((row + id) % 9) / 128 : ((i * 19 + id * 3) % 13 - 6) / 1024;
      covariance[i] = direction[row] * direction[col] + (diagonal ? (16 + ((row + id) % 11)) / 16 : 0);
    }
  }
  return pack(order, 6, transition, covariance, observation, 0.25 + (id % 4) / 32, (id % 13 - 6) / 16);
}

function multiply(a: Float64Array, b: Float64Array, destination: Float64Array, n: number): void {
  destination.fill(0);
  // Contiguous inner loads and stores, keeping each sum in ascending k order.
  for (let row = 0; row < n; ++row) {
    const rowStart = row * n;
    for (let k = 0; k < n; ++k) {
      const left = a[rowStart + k];
      const rhsStart = k * n;
      for (let col = 0; col < n; ++col) {
        destination[rowStart + col] += left * b[rhsStart + col];
      }
    }
  }
}

function hostEvaluate(log: Scalar, exp: Scalar): Evaluate {
  let scratch = new Float64Array(0);
  return input => {
    const {order, horizon, data, noise, residual} = input;
    const cells = order * order;
    if (scratch.length !== cells) scratch = new Float64Array(cells);
    const transition = data.subarray(0, cells);
    let previous = data.subarray(cells, 2 * cells);
    const transpose = data.subarray(2 * cells, 3 * cells);
    const covariance = new Float64Array(cells);
    for (let step = 0; step < horizon; ++step) {
      multiply(transition, previous, scratch, order);
      multiply(scratch, transpose, covariance, order);
      previous = covariance;
    }
    let observedVariance = 0;
    for (let i = 0; i < cells; ++i) observedVariance += covariance[i] * data[3 * cells + i];
    const variance = observedVariance + noise;
    const likelihood = exp(-0.5 * (log(variance) + residual * residual / variance));
    return {variance, likelihood, covariance};
  };
}

function wasmEvaluate(module: WebAssembly.Module, implementation: typeof Batch, source: string) {
  const client = new implementation(module);
  const handle = client.compile(source, forecastSchema);
  return {
    run(input: ForecastInput): Forecast {
      const {args, data} = forecastJob(input);
      const dataLength = client.setData(data);
      client.bind(handle, args);
      const values = client.run({dataLength});
      const [variance, likelihood] = values;
      if (values.length !== 2 || typeof variance !== 'number' || typeof likelihood !== 'number') {
        throw new TypeError('expected a floating variance and likelihood');
      }
      return {variance, likelihood, covariance:client.output()};
    },
    release() {
      client.release(handle);
    },
  };
}

export function createCovariancePaths(
  baseline: WebAssembly.Module, simd: WebAssembly.Module, implementation: typeof Batch, source: string,
) {
  const {cr_logf, cr_expf} = new WebAssembly.Instance(baseline, {}).exports;
  if (typeof cr_logf !== 'function' || typeof cr_expf !== 'function') {
    throw new TypeError('expected cr_logf and cr_expf exports');
  }
  const scalar = wasmEvaluate(baseline, implementation, source);
  const vector = wasmEvaluate(simd, implementation, source);
  return {
    native:hostEvaluate(
      x => Math.fround(Math.log(Math.fround(x))),
      x => Math.fround(Math.exp(Math.fround(x))),
    ),
    direct:hostEvaluate(cr_logf as Scalar, cr_expf as Scalar),
    scalar:scalar.run,
    simd:vector.run,
    release() {
      scalar.release();
      vector.release();
    },
  };
}
