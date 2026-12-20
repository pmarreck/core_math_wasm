import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const [cli] = process.argv.slice(2);
const browser = process.argv[3] === '--browser';
const assets = pathToFileURL(cli + '/');
const runner = browser && (await import(new URL('runner.mjs',assets)))
  .createRunner(name=>readFile(new URL(name,assets)));
const checks = [];
function launch(args, input, binary = false) {
  if (browser) {
    // Exercise word splitting too, including embedded quotes and empty strings.
    const line = args.map(x=>"'"+x.replaceAll("'", "'\\''")+"'").join(' ');
    const collect = bytes => binary ? Buffer.from(bytes) : Buffer.from(bytes).toString();
    return runner({line,stdin:new Blob([input ?? ''])}).then(({status,stdout,stderr})=>
      ({status,stdout:collect(stdout),stderr:collect(stderr)}));
  }
  return new Promise((resolve, reject) => {
    const child = spawn(cli, args, {env:{...process.env, PF:'spoof', VARIANT:'spoof'}});
    const stdout = [], stderr = [];
    child.stdout.on('data', chunk => stdout.push(chunk));
    child.stderr.on('data', chunk => stderr.push(chunk));
    child.on('error', reject);
    child.on('close', status => {
      const collect = chunks => binary ? Buffer.concat(chunks) : Buffer.concat(chunks).toString('utf8');
      resolve({status, stdout:collect(stdout), stderr:collect(stderr)});
    });
    child.stdin.on('error', error => { if (error.code !== 'EPIPE') reject(error); });
    child.stdin.end(input);
  });
}

function success(args, expected, input, expectedStderr = '') {
  checks.push(async () => {
    const {status, stdout, stderr} = await launch(args, input);
    assert.equal(status, 0, stderr);
    if (expectedStderr instanceof RegExp) assert.match(stderr, expectedStderr);
    else assert.equal(stderr, expectedStderr);
    if (expected instanceof RegExp) assert.match(stdout, expected);
    else if (typeof expected === 'string') assert.equal(stdout, expected);
    else assert.deepEqual(JSON.parse(stdout), expected);
  });
}

function failure(args, status, message, input) {
  checks.push(async () => {
    const result = await launch(args, input);
    assert.equal(result.status, status, result.stderr);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, message);
  });
}

success(['--help'], /Usage:[\s\S]*\[worth\][\s\S]*--scalar[\s\S]*core-math-wasm worth --help/);
success(['worth', '--help'], /Usage:[\s\S]*\{0\}[\s\S]*'\{\} \{\} f\/ f\.' 5\.0 9\.0[\s\S]*'\{1\} \{0\} f\/ f\.'[\s\S]*--secure-seed/);
success(['--help', 'worth'], /Usage: core-math-wasm worth/);
success(['worth', '{} {} f/ f.', '5.0', '9.0'], '0.5555555555555556\n');
success(['{} {} / .', '5', '9'], '0\n');
success(['{} {} f/ f.', '5.0', '9.0'], '0.5555555555555556\n');
success(['{1} {0} f/ f.', '5.0', '9.0'], '1.8\n');
success(['5.0 9.0 f+ f. 5.0 9.0 F- f. 5.0 9.0 f* f. 5.0 9.0 F/ f.'], '14\n-4\n45\n0.5555555555555556\n');
failure(['{} {} / .', '5.0', '9.0'], 1, /underflow:[^\n]*5\.0 9\.0 f\/ f\./);
success(['--scalar', 'cr_sincosf', '0'], '0\n1\n');
success(['--scalar', 'cm_sqrt64', '2'], '1.4142135623730951\n');
success(['--scalar', 'cm_sqrt32', '2'], '1.4142135381698608\n');
success(['--scalar', 'cm_sqrt64', 'NaN'], 'NaN\n');
success(['--scalar', 'cm_sub_f64', '5', '2.5'], '2.5\n');
success(['--scalar', 'cm_div_i32', '-7', '3'], '-2\n');
success(['--scalar', 'cm_add_i64', '9223372036854775807', '1'], '-9223372036854775808\n');
success(['--scalar', 'cm_div_u64', '18446744073709551615', '3'], '6148914691236517205\n');
success(['--json', '--scalar', 'cm_sub_u32', '0', '1'], {values:[{kind:'u32',value:'4294967295'}],output:[]});
success(['--scalar', 'cm_add_b16', '0x3c00', '0x4000'], '0x4200\n');
success(['--scalar', 'cm_mul_b128', '0x40000000000000000000000000000000', '0x40008000000000000000000000000000'], '0x40018000000000000000000000000000\n');
failure(['--scalar', 'cm_add_u64', '-1', '2'], 2, /argument 0 must be a u64 integer/);
success(['--json', 'f32 stacktypes NaN f. {} sqrt f.', 'NAN'],
  {values:[{kind:'f32',value:'NaN'},{kind:'f32',value:'NaN'}], output:[]});
success(['b80 stacktypes 2.0 sqrt f. sqrt2 f.'], '0x3fffb504f333f9de6484\n0x3fffb504f333f9de6484\n');
success(['"x=" echo {} . "y="echo {} . >&2 "note\\n" echo', '5', '7'], 'x=5\ny=7\n', undefined, 'note\n');
success(['"{} $63 {9} (;) \\"hello\\"\\n" echo {} .', '8'], '{} $63 {9} (;) "hello"\n8\n');
success(['--json', '"\\0x" echo fd2 "note" echo 2 .'],
  {values:[{kind:'i64',value:'2'}], output:[], stdoutBase64:'AHg='}, undefined, 'note');
success(['u32 stacktypes 2 . 7 2.5 "x" echo >&2 "y" echo dump 0 0 div .'],
  /Worth dump[\s\S]*Result[\s\S]*Integer \(u32\)[\s\S]*7[\s\S]*Float \(f64\)[\s\S]*2\.5[\s\S]*Stdout[\s\S]*78[\s\S]*Stderr[\s\S]*79/);
success(['--json', 'u32 stacktypes 2 . 7 -0.0 "x" echo >&2 "y" echo dump'],
  {values:[{kind:'u32',value:'2'}], output:[], dump:{integerKind:'u32', floatKind:'f64', integers:['7'], floats:['-0'],
    registers:{}, stdoutBase64:'eA==', stderrBase64:'eQ=='}});
success(['--register-frame', '7 wi64_0 2.5 wf64_0 ri64_0 rf64_0 dump'],
  /Worth dump, lane 0[\s\S]*rf64_0[^\n]*2\.5[\s\S]*ri64_0[^\n]*7/);
failure(['--register-frame', 'dump', '2'], 2, /--register-frame accepts a program with no positional arguments/);
failure(['"partial" echo >&2 "partial" echo 1'], 1, /^(?![\s\S]*partial)[\s\S]*final_shape/);
failure(['4097 repeat "x" echo end'], 1, /echo_limit: output exceeded the stream limit/);
checks.push(async () => {
  const {status, stdout, stderr} = await launch(['utf16 textmode "A雪🙂" echo >&2 "\\uFEFF\\n" echo'], undefined, true);
  assert.equal(status, 0, stderr.toString());
  assert.deepEqual(stdout, Buffer.from('A雪🙂', 'utf16le'));
  assert.equal(stderr.toString('hex'), 'fffe0a00');
});
checks.push(async () => {
  const source = 'utf16 textmode bom 2 echo "value=" echo 42 . 2.5 "float=%.2f\\n" wprintf f.';
  for (const [args, input] of [
    [['-'], Buffer.from('\uFEFF' + source, 'utf16le')],
    [['--source-encoding=utf16le', '-'], Buffer.from(source, 'utf16le')],
  ]) {
    const {status, stdout, stderr} = await launch(args, input, true);
    assert.equal(status, 0, stderr.toString());
    assert.deepEqual(stdout, Buffer.from('\uFEFFvalue=42\nfloat=2.50\n2.5\n', 'utf16le'));
  }
});
failure(['utf16 textmode "x" printf'], 1, /text_mode: use printf with UTF-8/);
failure(['-'], 2, /PROGRAM is invalid UTF-8 source/, Buffer.from([34, 255, 34]));
success(['--scalar', 'cr_sqrtq', '0x40010000000000000000000000000000'], '0x40000000000000000000000000000000\n');
success(['--json', '{0} cr_sincosf f. f.', '0.0'], {values:[{kind:'f32',value:0},{kind:'f32',value:1}], output:[]});
success(['{0} cr_sqrtf16 f.', '0x4400'], '0x4000\n');
failure(['--scalar', 'cr_hypot', '3'], 2, /cr_hypot expects 2 f64 arguments, got 1/);
failure(['--scalar', 'cr_missing', '3'], 2, /unknown or unlinked CORE-MATH kernel cr_missing/);
failure(['0.0 cr_sinf f. 0.0 cr_cos f.'], 1, /cr_sinf requires f32.*cr_cos requires f64/);
success(['--about'], browser
  ? /^core-math-wasm \d+\.\d+\.\d+ — .+; PF=browser-wasm32 BUILD=(?:r\d+-[a-f0-9]{6}|unavailable)\n$/
  : /^core-math-wasm \d+\.\d+\.\d+ — .+; PF=linux-amd64 BUILD=(?:r\d+-[a-f0-9]{6}|unavailable)\n$/);
success(['-V'], /^\d+\.\d+\.\d+\n$/);
success(['0 {0} repeat {1} add end .', '7', '-9'], '-63\n');
success(['{1} {0} sub . 2.5 f.', '12', '31'], '19\n2.5\n');
success(['nearest_even integer_rounding {0} {1} div .', '-7', '2'], '-4\n');
success(['u32 stacktypes {} {} wrap_add . 0 1 wrap_sub . 2147483648 2 wrap_mul .', '4294967295', '1'],
  '0\n4294967295\n0\n');
success(['--json', 'i32 stacktypes {} 1 wrap_add . -2 1 < . 3.0 f.', '2147483647'],
  {values:[{kind:'i32',value:-2147483648},{kind:'i32',value:-1},{kind:'f64',value:3}], output:[]});
failure(['i32 stacktypes {} .', '2147483648'], 2, /signed i32/);
success(['--c-rounding', 'downward c_rounding f32 stacktypes {0} sin f.', '9.313225746154785e-10'],
  `${(1 - 2 ** -24) * 2 ** -30}\n`);
failure(['downward c_rounding f32 stacktypes 1.0 sin f.'],1,/unsupported_rounding/);
success(['nearest_even integer_rounding {0} {1} 10000 */mod . .', '1999', '825'], '165\n-825\n');
success(['{0} {1} atan2 f.', '1.0', '-1.0'], '2.356194490192345\n');
success(['0.0 sin f. 0.0 cos f.'], '0\n1\n');
success(['0.0 sincos f. f.'], '0\n1\n');
success(['--json', '( widths ) f32 u32 stacktypes {} 1 + . {} 1.0 fadd f.', '4294967294', '16777216.0'],
  '{"values":[{"kind":"u32","value":"4294967295"},{"kind":"f32","value":16777216}],"output":[]}\n');
success(['--json', 'NaN Atan2_failure NEAREST_EVEN INTEGER_ROUNDING U32 F32 Stacktypes {} 2 Div . {} Sin f.', '7', '0.0'],
  {values:[{kind:'u32', value:'4'}, {kind:'f32', value:0}], output:[]});
success(['--json', 'Bf16 Stacktypes {} 1.0 Fadd f. 0x8000 f.', '0x3f80'],
  {values:[{kind:'bf16', value:'0x4000'}, {kind:'bf16', value:'0x8000'}], output:[]});
success(['b16 stacktypes 1.0 3.0 fdiv f. {} f.', '0x7d42'], '0x3555\n0x7d42\n');
success(['b128 stacktypes {} 1.0 fsub f.', '0x3fff0000000000000000000000000001'], '0x3f8f0000000000000000000000000000\n');
success(['b80 stacktypes {} rsqrt f.', '0x40038000000000000000'], '0x3ffd8000000000000000\n');
success(['--json', 'B80 Stacktypes {} f.', '0x3fff8000000000000001'],
  {values:[{kind:'b80', value:'0x3fff8000000000000001'}], output:[]});
success(['1.0 acos f. -0.0 asin f. 1.0 atan f.'], '0\n-0\n0.7853981633974483\n');
success(['0.0 tan f. 27.0 cbrt f. 16.0 rsqrt f. 3.0 4.0 hypot f.'], '0\n3\n0.25\n5\n');
success(['0.0 Exp f. 3.0 EXP2 f. 0.0 expm1 f. 1.0 log f. 16.0 log2 f. 1000.0 log10 f. -0.0 log1p f.'], '1\n8\n0\n0\n4\n3\n-0\n');
success(['f32 stacktypes 0.0 exp f. 3.0 exp2 f. 16.0 log2 f.'], '1\n8\n4\n');
success(['f32 stacktypes -0.0 tan f. 27.0 cbrt f. 16.0 rsqrt f. 1000.0 log10 f.'], '-0\n3\n0.25\n3\n');
success(['f32 stacktypes 0.0 1.0 atan2 f. 3.0 4.0 hypot f. 2.0 10.0 pow f. 0.0 sincos f. f.'], '0\n5\n1024\n0\n1\n');
success(['b16 stacktypes {} sqrt f.','0x4400'], '0x4000\n');
success(['bf16 stacktypes {} sqrt f.','0x4080'], '0x4000\n');
success(['--json','2.0 10.0 pow f. -2.0 3.0 pow f. -2.0 0.5 pow f.'],
  {values:[{kind:'f64',value:1024}, {kind:'f64',value:-8}, {kind:'f64',value:'NaN'}],output:[]});
success(['{0} {1} > ?? {0} :: {1} ;; .', '3', '8'], '8\n');
success(['5 1 do i 2* . 2 +loop'], '2\n6\n');
success(['{} 8 expect .', '8'], '8\n');
success(['true -1 expect . false 0 expect .'], '-1\n0\n');
success(['-', '3', '2'], '9\n4\n', ':sq ( any comment, with {} and $63 ) dup *;\r\n{}(adjacent)sq .\t{} sq .');
success(['--show-program', '( {} {63} $63 ) {} .', '5'], '5\n', undefined,
  /^core-math-wasm: program "\( \{\} \{63\} \$63 \) \$0 \."\ncore-math-wasm: argument types \[i64\]\n$/);
success(['--', '{} {} fadd f.', '-0.125', '1e0'], '0.875\n');
success(['-', '-9223372036854775808', '--json'],
  '{"values":[{"kind":"i64","value":"-9223372036854775808"},{"kind":"f64","value":2.5}],"output":[]}\n',
  '{0} . 2.5 f.\n');
success(['0 4 2 2 2 matmul .', '--data=-', '--json'],
  {values:[{kind:'i64', value:'4'}], output:[19,22,43,50]}, '[1,2,3,4,5,6,7,8]');
success(['--json', '0.0 0.0 fdiv f.'], {values:[{kind:'f64', value:'NaN'}], output:[]});
success(['{0} f.', '-0.0'], '-0\n');
success(['--seed', '42', 'prng_bits .'], `${BigInt.asIntN(64, 0xd0764d4f4476689fn)}\n`);
success(['--stream', '7', 'prng_triangular f.'], '0.8081521426890677\n');
const seed = Buffer.alloc(32);
seed[31] = 42;
success(['csprng_bits .', '--secure-seed', '-'], `${0x69dfe2e9b579cf6dn}\n`, seed);
success(['--show-program', '{0} . {} to_float f.', '7'], '7\n7\n', undefined,
  /^core-math-wasm: program "\$0 \. \$0 to_float f\."\ncore-math-wasm: argument types \[i64\]\n$/);
failure(['{1}', '7'], 2, /program needs argument \$1 \(position 2 after PROGRAM\), but received 1/);
failure(['65537 repeat end 1'], 1, /loop_limit: repeat expects an i64 count from 0 to 65,536/);
failure(['1 . 8 true && .'], 1, /boolean: expected a canonical Boolean/);
failure(['1 . 7 8 expect .'], 1, /expectation_failed: expect found unequal integer values/);
failure(['true if 1 then .'], 1, /^core-math-wasm: expected "else" before "then" at UTF-8 byte 10\.\n$/);
failure(['utf16 textm'], 1, /^core-math-wasm: unrecognized directive "textm" after "utf16"\. Expected "textmode"\.\n$/);
failure(['Utf8'], 1, /^core-math-wasm: expected "textmode" after "Utf8"\.\n$/);
failure(['(雪) "ok" echo echp'], 1, /^core-math-wasm: unrecognized token "echp"\.\n$/);
failure([': label 1 dropp ; label'], 1, /^core-math-wasm: unrecognized token "dropp"\.\n$/);
failure(['prng_triangular'], 1, /final_shape: both stacks must finish empty.*f\. to emit a float/);
failure(['csprng f.'], 1, /missing_seed: a CSPRNG word needs --secure-seed FILE \(32 bytes\)/);
for (const [option, expected] of [
  ['--seed', /--seed expects an unsigned 64-bit integer/],
  ['--stream', /--stream expects an unsigned 64-bit integer/],
  ['--data', /--data expects a JSON file path or - for stdin/],
  ['--secure-seed', /--secure-seed expects a path to a 32-byte seed file or - for stdin/],
]) failure(['1 .', option, '--json'], 2, expected);
failure(['1', '\u03c0'], 2, /argument 0 must be a signed i64 integer or a finite f64 decimal or NaN/);
failure(['-', '--data', '-'], 2, /stdin can supply only one input/);
failure(['--data=-', '1'], 2, /requires an array of up to 8192 finite numbers/, '["one"]');
for (let i = 0; i < checks.length; i += 4) {
  await Promise.all(checks.slice(i, i + 4).map(check => check()));
}
console.log('CLI checks cover invocation, i64 and f64 arguments, stdin, matrix and random output, and errors');
