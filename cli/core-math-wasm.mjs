import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const help = `Usage: core-math-wasm [OPTIONS] 'PROGRAM' [ARG ...]
       core-math-wasm [OPTIONS] - [ARG ...]

Run a bounded Forth-like CORE-MATH program. Separate instructions with spaces.
Use {0}, {1}, ... to select zero-based arguments, or {} for successive arguments.
Integers are signed i64. A decimal point or exponent selects f64.
Start with integer_rounding nearest_even to round integer results to even on ties.
Use . to emit an i64 and f. to emit an f64. Finish with both stacks empty.
Use - as PROGRAM to read the program from stdin.

  -h, --help                Show this help
      --about               Show version, description, platform, and build
  -V, --version             Show the release version
      --json                Write emitted values and matrix output as JSON
      --data FILE           Read a JSON array of f64 inputs, or - for stdin
      --seed N              Set the unsigned 64-bit PRNG seed (default 0)
      --stream N            Set the unsigned 64-bit random stream (default 0)
      --secure-seed FILE    Read 32 seed bytes for CSPRNG words, or - for stdin
      --                    End option parsing

Example: core-math-wasm '0 {0} repeat {1} add end .' 7 9
`;

class UsageError extends Error {}

const switches = new Set(['--help', '--about', '--version', '--json']);
const namedValues = new Set(['--data', '--seed', '--stream', '--secure-seed']);
const aliases = new Map([['-h', '--help'], ['-V', '--version']]);

function parseOptions(args) {
  const options = new Map();
  const positionals = [];
  for (let i = 0; i < args.length; ++i) {
    const arg = args[i];
    if (arg === '--') {
      positionals.push(...args.slice(i + 1));
      break;
    }
    if (!arg.startsWith('--') && !aliases.has(arg)) {
      positionals.push(arg);
      continue;
    }
    const equals = arg.indexOf('=');
    const spelling = equals < 0 ? arg : arg.slice(0, equals);
    const name = aliases.get(spelling) ?? spelling;
    if (options.has(name)) throw new UsageError(`duplicate option ${name}`);
    if (switches.has(name) && equals < 0) {
      options.set(name, true);
      continue;
    }
    if (!namedValues.has(name)) throw new UsageError(`unknown option ${arg}`);
    const value = equals < 0 ? args[++i] : arg.slice(equals + 1);
    if (!value || value.startsWith('--')) throw new UsageError(`${name} requires a value`);
    options.set(name, value);
  }
  return {options, positionals};
}

const integer = /^[+-]?[0-9]+$/u;
const decimal = /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/u;

function cell(token, position) {
  if (integer.test(token)) {
    const value = BigInt(token);
    if (BigInt.asIntN(64, value) === value) return value;
  } else if (decimal.test(token)) {
    const value = Number(token);
    if (Number.isFinite(value)) return value;
  }
  throw new UsageError(`argument ${position} must be a signed i64 integer or finite f64 decimal`);
}

function u64(token, option) {
  if (token === undefined) return 0n;
  if (/^[0-9]+$/u.test(token)) {
    const value = BigInt(token);
    if (BigInt.asUintN(64, value) === value) return value;
  }
  throw new UsageError(`${option} must be an unsigned 64-bit integer`);
}

function sourceFor(source) {
  let next = 0;
  return source.replace(/[^\t\r\n ]+/gu, token => {
    if (token === '{}') return `$${next++}`;
    const match = /^\{([0-9]+)\}$/u.exec(token);
    return match ? `$${match[1]}` : token;
  });
}

function readInput(file) {
  return readFileSync(file === '-' ? 0 : file);
}

function dataFor(file) {
  if (file === undefined) return [];
  const contents = readInput(file);
  let data;
  try {
    data = JSON.parse(contents.toString('utf8'));
  } catch {
    throw new UsageError('--data requires a JSON array');
  }
  if (!Array.isArray(data) || data.length > 8192 || !data.every(Number.isFinite)) {
    throw new UsageError('--data requires an array of up to 8192 finite numbers');
  }
  return data;
}

function scalarText(value) {
  return Object.is(value, -0) ? '-0' : String(value);
}

function jsonCell(value) {
  return Number.isFinite(value) && !Object.is(value, -0) ? value : scalarText(value);
}

async function main(product, version, argv) {
  const {options, positionals} = parseOptions(argv);
  if (options.has('--help')) {
    process.stdout.write(help);
    return;
  }
  if (options.has('--version')) {
    console.log(version);
    return;
  }
  if (options.has('--about')) {
    const {revision} = JSON.parse(readFileSync(join(product, 'share/core-math/provenance.json'), 'utf8'));
    const os = {linux:'linux', darwin:'macos', win32:'mswin'}[process.platform];
    const arch = {x64:'amd64', arm64:'arm64'}[process.arch];
    console.log(`core-math-wasm ${version} — Run bounded CORE-MATH programs; PF=${os}-${arch} BUILD=${revision}`);
    return;
  }
  const [programText, ...args] = positionals;
  if (programText === undefined) throw new UsageError('expected PROGRAM (see --help)');
  const dataFile = options.get('--data');
  const secureFile = options.get('--secure-seed');
  if ([programText, dataFile, secureFile].filter(value => value === '-').length > 1) {
    throw new UsageError('stdin can supply only one input');
  }
  if (args.length > 64) throw new UsageError('expected at most 64 arguments');
  const values = args.map(cell);
  const seed = u64(options.get('--seed'), '--seed');
  const stream = u64(options.get('--stream'), '--stream');
  const source = programText === '-' ? readInput('-').toString('utf8') : programText;
  // Preserve the guest source limit even when brace substitution shrinks the input.
  if (Buffer.byteLength(source) > 65536) throw new UsageError('program exceeds 64 KiB');
  const sourceText = sourceFor(source);
  const data = dataFor(dataFile);
  const secureSeed = secureFile === undefined ? undefined : readInput(secureFile);
  if (secureSeed !== undefined && secureSeed.length !== 32) {
    throw new UsageError('--secure-seed requires exactly 32 bytes');
  }

  const {Batch} = await import(pathToFileURL(join(product, 'share/core-math/batch.mjs')));
  const module = new WebAssembly.Module(readFileSync(join(product, 'lib/core-math.wasm')));
  const batch = new Batch(module);
  const program = batch.compile(sourceText, values.map(value => typeof value === 'bigint' ? 'i64' : 'f64'));
  batch.bind(program, values);
  const results = batch.run({dataLength:batch.setData(data), seed, stream, secureSeed});
  if (options.has('--json')) {
    const emitted = results.map(value => ({kind:typeof value === 'bigint' ? 'i64' : 'f64', value:jsonCell(value)}));
    console.log(JSON.stringify({values:emitted, output:Array.from(batch.output(), jsonCell)}));
  } else {
    if (results.length) console.log(results.map(scalarText).join('\n'));
  }
}

try {
  await main(process.argv[2], process.argv[3], process.argv.slice(4));
} catch (error) {
  console.error(`core-math-wasm: ${error.message}`);
  process.exitCode = error instanceof UsageError ? 2 : 1;
}
