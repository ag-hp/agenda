/* Sign in, synchronization, local mode and backups. */
(() => {
  const accountUrl = 'https://bymtsaeszjjgbcnqsrib.supabase.co';
  const accountKey = 'sb_publishable_mFRGdOML0Xcja3VkvPCKGA_cZMEBNu_';
  const form = $('#accountForm'), email = $('#accountEmail'), password = $('#accountPassword');
  const submit = $('#accountSubmit'), toggle = $('#accountMode'), message = $('#accountStatus');
  const dialog = $('#accountDialog');
  const booksEntryKey = 'agenda.openBooksAfterLogin';
  let client, mode = 'login', revision = 0, sync;

  /* ---------- copies on this device ---------- */
  // Unsent changes go to localStorage, which saves at once even while the page closes,
  // and to IndexedDB when they do not fit there (photos).
  const JOURNAL = 'agenda.journal.', COPIES_KEPT = 30;
  // risk is the entry not saved anywhere yet; overflow, that IndexedDB has been needed.
  let database, risk = 0, overflow = false, lastEntry = 0, writing = Promise.resolve();
  const localEntry = key => loadData(key.slice('agenda.'.length), null);
  function openDatabase(){
    return database ??= new Promise((resolve, reject) => {
      const request = indexedDB.open('agenda', 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('journal', {keyPath:'key'});
        request.result.createObjectStore('copies', {keyPath:'id', autoIncrement:true}).createIndex('owner', 'owner');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => { database = undefined; reject(request.error); };
    });
  }
  async function stored(name, access, run){
    const action = (await openDatabase()).transaction(name, access), request = run(action.objectStore(name));
    return new Promise((resolve, reject) => {
      action.oncomplete = () => resolve(request?.result);
      action.onerror = action.onabort = () => reject(action.error);
    });
  }
  const journal = {
    save(owner, tab, patch){
      const key = JOURNAL + owner + '.' + tab;
      const forget = () => stored('journal', 'readwrite', store => store.delete(key)).catch(() => {});
      if(!patch){
        try { localStorage.removeItem(key); } catch { /* Nothing was saved there. */ }
        risk = 0;
        if(overflow) writing = writing.then(forget);
        return;
      }
      const entry = {key, at:lastEntry = Math.max(lastEntry + 1, Date.now()), patch};
      try {
        localStorage.setItem(key, JSON.stringify(entry));
        risk = 0;
      } catch {
        overflow = true;
        risk = entry.at;
        writing = writing.then(() => stored('journal', 'readwrite', store => store.put(entry))).then(() => {
          if(localEntry(key)?.at < entry.at) localStorage.removeItem(key);
          if(risk === entry.at) risk = 0;
        }).catch(() => { /* beforeunload warns while it is not saved anywhere. */ });
      }
    },
    async list(owner){
      const found = new Map();
      const add = entry => { if(entry?.patch && !(found.get(entry.key)?.at > entry.at)) found.set(entry.key, entry); };
      try { Object.keys(localStorage).filter(key => key.startsWith(JOURNAL + owner + '.')).map(localEntry).forEach(add); } catch { /* Blocked. */ }
      const kept = await stored('journal', 'readonly', store => store.getAll()).catch(() => []);
      kept.filter(entry => entry.key.startsWith(JOURNAL + owner + '.')).forEach(add);
      return [...found.values()].sort((a, b) => a.at - b.at);
    },
    settled:() => writing,
    async remove({key, at}){
      if(risk) return; // The changes are not safe in the new entry yet.
      if(localEntry(key)?.at <= at) localStorage.removeItem(key);
      await stored('journal', 'readwrite', store => store.delete(key)).catch(() => {});
    },
  };
  window.addEventListener('beforeunload', event => {
    if(risk && sync?.waiting) event.preventDefault();
  });

  async function copiesOf(owner){
    const copies = await stored('copies', 'readonly', store => store.index('owner').getAll(owner)).catch(() => []);
    return copies.reverse();
  }
  async function keepCopy(owner, data, reason){
    try {
      if(!recordCount(data)) return;
      const copies = await copiesOf(owner);
      if(reason === 'daily' && copies[0] && Date.now() - copies[0].at < 20 * 36e5) return;
      if(copies[0] && Sync.same(copies[0].data, data)) return;
      await stored('copies', 'readwrite', store => {
        store.add({owner, at:Date.now(), data});
        for(const old of copies.slice(COPIES_KEPT - 1)) store.delete(old.id);
      });
    } catch { /* The account is still the main copy. */ }
  }
  function recordCount(data){
    const days = data.events && typeof data.events === 'object' ? Object.values(data.events) : [];
    return days.flat().length + (data.notes?.length ?? 0) + (data.books?.length ?? 0);
  }
  function summary(data){
    const count = (total, one, many) => total + ' ' + (total === 1 ? one : many);
    return [
      count((data.notes ?? []).filter(item => item?.kind !== 'folder').length, 'nota', 'notas'),
      count(Object.values(data.events ?? {}).flat().length, 'evento', 'eventos'),
      count((data.books ?? []).length, 'libro', 'libros'),
    ].join(', ');
  }

  /* ---------- saving ---------- */
  function status(state){
    const text = {
      idle:'', local:'Se guarda solo en este navegador.', saving:'Guardando cambios…',
      saved:'Todos los cambios están guardados.',
      failed:'Hay cambios sin subir. Están a salvo en este dispositivo y se subirán al recuperar la conexión.',
    }[state];
    document.body.dataset.sync = state;
    $('#accountSaveStatus').textContent = text;
    $('#syncAnnouncement').textContent = state === 'failed' ? text : '';
    $('#retryAccountSave').hidden = state !== 'failed';
    $('#railStatus').textContent = {local:'Solo en este navegador', saving:'Guardando…', saved:'Guardado', failed:'Sin conexión'}[state] ?? '';
  }
  window.syncCollection = (collection, value) => { sync.push(collection, value); return true; };
  $('#retryAccountSave').onclick = () => void sync?.flush();
  window.addEventListener('online', () => void sync?.flush());

  // Picks up changes made on another device when the agenda becomes visible again.
  const canReplace = () => session.mode === 'account' && !document.hidden && !$('dialog[open]') && !isDrawing() &&
    !document.activeElement?.matches('input, textarea, [contenteditable="true"]');
  async function refresh(download = true){
    if(!canReplace()) return;
    const current = sync;
    emit('leave', currentScreen);
    try {
      const data = await current.refresh(() => current === sync && canReplace(), download);
      if(data) setData(data);
    } catch { /* The copy on screen stays usable. */ }
  }
  document.addEventListener('visibilitychange', () => void refresh());

  /* ---------- sessions ---------- */
  function leave(){
    if(session.mode !== 'none') emit('leave', currentScreen);
    revision++;
    sync?.stop();
    sync = undefined;
    session.mode = 'none';
    session.name = '';
    session.owner = null;
    $$('dialog[open]').forEach(item => item.close(''));
    setData();
    status('idle');
    goTo('acceso');
  }
  function openAgenda(label){
    $('#activeProfile').textContent = label;
    $('#showCopies').hidden = session.mode !== 'account';
    $('#addLocalData').hidden = true;
    $('#endProfile').textContent = session.mode === 'local' ? 'Iniciar sesión o crear cuenta' : 'Cerrar sesión';
    const url = new URL(location.href);
    let view = url.searchParams.get('vista');
    try {
      if(sessionStorage.getItem(booksEntryKey) === 'true') view = 'libros';
      sessionStorage.removeItem(booksEntryKey);
    } catch { /* Optional. */ }
    url.searchParams.delete('vista');
    url.searchParams.delete('modo');
    if(!['calendario', 'notas', 'libros'].includes(view)) view = 'inicio';
    history.replaceState({screen:view}, '', url.pathname + url.search);
    goTo(view, {history:false});
  }
  function enterLocal(){
    revision++;
    session.mode = 'local';
    session.name = '';
    session.owner = null;
    storeLocal('mode', 'local');
    setData(Object.fromEntries(COLLECTIONS.map(key => [key, loadData(key, undefined)])));
    status('local');
    openAgenda('Sin cuenta');
  }
  async function enter(user){
    const attempt = ++revision;
    const pendingKey = 'pending.' + user.id, legacy = loadData(pendingKey, null);
    const engine = Sync.create({
      client, owner:user.id, journal, legacy,
      keepCopy:(data, reason) => keepCopy(user.id, data, reason),
      onStatus:state => {
        if(engine !== sync) return;
        status(state);
        if(state === 'saved') setTimeout(() => void refresh(false));
      },
    });
    const data = await engine.open();
    if(attempt !== revision){ engine.stop(); return; }
    sync = engine;
    session.mode = 'account';
    session.owner = user.id;
    // Only the first name, as in a greeting.
    session.name = String(user.user_metadata?.full_name ?? user.user_metadata?.name ?? '').trim().split(/\s+/)[0].slice(0, 30);
    try {
      localStorage.removeItem('agenda.mode');
      if(legacy) localStorage.removeItem('agenda.' + pendingKey); // Already in the new journal.
    } catch { /* Optional. */ }
    setData(data);
    status(sync.waiting ? 'saving' : 'saved');
    openAgenda(user.email ?? 'Mi cuenta');
    void navigator.storage?.persist?.();
    void offerLocalData();
  }

  function selectMode(next){
    mode = next;
    const label = {
      login:'Iniciar sesión', signup:'Crear cuenta', admin:'Iniciar sesión como administrador',
      forgot:'Recuperar contraseña', recovery:'Elegir contraseña nueva',
    }[next];
    $('#accessTitle').textContent = label;
    submit.textContent = {forgot:'Enviar enlace', recovery:'Guardar contraseña'}[next] ?? label;
    toggle.textContent = next === 'login' ? 'Crear cuenta' : 'Volver a iniciar sesión';
    $('#forgotPassword').hidden = next !== 'login';
    email.closest('label').hidden = email.disabled = next === 'recovery';
    password.closest('label').hidden = password.disabled = next === 'forgot';
    password.autocomplete = ['signup', 'recovery'].includes(next) ? 'new-password' : 'current-password';
    password.minLength = ['signup', 'recovery'].includes(next) ? 8 : 0;
    message.textContent = '';
    if(next !== 'admin') $('#accountAdmin').open = false;
  }
  toggle.onclick = () => selectMode(mode === 'login' ? 'signup' : 'login');
  $('#forgotPassword').onclick = () => { selectMode('forgot'); email.focus(); };
  $('#openAdmin').onclick = () => { selectMode('admin'); email.focus(); };
  $('#useLocal').onclick = enterLocal;

  const unreachable = 'No se puede conectar con el servidor de cuentas. Comprueba la conexión o inténtalo más tarde.';
  // Google sends errors back in the address; they are shown once and taken out of it.
  function oauthError(){
    const url = new URL(location.href), hash = new URLSearchParams(url.hash.slice(1));
    const code = url.searchParams.get('error') ?? hash.get('error');
    if(!code) return '';
    for(const key of ['error', 'error_code', 'error_description']){ url.searchParams.delete(key); hash.delete(key); }
    url.hash = hash.toString();
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    return code === 'access_denied' ? 'Has cancelado el acceso con Google.' : 'Google no ha podido iniciar la sesión. Inténtalo de nuevo.';
  }

  $('#googleAccount').onclick = async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      if(!client) throw new Error('offline');
      const settings = await fetch(accountUrl + '/auth/v1/settings', {headers:{apikey:accountKey}}).catch(() => null);
      if(!settings?.ok){
        message.textContent = unreachable;
        return;
      }
      if(!(await settings.json()).external?.google){
        message.textContent = 'El acceso con Google todavía no está activado.';
        return;
      }
      if(new URLSearchParams(location.search).get('vista') === 'libros'){
        try { sessionStorage.setItem(booksEntryKey, 'true'); } catch { /* Optional. */ }
      }
      const redirectTo = new URL(location.pathname, location.origin).href;
      const {error} = await client.auth.signInWithOAuth({provider:'google', options:{redirectTo}});
      if(error) throw error;
    } catch {
      message.textContent = 'No se pudo abrir el acceso con Google. Inténtalo de nuevo.';
    } finally { button.disabled = false; }
  };

  form.onsubmit = async event => {
    event.preventDefault();
    if(!client || submit.disabled) return;
    const action = mode;
    const credentials = {email:email.value.trim(), password:password.value};
    const redirect = new URL(location.pathname, location.origin).href;
    submit.disabled = toggle.disabled = true;
    message.textContent = 'Conectando…';
    try {
      if(action === 'forgot'){
        const {error} = await client.auth.resetPasswordForEmail(credentials.email, {redirectTo:redirect});
        if(error) throw error;
        message.textContent = 'Si hay una cuenta con ese correo, recibirás un enlace para cambiar la contraseña.';
        return;
      }
      if(action === 'recovery'){
        const {data, error} = await client.auth.updateUser({password:credentials.password});
        if(error) throw error;
        selectMode('login');
        await enter(data.user);
        toast('Contraseña cambiada.');
        return;
      }
      const result = action === 'signup'
        ? await client.auth.signUp({...credentials, options:{emailRedirectTo:redirect}})
        : await client.auth.signInWithPassword(credentials);
      if(result.error) throw result.error;
      if(!result.data.session){
        message.textContent = 'Revisa tu correo para confirmar la cuenta.';
        return;
      }
      if(action === 'admin' && result.data.user.app_metadata?.role !== 'admin'){
        await client.auth.signOut({scope:'local'});
        message.textContent = 'Esta cuenta no tiene permiso de administrador.';
        return;
      }
      await enter(result.data.user);
      message.textContent = '';
    } catch(error) {
      message.textContent = error?.code === 'invalid_credentials' ? 'El correo o la contraseña no son correctos.'
        : error?.code === 'email_not_confirmed' ? 'Confirma tu cuenta con el enlace que te enviamos por correo.'
        : action === 'signup' ? 'No se pudo completar el registro. Comprueba el correo o inténtalo más tarde.'
        : 'No se pudo completar. Comprueba tus datos y la conexión.';
    } finally {
      password.value = '';
      submit.disabled = toggle.disabled = false;
    }
  };

  $$('[data-account]').forEach(button => { button.onclick = () => dialog.showModal(); });
  $('#appVersion').textContent = 'Versión ' + APP_VERSION;
  $('#endProfile').onclick = async event => {
    const button = event.currentTarget;
    if(session.mode === 'local'){
      try { localStorage.removeItem('agenda.mode'); } catch { /* Optional. */ }
      leave();
      return;
    }
    button.disabled = true;
    $('#signOutError').textContent = '';
    try {
      emit('leave', currentScreen);
      if(!await sync.flush()) throw new Error('pending');
      const {error} = await client.auth.signOut({scope:'local'});
      if(error) throw error;
      leave();
      form.reset();
      selectMode('login');
    } catch(error) {
      $('#signOutError').textContent = error.message === 'pending'
        ? 'Aún hay cambios sin guardar. Comprueba la conexión y vuelve a intentarlo.'
        : 'No se pudo cerrar la sesión. Inténtalo de nuevo.';
    } finally { button.disabled = false; }
  };

  /* ---------- backups ---------- */
  $('#exportData').onclick = async () => {
    emit('leave', currentScreen);
    const content = JSON.stringify({app:'agenda', version:1, date:new Date().toISOString(), ...currentData()}, withoutElements);
    const name = 'agenda-' + new Date().toISOString().slice(0, 10) + '.json', file = new File([content], name, {type:'application/json'});
    // A home screen shortcut on iPhone has no downloads: the copy is saved from the share sheet.
    if(navigator.standalone && navigator.canShare?.({files:[file]})){
      try { await navigator.share({files:[file]}); return; }
      catch(error) { if(error.name === 'AbortError') return; }
    }
    const link = make('a');
    link.href = URL.createObjectURL(file);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  $('#importData').onclick = () => $('#importFile').click();
  $('#importFile').onchange = async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if(!file) return;
    try {
      const copy = JSON.parse(await file.text());
      if(copy.app !== 'agenda') throw new Error('format');
      if(addCopy(copy)){
        dialog.close();
        toast('Copia importada.');
      }
    } catch { toast('Ese archivo no es una copia de la agenda.'); }
  };
  function currentData(){ return {events, notes:[...notes, ...folders], books:libraryBooks}; }
  // Adds what is missing without replacing or deleting anything.
  function addCopy(copy){
    const nextEvents = {...events};
    for(const [key, items] of Object.entries(copy.events ?? {})){
      if(!/^\d{1,4}-\d{1,2}-\d{1,2}$/.test(key) || !Array.isArray(items)) continue;
      const known = events[key] ?? [];
      const missing = items.filter(item => typeof item?.label === 'string' && !known.some(other => Sync.same(item, other)));
      if(missing.length) nextEvents[key] = [...known, ...missing];
    }
    const records = [...notes, ...folders], copied = (Array.isArray(copy.notes) ? copy.notes : []).filter(item => item && typeof item === 'object');
    const moved = new Map(), added = [];
    for(const item of copied.filter(entry => entry.kind === 'folder')){
      let folder = [...folders, ...added].find(entry => entry.kind === 'folder' && entry.name === item.name);
      if(!folder) added.push(folder = {...item, id:Sync.newRecordId()});
      moved.set(item.id, folder.id);
    }
    // A note is already here when its whole content is.
    const content = item => JSON.parse(JSON.stringify([item.title ?? '', item.body ?? '', item.strokes ?? [], item.texts ?? [], item.stickies ?? []], withoutElements));
    const known = notes.map(content);
    for(const item of copied.filter(entry => entry.kind !== 'folder')){
      const value = content(item);
      if(known.some(other => Sync.same(other, value))) continue;
      known.push(value);
      added.push({...item, id:Sync.newRecordId(), folder:moved.get(item.folder) ?? null});
    }
    const keys = new Set(libraryBooks.map(book => book.key));
    const nextBooks = [...libraryBooks, ...(Array.isArray(copy.books) ? copy.books : []).filter(book =>
      typeof book?.key === 'string' && typeof book.title === 'string' && !keys.has(book.key))];
    const next = {events:nextEvents, notes:[...records, ...added], books:nextBooks};
    if(!COLLECTIONS.every(name => storeData(name, next[name]))) return false;
    setData(next);
    return true;
  }

  // Data saved in this browser without an account can be added to it. The original stays here.
  const localData = () => Object.fromEntries(COLLECTIONS.map(name => [name, loadData(name, undefined)]).filter(([, value]) => value));
  function addLocalData(){
    if(addCopy(localData())) toast('Añadido a tu cuenta.');
  }
  async function offerLocalData(){
    const data = localData(), key = 'localOffered.' + session.owner, owner = session.owner;
    $('#addLocalData').hidden = !recordCount(data);
    if(!recordCount(data) || loadData(key, false)) return;
    const accepted = await ask({
      title:'Hay datos sin cuenta en este navegador', ok:'Añadir a mi cuenta',
      message:summary(data) + '. Puedes añadirlos a tu cuenta para no perderlos. También podrás hacerlo más tarde desde Cuenta.',
    });
    if(session.owner !== owner) return;
    storeLocal(key, true);
    if(accepted) addLocalData();
  }
  $('#addLocalData').onclick = () => { dialog.close(); addLocalData(); };

  $('#showCopies').onclick = async () => {
    const copies = await copiesOf(session.owner);
    $('#copiesList').replaceChildren(...copies.map(copy => {
      const row = make('li'), text = make('div');
      const date = new Date(copy.at).toLocaleString('es-ES', {day:'numeric', month:'long', year:'numeric', hour:'2-digit', minute:'2-digit'});
      text.append(make('strong', '', date), make('span', '', summary(copy.data)));
      const button = make('button', 'btn light', 'Recuperar');
      button.type = 'button';
      button.setAttribute('aria-label', 'Recuperar la copia del ' + date);
      button.onclick = () => {
        if(!addCopy(copy.data)) return;
        $('#copiesDialog').close();
        dialog.close();
        toast('Recuperado todo lo que faltaba.');
      };
      row.append(text, button);
      return row;
    }));
    $('#copiesEmpty').hidden = copies.length > 0;
    $('#copiesDialog').showModal();
  };

  /* ---------- AI book search ---------- */
  window.searchBooksWithAI = async (query, filters, signal) => {
    if(session.mode !== 'account') throw new Error('account');
    const {data, error} = await client.auth.getSession();
    if(error || !data.session) throw new Error('account');
    const response = await fetch(accountUrl + '/functions/v1/books-web-search', {
      method:'POST', signal,
      headers:{apikey:accountKey, Authorization:'Bearer ' + data.session.access_token, 'Content-Type':'application/json'},
      body:JSON.stringify({query, ...filters}),
    });
    if(!response.ok) throw new Error({429:'limit', 503:'disabled', 401:'account'}[response.status] ?? 'search');
    const result = await response.json();
    return Array.isArray(result.books) ? result.books : [];
  };

  window.startAccount = async () => {
    const wantsLocal = new URLSearchParams(location.search).get('modo') === 'local' || loadData('mode', '') === 'local';
    leave();
    if(wantsLocal) enterLocal();
    let recovering = false;
    const failed = oauthError();
    try {
      const {createClient} = await import('https://esm.sh/@supabase/supabase-js@2');
      client = createClient(accountUrl, accountKey);
      client.auth.onAuthStateChange(event => {
        if(event === 'SIGNED_OUT' && session.mode === 'account') leave();
        if(event === 'PASSWORD_RECOVERY'){ recovering = true; if(session.mode !== 'none') leave(); selectMode('recovery'); }
      });
      if(!wantsLocal){
        const {data, error} = await client.auth.getUser();
        if(data.user && !recovering && session.mode === 'none') await enter(data.user);
        else if(error && !error.status && (await client.auth.getSession()).data.session) throw error;
      }
      if(!recovering) message.textContent = failed;
    } catch {
      message.textContent = failed || 'No se pudo conectar con tu cuenta. Tus datos siguen guardados en ella: recarga la página cuando tengas conexión.';
    } finally { submit.disabled = !client; }
  };
})();
