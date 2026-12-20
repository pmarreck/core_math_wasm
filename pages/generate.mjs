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
const parts = {
  LEAD:render(opening),
  CONSOLE:render(md.match(/```console[\s\S]*?```/)[0]),
  WORTH:render(md.split('## Worth\n')[1].split('\n## ')[0]),
  NATIVE:render(md.match(/## Covariance forecasts[\s\S]*?(?=The binary32)/)[0]),
  PROGRAM:escape(program),
};
const html = readFileSync(template,'utf8').replace(/@@([A-Z]+)@@/g,(_,key)=>parts[key]);
writeFileSync(join(out,'README.html'),html);
writeFileSync(join(out,'program.mjs'),'export const program = ' + JSON.stringify(program) + ';\n');
