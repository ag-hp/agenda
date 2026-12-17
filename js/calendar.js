/* Events, repetitions, holidays and the calendar screen. */
const EVENT_KINDS = {
  pink:{label:'Personal', icon:'heart'},
  green:{label:'Trabajo y estudios', icon:'bag'},
  cita:{label:'Cita', icon:'calendar'},
  salud:{label:'Salud', icon:'health'},
  birthday:{label:'Cumpleaños', icon:'crown'},
};
const now = new Date();
let curYear = now.getFullYear(), curMonth = now.getMonth();
let selectedKey = dayKey(now);

function isBirthdayTitle(title){ return /(^|[^\p{L}])(cumpleaños|cumple|birthday)(?!\p{L})/iu.test(title ?? ''); }
function eventKind(event){
  if(event.birthday || isBirthdayTitle(event.label)) return 'birthday';
  return Object.hasOwn(EVENT_KINDS, event.color) ? event.color : 'pink';
}
// Birthdays saved before repetitions existed also come back every year.
function eventRepeat(event){ return event.repeat ?? (eventKind(event) === 'birthday' ? 'year' : 'none'); }

function occursOn(event, startKey, date){
  const repeat = eventRepeat(event);
  if(repeat === 'none') return false;
  const start = keyDate(startKey);
  if(date <= start) return false;
  const lastDay = calendarDate(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  const sameDay = date.getDate() === Math.min(start.getDate(), lastDay);
  if(repeat === 'day') return true;
  if(repeat === 'week') return date.getDay() === start.getDay();
  if(repeat === 'month') return sameDay;
  return repeat === 'year' && date.getMonth() === start.getMonth() && sameDay;
}
// Every event of a day, all-day ones first. Each entry remembers where it is stored.
function eventsOn(date){
  const key = dayKey(date);
  const found = (events[key] ?? []).map((event, index) => ({event, key, index}));
  const labels = new Set(found.map(item => item.event.label.trim().toLowerCase()));
  for(const [start, items] of Object.entries(events)){
    if(start === key) continue;
    items.forEach((event, index) => {
      if(!occursOn(event, start, date)) return;
      if(eventKind(event) === 'birthday' && labels.has(event.label.trim().toLowerCase())) return;
      found.push({event, key:start, index});
    });
  }
  return found.sort((a, b) => (a.event.time || '').localeCompare(b.event.time || ''));
}
function isDone(item, date){ return item.event.doneOn?.includes(dayKey(date)) ?? false; }

/* ---------- holidays ---------- */
const HOLIDAYS = {
  '0-1':'Año Nuevo', '0-6':'Epifanía del Señor', '4-1':'Fiesta del Trabajo', '7-15':'Asunción de la Virgen',
  '9-12':'Fiesta Nacional de España', '10-1':'Todos los Santos', '11-6':'Día de la Constitución',
  '11-8':'Inmaculada Concepción', '11-25':'Navidad',
};
function easterSunday(year){
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return calendarDate(year, Math.floor(n / 31) - 1, n % 31 + 1);
}
function holidayName(date){
  const fixed = HOLIDAYS[date.getMonth() + '-' + date.getDate()];
  if(fixed) return fixed;
  const friday = easterSunday(date.getFullYear());
  friday.setDate(friday.getDate() - 2);
  return dayKey(friday) === dayKey(date) ? 'Viernes Santo' : '';
}
function specialDay(date){ return date.getMonth() === 6 && date.getDate() === 24 ? 'Cumpleaños de una diva' : ''; }

/* ---------- month ---------- */
function renderCalendar(){
  $('#calendarMonth').textContent = capitalize(MONTHS[curMonth]) + ' ' + curYear;
  const first = calendarDate(curYear, curMonth, 1);
  const offset = (first.getDay() + 6) % 7;
  const days = calendarDate(curYear, curMonth + 1, 0).getDate();
  const total = Math.ceil((offset + days) / 7) * 7;
  const todayKey = dayKey(new Date());
  const cells = Array.from({length:total}, (_, index) => {
    const date = calendarDate(curYear, curMonth, index - offset + 1);
    const key = dayKey(date), outside = date.getMonth() !== curMonth;
    const items = [
      ...eventsOn(date).map(item => ({text:item.event.label, kind:eventKind(item.event), done:isDone(item, date)})),
      ...googleEventsOn(key).map(item => ({text:item.title, kind:item.birthday ? 'birthday' : 'google'})),
    ];
    const special = specialDay(date), holiday = holidayName(date);
    if(special) items.unshift({text:special, kind:'birthday'});
    const cell = make('button', 'day-cell');
    cell.type = 'button';
    cell.dataset.key = key;
    cell.classList.toggle('outside', outside);
    cell.classList.toggle('free', index % 7 >= 5 || Boolean(holiday));
    cell.classList.toggle('today', key === todayKey);
    cell.classList.toggle('selected', key === selectedKey);
    if(key === todayKey) cell.setAttribute('aria-current', 'date');
    cell.setAttribute('aria-pressed', String(key === selectedKey));
    cell.setAttribute('aria-label', [WEEKDAYS[date.getDay()] + ' ' + date.getDate() + ' de ' + MONTHS[date.getMonth()], holiday,
      items.length && items.length + (items.length === 1 ? ' evento' : ' eventos')].filter(Boolean).join(', '));
    const number = make('span', 'day-num', date.getDate());
    if(items.some(item => item.kind === 'birthday')) number.append(icon('crown'));
    cell.append(number);
    const tags = make('span', 'day-tags');
    for(const item of items.slice(0, 3)) tags.append(make('span', 'day-tag kind-' + item.kind + (item.done ? ' done' : ''), item.text));
    if(items.length > 3) tags.append(make('span', 'day-more', (items.length - 3) + ' más'));
    cell.append(tags);
    cell.onclick = () => selectDay(date);
    cell.ondblclick = () => editEvent();
    return cell;
  });
  $('#daysGrid').replaceChildren(...cells);
  emit('month', curYear + '-' + curMonth);
}
function selectDay(date, focus){
  selectedKey = dayKey(date);
  curYear = date.getFullYear();
  curMonth = date.getMonth();
  renderCalendar();
  renderDay();
  if(focus) $('#daysGrid .selected')?.focus();
}
function moveMonth(step){
  const target = calendarDate(curYear, curMonth + step, 1);
  if(target.getFullYear() < 1 || target.getFullYear() > 9999) return;
  curYear = target.getFullYear();
  curMonth = target.getMonth();
  renderCalendar();
}
$('#prevMonth').onclick = () => moveMonth(-1);
$('#nextMonth').onclick = () => moveMonth(1);
$('#goToday').onclick = () => selectDay(new Date(), true);
$('#daysGrid').onkeydown = event => {
  const step = {ArrowLeft:-1, ArrowRight:1, ArrowUp:-7, ArrowDown:7}[event.key];
  if(event.key === 'PageUp' || event.key === 'PageDown'){ event.preventDefault(); moveMonth(event.key === 'PageUp' ? -1 : 1); return; }
  if(!step) return;
  event.preventDefault();
  const date = keyDate(event.target.closest('.day-cell').dataset.key);
  date.setDate(date.getDate() + step);
  if(date.getFullYear() >= 1 && date.getFullYear() <= 9999) selectDay(date, true);
};

/* ---------- month and year picker ---------- */
const monthPicker = $('#monthPicker'), calendarTitle = $('#calendarTitle');
function closeMonthPicker(focus){
  if(monthPicker.hidden) return;
  monthPicker.hidden = true;
  calendarTitle.setAttribute('aria-expanded', 'false');
  if(focus) calendarTitle.focus();
}
calendarTitle.onclick = () => {
  if(!monthPicker.hidden){ closeMonthPicker(); return; }
  const label = make('label', '', 'Año');
  const year = make('input');
  Object.assign(year, {type:'number', min:1, max:9999, value:curYear});
  label.append(year);
  const go = month => {
    if(!year.reportValidity() || !year.value) return;
    curYear = year.valueAsNumber;
    curMonth = month;
    renderCalendar();
    closeMonthPicker(true);
  };
  year.onkeydown = event => { if(event.key === 'Enter') go(curMonth); };
  const months = make('div', 'month-grid');
  MONTHS.forEach((name, index) => {
    const button = make('button', '', capitalize(name));
    button.type = 'button';
    button.setAttribute('aria-pressed', String(index === curMonth));
    button.onclick = () => go(index);
    months.append(button);
  });
  monthPicker.replaceChildren(label, months);
  monthPicker.hidden = false;
  calendarTitle.setAttribute('aria-expanded', 'true');
  year.focus();
};
document.addEventListener('pointerdown', event => {
  if(!monthPicker.contains(event.target) && !calendarTitle.contains(event.target)) closeMonthPicker();
});
monthPicker.addEventListener('keydown', event => { if(event.key === 'Escape') closeMonthPicker(true); });

/* ---------- day ---------- */
function eventRow(item, date){
  const {event} = item, kind = eventKind(event), done = isDone(item, date);
  const row = make('div', 'event-row kind-' + kind + (done ? ' done' : ''));
  const check = make('button', 'event-check');
  check.type = 'button';
  check.setAttribute('role', 'checkbox');
  check.setAttribute('aria-checked', String(done));
  check.setAttribute('aria-label', 'Hecho: ' + event.label);
  check.append(icon('check'));
  check.onclick = () => {
    const key = dayKey(date);
    const doneOn = done ? event.doneOn.filter(day => day !== key) : [...(event.doneOn ?? []), key];
    replaceEvent(item, {...event, doneOn});
  };
  const body = make('button', 'event-body');
  body.type = 'button';
  body.append(make('strong', '', event.label));
  const details = [event.time, EVENT_KINDS[kind].label].filter(Boolean).join(', ');
  const info = make('span', 'event-info', details);
  if(eventRepeat(event) !== 'none') info.append(icon('repeat'));
  body.append(info);
  if(event.note) body.append(make('span', 'event-note', event.note));
  body.onclick = () => editEvent(item);
  row.append(check, body, icon(EVENT_KINDS[kind].icon));
  return row;
}
function googleRow(item){
  const row = make('div', 'event-row kind-google');
  const body = make('div', 'event-body');
  body.append(make('strong', '', item.title), make('span', 'event-info', item.time + ', Google Calendar'));
  row.append(body, icon(item.birthday ? 'crown' : 'calendar'));
  return row;
}
function dayRows(date){ return [...eventsOn(date).map(item => eventRow(item, date)), ...googleEventsOn(dayKey(date)).map(googleRow)]; }
function renderDay(){
  const date = keyDate(selectedKey);
  $('#dayTitle').textContent = capitalize(WEEKDAYS[date.getDay()]) + ' ' + date.getDate() + ' de ' + MONTHS[date.getMonth()];
  $('#dayLabels').textContent = [holidayName(date), specialDay(date)].filter(Boolean).join('. ');
  const rows = dayRows(date);
  $('#dayList').replaceChildren(...(rows.length ? rows : [make('p', 'empty', 'No hay nada apuntado este día.')]));
}

/* ---------- editing ---------- */
function saveEvents(next){
  if(!storeData('events', next)) return false;
  events = next;
  emit('events');
  return true;
}
function withoutEvent({key, index}){
  const next = {...events, [key]:events[key].filter((_, position) => position !== index)};
  if(!next[key].length) delete next[key];
  return next;
}
function replaceEvent(item, value){
  saveEvents({...events, [item.key]:events[item.key].map((event, index) => index === item.index ? value : event)});
}
function addEvent(date, value){
  const key = dayKey(date);
  return saveEvents({...events, [key]:[...(events[key] ?? []), {id:newId(), ...value}]});
}
function inputDate(date){
  return String(date.getFullYear()).padStart(4, '0') + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
}

const eventDialog = $('#eventDialog'), eventForm = $('#eventForm');
let editing;
for(const [value, kind] of Object.entries(EVENT_KINDS)){
  const label = make('label', 'kind-option kind-' + value);
  const radio = make('input');
  Object.assign(radio, {type:'radio', name:'kind', value});
  label.append(radio, icon(kind.icon), make('span', '', kind.label));
  $('#eventKinds').append(label);
}
eventForm.addEventListener('change', event => {
  if(event.target.name === 'kind' && event.target.value === 'birthday') eventForm.elements.repeat.value = 'year';
});
function editEvent(item){
  editing = item;
  const event = item?.event ?? {}, fields = eventForm.elements;
  eventForm.reset();
  $('#eventTitle').textContent = item ? 'Editar evento' : 'Nuevo evento';
  fields.label.value = event.label ?? '';
  fields.date.value = inputDate(keyDate(item?.key ?? selectedKey));
  fields.time.value = event.time ?? '';
  fields.kind.value = item ? eventKind(event) : 'pink';
  fields.repeat.value = item ? eventRepeat(event) : 'none';
  fields.note.value = event.note ?? '';
  $('#deleteEvent').hidden = !item;
  eventDialog.showModal();
  if(!item) fields.label.focus();
}
eventForm.onsubmit = event => {
  event.preventDefault();
  const fields = eventForm.elements, label = fields.label.value.trim();
  if(!label) return;
  const [year, month, day] = fields.date.value.split('-').map(Number);
  const date = calendarDate(year, month - 1, day), key = dayKey(date), kind = fields.kind.value;
  const value = {
    ...editing?.event, id:editing?.event.id ?? newId(), label, time:fields.time.value,
    color:kind, birthday:kind === 'birthday', repeat:fields.repeat.value, note:fields.note.value.trim(),
  };
  const base = editing && editing.key !== key ? withoutEvent(editing) : events;
  const list = editing?.key === key
    ? events[key].map((item, index) => index === editing.index ? value : item)
    : [...(base[key] ?? []), value];
  if(!saveEvents({...base, [key]:list})) return;
  eventDialog.close();
  selectDay(date);
};
$('#deleteEvent').onclick = async () => {
  const item = editing;
  if(eventRepeat(item.event) !== 'none' && !await ask({title:'¿Eliminar este evento?', message:'Se repite, así que desaparecerá de todos los días.', ok:'Eliminar', danger:true})) return;
  if(!saveEvents(withoutEvent(item))) return;
  eventDialog.close();
  toast('Evento eliminado.', 'Deshacer', () => saveEvents({...events, [item.key]:[...(events[item.key] ?? []), item.event]}));
};
$('#addEvent').onclick = () => editEvent();

function renderCalendarScreen(){
  if(currentScreen !== 'calendario') return;
  renderCalendar();
  renderDay();
}
on('events', renderCalendarScreen);
on('data', renderCalendarScreen);
on('screen', renderCalendarScreen);
