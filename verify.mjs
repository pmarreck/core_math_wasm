import {execFileSync} from 'node:child_process';
import {runInNewContext} from 'node:vm';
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
for (const n of [8192,16384]) assert(html.includes(`<option>${n}</option>`), `Missing ${n}-point cloud`);
assert.match(html, /id="batchCalls"/);
assert(!html.includes('@@'));
assert.equal(html, readFileSync(join(root, 'index.html'), 'utf8'));
assert.match(html,/src="elm\.min\.js"/);
const context = {};
runInNewContext(readFileSync(join(root,'elm.min.js'),'utf8'),context);
assert.deepEqual(Object.keys(context.Elm),['Main']);
assert.equal(typeof context.Elm.Main.init,'function');
for (const id of ['diagram','command-mount','measure']) {
  assert.equal(html.split('id="'+id+'"').length,2,'one Elm mount for '+id);
}
const {experiment, compare, benchmark, calibrate, medianUs} = await import(pathToFileURL(join(root, 'benchmark.mjs')));
const module = new WebAssembly.Module(readFileSync(join(root,'core-math.wasm')));
const math = new WebAssembly.Instance(module).exports;
assert.equal(math.cr_hypot(8,15),17);
assert.equal(math.cr_atan2(1,0),Math.PI/2);
assert.equal(math.cr_pow(2,10),1024);
for (const n of [0,-1,16385,2.5]) assert.throws(() => experiment(module,n),RangeError);
for (const n of [1,3,128,256,512,1024,2048,4096,4097,8192,16384]) {
  let calls = 0;
  const direct = Object.fromEntries(['add','sub','mul'].map(op => {
    const name = 'cm_' + op + '_f64';
    return [name,(a,b) => { calls++; return math[name](a,b); }];
  }));
  const test = experiment(module,n,direct);
  const {frames} = test;
  assert.equal(frames.length, Math.ceil(n/4096));
  const [x,y,tx,ty,c,s] = frames[0].inputs;
  if (n>4096) assert.equal(frames[1].inputs[0][0], ((4096*37)%101-50)/7);
  x[0] = 3;
  y[0] = 4;
  tx[0] = 7;
  ty[0] = -5;
  c[0] = 0;
  s[0] = 1;
  test.scalar(7);
  assert.equal(calls,8*n);
  test.worth(7);
  for (const [a,b] of [frames[0].a,frames[0].b]) assert.deepEqual([a[0],b[0]],[3,-2]);
  const check = test.check();
  assert.equal(check.mismatch,null);
  assert.equal(check.left,check.right);
  const last = frames.at(-1).b[1];
  last[last.length-1] += 1;
  assert.equal(test.check().mismatch,n-1);
}
assert.equal(compare([[0],[1]],[[-0],[1]]).mismatch,0);
// Simulate quantized and frozen clocks without imposing a speed threshold.
assert.equal(calibrate(copies=>Math.floor(copies/5)),32);
assert.equal(calibrate(()=>10),1);
assert.equal(calibrate(()=>0),128);
let probes = 0;
assert.equal(calibrate(n=>++probes===1 ? 50 : n),4); // One slow probe cannot stop calibration.
const pairs = [1,5,2,6,4,3,10,7,9,8].map(ms=>({scalar:ms,worth:ms}));
assert.equal(medianUs(pairs,'scalar',10),550);
assert.equal(medianUs(pairs,'worth',1000),5.5);
const run = benchmark(module,128);
assert.equal(run.mismatch,null);
assert.equal(run.left,run.right);
assert.equal(run.trials.length,10);
assert.equal(run.batchCalls,1);
for (const path of ['scalar','worth']) assert.equal(run.passes[path]%2048,0);
assert(run.trials.every(t=>t.scalar>=0 && t.worth>=0));
console.log('Pages: scalar examples, exact geometry, work counts, mismatch and trial controls passed');

// Reproduce the delayed focus performed by ghostty-web during open().
const {openTerminal} = await import(pathToFileURL(join(root,'terminal.mjs')));
const writes = [];
const input = {focus(){document.activeElement = this;}, setAttribute(){}};
let type, options, active = true;
const events = {};
const listen = (name,fn)=>{ events[name] = fn; };
globalThis.window = {addEventListener:listen};

globalThis.GhosttyWeb = {
  init(){},
  Terminal:class {
    constructor(){ options = this.options = {}; }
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
globalThis.document = {hasFocus:()=>active,body:{},createElement:()=>({})};
const host = {addEventListener:listen,matches:selector=>selector===':focus-within' && document.activeElement===input,
  querySelector:()=>input,append(mount){mount.connected = true;}};
for (const desktop of [true,false]) {
  globalThis.matchMedia = ()=>({matches:desktop});
  document.activeElement = document.body;
  let line;
  const term = await openTerminal(host,arg=>{line = arg;});
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(document.activeElement,desktop ? input : document.body);
  assert.equal(options.cursorBlink,desktop);
  input.focus();
  events.focusin();
  assert.equal(options.cursorBlink,true);
  active = false;
  events.blur();
  assert.equal(options.cursorBlink,false);
  active = true;
  events.focus();
  assert.equal(options.cursorBlink,true);
  document.activeElement = document.body;
  events.focusout();
  assert.equal(options.cursorBlink,false);
  input.focus();
  events.focusin();
  assert.equal(options.cursorBlink,true);
  type('8 12\b5\r');
  assert.equal(line,'8 15');
  writes.length = 0;
  term.reset('cr_pow 3 2',9);
  assert(writes.join('').startsWith('\x1b[0m\x1b[2J\x1b[H'));
}
assert.match(html,/#tty,#tty \* \{caret-color:transparent\}/);
console.log('Pages: terminal initial focus, editing and clear-before-redraw passed');

const {splitArgs,createRunner} = await import(pathToFileURL(join(root,'runner.mjs')));
assert.match(html, /id="terminal"/);
assert.match(html, /<label for="arguments">\$ core-math-wasm<\/label>/);
assert.deepEqual(splitArgs(`--show-program '"hi\\n" echo {} .' 7`),['--show-program','"hi\\n" echo {} .','7']);
assert.deepEqual(splitArgs(`"" a\\ b "a'b" '$0' "\\n" ; | >`),['','a b',"a'b",'$0','\\n',';','|','>']);
assert.throws(()=>splitArgs("'3 4"), /closing/);
assert.throws(()=>splitArgs('x\\'), /backslash/);
const requested = [];
const runLine = createRunner(name=>{
  requested.push(name);
  return readFileSync(join(root,name));
});
assert.match((await runLine({line:'worth --help'})).out,/Use spaces/);
assert.deepEqual(requested,[]);
const broken = await runLine({line:"'unterminated"});
assert.equal(broken.status,2);
assert.match(broken.err,/closing/);
const matrixFile = new File(['[1,2,3,4,5,6,7,8]'],'matrix.json');
const matrix = await runLine({line:"--data matrix.json --json '0 4 2 2 2 matmul .'",files:[matrixFile]});
assert.deepEqual(JSON.parse(matrix.out).output,[19,22,43,50]);
assert.match((await runLine({line:"--data ../matrix.json '1 .'",files:[matrixFile]})).err,/select the file/);
assert.deepEqual(requested,['full.wasm']);
const wide = await runLine({line:`'utf16 textmode "雪" echo 42 .'`});
assert.equal(wide.out,'雪42\n');
assert.equal(Buffer.from(wide.stdout).toString('utf16le'),wide.out);
const commands = [...html.matchAll(/<option value="(--scalar cr_\w+ [^"]+)">/g)].map(m=>m[1]);
const all = JSON.parse(readFileSync(join(root,'kernels.json')));
assert.deepEqual(commands.map(line=>line.split(' ')[1]).sort(), all.map(k=>k.symbol).sort());
for (const line of commands) {
  const result = await runLine({line});
  assert.equal(result.status,0,line+' '+result.err);
  assert(result.out.trim(),line);
}
assert.deepEqual(requested,['full.wasm','kernels.json']);
console.log('Browser terminal parsed quoted arguments, kept local streams and ran every scalar preset');
// Ghostty focuses an absolutely positioned textarea on mouse down.
// Anchor it here to keep the page at the drag origin while selecting text.
assert.match(html,/#tty \{[^}]*position:relative/);
assert.match(html,/href="full\.tar\.gz"/);
const notices = new Set(execFileSync('tar',['-tzf',join(root,'full.tar.gz')],{encoding:'utf8'}).split('\n'));
for (const {symbol} of all) assert(notices.has('licenses/'+symbol+'.c'),symbol+' lacks its source notice');
