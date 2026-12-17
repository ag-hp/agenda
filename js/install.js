/* Home screen shortcut on every system, and room for the phone keyboard. */
(() => {
  const agent = navigator.userAgent;
  const apple = /iPhone|iPad|iPod/.test(agent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const buttons = $$('[data-install]'), dialog = $('#installDialog');
  let offer; // Android and computers with Chrome or Edge can install with one tap.

  function refresh(){ buttons.forEach(button => { button.hidden = installed(); }); }
  function steps(){
    if(/Instagram|FBAN|FBAV|Line\//.test(agent)) return ['Abre el menú de esta aplicación y elige abrir la página en el navegador.', 'Vuelve a tocar «Crear acceso directo».'];
    if(apple) return [['Toca ', 'share', ' Compartir en Safari. Si no lo ves, está dentro del botón de los tres puntos.'], 'Baja por la lista y elige «Añadir a pantalla de inicio».', 'Deja activado «Abrir como app web», si aparece, y toca «Añadir».'];
    if(/Android/.test(agent)) return ['Abre el menú del navegador (los tres puntos o las tres rayas).', 'Elige «Instalar aplicación» o «Añadir a pantalla de inicio».', 'Confirma con «Instalar» o «Añadir».'];
    if(/Macintosh/.test(agent) && !/Chrome|Firefox/.test(agent)) return ['En Safari, abre el menú Archivo.', 'Elige «Añadir al Dock».'];
    return ['Abre la agenda en Chrome o Edge.', 'Pulsa el icono de instalar, al final de la barra de direcciones.', 'Confirma con «Instalar».'];
  }
  function showSteps(){
    $('#installSteps').replaceChildren(...steps().map(step => {
      const item = make('li');
      item.append(...(Array.isArray(step) ? [step[0], icon(step[1]), step[2]] : [step]));
      return item;
    }));
    // On iPhone and iPad the shortcut does not see what Safari has saved.
    $('#installData').hidden = !apple || session.mode === 'account';
    dialog.showModal();
  }
  buttons.forEach(button => {
    button.onclick = async () => {
      button.closest('dialog')?.close('');
      if(!offer) return showSteps();
      const prompt = offer;
      offer = undefined; // The browser only lets it be used once.
      try { await prompt.prompt(); } catch { showSteps(); }
    };
  });
  addEventListener('beforeinstallprompt', event => { event.preventDefault(); offer = event; });
  addEventListener('appinstalled', () => { offer = undefined; toast('Acceso directo creado.'); refresh(); });
  matchMedia('(display-mode: standalone)').addEventListener('change', refresh);
  refresh();
  if(installed()) void navigator.storage?.persist?.().catch(() => {});

  /* The phone keyboard covers the page without resizing it. */
  const view = window.visualViewport;
  if(!view || !matchMedia('(pointer:coarse)').matches) return;
  const root = document.documentElement;
  const writing = () => document.activeElement?.matches('input, textarea, [contenteditable="true"]');
  function fit(){
    if(view.scale > 1.05) return;
    // Drawings keep their size: the sheet must not change while writing on it.
    const keyboard = writing() && currentScreen !== 'editor' && !$('dialog[open]') && root.clientHeight - view.height > 120;
    root.classList.toggle('keyboard', keyboard);
    root.style.setProperty('--app-height', keyboard ? view.height + 'px' : '');
    root.style.setProperty('--app-top', keyboard ? view.offsetTop + 'px' : '');
    if(keyboard) keepCaret();
  }
  function keepCaret(){
    const paper = $('#notePaper'), selection = getSelection();
    if(document.activeElement !== $('#noteBody') || !selection.rangeCount) return;
    const range = selection.getRangeAt(0), caret = range.getClientRects()[0] ?? (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement).getBoundingClientRect();
    const hidden = caret.bottom + 70 - paper.getBoundingClientRect().bottom;
    if(hidden > 0) paper.scrollTop += hidden;
  }
  view.addEventListener('resize', fit);
  view.addEventListener('scroll', fit);
  document.addEventListener('focusin', fit);
  document.addEventListener('focusout', () => setTimeout(fit));
})();
