/* Read-only Google Calendar integration. */
let googleEventsOn = () => [];
(() => {
  const clientId = '1076956380277-pvoilisun526ahvltflo9p6sc8sumoaa.apps.googleusercontent.com';
  const scope = 'https://www.googleapis.com/auth/calendar.events.readonly';
  const connect = $('#connectGoogleCalendar'), disconnect = $('#disconnectGoogleCalendar');
  const settings = $('#calendarSettings'), showEvents = $('#showGoogleCalendarEvents');
  const status = $('#googleCalendarStatus');
  showEvents.checked = loadData('showGoogleCalendarEvents', true);
  $('#openCalendarSettings').onclick = () => { initialize(); settings.showModal(); };
  showEvents.onchange = () => { storeData('showGoogleCalendarEvents', showEvents.checked); redraw(); };
  const dayFormat = new Intl.DateTimeFormat('es-ES', { hour:'2-digit', minute:'2-digit' });
  let token = '';
  let tokenClient;
  let initializing = false;
  let authorizing = false;
  let activeRequest;
  let requestedMonth;
  let eventsByDay = new Map();
  googleEventsOn = key => (showEvents.checked && eventsByDay.get(key)) || [];
  function redraw() { emit('google'); renderCalendarScreen(); }
  on('month', month => { if (token && requestedMonth !== month) void loadMonth(); });
  on('screen', name => { if (name === 'acceso') clearConnection(); });
  function dateOnly(value) {
    const [year, month, day] = value.split('-').map(Number);
    return new Date(year, month - 1, day);
  }
  function addEvent(index, item, first, after) {
    if (!item.start || !item.end || item.status === 'cancelled') return;
    const start = item.start.date ? dateOnly(item.start.date) : new Date(item.start.dateTime);
    const end = item.end.date ? dateOnly(item.end.date) : new Date(item.end.dateTime);
    if (!Number.isFinite(+start) || !Number.isFinite(+end)) return;
    const startDay = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    const last = Math.min(+after, Math.max(+end, +start + 1));
    const day = new Date(Math.max(+first, +startDay));
    while (+day < last) {
      const key = day.getFullYear() + '-' + day.getMonth() + '-' + day.getDate();
      const entries = index.get(key) ?? [];
      entries.push({title:item.summary || 'Evento sin título', birthday:item.eventType === 'birthday' || isBirthdayTitle(item.summary), time:item.start.date ? 'Todo el día' : +day === +startDay ? dayFormat.format(start) : 'En curso'});
      index.set(key, entries);
      day.setDate(day.getDate() + 1);
    }
  }
  async function loadMonth() {
    if (!token) return;
    activeRequest?.abort();
    const request = new AbortController();
    activeRequest = request;
    requestedMonth = curYear + '-' + curMonth;
    const first = new Date(curYear, curMonth, -6);
    const after = new Date(curYear, curMonth + 1, 8);
    const query = new URLSearchParams({timeMin:first.toISOString(), timeMax:after.toISOString(), singleEvents:'true', orderBy:'startTime', maxResults:'250', fields:'nextPageToken,items(summary,status,start,end,eventType)'});
    const index = new Map();
    status.textContent = 'Cargando eventos de Google Calendar…';
    try {
      do {
        const response = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events?' + query, {headers:{Authorization:'Bearer ' + token},signal:request.signal});
        if (response.status === 401) {
          if (activeRequest === request) clearConnection('La conexión caducó. Vuelve a conectar Google Calendar.');
          return;
        }
        if (!response.ok) throw new Error(String(response.status));
        const data = await response.json();
        for (const event of data.items ?? []) addEvent(index, event, first, after);
        if (!data.nextPageToken) break;
        query.set('pageToken', data.nextPageToken);
      } while (!request.signal.aborted);
      if (activeRequest !== request || request.signal.aborted) return;
      eventsByDay = index;
      status.textContent = 'Eventos de Google Calendar al día.';
      redraw();
    } catch (error) {
      if (request.signal.aborted) return;
      eventsByDay.clear();
      status.textContent = error.message === '403'
        ? 'Google Calendar no está disponible para esta conexión. Comprueba que la API esté activada y hayas concedido acceso.'
        : 'No se pudieron cargar los eventos. Vuelve a intentarlo desde los ajustes del calendario.';
      redraw();
    }
  }
  function clearConnection(message = '') {
    authorizing = false;
    activeRequest?.abort();
    token = '';
    requestedMonth = undefined;
    eventsByDay.clear();
    connect.disabled = false;
    connect.textContent = 'Conectar Google Calendar';
    disconnect.hidden = true;
    status.textContent = message;
    redraw();
  }
  function initialize() {
    if (tokenClient || initializing) return;
    initializing = true;
    connect.disabled = true;
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => {
      initializing = false;
      connect.disabled = false;
      status.textContent = '';
      const oauth = window.google.accounts.oauth2;
      tokenClient = oauth.initTokenClient({client_id:clientId, scope, include_granted_scopes:false, callback:response => {
        if (!authorizing) return;
        authorizing = false;
        connect.disabled = false;
        if (response.error || !oauth.hasGrantedAllScopes(response, scope)) {
          status.textContent = 'No se concedió acceso de lectura a Google Calendar.';
          return;
        }
        token = response.access_token;
        connect.textContent = 'Actualizar eventos de Google';
        disconnect.hidden = false;
        void loadMonth();
      }, error_callback:() => {
        authorizing = false;
        connect.disabled = false;
        status.textContent = 'No se completó la conexión con Google Calendar.';
      }});
    };
    script.onerror = () => {
      initializing = false;
      connect.disabled = false;
      script.remove();
      status.textContent = 'No se pudo cargar Google. Vuelve a intentarlo.';
    };
    document.head.append(script);
  }
  connect.onclick = () => {
    settings.close();
    if (token) { void loadMonth(); return; }
    if (!tokenClient) { status.textContent = 'Google se está cargando. Vuelve a pulsar en un momento.'; initialize(); return; }
    authorizing = true;
    connect.disabled = true;
    status.textContent = '';
    try { tokenClient.requestAccessToken({prompt:'select_account'}); }
    catch { clearConnection('No se pudo abrir la conexión con Google Calendar.'); }
  };
  disconnect.onclick = () => {
    clearConnection('Google Calendar se ha desconectado de esta sesión.');
    settings.close();
    connect.focus();
  };
})();
