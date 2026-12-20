import {openTerminal} from './terminal.mjs';

const element = id => document.getElementById(id);
const envelope = (tag,id,data) => ({tag,id,data});
const resources = new AbortController();
const {signal} = resources;
const cleanups = [];
let compiled;

function moduleForDemo() {
  compiled ??= fetch('./core-math.wasm',{signal}).then(response=>{
    if (!response.ok) throw Error('Local Wasm unavailable. Reload to try again.');
    return WebAssembly.compileStreaming(response);
  }).catch(error=>{ compiled=undefined; throw error; });
  return compiled;
}

// Each island uses the same Elm entry point and tagged request/reply ports.
function mount(id,tag,flags,adapter) {
  const node = element(id);
  try {
    const app = window.Elm.Main.init({node,flags:envelope(tag,0,flags)});
    const send = (name,serial,data)=>{
      if (!signal.aborted) app.ports.reply.send(envelope(name,serial,data));
    };
    const bridge = adapter(send);
    const handler = message=>{
      Promise.resolve().then(()=>bridge.receive(message))
        .catch(error=>send(message.tag,message.id,{error:error.message}));
    };
    app.ports.request.subscribe(handler);
    cleanups.push(()=>{app.ports.request.unsubscribe(handler); bridge.close();});
  } catch (error) {
    const alert = document.createElement('p');
    alert.setAttribute('role','alert');
    alert.textContent = 'Interactive controls unavailable. '+error.message;
    (document.getElementById(id) ?? node.parentElement)?.append(alert);
  }
}

function plotBridge(send) {
  let kernel,terminal,display;
  const show = data=>{
    display=data;
    terminal?.reset('core-math-wasm --scalar '+data.name+' '+data.x+' '+data.y,data.value);
  };
  addEventListener('hashchange',()=>send('fragment',0,location.hash),{signal});
  openTerminal(element('tty'),line=>send('line',0,line)).then(ready=>{
    if (signal.aborted) {ready.dispose(); return;}
    terminal=ready;
    if (display) show(display);
    send('terminal',0,true);
  }).catch(()=>send('terminal',0,false));
  return {
    close(){terminal?.dispose();},
    async receive({tag,id,data}) {
      if (tag==='display') return show(data);
      if (tag==='hint') return terminal?.hint(data);
      const {name,x,y}=data;
      if (!['cr_hypot','cr_atan2','cr_pow'].includes(name)) throw Error('Unknown plot function.');
      kernel ??= new WebAssembly.Instance(await moduleForDemo()).exports;
      const value=kernel[name](x,y);
      const curve=name==='cr_pow' ? Array.from({length:81},(_,i)=>kernel.cr_pow(x,y*i/80)) : [];
      send(tag,id,{name,x,y,value,curve});
    }
  };
}

function workerBridge(send) {
  let worker,timer,active;
  const downloads = [];
  function release() {
    for (const url of downloads) URL.revokeObjectURL(url);
    downloads.length=0;
  }
  function stop() {
    clearTimeout(timer);
    active=undefined;
    worker?.terminate();
    worker=undefined;
  }
  function download(bytes) {
    if (!bytes.length) return '';
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
    downloads.push(url);
    return url;
  }
  function finish(tag,id,result) {
    if (active!==id) return;
    clearTimeout(timer);
    active=undefined;
    send(tag,id,result);
  }
  function edit() {
    requestAnimationFrame(()=>{
      if (signal.aborted) return;
      const input=element('arguments');
      input.focus({preventScroll:true});
      input.setSelectionRange(input.value.length,input.value.length);
    });
  }
  return {
    close(){stop();release();},
    async receive({tag,id,data}) {
      if (tag==='edit') return edit();
      release();
      if (tag==='reset') {stop();edit();return;}
      if (tag.startsWith('cancel-')) return stop();
      const cli=tag==='cli';
      active=id;
      const fail=error=>{
        if (id!==active) return;
        stop();
        send(tag,id,{error});
      };
      try {
        worker ??= new Worker(new URL(cli?'./command-worker.mjs':'./worker.mjs',import.meta.url),{type:'module'});
        worker.onmessage = event=>{
          if (active!==id) return;
          const result=event.data;
          if (!cli) {finish(tag,id,result);return;}
          if (!(result?.stdout instanceof Uint8Array && result.stderr instanceof Uint8Array))
            return fail('Invalid byte streams from the CLI worker.');
          finish(tag,id,{...result,outSize:result.stdout.length,errSize:result.stderr.length,
            stdout:download(result.stdout),stderr:download(result.stderr)});
        };
        worker.onerror = ()=>fail('Worker unavailable. Reload to try again.');
        worker.onmessageerror = ()=>fail('The worker returned unreadable data.');
        timer=setTimeout(()=>fail('Stopped after 30 seconds.'),30000);
        if (cli) worker.postMessage({line:data.line,stdin:element('stdin-file').files[0] ?? new Blob([data.stdin]),files:[...element('files').files]});
        else {
          const module=await moduleForDemo();
          if (id===active) worker.postMessage({module,points:data});
        }
      } catch (error) {fail(error.message);}
    }
  };
}

if (window.Elm?.Main) {
  const groups=[...element('presets').querySelectorAll('optgroup')].map(group=>({
    title:group.label,choices:[...group.children].map(option=>[option.textContent,option.value])
  }));
  const sizes=[...element('points').options].map(option=>Number(option.value));
  mount('diagram','plot',location.hash,plotBridge);
  mount('command-mount','cli',groups,workerBridge);
  mount('measure','measure',sizes,workerBridge);
  addEventListener('pagehide',event=>{
    if (event.persisted) return;
    resources.abort();
    for (const close of cleanups) close();
  },{signal});
}
