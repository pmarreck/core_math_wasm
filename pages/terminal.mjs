// Ghostty paints a frame from Elm and reports raw input back to its line editor.
export async function openTerminal(element, send) {
  // A missing renderer should leave the plot form, CLI and benchmark usable.
  const {ghosttyFont,openGhostty} = await import('./ghostty.mjs');
  await globalThis.GhosttyWeb.init();
  const terminal = new GhosttyWeb.Terminal({
    cols:40, rows:6, fontSize:14, fontFamily:ghosttyFont,
    theme:{background:'#132738',foreground:'#ffffff',yellow:'#ffe50a',cursor:'#d3fa83',cursorAccent:'#132738'},
  });
  const mount = document.createElement('div');
  element.append(mount);
  const prompt = openGhostty(terminal,mount,{
    rows:6,label:'Function arguments',
    onData:chunk=>send('keys',chunk.slice(0,256)),
    onPaste:text=>send('paste',text.slice(0,256)),
  });
  const input = mount.querySelector('textarea');
  input.setAttribute('aria-describedby','prompt');
  if (matchMedia('(min-width: 781px)').matches && navigator.maxTouchPoints===0 &&
      document.activeElement===document.body && !location.hash) {
    input.focus({preventScroll:true});
  }
  return prompt;
}
