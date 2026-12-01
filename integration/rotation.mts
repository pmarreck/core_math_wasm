import type {Batch} from '../host/batch.mjs';
import type {TemplateJob, TemplateResult} from '../host/template-pool.mjs';

type Point3 = readonly [number, number, number];
type Rotation3 = readonly [number, number, number, number, number, number, number, number, number];

export const rotationSchema = ['i64', 'i64', 'i64', 'i64', 'i64'] as const;

export interface RotationJob extends TemplateJob {
  readonly args: readonly [bigint, bigint, bigint, bigint, bigint];
  readonly data: Float64Array;
}

const rotatedOffset = 25;

export function rotationJob(id: bigint, rotation: Rotation3, model: readonly Point3[],
  observations: readonly Point3[]): RotationJob {
  const n = model.length;
  const m = observations.length;
  if (n < 1 || n > 64 || m < 1 || m > 64) throw new RangeError('expected 1–64 points per cloud');
  const weights = rotatedOffset + 5 * n;
  const reference = weights + n;
  const data = new Float64Array(reference + 5 * m);

  // Lift each model point to [x, y, z, |p|², 1]. Rotation leaves the last two coordinates intact.
  for (let row = 0; row < 3; ++row) data.set(rotation.slice(row * 3, row * 3 + 3), row * 5);
  data[18] = 1;
  data[24] = 1;
  for (let col = 0; col < n; ++col) {
    const [x, y, z] = model[col];
    data[rotatedOffset + col] = x;
    data[rotatedOffset + n + col] = y;
    data[rotatedOffset + 2 * n + col] = z;
    data[rotatedOffset + 3 * n + col] = x * x + y * y + z * z;
    data[rotatedOffset + 4 * n + col] = 1;
    data[weights + col] = 1 / n;
  }
  // A reference row dotted with a rotated column gives |q - Rp|².
  for (let row = 0; row < m; ++row) {
    const [x, y, z] = observations[row];
    data.set([-2 * x, -2 * y, -2 * z, 1, x * x + y * y + z * z], reference + 5 * row);
  }
  return {args:[id, BigInt(n), BigInt(m), BigInt(weights), BigInt(reference)], data};
}

export function rotationFixture(id: number): RotationJob {
  const angle = (id + 1) / 83;
  const cy = Math.cos(angle);
  const sy = Math.sin(angle);
  const cx = Math.cos(2 * angle);
  const sx = Math.sin(2 * angle);
  const rotation: Rotation3 = [cy, sy * sx, sy * cx, 0, cx, -sx, -sy, cy * sx, cy * cx];
  const model: Point3[] = Array.from({length:64}, (_, i) => [
    ((i * 11 + id * 7) % 127 - 63) / 16,
    ((i * 19 + id * 3) % 131 - 65) / 32,
    ((i * 27 + id * 5) % 137 - 68) / 64,
  ]);
  const observations: Point3[] = model.map(([x, y, z], i) => [
    rotation[0] * x + rotation[1] * y + rotation[2] * z + (i % 3 + 1) / 128,
    rotation[3] * x + rotation[4] * y + rotation[5] * z - (i % 5 + 1) / 128,
    rotation[6] * x + rotation[7] * y + rotation[8] * z + (i % 7 + 1) / 128,
  ]);
  return rotationJob(BigInt(id), rotation, model, observations);
}

export function nativeRotation({args, data}: RotationJob): TemplateResult {
  const [id, nArg, mArg, weightsArg, referenceArg] = args;
  const n = Number(nArg);
  const m = Number(mArg);
  const weights = Number(weightsArg);
  const reference = Number(referenceArg);
  const rotated = new Float64Array(3 * n);
  const values: (bigint | number)[] = [id];

  // Unroll the three-dimensional dot product. The two homogeneous coordinates
  // are invariant, so only the physical coordinates need rotating here.
  for (let axis = 0; axis < 3; ++axis) {
    const r = axis * 5;
    const a = data[r], b = data[r + 1], c = data[r + 2];
    let centroid = 0;
    for (let col = 0; col < n; ++col) {
      const point = rotatedOffset + col;
      const coordinate = 0 + a * data[point] + b * data[point + n] + c * data[point + 2 * n];
      rotated[axis * n + col] = coordinate;
      centroid += coordinate * data[weights + col];
    }
    values.push(centroid);
  }
  const output = new Float64Array(m * n);
  for (let row = 0; row < m; ++row) {
    const r = reference + 5 * row;
    const a = data[r], b = data[r + 1], c = data[r + 2], norm = data[r + 4];
    for (let col = 0; col < n; ++col) {
      output[row * n + col] = 0 + a * rotated[col] + b * rotated[n + col] + c * rotated[2 * n + col] +
        data[rotatedOffset + 3 * n + col] + norm;
    }
  }
  return {values, output};
}

export function createRotationRunner(module: WebAssembly.Module, implementation: typeof Batch, source: string) {
  const client = new implementation(module);
  const program = client.compile(source, rotationSchema);
  return {
    run(job: RotationJob): TemplateResult {
      const dataLength = client.setData(job.data);
      client.bind(program, job.args);
      const values = client.run({dataLength});
      return {values, output:client.output()};
    },
    close() { client.release(program); },
  };
}
