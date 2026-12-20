// The terminal owns editing, focus and rendering. The caller owns the command.
export async function openTerminal(element, submit) {
  await globalThis.GhosttyWeb.init();
  const terminal = new GhosttyWeb.Terminal({
    cols:40, rows:6, fontSize:14, fontFamily:'"Berkeley Mono",monospace',
    theme:{background:'#132738',foreground:'#ffffff',yellow:'#ffe50a',cursor:'#d3fa83'},
  });
  // Ghostty 0.4 focuses its container twice, once on the next task.
  // Mount it detached until both calls finish, so mobile and deep links keep focus.
  const mount = document.createElement('div');
  terminal.open(mount);
  await new Promise(resolve => setTimeout(resolve,0));
  element.append(mount);
  element.hidden = false;
  // Ghostty paints the block. Its editable mount and keyboard input share focus.
  const syncCursor = () => {
    terminal.options.cursorBlink = document.hasFocus() && element.matches(':focus-within');
  };
  element.addEventListener('focusin',syncCursor);
  element.addEventListener('focusout',syncCursor);
  window.addEventListener('focus',syncCursor);
  window.addEventListener('blur',syncCursor);
  const fit = () => terminal.resize(Math.max(20,Math.floor(element.clientWidth/9)),6);
  fit();
  const observer = new ResizeObserver(fit);
  observer.observe(element);
  let line = '';
  const prompt = () => terminal.write('\x1b[33m> \x1b[0m');
  function reset(command,result) {
    line = '';
    terminal.write('\x1b[0m\x1b[2J\x1b[H');
    terminal.writeln('$ ' + command);
    terminal.writeln('\x1b[38;2;211;250;131m' + result + '\x1b[0m');
    prompt();
  }
  terminal.onData(data => {
    if (data.startsWith('\x1b')) return;
    for (const key of data.slice(0,80)) {
      if (key === '\r' || key === '\n') {
        terminal.writeln('');
        const args = line;
        line = '';
        const error = submit(args);
        if (error) {
          terminal.writeln(error);
          prompt();
        }
        return;
      }
      if (key === '\x7f' || key === '\b') {
        if (line.length) {
          line = line.slice(0,-1);
          terminal.write('\b \b');
        }
      } else if (/^[ -~]$/.test(key) && line.length < 64) {
        line += key;
        terminal.write(key);
      }
    }
  });
  const input = element.querySelector('textarea');
  input.setAttribute('aria-label','Function arguments');
  input.setAttribute('aria-describedby','prompt');
  if (matchMedia('(min-width: 781px)').matches && navigator.maxTouchPoints === 0
      && document.activeElement === document.body && !location.hash) {
    input.focus({preventScroll:true});
  }
  syncCursor();
  return {
    reset,
    hint(message) {terminal.writeln(message); prompt();},
    dispose() {
      observer.disconnect();
      element.removeEventListener('focusin',syncCursor);
      element.removeEventListener('focusout',syncCursor);
      window.removeEventListener('focus',syncCursor);
      window.removeEventListener('blur',syncCursor);
      terminal.dispose();
    }
  };
}
