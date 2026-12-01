import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';

const records = JSON.parse(readFileSync(process.argv[2], 'utf8'));
if (!Array.isArray(records) || !records.length) throw new Error('expected benchmark records');
const columns = ['Case','Cores','Size','Wall ms','CPU ms','Comparison','Other wall ms','Other CPU ms','Verdict'];
const rows = [];
function median(values) {
  if (!values?.length) return '';
  const ordered = [...values].sort((a,b)=>a-b);
  return (ordered[Math.floor(ordered.length/2)]/1e6).toFixed(3);
}
for (const record of records) {
  const candidate = record.candidate?.raw;
  if (!candidate?.rows?.length) {
    rows.push([record.case,'','','','','','','',record.verdict]);
    continue;
  }
  for (const row of candidate.rows) {
    rows.push([record.case,candidate.cores ?? '',row.size,median(row.samples.wall_ns),
      median(row.samples.cpu_ns),row.comparison ?? '',median(row.comparison_samples?.wall_ns),
      median(row.comparison_samples?.cpu_ns),record.verdict]);
  }
}
const lines = [columns,...rows];
const tsv = lines.map(row=>row.join('\t')).join('\n')+'\n';
const rendered = spawnSync('table',['--from','tsv','--to','markdown','--header'],{input:tsv,encoding:'utf8'});
if (rendered.status !== 0 && rendered.error?.code !== 'ENOENT') {
  throw new Error(rendered.stderr || rendered.error?.message || 'table conversion failed');
}
const markdownRow = row => '| '+row.map(value=>String(value).replaceAll('|','\\|')).join(' | ')+' |';
console.log('# CORE-MATH Wasm benchmark\n');
console.log('Median times per sample in milliseconds. The raw JSON retains every sample, retry and verdict.\n');
if (rendered.status === 0) process.stdout.write(rendered.stdout);
else console.log([markdownRow(columns),markdownRow(columns.map(()=> '---')),...rows.map(markdownRow)].join('\n'));
