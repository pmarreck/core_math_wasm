import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

const [cli] = process.argv.slice(2);
function launch(args, input) {
  const result = spawnSync(cli, args, {encoding:'utf8', input, env:{...process.env, PF:'spoof', VARIANT:'spoof'}});
  assert.ifError(result.error);
  return result;
}

function success(args, input) {
  const {status, stdout, stderr} = launch(args, input);
  assert.equal(status, 0, stderr);
  assert.equal(stderr, '');
  return stdout;
}

function failure(args, status, message, input) {
  const result = launch(args, input);
  assert.equal(result.status, status, result.stderr);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, message);
}

assert.match(success(['--help']), /Usage:[\s\S]*\{0\}[\s\S]*--secure-seed/);
assert.match(success(['--about']), /^core-math-wasm \d+\.\d+\.\d+ — .+; PF=linux-amd64 BUILD=(?:r\d+-[a-f0-9]{6}|unavailable)\n$/);
assert.match(success(['-V']), /^\d+\.\d+\.\d+\n$/);
assert.equal(success(['0 {0} repeat {1} add end .', '7', '-9']), '-63\n');
assert.equal(success(['{1} {0} sub . 2.5 f.', '12', '31']), '19\n2.5\n');
assert.equal(success(['integer_rounding nearest_even {0} {1} div .', '-7', '2']), '-4\n');
assert.equal(success(['--', '{} {} fadd f.', '-0.125', '1e0']), '0.875\n');
assert.equal(success(['-', '-9223372036854775808', '--json'], '{0} . 2.5 f.\n'),
  '{"values":[{"kind":"i64","value":"-9223372036854775808"},{"kind":"f64","value":2.5}],"output":[]}\n');
assert.deepEqual(JSON.parse(success(['0 4 2 2 2 matmul .', '--data=-', '--json'], '[1,2,3,4,5,6,7,8]')),
  {values:[{kind:'i64', value:'4'}], output:[19,22,43,50]});
assert.deepEqual(JSON.parse(success(['--json', '0.0 0.0 fdiv f.'])),
  {values:[{kind:'f64', value:'NaN'}], output:[]});
assert.equal(success(['{0} f.', '-0.0']), '-0\n');
assert.equal(success(['--seed', '42', 'prng_bits .']), `${BigInt.asIntN(64, 0xd0764d4f4476689fn)}\n`);
assert.equal(success(['--stream', '7', 'prng_triangular f.']), '0.8081521426890677\n');
const seed = Buffer.alloc(32);
seed[31] = 42;
assert.equal(success(['csprng_bits .', '--secure-seed', '-'], seed), `${0x69dfe2e9b579cf6dn}\n`);
const trace = launch(['--show-program', '{0} . {} to_float f.', '7']);
assert.equal(trace.status, 0, trace.stderr);
assert.equal(trace.stdout, '7\n7\n');
assert.match(trace.stderr, /^core-math-wasm: program "\$0 \. \$0 to_float f\."\ncore-math-wasm: argument types \[i64\]\n$/);
failure(['{1}', '7'], 2, /program needs argument \$1 \(position 2 after PROGRAM\), but received 1/);
failure(['65537 repeat end 1'], 1, /loop_limit: repeat expects an i64 count from 0 to 65,536/);
failure(['prng_triangular'], 1, /final_shape: both stacks must finish empty.*f\. to emit a float/);
failure(['csprng f.'], 1, /missing_seed: a CSPRNG word needs --secure-seed FILE \(32 bytes\)/);
for (const [option, expected] of [
  ['--seed', /--seed expects an unsigned 64-bit integer/],
  ['--stream', /--stream expects an unsigned 64-bit integer/],
  ['--data', /--data expects a JSON file path or - for stdin/],
  ['--secure-seed', /--secure-seed expects a path to a 32-byte seed file or - for stdin/],
]) failure(['1 .', option, '--json'], 2, expected);
failure(['1', '\u03c0'], 2, /argument 0 must be a signed i64 integer or finite f64/);
failure(['-', '--data', '-'], 2, /stdin can supply only one input/);
failure(['--data=-', '1'], 2, /requires an array of up to 8192 finite numbers/, '["one"]');
console.log('CLI checks cover invocation, i64 and f64 arguments, stdin, matrix and random output, and errors');
