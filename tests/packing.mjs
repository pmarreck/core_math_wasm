import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadProduct} from '../integration/product.mjs';

const [baselineProduct, simdProduct] = process.argv.slice(2);
const products = await Promise.all([baselineProduct, simdProduct].map(loadProduct));
const clients = products.map(({Batch, module}) => new Batch(module));
const [baseline, simd] = clients;
const wat = readFileSync(`${simdProduct}/share/core-math/module.wat`, 'utf8');
assert.match(wat, /f64x2\.sub/);
assert.match(wat, /f64x2\.div/);

function run(client, source, args) {
  const program = client.compile(source, args.map(x => typeof x === 'number' ? 'f64' : 'i64'));
  try {
    client.bind(program, args);
    return client.run();
  } finally {
    client.release(program);
  }
}

const simple = '$0 $1 fsub f. $2 $3 fsub f.';
const values = [5, 2, -0, 0];
const pipeline = '$0 1.25 fmul $1 fsub fdup fmul f. $2 2.0 fmul $3 fsub fdup fmul f.';
const movement = '$1 $0 $4 repeat $2 fadd fswap $3 fadd fswap end f. f.';
const loopWords = ['fadd','fsub','fmul','fdiv'];
const operations = [(a,b)=>a+b, (a,b)=>a-b, (a,b)=>a*b, (a,b)=>a/b];
const repeatBody = '1.0 fadd fswap 2.0 fadd fswap';
for (const client of clients) {
  assert.deepEqual(run(client, simple, values), [3, -0]);
  assert.deepEqual(run(client, `${simple} 12.0 4.0 fsub f.`, values), [3, -0, 8]);
  assert.deepEqual(run(client, pipeline, values), [18.0625, 0]);
  assert.deepEqual(run(client, '5.0 fdup fmul f. -3.0 fdup fmul f.', []), [25, 9]);
  assert.deepEqual(run(client, '0.0 0.0 fdiv f. 1.0 0.0 fdiv f.', []), [NaN, Infinity]);
  assert.deepEqual(run(client, '7.0 9.0 fadd f. 2.0 3.0 fadd f.', []), [16, 5]);
  assert.deepEqual(run(client, '$0 $1 fadd fdup f. $2 fmul f.', [1,2,4]), [3, 12]);
  assert.deepEqual(run(client, `2 repeat ${simple} end`, values), [3, -0, 3, -0]);
  assert.deepEqual(run(client, `${simple} 7 . 6.0 2.0 fdiv f. 9.0 3.0 fdiv f.`, values), [3, -0, 7n, 3, 3]);
  assert.deepEqual(run(client, `254 repeat 0.0 end ${simple} 254 repeat fdrop end`, values), [3, -0]);
  assert.throws(() => run(client, `255 repeat 0.0 end ${simple}`, values), {code:'overflow'});
  assert.throws(() => run(client, `65535 repeat 0.0 f. end ${simple}`, values), {code:'result_limit'});
  const prefix = '65536 repeat end '.repeat(15) + '16925 repeat end ';
  assert.throws(() => run(client, prefix + simple, values), {code:'work_limit'});
  for (const [index, word] of loopWords.entries()) {
    const source = movement.replaceAll('fadd',word);
    const op = operations[index];
    for (const [first,last,left,right] of [[4,3,0.125,-0.625],[-0,NaN,0,0],[Infinity,-Infinity,0,1]]) {
      for (const count of [0,1,31,128]) {
        let x = first, y = last;
        for (let i=0; i<count; ++i) {
          x = op(x,left);
          y = op(y,right);
        }
        assert.deepEqual(run(client,source,[first,last,left,right,BigInt(count)]),[x,y]);
      }
    }
  }
  assert.deepEqual(run(client,`3 repeat 0 repeat ${repeatBody} end end`,[]),[]);
  assert.deepEqual(run(client,`9.0 2.0 1.0 3 repeat 4 repeat ${repeatBody} end end f. f. f.`,[]),[13,26,9]);
  assert.throws(() => run(client,`1 repeat ${repeatBody} end`,[]),{code:'underflow'});
  assert.throws(() => run(client,`256 repeat 0.0 end 1 repeat ${repeatBody} end`,[]),{code:'overflow'});
  assert.throws(() => run(client,prefix + `1.0 2.0 3 repeat ${repeatBody} end f. f.`,[]),{code:'work_limit'});
}

const original = baseline.compile(pipeline, ['f64', 'f64', 'f64', 'f64']);
const installed = simd.installTemplate(baseline.exportTemplate(original));
simd.bind(installed, values);
assert.deepEqual(simd.run(), [18.0625, 0]);
simd.release(installed);
baseline.release(original);
const recurrence = baseline.compile(movement, ['f64','f64','f64','f64','i64']);
const copied = simd.installTemplate(baseline.exportTemplate(recurrence));
simd.bind(copied,[4,3,0.125,-0.625,128n]);
assert.deepEqual(simd.run(),[20,-77]);
simd.release(copied);
baseline.release(recurrence);
console.log('SIMD pairs, scalar tails, IEEE edge values, template installation and resource errors agree');
