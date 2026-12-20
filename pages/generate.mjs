import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

const [readme,template,out] = process.argv.slice(2);
const md = readFileSync(readme,'utf8');
const repo = 'https://github.com/pmarreck/core_math_wasm/blob/yolo/';
const render = input => execFileSync('pandoc',['-f','gfm','-t','html5','--wrap=none','--no-highlight'],{
  input:input.replaceAll('](docs/','](' + repo + 'docs/'),encoding:'utf8',
});
const program = md.match(/const transform = frame\.compile\(`([^`]+)`/)[1].trim();
const opening = md.match(/\*\*Run correctly rounded[\s\S]*?(?=\n```console)/)[0];
const escape = text => text.replaceAll("&","&amp;").replaceAll("<","&lt;");
// Use exactly 0.5 in each CLI input encoding. It also works for inverse trig.
const half = {binary64:'0.5',binary32:'0.5',binary16:'0x3800',binaryb16:'0x3f00',
  binary80:'0x3ffe8000000000000000',binary128:'0x3ffe0000000000000000000000000000'};
const kernels = JSON.parse(readFileSync(join(out,'kernels.json')));
const choices = Object.entries(half).map(([kind,value])=>{
  const entries = kernels.filter(k=>k.precision===kind).map(({symbol,arity=1})=>
    `<option value="--scalar ${symbol} ${Array(arity).fill(value).join(' ')}">${symbol}</option>`);
  return `<optgroup label="${kind}">${entries.sort().join('')}</optgroup>`;
});
const parts = {
  KERNELS:choices.join('\n'),
  LEAD:render(opening),
  CONSOLE:render(md.match(/```console[\s\S]*?```/)[0]),
  WORTH:render(md.split('## Worth\n')[1].split('\n## ')[0]),
  NATIVE:render(md.match(/## Covariance forecasts[\s\S]*?(?=The binary32)/)[0]),
  PROGRAM:escape(program),
};
const html = readFileSync(template,'utf8').replace(/@@([A-Z]+)@@/g,(_,key)=>parts[key]);
writeFileSync(join(out,'README.html'),html);
writeFileSync(join(out,'program.mjs'),'export const program = ' + JSON.stringify(program) + ';\n');
const {revision} = JSON.parse(readFileSync(process.argv[6]));
writeFileSync(join(out,'build.mjs'),'export const build = '+JSON.stringify({version:process.argv[5],revision})+';\n');
