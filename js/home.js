/* Home: today's page, what comes next, recent notes and the current book. */
(() => {
  const goal = () => loadData('bookGoal', 12);
  function listOrEmpty(container, items, empty){
    container.replaceChildren(...(items.length ? items : [make('p', 'empty', empty)]));
  }
  function openCalendarOn(date){ goTo('calendario'); selectDay(date); }

  function renderHome(){
    if(currentScreen !== 'inicio') return;
    const date = new Date(), hour = date.getHours();
    const greeting = hour < 6 ? 'Buenas noches' : hour < 14 ? 'Buenos días' : hour < 21 ? 'Buenas tardes' : 'Buenas noches';
    $('#homeGreeting').replaceChildren(...(session.name ? [greeting + ',', make('span', '', session.name)] : [greeting]));
    paintClock();
    const today = calendarDate(date.getFullYear(), date.getMonth(), date.getDate());
    const special = [holidayName(today), specialDay(today)].filter(Boolean).map(text => make('p', 'home-special', text));
    listOrEmpty($('#homeToday'), [...special, ...dayRows(today)], 'Hoy no tienes nada apuntado.');

    // How much of today is done, as in a to-do list.
    const own = eventsOn(today), done = own.filter(item => isDone(item, today)).length, total = own.length;
    const percent = total ? Math.round(done / total * 100) : 0, google = googleEventsOn(dayKey(today)).length, count = total + google;
    $('#dayRing').style.setProperty('--p', percent);
    $('#dayPercent').textContent = percent + '%';
    $('#dayDone').textContent = total ? done + ' de ' + total + (total === 1 ? ' hecha' : ' hechas') : 'Día libre';
    $('#dayLeft').textContent = !total ? 'Nada pendiente hoy.' : done === total ? '¡Todo hecho!' : (total - done === 1 ? 'Queda 1.' : 'Quedan ' + (total - done) + '.');
    $('#dayProgress').setAttribute('aria-label', 'Hoy: ' + $('#dayDone').textContent + '. ' + $('#dayLeft').textContent + ' Abrir el calendario.');
    $('#chipToday').textContent = count === 1 ? '1 evento hoy' : count + ' eventos hoy';

    const next = [];
    for(let step = 1; step <= 30 && next.length < 6; step++){
      const day = calendarDate(today.getFullYear(), today.getMonth(), today.getDate() + step);
      const items = [...eventsOn(day).map(item => ({text:item.event.label, kind:eventKind(item.event), time:item.event.time, daily:eventRepeat(item.event) === 'day'})),
        ...googleEventsOn(dayKey(day)).map(item => ({text:item.title, kind:'google', time:item.time}))];
      for(const item of items){
        if(item.daily || next.length >= 6) continue;
        const row = make('button', 'next-row kind-' + item.kind);
        row.type = 'button';
        row.append(make('span', 'next-date', step === 1 ? 'Mañana' : WEEKDAYS[day.getDay()].slice(0, 3) + ' ' + day.getDate()), make('span', 'next-label', item.text), make('span', 'next-time', item.time || ''));
        row.onclick = () => openCalendarOn(day);
        next.push(row);
      }
    }
    listOrEmpty($('#homeNext'), next, 'Nada en los próximos treinta días.');

    const recent = activeNotes().slice(0, 3).map(note => {
      const row = make('button', 'home-note');
      row.type = 'button';
      row.append(make('strong', '', noteTitle(note)), make('span', '', noteSnippet(note)));
      row.onclick = () => { goTo('notas'); showNote(note.id); };
      return row;
    });
    const create = make('button', 'link', 'Escribir una nota');
    create.type = 'button';
    create.onclick = () => { goTo('notas'); createNote(); };
    $('#homeNotes').replaceChildren(...recent, create);

    const book = libraryBooks.findLast(item => bookStatus(item) === 'reading');
    if(book){
      const button = make('button', 'home-book');
      button.type = 'button';
      const info = make('span', 'home-book-info');
      info.append(make('strong', '', book.title), make('span', '', book.author));
      if(book.pages){
        const bar = make('progress');
        bar.max = book.pages;
        bar.value = book.page || 0;
        bar.setAttribute('aria-label', 'Progreso de lectura');
        info.append(bar, make('span', '', 'Página ' + (book.page || 0) + ' de ' + book.pages));
      }
      button.append(book3d(book), info);
      button.onclick = () => openBook(book);
      $('#homeReading').replaceChildren(button);
    } else {
      const find = make('button', 'link', 'Buscar una lectura');
      find.type = 'button';
      find.onclick = () => { goTo('libros'); $('#bookQuery').focus(); };
      $('#homeReading').replaceChildren(make('p', 'empty', 'No tienes ningún libro empezado.'), find);
    }
    const read = booksReadThisYear();
    $('#homeReading').append(make('p', 'home-goal', 'Este año: ' + read + ' de ' + goal() + ' libros'));
    $('#chipBooks').textContent = read + ' de ' + goal() + ' libros';
  }
  // The clock moves on its own, once a minute, only while the home page is on screen.
  const timeFormat = new Intl.DateTimeFormat('es-ES', {hour:'2-digit', minute:'2-digit'});
  function paintClock(){
    const date = new Date();
    const clock = $('#clockTime');
    clock.textContent = timeFormat.format(date);
    clock.dateTime = date.toISOString().slice(0, 16);
    $('#clockDate').textContent = capitalize(WEEKDAYS[date.getDay()]) + ', ' + date.getDate() + ' de ' + MONTHS[date.getMonth()] + ' de ' + date.getFullYear();
  }
  let tick;
  function schedule(){
    clearTimeout(tick);
    if(currentScreen !== 'inicio' || document.hidden) return;
    tick = setTimeout(() => {
      const before = $('#clockDate').textContent;
      paintClock();
      if($('#clockDate').textContent !== before) renderHome(); // A new day starts.
      schedule();
    }, 60000 - Date.now() % 60000 + 50);
  }
  on('screen', schedule);
  document.addEventListener('visibilitychange', schedule);
  $('#tearOff').onclick = $('#dayProgress').onclick = () => openCalendarOn(new Date());
  $('#quickAdd').onsubmit = event => {
    event.preventDefault();
    const field = $('#quickText'), text = field.value.trim();
    if(!text) return;
    // «17:30 Dentista» is saved with its time.
    const match = text.match(/^([01]?\d|2[0-3])[:.]([0-5]\d)\s+(.+)$/);
    const label = match ? match[3] : text, birthday = isBirthdayTitle(label);
    if(addEvent(new Date(), {label, time:match ? match[1].padStart(2, '0') + ':' + match[2] : '', color:birthday ? 'birthday' : 'pink', birthday, repeat:birthday ? 'year' : 'none'})) field.value = '';
  };
  for(const name of ['screen', 'data', 'events', 'notes', 'books', 'google']) on(name, renderHome);
  document.addEventListener('visibilitychange', () => { if(!document.hidden) renderHome(); });
})();
