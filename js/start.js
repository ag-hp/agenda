/* Runs last, once every module has registered its listeners. */
$$('[data-close]').forEach(button => { button.onclick = () => button.closest('dialog').close(''); });
void startAccount();
if('serviceWorker' in navigator && /^https?:$/.test(location.protocol)){
  const updating = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.register('./sw.js').then(registration => {
    document.addEventListener('visibilitychange', () => { if(!document.hidden) registration.update().catch(() => {}); });
  }).catch(error => console.warn('Agenda sin caché offline', error));
  // A new version never reloads by itself: what is being written stays on screen.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // A page opened just now already has the new files.
    if(updating && performance.now() > 30000) $('#updateNotice').hidden = false;
  });
  $('#updateNow').onclick = () => { emit('leave', currentScreen); if(isDrawing()) saveDrawing(); location.reload(); };
}
