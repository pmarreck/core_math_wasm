const commonOptions = `  -h, --help                Show help
      --about               Show version, description, platform, and build
  -V, --version             Show the release version
      --json                Write results as JSON`;

const help = `Usage: core-math-wasm [OPTIONS] [worth] 'PROGRAM' [ARG ...]
       core-math-wasm [OPTIONS] [worth] - [ARG ...]
       core-math-wasm [OPTIONS] --scalar SYMBOL [ARG ...]

Worth is the default subcommand. Run core-math-wasm worth --help for language examples and options.

${commonOptions}
      --scalar SYMBOL       Call a named CORE-MATH export directly
      --                    End option parsing
`;

const worthHelp = `Usage: core-math-wasm worth [OPTIONS] 'PROGRAM' [ARG ...]
       core-math-wasm worth [OPTIONS] - [ARG ...]

Run a Worth program, the bounded Forth-like language for CORE-MATH.
Use spaces, tabs, or line breaks between words.
Use {0}, {1}, ... to select zero-based arguments. Each {} takes the next argument from left to right.
Use / with integers and f/ (fdiv) with floats. The first operand is the dividend.

Examples
  core-math-wasm '{} {} / .' 5 9           # 0, the integer quotient
  core-math-wasm '{} {} f/ f.' 5.0 9.0     # 0.5555555555555556 (5.0 / 9.0)
  core-math-wasm worth '{1} {0} f/ f.' 5.0 9.0  # 1.8 (9.0 / 5.0)
  core-math-wasm '{} {} dump' 5.0 9.0      # inspect the stack before dividing

The defaults are i64 for integers and f64 for decimals with a point or exponent.
Use i32 or u32 with stacktypes for signed or unsigned 32-bit integers.
For example, u32 f32 stacktypes also selects binary32 floats.
Qualified words such as cr_sinf and cr_cosf select their compatible float type.
The b16, bf16, b80, and b128 stacks take positional floats as exact hexadecimal bit patterns.
Start with nearest_even integer_rounding to round integer results to even on ties.
Use --c-rounding with f32 stacktypes downward c_rounding to select downward float rounding.
Use nan atan2_failure in the prelude to emit NaN if atan2 cannot certify rounding.
The policy value accepts nan, NAN, and NaN.
Define inline words with : name ... ; and add comments in parentheses.
Built-in words accept lowercase, uppercase, and an initial capital. Your definitions use exact case.
Use if ... else ... then (or ?? ... :: ... ;;) to branch on an integer flag.
Use f+, f-, f*, and f/ as aliases for fadd, fsub, fmul, and fdiv.
Use . to emit an integer and f. to emit a float. Finish with both stacks empty.
Use dump to stop immediately and inspect stacks, emitted values, and byte streams.
Use "text\\n" echo to write bytes. Use fd2 (>&2) for stderr and fd1 (>&1) for stdout.
Text output defaults to UTF-8. Use utf16 textmode for UTF-16LE.
Use printf in UTF-8 mode or wprintf in UTF-16 mode to format stack values.
Use - as PROGRAM to read UTF-8 or BOM-marked UTF-16LE source from stdin.

${commonOptions}
      --register-frame      Run a one-lane Worth register program and show its dump
      --show-program        Print the program with CLI placeholders resolved and argument types to stderr
      --source-encoding ENC Set stdin source encoding (auto, utf8, or utf16le)
      --c-rounding          Enable per-program C rounding modes for binary32
      --data FILE           Read a JSON array of f64 inputs, or - for stdin
      --seed N              Set the unsigned 64-bit PRNG seed (0 when omitted)
      --stream N            Set the unsigned 64-bit random stream (default 0)
      --secure-seed FILE    Read 32 seed bytes for CSPRNG words, or - for stdin
      --                    End option parsing

Example: core-math-wasm '0 {0} repeat {1} add end .' 7 9
`;

class UsageError extends Error {}

const switches = new Set(['--help', '--about', '--version', '--json', '--show-program', '--c-rounding', '--register-frame']);
const namedValues = new Map([
  ['--scalar', 'a CORE-MATH export name'],
  ['--source-encoding', 'auto, utf8, or utf16le'],
  ['--data', 'a JSON file path or - for stdin'],
  ['--seed', 'an unsigned 64-bit integer'],
  ['--stream', 'an unsigned 64-bit integer'],
  ['--secure-seed', 'a path to a 32-byte seed file or - for stdin'],
]);
const aliases = new Map([['-h', '--help'], ['-V', '--version']]);

function parseOptions(args) {
  const options = new Map();
  const positionals = [];
  let explicitWorth = false;
  for (let i = 0; i < args.length; ++i) {
    const arg = args[i];
    if (arg === '--') {
      positionals.push(...args.slice(i + 1));
      break;
    }
    if (!arg.startsWith('--') && !aliases.has(arg)) {
      if (positionals.length === 0) explicitWorth = arg === 'worth';
      positionals.push(arg);
      continue;
    }
    const equals = arg.indexOf('=');
    const spelling = equals < 0 ? arg : arg.slice(0, equals);
    const name = aliases.get(spelling) ?? spelling;
    if (options.has(name)) throw new UsageError(`duplicate option ${name}`);
    if (switches.has(name)) {
      if (equals >= 0) throw new UsageError(`${name} does not take a value`);
      options.set(name, true);
      continue;
    }
    const expected = namedValues.get(name);
    if (expected === undefined) throw new UsageError(`unknown option ${arg}`);
    const value = equals < 0 ? args[i + 1] : arg.slice(equals + 1);
    if (!value || (equals < 0 && (value.startsWith('--') || aliases.has(value)))) {
      throw new UsageError(`${name} expects ${expected}`);
    }
    options.set(name, value);
    if (equals < 0) ++i;
  }
  return {options, positionals, explicitWorth: explicitWorth && !options.has('--scalar')};
}

const integer = /^[+-]?[0-9]+$/u;
const decimal = /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/u;
const nanLiteral = /^(?:nan|NaN|NAN)$/u;
const hexDigits = {b16:4, bf16:4, b80:20, b128:32};

function cell(token, position, types) {
  const width = hexDigits[types.float];
  if (integer.test(token)) {
    const value = BigInt(token);
    const checked = types.int === 'u32' ? BigInt.asUintN(32, value) : BigInt.asIntN(types.int === 'i32' ? 32 : 64, value);
    if (checked === value) return types.int === 'i32' ? Number(value) : value;
  } else if (width !== undefined) {
    if (token.length === width + 2 && /^0[xX][0-9a-fA-F]+$/u.test(token)) return {kind:types.float, bits:BigInt(token)};
  } else if (nanLiteral.test(token)) {
    return NaN;
  } else if (decimal.test(token)) {
    const value = Number(token);
    if (Number.isFinite(types.float === 'f32' ? Math.fround(value) : value)) return value;
  }
  const integers = types.int === 'u32' ? 'an unsigned u32' : `a signed ${types.int}`;
  const floats = width === undefined ? `a finite ${types.float} decimal or NaN` : `a ${types.float} bit pattern with ${width} hex digits`;
  throw new UsageError(`argument ${position} must be ${integers} integer or ${floats}`);
}

function u64(token, option) {
  if (token === undefined) return 0n;
  if (/^[0-9]+$/u.test(token)) {
    const value = BigInt(token);
    if (BigInt.asUintN(64, value) === value) return value;
  }
  throw new UsageError(`${option} expects an unsigned 64-bit integer, got ${JSON.stringify(token)}`);
}

const sourceTokens = /"(?:\\[\s\S]|[^"\\])*(?:"|\\?$)|\([^)]*(?:\)|$)|[^ \t\r\n"():;]+/gu;

function sourceFor(source) {
  let next = 0;
  return source.replace(sourceTokens, token => {
    if (token === '{}') return `$${next++}`;
    const match = /^\{([0-9]+)\}$/u.exec(token);
    return match ? `$${match[1]}` : token;
  });
}

function checkParameters(source, count) {
  for (const [token] of source.matchAll(sourceTokens)) {
    const match = /^\$([0-9]+)$/u.exec(token);
    if (!match) continue;
    const [, parameter] = match;
    const index = Number(parameter);
    if (index > 63) throw new UsageError(`parameter $${parameter} is outside the range $0–$63`);
    if (index >= count) {
      throw new UsageError(`program needs argument $${parameter} (position ${index + 1} after PROGRAM), but received ${count}`);
    }
  }
}

async function readInput(io, file, option) {
  try {
    return await io.read(file);
  } catch (error) {
    const input = file === '-' ? 'stdin' : JSON.stringify(file);
    throw new UsageError(`${option} could not read ${input}: ${error.code ?? error.message}`);
  }
}

async function programSource(io, text, encoding) {
  if (!['auto', 'utf8', 'utf16le'].includes(encoding)) {
    throw new UsageError('--source-encoding expects auto, utf8, or utf16le');
  }
  if (text !== '-') {
    if (encoding !== 'auto') throw new UsageError('--source-encoding requires PROGRAM from stdin');
    return text.replace(/^\uFEFF/u, '');
  }
  const bytes = await readInput(io, '-', 'PROGRAM');
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    throw new UsageError('PROGRAM uses UTF-16BE. Use UTF-16LE or UTF-8.');
  }
  const bom = bytes[0] === 0xff && bytes[1] === 0xfe;
  const kind = encoding === 'utf16le' || (encoding === 'auto' && bom) ? 'utf-16le' : 'utf-8';
  try {
    return new TextDecoder(kind, {fatal:true}).decode(bytes);
  } catch {
    throw new UsageError('PROGRAM is invalid ' + kind.toUpperCase() + ' source');
  }
}

async function dataFor(io, file) {
  if (file === undefined) return [];
  const contents = await readInput(io, file, '--data');
  let data;
  try {
    data = JSON.parse(new TextDecoder('utf-8',{ignoreBOM:true}).decode(contents));
  } catch {
    throw new UsageError('--data requires a JSON array');
  }
  if (!Array.isArray(data) || data.length > 8192 || !data.every(Number.isFinite)) {
    throw new UsageError('--data requires an array of up to 8192 finite numbers');
  }
  return data;
}

function scalarText(value) {
  if (typeof value === 'object') return `0x${value.bits.toString(16).padStart(hexDigits[value.kind], '0')}`;
  return Object.is(value, -0) ? '-0' : String(value);
}

function jsonCell(value) {
  return Number.isFinite(value) && !Object.is(value, -0) ? value : scalarText(value);
}

function toBase64(bytes) {
  if (!bytes) return undefined;
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function writeResults(io, options, results, kindOf, output = [], stdout, textMode) {
  if (options.has('--json')) {
    const values = results.map((value, index) => ({kind:kindOf(value, index), value:jsonCell(value)}));
    const stdoutBase64 = toBase64(stdout);
    io.log(JSON.stringify({values, output:Array.from(output, jsonCell), stdoutBase64}));
  } else if (results.length) {
    const lines = results.map(scalarText).join('\n') + '\n';
    io.stdout(lines, textMode);
  }
}

function writeDump(io, options, dump, results = [], kindOf, output = []) {
  const {integerKind, floatKind, integers, floats, stdout, stderr, registers, lane} = dump;
  if (options.has('--json')) {
    const columns = Object.fromEntries(Object.entries(registers).map(([name, cells]) => [name, Array.from(cells, jsonCell)]));
    io.log(JSON.stringify({
      values: results.map((value, index) => ({kind:kindOf(value, index), value:jsonCell(value)})),
      output: Array.from(output, jsonCell),
      dump: {integerKind, floatKind, integers:integers.map(jsonCell), floats:floats.map(jsonCell), registers:columns, lane,
        stdoutBase64:toBase64(stdout), stderrBase64:toBase64(stderr)},
    }));
    return;
  }
  const rows = [['Section', 'Index', 'Value']];
  const cells = (label, values) => {
    if (values.length === 0) rows.push([label, '–', '(empty)']);
    for (const [index, value] of values.entries()) rows.push([index ? '' : label, String(index), scalarText(value)]);
  };
  const bytes = (label, data) => {
    if (!data?.length) rows.push([label, '–', '(empty)']);
    for (let offset = 0; offset < (data?.length ?? 0); offset += 16) {
      const hex = Array.from(data.subarray(offset, offset + 16), b => b.toString(16).padStart(2,'0')).join(' ');
      rows.push([offset ? '' : label, String(offset), hex]);
    }
  };
  if (results.length) cells('Result', results);
  cells(`Integer (${integerKind})`, integers);
  cells(`Float (${floatKind})`, floats);
  bytes('Stdout (hex)', stdout);
  bytes('Stderr (hex)', stderr);
  for (const [name, values] of Object.entries(registers)) cells(name, values);
  const widths = rows[0].map((_, index) => rows.reduce((width, row) => Math.max(width, row[index].length), 0));
  const border = (left, joint, right) => left + widths.map(width => '─'.repeat(width + 2)).join(joint) + right;
  const line = row => '│ ' + row.map((cell, index) => cell.padEnd(widths[index])).join(' │ ') + ' │';
  const color = text => io.color ? `\x1b[1;36m${text}\x1b[0m` : text;
  io.log([color(lane === undefined ? 'Worth dump' : `Worth dump, lane ${lane}`), border('┌','┬','┐'),
    color(line(rows[0])), border('├','┼','┤'), ...rows.slice(1).map(line), border('└','┴','┘')].join('\n'));
}

function writeProgramResults(io, options, batch, results, kindOf, mode) {
  if (results.dump) return writeDump(io, options, results.dump, results, kindOf, batch.output());
  const bytes = batch.byteOutput();
  if (bytes?.stderr) io.stderr(bytes.stderr, mode);
  if (options.has('--json')) {
    writeResults(io, options, results, kindOf, batch.output(), bytes?.stdout);
    return;
  }
  let from = 0;
  if (bytes?.stdout) for (const {beforeResult, bytes:chunk} of batch.stdoutWrites()) {
    if (from < beforeResult) writeResults(io, options, results.slice(from, beforeResult), kindOf, undefined, undefined, mode);
    io.stdout(chunk, mode);
    from = beforeResult;
  }
  writeResults(io, options, from ? results.slice(from) : results, kindOf, undefined, undefined, mode);
}

async function runScalar(io, directed, options, args) {
  for (const option of ['--data', '--seed', '--stream', '--secure-seed', '--show-program', '--source-encoding', '--register-frame']) {
    if (options.has(option)) throw new UsageError(`${option} requires a program`);
  }
  const symbol = options.get('--scalar');
  const {module,inventory,bindKernel} = await io.load(directed, true);
  let kernel;
  try {
    kernel = bindKernel(new WebAssembly.Instance(module), inventory, symbol);
  } catch (error) {
    if (error instanceof RangeError) throw new UsageError(error.message);
    throw error;
  }
  const {kind, arity, call} = kernel;
  if (args.length !== arity) throw new UsageError(`${symbol} expects ${arity} ${kind} argument${arity === 1 ? '' : 's'}, got ${args.length}`);
  const inputs = args.map((token, index) => {
    if (kind[0] === 'i' || kind[0] === 'u') {
      if (integer.test(token)) {
        const value = BigInt(token);
        const range = kind[0] === 'i' ? BigInt.asIntN : BigInt.asUintN;
        if (range(Number(kind.slice(1)), value) === value) return kind === 'i32' ? Number(value) : value;
      }
      throw new UsageError(`argument ${index} must be a ${kind} integer`);
    }
    if (kind in hexDigits) {
      const width = hexDigits[kind];
      if (token.length === width + 2 && /^0[xX][0-9a-fA-F]+$/u.test(token)) return {kind, bits:BigInt(token)};
      throw new UsageError(`argument ${index} must be a ${kind} bit pattern with ${width} hex digits`);
    }
    if (nanLiteral.test(token)) return NaN;
    const value = Number(token);
    if (decimal.test(token) && Number.isFinite(kind === 'f32' ? Math.fround(value) : value)) return value;
    throw new UsageError(`argument ${index} must be a finite ${kind} decimal or NaN`);
  });
  const result = call(...inputs);
  writeResults(io, options, Array.isArray(result) ? result : [result], () => kind);
}

const guestHints = {
  syntax:'check words, quoted strings, comments, definitions, and control blocks. Every if needs else and then',
  nesting:'a program can nest at most 16 control blocks',
  instruction_limit:'a program can compile at most 4,096 instructions after expanding definitions',
  underflow:"a word needed more operands on its stack. Integers like 5 and floats like 5.0 go on separate stacks. For float division, use '5.0 9.0 f/ f.'",
  overflow:'an integer operation or a 256-cell stack exceeded its capacity',
  divide_zero:'an integer divisor was zero',
  conversion:'float-to-integer conversion requires a finite input and a rounded value in the active integer range',
  loop_limit:'repeat expects an i64 count from 0 to 65,536. Loops cap at 65,536 iterations and +loop needs a nonzero step',
  work_limit:'the program exhausted its 1,000,000-unit work budget',
  final_shape:'both stacks must finish empty. Use . to emit an integer, f. to emit a float, or drop/fdrop to discard values',
  matrix_bounds:'check the matrix dimensions, offsets and --data input length',
  missing_seed:'a CSPRNG word needs --secure-seed FILE (32 bytes), or --secure-seed - to read from stdin',
  result_limit:'the program tried to emit more than 65,536 values',
  boolean:'expected a canonical Boolean (false is 0 and true is -1). Use 0<> to normalize an integer',
  expectation_failed:'expect found unequal integer values (actual expected -- actual)',
  unresolved_rounding:'atan2 could not certify rounding. Use nan atan2_failure to allow a NaN result',
  unsupported_rounding:'pass --c-rounding to enable directed rounding on an f32 stack',
  shift_range:'a shift count must be nonnegative and smaller than the integer stack width',
  exponent_range:'** expects a nonnegative i64 exponent',
  invalid_string:'expected valid Unicode and a supported escape in a quoted string',
  string_limit:'a string can push at most 255 bytes in UTF-8 or 255 code points in UTF-16, plus its length',
  echo_length:'expected a nonnegative byte length that matches the encoded text',
  echo_byte:'echo expects each byte value to be from 0 to 255',
  echo_limit:'output exceeded the stream limit. The default is 4,096 bytes. Set stdoutBytes stderrBytes output_limits, up to 32,768 per stream',
  text_mode:'use printf with UTF-8 and wprintf with utf16 textmode',
  format_syntax:'expected a supported printf conversion',
  format_limit:'format width and precision can be at most 256',
};

function showProgram(io, source, types) {
  io.error(`core-math-wasm: program ${JSON.stringify(source)}`);
  io.error(`core-math-wasm: argument types [${types.join(', ')}]`);
}

async function main(io, argv) {
  const {options, positionals, explicitWorth} = parseOptions(argv);
  const directed = options.has('--c-rounding');
  if (options.has('--help')) {
    io.stdout(explicitWorth ? worthHelp : help);
    return;
  }
  if (options.has('--version')) {
    io.log(io.version);
    return;
  }
  if (options.has('--about')) {
    io.log(`core-math-wasm ${io.version} — Run Worth programs for CORE-MATH; PF=${io.platform} BUILD=${io.revision}`);
    return;
  }
  if (options.has('--scalar')) return runScalar(io, directed, options, positionals);
  const [programText, ...args] = explicitWorth ? positionals.slice(1) : positionals;
  if (programText === undefined) throw new UsageError('expected PROGRAM (see core-math-wasm worth --help)');
  const frame = options.has('--register-frame');
  if (frame && (args.length || ['--data', '--seed', '--stream', '--secure-seed'].some(option => options.has(option)))) {
    throw new UsageError('--register-frame accepts a program with no positional arguments, data, or seed options');
  }
  const dataFile = options.get('--data');
  const secureFile = options.get('--secure-seed');
  if ([programText, dataFile, secureFile].filter(value => value === '-').length > 1) {
    throw new UsageError('stdin can supply only one input');
  }
  if (args.length > 64) throw new UsageError('expected at most 64 arguments');
  const seed = u64(options.get('--seed'), '--seed');
  const stream = u64(options.get('--stream'), '--stream');
  const source = await programSource(io, programText, options.get('--source-encoding') ?? 'auto');
  // Preserve the guest source limit even when brace substitution shrinks the input.
  if (new TextEncoder().encode(source).length > 65536) throw new UsageError('program exceeds 64 KiB');
  const sourceText = sourceFor(source);
  checkParameters(sourceText, args.length);
  const data = await dataFor(io, dataFile);
  const secureSeed = secureFile === undefined ? undefined : await readInput(io, secureFile, '--secure-seed');
  if (secureSeed !== undefined && secureSeed.length !== 32) {
    throw new UsageError(`--secure-seed requires exactly 32 bytes, got ${secureSeed.length}`);
  }

  const {Batch,module} = await io.load(directed, false);
  const batch = new Batch(module);
  if (frame) {
    if (options.has('--show-program')) showProgram(io, sourceText, []);
    const dump = batch.registerFrame().compile(sourceText)();
    if (dump) return writeDump(io, options, dump);
    return writeResults(io, options, []);
  }
  const program = batch.compile(sourceText, args.map(arg => integer.test(arg) ? 'auto-int' : 'auto-float'));
  const types = batch.programTypes(program);
  const values = args.map((arg, index) => cell(arg, index, types));
  if (options.has('--show-program')) showProgram(io, sourceText, args.map(arg => integer.test(arg) ? types.int : types.float));
  batch.bind(program, values);
  const results = batch.run({dataLength:batch.setData(data), seed, stream, secureSeed});
  const resultKinds = types.int === 'i32' ? batch.resultKinds() : undefined;
  const kindOf = (value, index) => resultKinds?.[index] ?? (typeof value === 'bigint' ? types.int : types.float);
  writeProgramResults(io, options, batch, results, kindOf, batch.programTextMode(program));
}
// Both hosts run the same command. Only the host can open inputs or load assets.
export async function command(host, argv) {
  const io = {...host, log:text=>host.stdout(text+'\n'), error:text=>host.stderr(text+'\n')};
  try {
    await main(io, argv);
    return 0;
  } catch (error) {
    const hint = error.message === error.code ? guestHints[error.code] : undefined;
    io.error(`core-math-wasm: ${error.message}${hint === undefined ? '' : `: ${hint}`}`);
    return error instanceof UsageError ? 2 : 1;
  }
}
