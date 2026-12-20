import {openTerminal} from './terminal.mjs';

const q = selector => document.querySelector(selector);
const a = q('#a'), b = q('#b');
const compact = value => String(Number(value.toPrecision(4)));
const path = (d,color,fill='none') => '<path stroke="' + color + '" stroke-width="3" fill="' + fill + '" d="' + d + '"/>';
const text = (x,y,value) => '<text x="' + x + '" y="' + y + '" text-anchor="middle">' + compact(value) + '</text>';
const lime = '#d3fa83', pale = '#9edccc';
function triangle(x,y,value) {
  const scale = Math.min(252/x,184/y);
  const w = x*scale, h = y*scale, l = 190-w/2, r = l+w, t = 126+h/2;
  return path('M'+l+' '+t+'H'+r+'V'+(t-h)+'Z',pale,'#a7eddf25')
    + path('M'+l+' '+t+'L'+r+' '+(t-h),lime)
    + (Math.min(w,h)>18 ? path('M'+(r-14)+' '+t+'v-14h14',pale) : '')
    + text(190,t+24,x) + text(r+37,131,y) + text(157,113,value);
}

function direction(y,x,angle) {
  const scale = 101/Math.hypot(x,y);
  const tip = [200+x*scale,130-y*scale];
  const arc = [200+53*Math.cos(angle),130-53*Math.sin(angle)];
  return path('M35 130H365 M200 14V246',pale)
    + '<circle cx="200" cy="130" r="101" stroke="#77b8b0" fill="#a7eddf16"/>'
    + path('M200 130L'+tip.join(' '),lime)
    + path('M253 130A53 53 0 0 '+(angle<0?1:0)+' '+arc.join(' '),lime)
    + '<circle cx="'+tip[0]+'" cy="'+tip[1]+'" r="5" fill="'+lime+'"/>'
    + '<text x="364" y="151">x</text><text x="213" y="20">y</text>';
}

function growth(base,exponent,result,pow) {
  const max = Math.max(1,result);
  const points = Array.from({length:81},(_,i) =>
    (52+i*3.5)+' '+(220-176*pow(base,exponent*i/80)/max));
  return path('M52 18V220H352',pale) + path('M'+points.join('L'),lime)
    + text(52,244,0) + text(332,244,exponent) + text(332,points.at(-1).split(' ')[1]-14,result);
}

const tools = {
  hypot:{title:'Find the diagonal', labels:['Width','Height'], defaults:[3,4], ranges:[[0.01,9999],[0.01,9999]],
    hint:'Enter side lengths from 0.01 to 9999.', formula:'√(width² + height²)', quantity:'Diagonal', draw:triangle},
  atan2:{title:'Find a direction', labels:['Vertical y','Horizontal x'], defaults:[1,-1],ranges:[[-9999,9999],[-9999,9999]],
    hint:'Enter y first, then x, from −9999 to 9999. Positive angles turn counterclockwise from +x.',
    formula:'atan2(y, x)', quantity:'Radians', draw:direction},
  pow:{title:'Explore powers', labels:['Base','Exponent'], defaults:[2,5],ranges:[[0.1,10],[0.1,12]],
    hint:'Choose a base from 0.1 to 10 and an exponent from 0.1 to 12. The curve starts at exponent zero.',
    formula:'base ^ exponent', quantity:'Power', draw:growth},
};

let kernel, terminal, selected;
function evaluate(x,y) {
  const tool = tools[selected];
  if (![x,y].every((v,i)=>Number.isFinite(v) && v>=tool.ranges[i][0] && v<=tool.ranges[i][1]))
    return 'Outside the displayed range.';
  if (selected==='atan2' && !x && !y) return 'Use a nonzero vector.';
  const value = kernel['cr_'+selected](x,y);
  a.value = x;
  b.value = y;
  q('output').textContent = String(value);
  q('#graph').innerHTML = tool.draw(x,y,value,kernel.cr_pow);
  q('#graph').setAttribute('aria-label',tool.formula+' for '+x+' and '+y+' gives '+value);
  const command = 'core-math-wasm --scalar cr_'+selected+' '+x+' '+y;
  terminal?.reset(command,value);
  q('#example pre').textContent = '$ '+command+'\n'+value;
  q('#hint').textContent = tool.hint;
}

function choose() {
  const key = location.hash.slice(1);
  selected = Object.hasOwn(tools,key) ? key : 'hypot';
  const tool = tools[selected];
  for (const link of q('#tools').children) {
    if (link.hash === '#'+selected) link.setAttribute('aria-current','true');
    else link.removeAttribute('aria-current');
  }
  for (const [i,input] of [a,b].entries()) {
    [input.min,input.max] = tool.ranges[i];
  }
  q('#task').textContent = tool.title;
  q('#formula').textContent = tool.formula;
  q('#quantity').textContent = tool.quantity;
  q('#first').textContent = tool.labels[0];
  q('#second').textContent = tool.labels[1];
  q('#prompt').textContent = 'Enter two numbers separated by a space, e.g. '+(selected==='hypot'?'8 15':tool.defaults.join(' '))+', then press Enter.';
  evaluate(...tool.defaults);
}

function display(data) {
  if (data.error) return data.error;
  if (data.mismatch !== null || data.left !== data.right)
    return 'Mismatch at point '+(data.mismatch+1)+' in round '+data.round+'. Checksums '+data.left+' and '+data.right+'.';
  const format = us => us ? us.toPrecision(4) : 'Below timer resolution';
  q('#calls').textContent = (8*data.points).toLocaleString('en-US');
  q('#batchCalls').textContent = data.batchCalls;
  q('#individual').textContent = format(data.median.scalar);
  q('#batched').textContent = format(data.median.worth);
  q('#checks').textContent = 'Scalar checksum '+data.left+' · Batch checksum '+data.right;
  q('#setup').textContent = 'Setup '+data.setupMs.toFixed(2)+' ms · Compilation '+data.compileMs.toFixed(2)
    +' ms · Clouds per trial '+data.passes.scalar.toLocaleString('en-US')+' individual, '
    +data.passes.worth.toLocaleString('en-US')+' batched';
  q('#results').hidden = false;
  return 'Both coordinates matched for all '+data.points+' points in all 12 rounds.';
}

function enableBenchmark(module) {
  const status = q('#status'), start = q('#start'), points = q('#points');
  let worker, timeout;
  function finish(message) {
    worker?.terminate();
    clearTimeout(timeout);
    worker = null;
    start.disabled = points.disabled = false;
    q('#stop').hidden = true;
    status.textContent = message;
  }
  function clear() {
    q('#results').hidden = true;
    finish('Ready to measure on this device.');
  }
  points.onchange = clear;
  q('#stop').onclick = () => finish('Canceled.');
  start.onclick = () => {
    clear();
    start.disabled = points.disabled = true;
    q('#stop').hidden = false;
    status.textContent = 'Warming up and measuring…';
    try {
      worker = new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'});
      worker.onmessage = event => finish(display(event.data));
      worker.onerror = () => finish('Worker unavailable. Reload to try again.');
      timeout = setTimeout(()=>finish('Stopped after 30 seconds. Try a smaller batch.'),30000);
      worker.postMessage({module,points:Number(points.value)});
    } catch (error) { finish(error.message); }
  };
  clear();
}

async function boot() {
  const response = await fetch('./core-math.wasm');
  if (!response.ok) throw new Error('Wasm unavailable');
  const module = await WebAssembly.compile(await response.arrayBuffer());
  kernel = new WebAssembly.Instance(module).exports;
  enableBenchmark(module);
  choose();
  q('form').onsubmit = event => {
    event.preventDefault();
    const error = evaluate(a.valueAsNumber,b.valueAsNumber);
    if (error) q('#hint').textContent = error;
  };
  for (const el of document.querySelectorAll('form,#tools,#reset')) el.hidden = false;
  q('#reset').onclick = choose;
  addEventListener('hashchange',()=> {
    if (Object.hasOwn(tools,location.hash.slice(1)) || !location.hash) choose();
  });
  q('#state').textContent = 'Local Wasm';
  try {
    terminal = await openTerminal(q('#tty'),line=>{
      const args = line.trim().split(/\s+/);
      if (args.length !== 2 || args.some(arg=>!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(arg)))
        return 'Enter two numbers.';
      return evaluate(...args.map(Number));
    });
    q('#example').hidden = true;
    q('#prompt').hidden = false;
    evaluate(+a.value,+b.value);
    q('#state').textContent = 'Ghostty · Local Wasm';
  } catch {
    q('#tty').hidden = true;
    q('#state').textContent = 'Terminal unavailable · Use the form';
  }
}
boot().catch(()=>{
  q('#state').textContent = 'Wasm unavailable · CLI example';
  q('#status').textContent = 'The live demo needs a browser with Wasm SIMD support and access to the page assets.';
});
