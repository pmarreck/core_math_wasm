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
// The editor regression submits "82 82". Check against exact squares at
// the adjacent rounding midpoints. Math.hypot can differ by one ulp.
const diagonal = math.cr_hypot(82,82);
const bits = new BigUint64Array(Float64Array.of(diagonal).buffer)[0];
assert.equal(bits >> 52n,1029n);
const significand = (bits & ((1n << 52n)-1n)) + (1n << 52n);
const square = 2n * 82n**2n * 2n**94n;
assert((2n*significand-1n)**2n < square && square < (2n*significand+1n)**2n);
assert.equal(String(diagonal),'115.96551211459379');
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

// Run the production adapter against a small Ghostty Web 0.4 renderer.
// Native blink must stay off. The renderer may fade just the cursor pass.
const {openTerminal} = await import(pathToFileURL(join(root,'terminal.mjs')));
const writes = [];
let type, term, active=true, reduced=false, now=0, strength, clearedCell;
const events = {};
const listen = (name,fn)=>{ events[name] = fn; };
const input = {focus(){document.activeElement=this;},setAttribute(){},style:{}};
const mount = {
  style:{},clientWidth:360,addEventListener:listen,contains:node=>node===input,
  querySelector:()=>input,querySelectorAll:()=>[input],getAttribute:()=>null,
  setAttribute(){},removeAttribute(){},replaceChildren(){},
};
const host = {append(node){assert.equal(node,mount);}};
globalThis.window = {addEventListener:listen};
globalThis.getComputedStyle=()=>({position:'static'});
globalThis.GhosttyWeb = {
  init(){},
  Terminal:class {
    constructor(options){
      term=this;
      Object.assign(this,{options,cols:options.cols,rows:options.rows});
      this.renderer={
        getMetrics:()=>({width:9,height:16}),metrics:{width:9,height:16},devicePixelRatio:1,
        setCursorBlink(value){assert.equal(value,false);},renderCursor(){},render(){},renderCellText(){},
        isInSelection:()=>false,currentBuffer:{getLine:()=>[]},
        ctx:{save(){},restore(){},drawImage(){strength=this.globalAlpha;}},
      };
    }
    focus(){input.focus();}
    open(){this.focus();}
    resize(cols,rows){this.cols=cols;this.rows=rows;}
    write(s){writes.push(s);}
    onData(fn){type=fn;return {dispose(){}};}
    dispose(){}
  },
};
Object.defineProperty(navigator,'maxTouchPoints',{value:0});
globalThis.location={hash:''};
globalThis.ResizeObserver=class {observe(){} disconnect(){}};
globalThis.document={hasFocus:()=>active,body:{},addEventListener:listen,
  createElement:name=>name==='canvas'?{
    getContext:()=>({resetTransform(){},clearRect(...args){clearedCell=args;},setTransform(){}}),
  }:mount};
const clock=globalThis.performance;
globalThis.performance={now:()=>now};
const paint=ms=>{
  strength=0;
  clearedCell=undefined;
  now+=ms;
  term.renderer.renderCursor(2,2);
  // Clear even the fractional edge of the previous glyph on each drawn frame.
  if (strength>0) assert.deepEqual(clearedCell,term.renderer.devicePixelRatio===1?[0,0,9,16]:[0,0,12,20]);
  return strength;
};
for (const desktop of [true,false]) {
  globalThis.matchMedia=query=>({get matches(){return query.includes('min-width')?desktop:reduced;},addEventListener:listen});
  document.activeElement=document.body;
  const messages=[];
  writes.length=0;
  const prompt=await openTerminal(host,(tag,data)=>messages.push([tag,data]));
  assert.equal(writes[0],'\x1b[3J\x1b[2J\x1b[H');
  term.renderer.devicePixelRatio=desktop?1.25:1;
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(document.activeElement,desktop ? input : document.body);
  assert.equal(term.options.cursorBlink,false);
  input.focus();
  events.focusin();
  assert.deepEqual([0,250,250,250,250].map(paint),[1,.5,0,.5,1]);
  active=false;
  events.blur();
  assert.equal(paint(500),1);
  active=true;
  events.focus();
  assert.equal(paint(500),0);
  document.activeElement=document.body;
  events.focusout();
  assert.equal(paint(500),1);
  input.focus();
  events.focusin();
  assert.equal(paint(500),0);
  reduced=true;
  events.change();
  assert.equal(paint(500),1);
  reduced=false;
  events.change();
  assert.equal(paint(500),0);
  type('8 12\b5\r');
  type('\x1b[D');
  events.paste({preventDefault(){},stopImmediatePropagation(){},clipboardData:{getData(){return '5\n';}}});
  assert.deepEqual(messages,[['keys','8 12\b5\r'],['keys','\x1b[D'],['paste','5\n']]);
  writes.length=0;
  prompt.paint({output:['$ cr_pow 3 2','9'],text:'82 82',prefix:'> ',cursor:4});
  assert(writes.join('').startsWith('\x1b[2J\x1b[H'));
  assert(writes.join('').endsWith('82 82\x1b[3;7H'));
  prompt.dispose();
}
globalThis.performance=clock;
assert.match(html,/#tty,#tty \* \{caret-color:transparent\}/);
console.log('Pages: terminal initial focus, editing and clear-before-redraw passed');

assert.match(html, /href="LineEditor-LICENSE.txt"/);
assert.match(readFileSync(join(root,'LineEditor-LICENSE.txt'),'utf8'),/MIT License/);
assert.match(html, /<footer>.*https:\/\/usgraphics.com\/products\/berkeley-mono/);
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
