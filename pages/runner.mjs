import {command} from './core-math-wasm.mjs';
import {build} from './build.mjs';

// @big_o O(line length). Quote removal only. Never interpret commands or expand variables.
export function splitArgs(line) {
  const args = [];
  let quote = '', word = '', started = false;
  for (let i=0; i<line.length; ++i) {
    const ch = line[i];
    if (!quote && /[ \t\r\n]/.test(ch)) {
      if (started) args.push(word);
      started = false;
      word = '';
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      const next = line[++i];
      if (next === undefined) throw Error('Trailing backslash. Complete the escape or quote the argument.');
      if (next === '\n') continue;
      if (quote && !'\\"$`'.includes(next)) word += '\\';
      word += next;
    } else if (!quote && (ch === "'" || ch === '"')) quote = ch;
    else if (ch === quote) quote = '';
    else word += ch;
    started = true;
  }
  if (quote) throw Error('Missing closing '+quote+' in arguments.');
  if (started) args.push(word);
  return args;
}

// @big_o O(output bytes). Preserve exact bytes for download, including mixed text modes.
function stream() {
  const chunks = [], text = [];
  function write(value,mode) {
    const wide = mode === 'utf16';
    if (typeof value === 'string') {
      text.push(value);
      if (!wide) chunks.push(new TextEncoder().encode(value));
      else {
        const bytes = new DataView(new ArrayBuffer(value.length*2));
        for (let i=0; i<value.length; i++) bytes.setUint16(i*2,value.charCodeAt(i),true);
        chunks.push(new Uint8Array(bytes.buffer));
      }
    } else {
      chunks.push(value);
      text.push(new TextDecoder(wide?'utf-16le':'utf-8').decode(value));
    }
  }
  function bytes() {
    const data = new Uint8Array(chunks.reduce((sum,c)=>sum+c.length,0));
    let offset = 0;
    for (const chunk of chunks) { data.set(chunk,offset); offset += chunk.length; }
    return data;
  }
  return {write,bytes,text:()=>text.join('')};
}

// Cache only immutable modules and metadata. Each invocation creates fresh Wasm state.
export function createRunner(asset) {
  const modules = new Map();
  let inventory;
  async function load(directed,scalar) {
    const name = directed ? 'directed.wasm' : 'full.wasm';
    if (!modules.has(name)) modules.set(name,await WebAssembly.compile(await asset(name)));
    const module = modules.get(name);
    if (!scalar) return {module,...await import('./batch.mjs')};
    inventory ??= JSON.parse(new TextDecoder().decode(await asset('kernels.json')));
    return {module,inventory,...await import('./scalar.mjs')};
  }
  return async ({line,stdin=new Blob(),files=[]}) => {
    const stdout = stream(), stderr = stream();
    async function read(name) {
      const matches = name === '-' ? [stdin] : files.filter(file=>file.name===name);
      if (matches.length !== 1) throw Error(matches.length ? 'duplicate filename' : 'select the file under Inputs');
      if (matches[0].size > 4*1024*1024) throw Error('browser input exceeds 4 MiB');
      return new Uint8Array(await matches[0].arrayBuffer());
    }
    let status;
    try {
      status = await command({...build,platform:'browser-wasm32',load,read,
        stdout:stdout.write,stderr:stderr.write},splitArgs(line));
    } catch (error) {
      stderr.write('core-math-wasm: '+error.message+'\n');
      status = 2;
    }
    return {status,stdout:stdout.bytes(),stderr:stderr.bytes(),out:stdout.text(),err:stderr.text()};
  };
}
