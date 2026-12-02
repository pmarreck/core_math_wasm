import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';

const [source,destination] = process.argv.slice(2);
const arithmetic = new Set([
  'fadd.f32', 'fadd.f64', 'fdiv.f32', 'fdiv.f64', 'fma.f32', 'fma.f64', 'fmul.f32', 'fmul.f64',
  'fptrunc.f32.f64', 'fsub.f32', 'fsub.f64', 'sitofp.f32.i32', 'sitofp.f64.i32', 'sitofp.f64.i64',
  'sqrt.f32', 'sqrt.f64', 'uitofp.f32.i32', 'uitofp.f64.i64',
]);
const declarations = new Map();
let count = 0;
const body = readFileSync(source,'utf8').split('\n').flatMap(line => {
  if (!line.includes('@llvm.experimental.constrained.')) {
    assert(!/^\s+%\w+ = (?:f(?:add|sub|mul|div|ptrunc)|[su]itofp)\s/.test(line), `unconstrained rounding in ${line}`);
    return [line];
  }
  if (line.startsWith('declare ')) return [];
  const match = line.match(/^(\s+%\w+ = )(?:(?:tail )?call) (\w+) @llvm\.experimental\.constrained\.([\w.]+)\(([^()]*)\)(?: #\d+)?$/);
  assert(match, line);
  ++count;
  const [,prefix,type,op,args] = match;
  const parts = args.split(', ');
  const operands = parts.filter(arg => !arg.startsWith('metadata '));
  const metadata = parts.slice(operands.length);
  if (arithmetic.has(op)) {
    assert.deepEqual(metadata,['metadata !"round.dynamic"','metadata !"fpexcept.strict"'],op);
    const name = `@cm_${op.replaceAll('.','_')}`;
    declarations.set(name,`declare ${type} ${name}(${operands.map(arg=>arg.split(' ')[0]).join(', ')})`);
    return [`${prefix}call ${type} ${name}(${operands.join(', ')})`];
  }
  assert.equal(metadata.at(-1),'metadata !"fpexcept.strict"');
  if (op === 'fpext.f64.f32') return [`${prefix}fpext ${operands[0]} to ${type}`];
  if (/^fcmps?\.f(32|64)$/.test(op)) {
    const predicate = metadata[0].match(/^metadata !"(o(?:eq|ne|gt|ge|lt|le|rd)|u(?:eq|ne|gt|ge|lt|le|no))"$/)?.[1];
    assert(predicate, line);
    return [`${prefix}fcmp ${predicate} ${operands[0]}, ${operands[1].slice(operands[1].indexOf(' ') + 1)}`];
  }
  const truncate = op.match(/^(fpto[su]i)\.i(?:32|64)\.f(?:32|64)$/);
  if (truncate) return [`${prefix}${truncate[1]} ${operands[0]} to ${type}`];
  assert(/^(?:floor|round|roundeven|maxnum|minnum)\.f(?:32|64)$/.test(op), op);
  const name = `@llvm.${op}`;
  declarations.set(name, `declare ${type} ${name}(${operands.map(arg => arg.split(' ')[0]).join(', ')})`);
  return [`${prefix}call ${type} ${name}(${operands.join(', ')})`];
});
assert(count > 0);
writeFileSync(destination, [...body,...declarations.values(),''].join('\n'));
console.log(`Lowered ${count} constrained calls`);
