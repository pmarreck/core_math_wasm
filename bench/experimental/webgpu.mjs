import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const [product, ...flags] = process.argv.slice(2);
if (!product) throw new Error('usage: node bench/experimental/webgpu.mjs PACKAGE [CHROMIUM_FLAG ...]');

const modules = ['batch.mjs', 'batch-abi.mjs', 'batch-direct.mjs', 'batch-results.mjs'];
const routes = new Map([
  ['/projection.mjs', ['text/javascript', new URL('./webgpu-projection.mjs', import.meta.url)]],
  ['/core-math.wasm', ['application/wasm', join(product, 'lib/core-math.wasm')]],
  ...modules.map(name => ['/' + name, ['text/javascript', join(product, 'share/core-math', name)]]),
]);
const {promise: result, resolve, reject} = Promise.withResolvers();
const page = `<!doctype html><meta charset=utf-8><script type=module>
  let report;
  try {
    report = await (await import('./projection.mjs')).run();
  } catch (error) {
    report = {error: String(error), stack: error.stack};
  }
  await fetch('/result', {method:'POST', body: JSON.stringify(report)});
</script>`;
const server = createServer(async (req, res) => {
  if (req.method === 'POST' && req.url === '/result') {
    let json = '';
    for await (const chunk of req) json += chunk;
    res.end('received');
    resolve(json);
  } else if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, {'Content-Type':'text/html'}).end(page);
  } else if (req.method === 'GET' && routes.has(req.url)) {
    const [mime, path] = routes.get(req.url);
    try {
      const contents = await readFile(path);
      res.writeHead(200, {'Content-Type':mime}).end(contents);
    } catch {
      res.writeHead(404).end();
    }
  } else {
    res.writeHead(404).end();
  }
});

const browserHome = await mkdtemp(join(tmpdir(), 'worth-webgpu-'));
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const chrome = spawn(process.env.CHROMIUM ?? 'chromium', [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--disable-background-timer-throttling', '--enable-unsafe-webgpu', '--remote-debugging-pipe',
  '--user-data-dir=' + join(browserHome, 'profile'), ...flags, 'about:blank',
], {
  stdio: ['ignore','ignore','inherit','pipe','pipe'],
  env: {...process.env, HOME:browserHome, XDG_CONFIG_HOME:join(browserHome, 'config'),
    XDG_CACHE_HOME:join(browserHome, 'cache'), XDG_DATA_HOME:join(browserHome, 'data')},
});
const [, , , commands, messages] = chrome.stdio;
const send = (id, method, params = {}) => commands.write(JSON.stringify({id, method, params}) + '\0');
let message = '';
messages.setEncoding('utf8');
messages.on('data', data => {
  message += data;
  const packets = message.split('\0');
  message = packets.pop();
  for (const packet of packets) {
    const reply = JSON.parse(packet);
    if (reply.id === 1 && reply.error) reject(new Error(reply.error.message));
  }
});
chrome.on('error', reject);
chrome.on('exit', code => reject(new Error('Chromium exited with code ' + code)));
commands.on('error', reject);
const timer = setTimeout(() => reject(new Error('WebGPU experiment timed out')), 120_000);
try {
  send(1, 'Target.createTarget', {url:'http://127.0.0.1:' + server.address().port + '/'});
  const json = await result;
  console.log(json);
  if (JSON.parse(json).error) process.exitCode = 1;
} finally {
  clearTimeout(timer);
  server.close();
  send(2, 'Browser.close');
  commands.end();
}
