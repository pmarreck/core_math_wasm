import {createRunner} from './runner.mjs';

const run = createRunner(async name=>{
  const response = await fetch(new URL(name,import.meta.url));
  if (!response.ok) throw Error('Could not load '+name+' ('+response.status+')');
  return response.arrayBuffer();
});

self.onmessage = async ({data})=>{
  const result = await run(data);
  self.postMessage(result,[result.stdout.buffer,result.stderr.buffer]);
};
