const byId = id=>document.getElementById(id);
const args = byId('arguments'), run = byId('execute'), cancel = byId('cancel-command');
const status = byId('command-status'), presets = byId('presets');
const stdin = byId('stdin'), source = byId('stdin-file'), files = byId('files');
const history = [];
let cursor = 0, draft = '', worker, timer;

function resize() {
  args.style.height = 'auto';
  args.style.height = args.scrollHeight+2+'px';
}
function edit(line) {
  args.value = line;
  resize();
  args.focus();
  args.setSelectionRange(line.length,line.length);
}
function output(channel,text,bytes) {
  const save = byId('save-'+channel);
  if (save.hasAttribute('href')) URL.revokeObjectURL(save.href);
  save.removeAttribute('href');
  save.hidden = !bytes?.length;
  if (!save.hidden) save.href = URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
  // Treat even echoed HTML and terminal escapes as plain text. Keep the full download.
  const preview = byId('command-std'+channel);
  preview.textContent = text.length > 65536 ? text.slice(0,65536)+'\n… Save bytes for the full output.' : text;
  preview.scrollTop = 0;
  if (channel==='err') byId('diagnostics').hidden = save.hidden;
}
function clearOutput() {
  output('out','');
  output('err','');
}
function state(message,busy=false) {
  status.textContent = message;
  run.hidden = busy;
  cancel.hidden = !busy;
  for (const control of [run,args,stdin,source,files,presets]) control.disabled = busy;
}
function stop(message) {
  clearTimeout(timer);
  worker?.terminate();
  worker = undefined;
  state(message);
}
function execute() {
  if (run.disabled) return;
  const line = args.value;
  if (history.at(-1)!==line) history.push(line);
  if (history.length>50) history.shift();
  cursor = history.length;
  draft = '';
  clearOutput();
  state('Running locally…',true);
  try {
    worker ??= new Worker(new URL('./command-worker.mjs',import.meta.url),{type:'module'});
    worker.onmessage = ({data})=>{
      clearTimeout(timer);
      output('out',data.out,data.stdout);
      output('err',data.err,data.stderr);
      state('Exit '+data.status+' · '+data.stdout.length+' bytes stdout · '+data.stderr.length+' bytes stderr');
      if (document.activeElement===document.body && !navigator.maxTouchPoints) args.focus({preventScroll:true});
    };
    worker.onerror = ()=>stop('Could not run the worker. Reload the page to try again.');
    timer = setTimeout(()=>stop('Stopped after 30 seconds.'),30000);
    worker.postMessage({line,stdin:source.files[0] ?? new Blob([stdin.value]),files:[...files.files]});
  } catch (error) { stop(error.message); }
}

run.onclick = execute;
cancel.onclick = ()=>stop('Canceled.');
args.oninput = resize;
args.onkeydown = event=>{
  if (event.isComposing || event.shiftKey) return;
  if (event.key==='Enter') {
    event.preventDefault();
    execute();
  } else if (['ArrowUp','ArrowDown'].includes(event.key) && (!args.value.includes('\n') || event.altKey)) {
    event.preventDefault();
    if (cursor===history.length) draft = args.value;
    cursor = Math.max(0,Math.min(history.length,cursor+(event.key==='ArrowUp'?-1:1)));
    edit(history[cursor] ?? draft);
  }
};
presets.onchange = ()=>{
  if (presets.value) edit(presets.value);
  presets.selectedIndex = 0;
};
const ready = 'Ready · Press Enter to run';
byId('command-reset').onclick = ()=>{
  stop(ready);
  clearOutput();
  cursor = history.length = 0;
  draft = stdin.value = source.value = files.value = '';
  byId('inputs').open = false;
  edit(args.defaultValue);
};
state(ready);
addEventListener('resize',resize);
resize();
