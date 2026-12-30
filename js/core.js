/* Shared helpers: storage, navigation, dates, dialogs and icons. */
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

function make(tag, className, text){
  const node = document.createElement(tag);
  if(className) node.className = className;
  if(text !== undefined && text !== null) node.textContent = text;
  return node;
}
function icon(name){
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', '#i-' + name);
  svg.append(use);
  return svg;
}
function iconButton(name, label, onclick, className = 'icon-btn'){
  const button = make('button', className);
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.append(icon(name));
  button.onclick = onclick;
  return button;
}
function emit(name, detail){ document.dispatchEvent(new CustomEvent('agenda:' + name, {detail})); }
function on(name, handler){ document.addEventListener('agenda:' + name, event => handler(event.detail)); }

const APP_VERSION = '1.1.1';

/* ---------- storage ---------- */
// mode: 'none' (login screen), 'local' (this browser) or 'account' (synchronized).
const session = {mode:'none', owner:null, name:''};
const {COLLECTIONS} = Sync;

function loadData(key, fallback){
  try { return JSON.parse(localStorage.getItem('agenda.' + key)) ?? fallback; }
  catch { return fallback; }
}
function storeLocal(key, value){
  try {
    localStorage.setItem('agenda.' + key, JSON.stringify(value, withoutElements));
    return true;
  } catch {
    toast('No se ha podido guardar. Comprueba el espacio y los permisos del navegador.');
    return false;
  }
}
function withoutElements(key, value){ return key === 'el' ? undefined : value; }
function storeData(key, value){
  if(!COLLECTIONS.includes(key)) return storeLocal(key, value);
  if(session.mode === 'account') return syncCollection(key, value);
  return session.mode === 'local' && storeLocal(key, value);
}

let events = {};
let notes = [];
let folders = [];
let libraryBooks = [];
let currentNote = null;

function setData(data = {}){
  events = data.events && typeof data.events === 'object' ? data.events : {};
  const records = Array.isArray(data.notes) ? data.notes : [];
  folders = records.filter(item => item.kind === 'folder');
  notes = records.filter(item => item.kind !== 'folder');
  libraryBooks = Array.isArray(data.books) ? data.books : [];
  emit('data');
}

/* ---------- navigation ---------- */
const SCREENS = ['acceso', 'inicio', 'calendario', 'notas', 'editor', 'libros'];
let currentScreen = 'acceso';
function goTo(name, {history:record = true} = {}){
  if(!SCREENS.includes(name)) return;
  if(session.mode === 'none') name = 'acceso';
  const changed = name !== currentScreen;
  if(changed) emit('leave', currentScreen);
  currentScreen = name;
  $$('.screen').forEach(screen => screen.classList.toggle('active', screen.id === 'screen-' + name));
  document.body.dataset.screen = name;
  $$('[data-go]').forEach(button => {
    if(button.dataset.go === name) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  if(changed && record && !['acceso', 'editor'].includes(name)) history.pushState({screen:name}, '');
  emit('screen', name);
}
window.addEventListener('popstate', event => {
  if(session.mode === 'none') return;
  if(isDrawing()) saveDrawing();
  goTo(event.state?.screen ?? 'inicio', {history:false});
});
document.addEventListener('click', event => {
  const target = event.target.closest('[data-go]');
  if(target) goTo(target.dataset.go);
});

/* ---------- dates ---------- */
const MONTHS = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const WEEKDAYS = ['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
function capitalize(text){ return text.charAt(0).toUpperCase() + text.slice(1); }
function calendarDate(year, month, day){
  const date = new Date(0);
  date.setHours(12, 0, 0, 0);
  date.setFullYear(year, month, day);
  return date;
}
// Saved days use year-month-day with the month counted from zero.
function dayKey(date){ return date.getFullYear() + '-' + date.getMonth() + '-' + date.getDate(); }
function keyDate(key){ return calendarDate(...key.split('-').map(Number)); }
function startOfDay(value = Date.now()){ const date = new Date(value); date.setHours(0, 0, 0, 0); return date; }
function newId(){ return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

/* ---------- messages ---------- */
let toastTimer;
function toast(message, action, run){
  const box = $('#toast');
  box.replaceChildren(make('span', '', message));
  if(action){
    const button = make('button', '', action);
    button.type = 'button';
    button.onclick = () => { box.classList.remove('show'); run(); };
    box.append(button);
  }
  box.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('show'), action ? 7000 : 3600);
}
function ask({title, message = '', ok = 'Aceptar', danger = false, input}){
  const dialog = $('#askDialog');
  $('#askTitle').textContent = title;
  $('#askMessage').textContent = message;
  const field = $('#askInput');
  field.hidden = input === undefined;
  field.required = input !== undefined;
  field.value = input ?? '';
  const button = $('#askOk');
  button.textContent = ok;
  button.classList.toggle('danger', danger);
  dialog.returnValue = '';
  dialog.showModal();
  if(input !== undefined) field.select();
  return new Promise(resolve => {
    dialog.onclose = () => resolve(dialog.returnValue === 'ok' && (input === undefined || field.value.trim()));
  });
}
$('#askCancel').onclick = () => $('#askDialog').close('');

// A small menu anchored to a button.
function openMenu(anchor, items){
  $('.menu')?.remove();
  const menu = make('div', 'menu');
  menu.setAttribute('role', 'menu');
  for(const item of items.filter(Boolean)){
    const button = make('button', item.danger ? 'danger' : '');
    button.type = 'button';
    button.setAttribute('role', 'menuitem');
    button.append(make('span', '', item.label), icon(item.icon));
    button.onclick = () => { menu.remove(); item.run(); };
    menu.append(button);
  }
  document.body.append(menu);
  const box = anchor.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(box.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8)) + 'px';
  const below = box.bottom + 6;
  menu.style.top = (below + menu.offsetHeight > innerHeight ? Math.max(8, box.top - menu.offsetHeight - 6) : below) + 'px';
  menu.firstElementChild.focus();
  const close = event => {
    if(event.type === 'keydown'){
      const buttons = [...menu.children], index = buttons.indexOf(document.activeElement);
      if(event.key === 'ArrowDown' || event.key === 'ArrowUp'){
        event.preventDefault();
        buttons.at((index + (event.key === 'ArrowDown' ? 1 : -1)) % buttons.length)?.focus();
        return;
      }
      if(event.key !== 'Escape') return;
      anchor.focus?.();
    } else if(menu.contains(event.target)) return;
    menu.remove();
    document.removeEventListener('pointerdown', close, true);
    document.removeEventListener('keydown', close, true);
  };
  document.addEventListener('pointerdown', close, true);
  document.addEventListener('keydown', close, true);
}
// Clicking the backdrop closes a dialog.
$$('dialog').forEach(dialog => dialog.addEventListener('click', event => {
  if(event.target !== dialog) return;
  const box = dialog.getBoundingClientRect();
  if(event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close('');
}));
