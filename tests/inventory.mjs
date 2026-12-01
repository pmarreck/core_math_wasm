import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const [upstream, selectedFile, destination] = process.argv.slice(2);
const selected = JSON.parse(fs.readFileSync(selectedFile));
assert.equal(new Set(selected.map(k=>k.symbol)).size, selected.length);
// These two Wasm ports share the upstream fine cosine table in sinf16.c.
function fineCosineTable(symbol) {
  const {source} = selected.find(kernel => kernel.symbol === symbol);
  const code = fs.readFileSync(path.join(upstream,source),'utf8');
  const table = code.match(/^static const b32u32_u C2\[\] = \{([\s\S]*?)^\};/m);
  assert(table, `missing fine cosine table for ${symbol}`);
  return table[1].replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,'').replace(/\s+/g,'').replace(/,$/,'');
}
assert(fineCosineTable('cr_sinf16') === fineCosineTable('cr_tanf16'), 'shared binary16 fine cosine tables differ');
const rows = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, {withFileTypes:true})) {
    const file = path.join(dir,entry.name);
    if (entry.isDirectory()) walk(file);
    else if (entry.name === 'function_under_test.h') {
      const precision = path.relative(upstream,file).split(path.sep)[1];
      const text = fs.readFileSync(file,'utf8');
      const match = text.match(/^#define cr_function_under_test (\w+)/m);
      assert(match, `unrecognized upstream declaration ${file}`);
      const symbol = match[1];
      const makefile = fs.readFileSync(path.join(dir, 'Makefile'), 'utf8');
      const variant = makefile.match(/^include \.\.\/support\/Makefile\.(\w+)$/m)?.[1];
      assert(['univariate', 'bivariate', 'sincos'].includes(variant), `unrecognized upstream signature ${file}`);
      const arity = variant === 'bivariate' ? 2 : 1;
      const results = variant === 'sincos' ? 2 : 1;
      const item = selected.find(k=>k.symbol === symbol);
      rows.push({precision,symbol,arity,results,selected:!!item,header:path.relative(upstream,file)});
      if (item) {
        assert.equal(item.precision,precision);
        assert.equal(item.arity ?? 1, arity, symbol);
        assert.equal(item.results ?? 1, results, symbol);
        assert.equal(path.dirname(item.source),path.relative(upstream,dir));
        const c = fs.readFileSync(path.join(upstream,item.source),'utf8');
        assert(c.includes('Permission is hereby granted') && c.includes('Copyright'));
      }
    }
  }
}
walk(path.join(upstream,'src'));
assert(rows.length > 0, 'upstream kernel inventory must not be empty');
assert.equal(new Set(rows.map(row=>row.symbol)).size, rows.length, 'upstream symbols must be unique');
for (const k of selected) assert.equal(rows.filter(r=>r.selected && r.symbol===k.symbol).length,1);
rows.sort((a,b)=>a.header.localeCompare(b.header));
fs.writeFileSync(destination, JSON.stringify(rows,null,2)+'\n');
console.log(`Inventoried ${rows.length} upstream declarations; selected ${selected.length}`);
