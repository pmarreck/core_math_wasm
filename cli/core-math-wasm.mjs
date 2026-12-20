import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {command} from './command.mjs';

const [regular,directed,version,...argv] = process.argv.slice(2);
const os = {linux:'linux', darwin:'macos', win32:'mswin'}[process.platform];
const arch = {x64:'amd64', arm64:'arm64'}[process.arch];
const json = (product,file) => JSON.parse(readFileSync(join(product,'share/core-math',file),'utf8'));
const write = stream => (chunk,mode) => stream.write(chunk,mode === 'utf16' ? 'utf16le' : 'utf8');

process.exitCode = await command({
  version, platform:os+'-'+arch,
  revision:json(regular,'provenance.json').revision,
  color:process.stdout.isTTY && !process.env.NO_COLOR,
  read:file=>readFileSync(file === '-' ? 0 : file),
  stdout:write(process.stdout), stderr:write(process.stderr),
  async load(rounding,scalar) {
    const product = rounding ? directed : regular;
    const host = await import(pathToFileURL(join(product,'share/core-math',scalar ? 'scalar.mjs' : 'batch.mjs')));
    const module = new WebAssembly.Module(readFileSync(join(product,'lib/core-math.wasm')));
    return {...host,module,inventory:scalar ? json(product,'kernels.json') : undefined};
  },
}, argv);
