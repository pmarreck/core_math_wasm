import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const [upstream, selectedFile, destination] = process.argv.slice(2);
const selected = JSON.parse(fs.readFileSync(selectedFile));
assert.equal(new Set(selected.map(k=>k.symbol)).size, selected.length);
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
      const item = selected.find(k=>k.symbol === symbol);
      rows.push({precision,symbol,selected:!!item,header:path.relative(upstream,file)});
      if (item) {
        assert.equal(item.precision,precision);
        assert.equal(path.dirname(item.source),path.relative(upstream,dir));
        const c = fs.readFileSync(path.join(upstream,item.source),'utf8');
        assert(c.includes('Permission is hereby granted') && c.includes('Copyright'));
      }
    }
  }
}
walk(path.join(upstream,'src'));
assert(rows.length > selected.length, 'inventory must include remaining upstream coverage');
for (const k of selected) assert.equal(rows.filter(r=>r.selected && r.symbol===k.symbol).length,1);
rows.sort((a,b)=>a.header.localeCompare(b.header));
fs.writeFileSync(destination, JSON.stringify(rows,null,2)+'\n');
console.log(`Inventoried ${rows.length} upstream declarations; selected ${selected.length}`);
