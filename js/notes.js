/* Notes: folders, list, gallery and rich text editor. */
const NOTE_TAGS = new Set(['H1','H2','H3','P','DIV','BR','B','STRONG','I','EM','U','S','STRIKE','DEL','MARK','UL','OL','LI','BLOCKQUOTE','PRE','CODE','A','IMG','TABLE','TBODY','THEAD','TR','TD','TH','SPAN']);
const BLOCKS = /^(H[1-3]|P|DIV|LI|BLOCKQUOTE|PRE|TR|UL|OL|TABLE)$/;

function cleanHtml(html){
  const source = new DOMParser().parseFromString(html, 'text/html').body;
  const walk = (from, to) => {
    for(const node of from.childNodes){
      if(node.nodeType === Node.TEXT_NODE){ to.append(node.data); continue; }
      if(node.nodeType !== Node.ELEMENT_NODE || /^(SCRIPT|STYLE|TEMPLATE|IFRAME|OBJECT|SVG|MATH|TITLE)$/i.test(node.tagName)) continue;
      const tag = /^H[4-6]$/.test(node.tagName) ? 'H3' : node.tagName;
      if(!NOTE_TAGS.has(tag)){ walk(node, to); continue; }
      const copy = document.createElement(tag);
      if(tag === 'IMG'){
        const src = node.getAttribute('src') ?? '';
        if(!/^(data:image\/(png|jpeg|webp|gif);base64,|https:\/\/)/i.test(src)) continue;
        copy.src = src;
        copy.alt = node.alt;
      }
      if(tag === 'A' && /^(https?:|mailto:)/i.test(node.getAttribute('href') ?? '')){ copy.href = node.href; copy.rel = 'noopener noreferrer'; copy.target = '_blank'; }
      if(tag === 'UL' && node.classList.contains('checklist')) copy.className = 'checklist';
      if(tag === 'LI' && node.dataset.done === 'true') copy.dataset.done = 'true';
      walk(node, copy);
      to.append(copy);
    }
  };
  const result = document.createElement('div');
  walk(source, result);
  return result.innerHTML;
}

/* ---------- reading a note ---------- */
const lineCache = new WeakMap();
function noteBody(note){
  if(typeof note.body === 'string') return note.body;
  // Notes from the previous version only had a title and a drawing.
  return note.title ? '<h1>' + make('span', '', note.title).innerHTML + '</h1>' : '';
}
function noteLines(note){
  const body = noteBody(note), cached = lineCache.get(note);
  if(cached?.body === body) return cached.lines;
  let text = '';
  const walk = node => {
    if(node.nodeType === Node.TEXT_NODE) text += node.data;
    if(node.nodeName === 'BR') text += '\n';
    node.childNodes.forEach(walk);
    if(BLOCKS.test(node.nodeName)) text += '\n';
    if(/^T[DH]$/.test(node.nodeName)) text += ' ';
  };
  walk(new DOMParser().parseFromString(body, 'text/html').body);
  const lines = text.split('\n').map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
  lineCache.set(note, {body, lines});
  return lines;
}
function noteTitle(note){ return noteLines(note)[0] || (hasDrawing(note) ? 'Dibujo' : 'Nota nueva'); }
function noteSnippet(note){ return noteLines(note)[1] || (hasDrawing(note) ? 'Dibujo a mano' : 'Sin texto adicional'); }
function noteImage(note){
  const photo = /<img[^>]+src="([^"]+)"/.exec(noteBody(note))?.[1];
  return photo?.replaceAll('&amp;', '&') || note.thumb || '';
}
function noteMatches(note, query){
  const drawn = [...(note.texts ?? []), ...(note.stickies ?? [])].map(item => item.text).join(' ');
  return normalizeText(noteLines(note).join(' ') + ' ' + drawn).includes(normalizeText(query));
}
function normalizeText(value){
  return String(value).toLocaleLowerCase('es').normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
function byRecent(a, b){ return (b.updatedAt || 0) - (a.updatedAt || 0) || b.id - a.id; }
function activeNotes(){ return notes.filter(note => !note.deletedAt).sort(byRecent); }

function storeNotes(){
  const saved = storeData('notes', [...notes, ...folders]);
  if(saved) emit('notes');
  return saved;
}

/* ---------- screen state ---------- */
const notesScreen = $('#screen-notas'), editor = $('#noteBody');
let folderId = 'all', noteQuery = '', saveTimer, dirty = false;
let notesView = loadData('notesView', 'list');
document.execCommand('defaultParagraphSeparator', false, 'p');

const SMART = {all:'Todas las notas', none:'Notas', trash:'Eliminadas'};
function folderName(id){ return SMART[id] ?? folders.find(folder => folder.id === id)?.name ?? SMART.all; }
function notesIn(id){
  if(id === 'trash') return notes.filter(note => note.deletedAt).sort((a, b) => b.deletedAt - a.deletedAt);
  return activeNotes().filter(note => id === 'all' || (id === 'none' ? !folders.some(folder => folder.id === note.folder) : note.folder === id));
}
function setPane(name){ notesScreen.dataset.pane = name; }

/* ---------- folders ---------- */
function renderFolders(){
  const row = (id, symbol) => {
    const button = make('button', 'folder-row');
    button.type = 'button';
    button.append(icon(symbol), make('span', 'folder-name', folderName(id)), make('span', 'folder-count', notesIn(id).length), icon('right'));
    button.setAttribute('aria-current', String(id === folderId));
    button.onclick = () => openFolder(id);
    if(!SMART[id]) button.oncontextmenu = event => { event.preventDefault(); folderMenu(button, id); };
    return button;
  };
  const group = make('div', 'folder-group');
  group.append(row('all', 'folder'), row('none', 'folder'), ...folders.map(folder => row(folder.id, 'folder')));
  if(notesIn('trash').length || folderId === 'trash') group.append(row('trash', 'trash'));
  $('#folderList').replaceChildren(group);
}
function openFolder(id){
  flushNote();
  folderId = id;
  if(currentNote && !notesIn(id).includes(currentNote)) currentNote = null;
  renderNotes();
  setPane('list');
}
function folderMenu(anchor, id){
  const folder = folders.find(item => item.id === id);
  openMenu(anchor, [
    {label:'Cambiar nombre', icon:'compose', run:async () => {
      const name = await ask({title:'Cambiar nombre', input:folder.name, ok:'Guardar'});
      if(!name) return;
      folders = folders.map(item => item.id === id ? {...item, name} : item);
      storeNotes();
    }},
    {label:'Eliminar carpeta', icon:'trash', danger:true, run:async () => {
      if(!await ask({title:'¿Eliminar «' + folder.name + '»?', message:'Sus notas pasarán a la carpeta Notas.', ok:'Eliminar', danger:true})) return;
      folders = folders.filter(item => item.id !== id);
      notes.forEach(note => { if(note.folder === id) note.folder = null; });
      folderId = 'all';
      storeNotes();
    }},
  ]);
}
$('#newFolder').onclick = async () => {
  const name = await ask({title:'Nueva carpeta', input:'Nueva carpeta', ok:'Guardar'});
  if(!name) return;
  const folder = {id:Sync.newRecordId(), kind:'folder', name};
  folders = [...folders, folder];
  if(storeNotes()) openFolder(folder.id);
};

/* ---------- list ---------- */
function noteGroup(note){
  if(note.pinned && !note.deletedAt) return 'Fijadas';
  if(!note.updatedAt) return 'Anteriores';
  const days = Math.round((startOfDay() - startOfDay(note.updatedAt)) / 864e5);
  if(days <= 0) return 'Hoy';
  if(days === 1) return 'Ayer';
  if(days <= 7) return '7 días previos';
  if(days <= 30) return '30 días previos';
  const date = new Date(note.updatedAt);
  return date.getFullYear() === new Date().getFullYear() ? capitalize(MONTHS[date.getMonth()]) : String(date.getFullYear());
}
function noteWhen(note){
  if(note.deletedAt){
    return new Date(note.deletedAt).toLocaleDateString('es-ES', {day:'2-digit', month:'2-digit', year:'2-digit'});
  }
  if(!note.updatedAt) return note.dateLabel ?? '';
  const date = new Date(note.updatedAt), days = Math.round((startOfDay() - startOfDay(date)) / 864e5);
  if(days <= 0) return date.toLocaleTimeString('es-ES', {hour:'2-digit', minute:'2-digit'});
  if(days === 1) return 'Ayer';
  if(days < 7) return capitalize(WEEKDAYS[date.getDay()]);
  return date.toLocaleDateString('es-ES', {day:'2-digit', month:'2-digit', year:'2-digit'});
}
function noteRow(note){
  const row = make('button', 'note-row');
  row.type = 'button';
  row.dataset.id = note.id;
  row.setAttribute('aria-current', String(note === currentNote));
  const text = make('span', 'note-text'), line = make('span', 'note-line');
  line.append(make('span', 'note-when', noteWhen(note)), make('span', 'note-snippet', noteSnippet(note)));
  text.append(make('strong', '', noteTitle(note)), line);
  const folder = folders.find(item => item.id === note.folder);
  if(folderId === 'all' || noteQuery){
    const place = make('span', 'note-folder');
    place.append(icon('folder'), folder?.name ?? SMART.none);
    text.append(place);
  }
  const picture = noteImage(note);
  if(notesView === 'gallery'){
    const page = make('span', 'note-page');
    if(noteLines(note).length > 1 || !picture){
      const content = make('span', 'note-mini');
      content.inert = true;
      content.innerHTML = cleanHtml(noteBody(note));
      page.append(content);
    } else if(picture){
      const image = make('img');
      image.alt = '';
      image.src = picture;
      page.append(image);
    }
    row.prepend(page);
  }
  row.append(text);
  if(picture && notesView === 'list'){
    const image = make('img', 'note-thumb');
    image.alt = '';
    image.src = picture;
    row.append(image);
  }
  row.onclick = () => showNote(note.id);
  row.oncontextmenu = event => { event.preventDefault(); noteMenu(row, note); };
  return row;
}
function renderNoteList(){
  const found = noteQuery ? notesIn(folderId).filter(note => noteMatches(note, noteQuery)) : notesIn(folderId);
  const groups = new Map();
  for(const note of found.toSorted((a, b) => Boolean(b.pinned) - Boolean(a.pinned))){
    const name = folderId === 'trash' ? '' : noteGroup(note);
    groups.set(name, [...(groups.get(name) ?? []), note]);
  }
  const sections = [...groups].map(([name, items]) => {
    const section = make('section');
    if(name) section.append(make('h3', '', name));
    const box = make('div', 'note-group');
    box.append(...items.map(noteRow));
    section.append(box);
    return section;
  });
  const list = $('#noteList');
  list.className = notesView;
  list.replaceChildren(...(sections.length ? sections : [make('p', 'n-empty', noteQuery ? 'No hay resultados' : 'No hay notas')]));
  $('#folderTitle').textContent = folderName(folderId);
  $('#noteCount').textContent = found.length === 1 ? '1 nota' : found.length + ' notas';
  const toggle = $('#toggleView'), label = notesView === 'list' ? 'Ver como galería' : 'Ver como lista';
  toggle.replaceChildren(icon(notesView === 'list' ? 'grid' : 'list'));
  toggle.title = label;
  toggle.setAttribute('aria-label', label);
}
function renderNotes(){
  renderFolders();
  renderNoteList();
  if(!currentNote) renderEditor();
}
$('#toggleView').onclick = () => { notesView = notesView === 'list' ? 'gallery' : 'list'; storeData('notesView', notesView); renderNoteList(); };
$('#toggleFolders').onclick = () => notesScreen.classList.toggle('no-folders');
$('#noteSearch').oninput = event => { noteQuery = event.target.value.trim(); renderNoteList(); };
$('#backToFolders').onclick = () => { renderFolders(); setPane('folders'); };
$('#backToList').onclick = () => { flushNote(); discardEmpty(); renderNotes(); setPane('list'); };
$('#listMenu').onclick = event => {
  const trash = folderId === 'trash';
  openMenu(event.currentTarget, [
    trash ? {label:'Vaciar la papelera', icon:'trash', danger:true, run:emptyTrash} : {label:'Nueva nota', icon:'compose', run:createNote},
    !trash && {label:'Nueva carpeta', icon:'folder-plus', run:() => $('#newFolder').click()},
  ]);
  if(!SMART[folderId]) folderMenu(event.currentTarget, folderId);
};
async function emptyTrash(){
  if(!notesIn('trash').length || !await ask({title:'¿Vaciar la papelera?', message:'Estas notas se eliminarán para siempre.', ok:'Eliminar para siempre', danger:true})) return;
  notes = notes.filter(note => !note.deletedAt);
  currentNote = null;
  storeNotes();
  openFolder('all');
}

/* ---------- note actions ---------- */
function createNote(){
  flushNote();
  discardEmpty();
  if(folderId === 'trash') folderId = 'all';
  const folder = SMART[folderId] ? null : folderId;
  const note = {id:Sync.newRecordId(), body:'', folder, createdAt:Date.now(), updatedAt:Date.now(), ...paperDefaults, thumb:'', strokes:[], texts:[], stickies:[]};
  notes = [...notes, note];
  freshNotes.add(note);
  $('#noteSearch').value = noteQuery = '';
  showNote(note.id);
  editor.focus();
}
$$('[data-new-note]').forEach(button => { button.onclick = createNote; });
// Like Apple Notes, a note just created and left without content is not kept.
const freshNotes = new WeakSet();
function discardEmpty(){
  const note = currentNote;
  if(!note || !freshNotes.has(note) || note.deletedAt || hasDrawing(note) || noteLines(note).length || /<(img|table)/.test(noteBody(note))) return;
  currentNote = null;
  if(!notes.includes(note)) return;
  notes = notes.filter(item => item !== note);
  if(note.stored) storeNotes();
}
function deleteNote(note){
  if(note === currentNote) flushNote();
  note.deletedAt = Date.now();
  note.pinned = false;
  if(note === currentNote) currentNote = null;
  storeNotes();
  setPane('list');
  toast('Nota movida a Eliminadas.', 'Deshacer', () => {
    const deleted = notes.find(item => item.id === note.id); // The list may have been updated since.
    if(deleted){ deleted.deletedAt = undefined; storeNotes(); }
  });
}
async function deleteForever(note){
  if(!await ask({title:'¿Eliminar esta nota para siempre?', message:'No se podrá recuperar.', ok:'Eliminar para siempre', danger:true})) return;
  notes = notes.filter(item => item !== note);
  if(note === currentNote) currentNote = null;
  storeNotes();
  setPane('list');
}
function restoreNote(note){
  note.deletedAt = undefined;
  storeNotes();
  openFolder(folders.some(folder => folder.id === note.folder) ? note.folder : 'all');
  showNote(note.id);
}
function moveNote(anchor, note){
  openMenu(anchor, [{id:null, name:SMART.none}, ...folders].map(folder => ({
    label:folder.name, icon:(note.folder ?? null) === folder.id ? 'check' : 'folder',
    run:() => { note.folder = folder.id; storeNotes(); toast('Nota movida a ' + folder.name + '.'); },
  })));
}
function noteMenu(anchor, note){
  if(note.deletedAt) return openMenu(anchor, [
    {label:'Recuperar', icon:'restore', run:() => restoreNote(note)},
    {label:'Eliminar para siempre', icon:'trash', danger:true, run:() => deleteForever(note)},
  ]);
  openMenu(anchor, [
    {label:note.pinned ? 'Desfijar nota' : 'Fijar nota', icon:'pin', run:() => { note.pinned = !note.pinned; storeNotes(); }},
    {label:'Mover a…', icon:'folder', run:() => moveNote(anchor.isConnected ? anchor : $('#noteMenu'), note)},
    {label:'Duplicar', icon:'note', run:() => {
      flushNote();
      const copy = {...JSON.parse(JSON.stringify(note, withoutElements)), id:Sync.newRecordId(), pinned:false, updatedAt:Date.now()};
      notes = [...notes, copy];
      storeNotes();
      showNote(copy.id);
    }},
    hasDrawing(note) && {label:'Quitar el dibujo', icon:'markup', run:async () => {
      if(!await ask({title:'¿Quitar el dibujo de esta nota?', message:'El texto se conserva.', ok:'Quitar', danger:true})) return;
      Object.assign(note, {strokes:[], texts:[], stickies:[], thumb:''});
      storeNotes();
      if(note === currentNote) renderEditor();
    }},
    {label:'Eliminar', icon:'trash', danger:true, run:() => deleteNote(note)},
  ]);
}
$('#noteMenu').onclick = event => { if(currentNote) noteMenu(event.currentTarget, currentNote); };
$('#shareNote').onclick = async () => {
  if(!currentNote) return;
  flushNote();
  const text = noteLines(currentNote).join('\n');
  try {
    if(navigator.share) await navigator.share({title:noteTitle(currentNote), text});
    else { await navigator.clipboard.writeText(text); toast('Texto de la nota copiado.'); }
  } catch(error) { if(error.name !== 'AbortError') toast('No se pudo compartir la nota.'); }
};

/* ---------- editor ---------- */
function showNote(id){
  const note = notes.find(item => item.id === id);
  if(!note) return;
  if(note !== currentNote){ flushNote(); discardEmpty(); }
  currentNote = note;
  if(!notesIn(folderId).includes(note)) folderId = note.deletedAt ? 'trash' : 'all';
  renderEditor();
  renderFolders();
  renderNoteList();
  setPane('editor');
}
function renderEditor(){
  const note = currentNote;
  notesScreen.classList.toggle('has-note', Boolean(note));
  closeFormat();
  $('#tableTools').hidden = true;
  if(!note){ editor.replaceChildren(); return; }
  const date = new Date(note.updatedAt || NaN);
  $('#noteDate').textContent = note.updatedAt
    ? date.toLocaleDateString('es-ES', {day:'numeric', month:'long', year:'numeric'}) + ', ' + date.toLocaleTimeString('es-ES', {hour:'2-digit', minute:'2-digit'})
    : note.dateLabel ?? '';
  editor.innerHTML = cleanHtml(noteBody(note)) || '<h1><br></h1>';
  editor.contentEditable = String(!note.deletedAt);
  $$('#noteTools button').forEach(button => { button.disabled = Boolean(note.deletedAt); });
  renderDrawingPreview();
  $('#notePaper').scrollTop = 0;
  dirty = false;
}
function renderDrawingPreview(){
  const button = $('#noteDrawing'), picture = currentNote && renderDrawing(currentNote, 900);
  button.hidden = !picture;
  button.replaceChildren(...(picture ? [picture] : []));
}
function noteChanged(){
  if(!currentNote) return;
  dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushNote, 900);
}
function flushNote(){
  clearTimeout(saveTimer);
  if(!dirty || !currentNote || session.mode === 'none') return;
  dirty = false;
  currentNote.body = editor.innerHTML;
  currentNote.title = noteLines(currentNote)[0] ?? '';
  currentNote.updatedAt = Date.now();
  currentNote.stored = true;
  storeNotes();
}
editor.addEventListener('input', () => {
  // Pressing Enter on a completed item starts a pending one.
  const item = selectedElement('.checklist li');
  if(item?.dataset.done && !item.textContent) delete item.dataset.done;
  if(!editor.firstChild) document.execCommand('formatBlock', false, 'h1');
  noteChanged();
});
editor.addEventListener('keydown', event => {
  if(event.key === 'Tab'){
    const cell = selectedElement('td, th');
    event.preventDefault();
    if(cell){
      const cells = $$('td, th', cell.closest('table')), next = cells[cells.indexOf(cell) + (event.shiftKey ? -1 : 1)];
      if(next) placeCaret(next);
      else if(!event.shiftKey) changeTable('row');
    } else if(selectedElement('li')) document.execCommand(event.shiftKey ? 'outdent' : 'indent');
    else document.execCommand('insertText', false, '\t');
    noteChanged();
  }
  // Headings end with the line, as in Apple Notes.
  if(event.key === 'Enter' && !event.shiftKey && selectedElement('h1, h2, h3')) setTimeout(() => {
    const heading = selectedElement('h1, h2, h3');
    if(heading && !heading.textContent) document.execCommand('formatBlock', false, 'p');
  });
});
editor.addEventListener('paste', event => {
  event.preventDefault();
  const files = [...event.clipboardData.files].filter(file => file.type.startsWith('image/'));
  if(files.length){ void addPhotos(files); return; }
  const html = event.clipboardData.getData('text/html');
  if(html) document.execCommand('insertHTML', false, cleanHtml(html));
  else document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
});
editor.addEventListener('drop', event => {
  const files = [...event.dataTransfer.files].filter(file => file.type.startsWith('image/'));
  if(!files.length) return;
  event.preventDefault();
  void addPhotos(files);
});
editor.addEventListener('click', event => {
  const item = event.target.closest('.checklist > li');
  if(item && !currentNote?.deletedAt && event.clientX < item.getBoundingClientRect().left + 30){
    if(item.dataset.done) delete item.dataset.done;
    else item.dataset.done = 'true';
    noteChanged();
  }
  const link = event.target.closest('a[href]');
  if(link && (event.ctrlKey || event.metaKey || currentNote?.deletedAt)) open(link.href, '_blank', 'noopener');
});
function selectedElement(selector){
  const node = getSelection().anchorNode;
  const element = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
  const found = element?.closest(selector);
  return found && editor.contains(found) && found !== editor ? found : null;
}
function placeCaret(element){
  const range = document.createRange();
  range.selectNodeContents(element);
  range.collapse(false);
  getSelection().removeAllRanges();
  getSelection().addRange(range);
}
function focusEditor(){
  if(editor.contains(getSelection().anchorNode)) return;
  editor.focus();
  placeCaret(editor.lastElementChild ?? editor);
}
function runFormat(command){
  focusEditor();
  const inTitle = selectedElement('h1, h2, h3');
  if(['h1', 'h2', 'h3', 'p', 'pre', 'blockquote'].includes(command)){
    const same = command === 'blockquote' && selectedElement('blockquote');
    document.execCommand('formatBlock', false, same ? 'p' : command);
  } else if(command === 'highlight'){
    const mark = selectedElement('mark');
    if(mark) mark.replaceWith(...mark.childNodes);
    else if(!getSelection().isCollapsed){
      const box = make('div');
      box.append(getSelection().getRangeAt(0).cloneContents());
      if(!box.querySelector('p, li, h1, h2, h3, table')) document.execCommand('insertHTML', false, '<mark>' + box.innerHTML + '</mark>');
    }
  } else if(command === 'checklist' || command === 'insertUnorderedList' || command === 'insertOrderedList'){
    if(inTitle) document.execCommand('formatBlock', false, 'p');
    const list = selectedElement('ul, ol'), check = command === 'checklist';
    if(list?.tagName === 'UL' && command !== 'insertOrderedList' && list.classList.contains('checklist') !== check) list.className = check ? 'checklist' : '';
    else {
      document.execCommand(check ? 'insertUnorderedList' : command);
      const created = selectedElement('ul');
      if(check && created) created.className = 'checklist';
      // Some browsers leave the new list inside the paragraph.
      const wrapper = created?.parentElement;
      if(wrapper?.tagName === 'P'){ const item = selectedElement('li'); wrapper.replaceWith(created); if(item) placeCaret(item); }
    }
  } else if(command === 'table'){
    if(selectedElement('table')) return;
    const row = '<tr><td><br></td><td><br></td></tr>';
    const table = make('table');
    table.innerHTML = '<tbody>' + row + row + '</tbody>';
    insertBlock(table);
    placeCaret($('td', table));
  } else document.execCommand(command);
  noteChanged();
  updateFormat();
}
// Adds a table or photo after the current paragraph, with a line to keep writing.
function insertBlock(node){
  const selection = selectedElement('h1, h2, h3, p, ul, ol, blockquote, pre, table');
  let block = selection ?? editor.lastElementChild;
  while(block && block.parentElement !== editor) block = block.parentElement;
  if(block) block.after(node); else editor.append(node);
  if(!node.nextElementSibling){ const line = make('p'); line.append(make('br')); node.after(line); }
}
$$('[data-cmd]').forEach(button => {
  button.onpointerdown = event => event.preventDefault();
  button.onclick = () => runFormat(button.dataset.cmd);
});

/* ---------- format panel ---------- */
const formatButton = $('#formatButton'), formatPanel = $('#formatPanel');
function closeFormat(){ formatPanel.hidden = true; formatButton.setAttribute('aria-expanded', 'false'); }
formatButton.onpointerdown = event => event.preventDefault();
formatButton.onclick = () => {
  formatPanel.hidden = !formatPanel.hidden;
  formatButton.setAttribute('aria-expanded', String(!formatPanel.hidden));
  updateFormat();
};
editor.addEventListener('pointerdown', closeFormat);
function updateFormat(){
  $('#tableTools').hidden = !selectedElement('table');
  if(formatPanel.hidden) return;
  const block = selectedElement('h1, h2, h3, pre, blockquote')?.tagName.toLowerCase() ?? 'p';
  for(const button of $$('[data-cmd]', formatPanel)){
    const command = button.dataset.cmd;
    const active = ['h1', 'h2', 'h3', 'p', 'pre', 'blockquote'].includes(command) ? block === command
      : command === 'highlight' ? Boolean(selectedElement('mark'))
      : !['indent', 'outdent'].includes(command) && document.queryCommandState(command);
    button.setAttribute('aria-pressed', String(active));
  }
}
document.addEventListener('selectionchange', () => { if(currentScreen === 'notas' && document.activeElement === editor) updateFormat(); });

function changeTable(action){
  const cell = selectedElement('td, th');
  if(!cell) return;
  const table = cell.closest('table'), row = cell.parentElement, column = cell.cellIndex;
  const blank = () => { const td = make('td'); td.append(make('br')); return td; };
  let target = cell;
  if(action === 'row'){
    const added = make('tr');
    added.append(...[...row.cells].map(blank));
    row.after(added);
    target = added.cells[0];
  } else if(action === 'col'){
    for(const item of table.rows) item.cells[Math.min(column, item.cells.length - 1)].after(blank());
    target = row.cells[column + 1];
  } else if(action === 'delrow'){
    target = (row.nextElementSibling ?? row.previousElementSibling)?.cells[0];
    row.remove();
  } else {
    target = row.cells[column + 1] ?? row.cells[column - 1];
    for(const item of table.rows) item.cells[column]?.remove();
  }
  if(!target){ target = table.nextElementSibling ?? editor; table.remove(); }
  placeCaret(target);
  noteChanged();
  updateFormat();
}
$$('[data-table]').forEach(button => {
  button.onpointerdown = event => event.preventDefault();
  button.onclick = () => changeTable(button.dataset.table);
});

/* ---------- photos and drawing ---------- */
async function addPhotos(files){
  const target = currentNote;
  for(const file of files){
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 1100 / Math.max(bitmap.width, bitmap.height));
      const photo = document.createElement('canvas');
      photo.width = Math.round(bitmap.width * scale);
      photo.height = Math.round(bitmap.height * scale);
      const context = photo.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, photo.width, photo.height);
      context.drawImage(bitmap, 0, 0, photo.width, photo.height);
      if(target !== currentNote) return;
      const image = make('img');
      image.alt = file.name;
      image.src = photo.toDataURL('image/jpeg', .78);
      const line = make('p');
      line.append(image);
      insertBlock(line);
      noteChanged();
    } catch { toast('No se pudo abrir ' + file.name + '.'); }
  }
}
$('#addPhoto').onclick = () => $('#photoFile').click();
$('#photoFile').onchange = event => { void addPhotos([...event.target.files]); event.target.value = ''; };
function editDrawing(){
  if(!currentNote || currentNote.deletedAt) return;
  flushNote();
  openDrawing(currentNote);
}
$('#openDraw').onclick = $('#noteDrawing').onclick = editDrawing;
$('#noteDone').onclick = () => { editor.blur(); flushNote(); };

/* ---------- lifecycle ---------- */
on('leave', name => {
  if(name !== 'notas') return;
  flushNote();
});
on('screen', name => {
  if(name !== 'notas') return;
  if(innerWidth < 760) setPane('list');
  renderNotes();
});
on('data', () => {
  currentNote = notes.find(note => note.id === currentNote?.id) ?? null;
  if(!SMART[folderId] && !folders.some(folder => folder.id === folderId)) folderId = 'all';
  dirty = false;
  renderNotes();
  renderEditor();
});
on('notes', () => { if(currentScreen === 'notas') renderNotes(); });
document.addEventListener('visibilitychange', () => { if(document.hidden) flushNote(); });
window.addEventListener('pagehide', flushNote);
document.addEventListener('keydown', event => {
  if(currentScreen === 'notas' && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's'){ event.preventDefault(); flushNote(); }
});
