import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {resolve, join} from 'node:path';
import {pathToFileURL} from 'node:url';

const root = resolve(process.argv[2]);
const page = join(root, 'README.html');
assert(existsSync(page), 'The interactive README must be in the Pages package');
const html = readFileSync(page, 'utf8');
assert.match(html, /href="#worth"/);
assert.match(html, /batch-runtime.md#language/);
assert.match(html, /8 15/);
assert.match(html, /core-math-wasm --scalar cr_hypot 3 4/);
assert.match(html, /66\.9 ms/);
assert(!html.includes('@@'));
assert.equal(html, readFileSync(join(root, 'index.html'), 'utf8'));
const {experiment, compare, benchmark} = await import(pathToFileURL(join(root, 'benchmark.mjs')));
const module = new WebAssembly.Module(readFileSync(join(root,'core-math.wasm')));
const math = new WebAssembly.Instance(module).exports;
assert.equal(math.cr_hypot(8,15),17);
assert.equal(math.cr_atan2(1,0),Math.PI/2);
assert.equal(math.cr_pow(2,10),1024);
for (const n of [0,-1,4097,2.5]) assert.throws(() => experiment(module,n),RangeError);
for (const n of [1,3,128,256,512,1024,2048,4096]) {
  let calls = 0;
  const direct = Object.fromEntries(['add','sub','mul'].map(op => {
    const name = 'cm_' + op + '_f64';
    return [name,(a,b) => { calls++; return math[name](a,b); }];
  }));
  const test = experiment(module,n,direct);
  const [x,y,tx,ty,c,s] = test.inputs;
  x[0] = 3;
  y[0] = 4;
  tx[0] = 7;
  ty[0] = -5;
  c[0] = 0;
  s[0] = 1;
  test.scalar();
  assert.equal(calls,8*n);
  test.worth();
  for (const [a,b] of [test.a,test.b]) assert.deepEqual([a[0],b[0]],[3,-2]);
  const check = compare(test.a,test.b);
  assert.equal(check.mismatch,null);
  assert.equal(check.left,check.right);
  test.b[1][n-1] += 1;
  assert.equal(compare(test.a,test.b).mismatch,n-1);
}
assert.equal(compare([[0],[1]],[[-0],[1]]).mismatch,0);
const run = benchmark(module,128);
assert.equal(run.mismatch,null);
assert.equal(run.left,run.right);
assert.equal(run.trials.length,10);
assert(run.trials.every(t=>t.scalar>=0 && t.worth>=0));
console.log('Pages: scalar examples, exact geometry, work counts, mismatch and trial controls passed');

// Reproduce the delayed focus performed by ghostty-web during open().
const {openTerminal} = await import(pathToFileURL(join(root,'terminal.mjs')));
const writes = [];
const input = {focus(){document.activeElement = this;}, setAttribute(){}};
let type;
globalThis.GhosttyWeb = {
  init(){},
  Terminal:class {
    open(mount){setTimeout(()=>{if (mount.connected) document.activeElement = mount;},0);}
    resize(){}
    write(s){writes.push(s);}
    writeln(s){writes.push(s+'\n');}
    onData(fn){type = fn;}
  },
};
Object.defineProperty(navigator,'maxTouchPoints',{value:0});
globalThis.location = {hash:''};
globalThis.ResizeObserver = class {observe(){}};
globalThis.document = {body:{},createElement:()=>({})};
const host = {querySelector:()=>input,append(mount){mount.connected = true;}};
for (const desktop of [true,false]) {
  globalThis.matchMedia = ()=>({matches:desktop});
  document.activeElement = document.body;
  let line;
  const term = await openTerminal(host,arg=>{line = arg;});
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(document.activeElement,desktop ? input : document.body);
  type('8 12\b5\r');
  assert.equal(line,'8 15');
  writes.length = 0;
  term.reset('cr_pow 3 2',9);
  assert(writes.join('').startsWith('\x1b[0m\x1b[2J\x1b[H'));
}
console.log('Pages: terminal initial focus, editing and clear-before-redraw passed');
