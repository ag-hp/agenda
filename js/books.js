/* Library: catalogues, AI search, 3D books, stars and reading status. */
const BOOK_STATUS = {want:'Quiero leer', reading:'Leyendo', read:'Leídos'};
function bookStatus(book){ return BOOK_STATUS[book.status] ? book.status : book.rating ? 'read' : 'want'; }
function booksReadThisYear(){
  const year = new Date().getFullYear();
  return libraryBooks.filter(book => bookStatus(book) === 'read' && book.finishedAt && new Date(book.finishedAt).getFullYear() === year).length;
}
function httpsUrl(value){
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

/* ---------- 3D book ---------- */
const COVER_SHADES = ['#B3245F', '#D94F86', '#8E1B4D', '#E07BA4', '#A8437A', '#C73772'];
function coverSources(book){
  const sources = [httpsUrl(book.coverUrl)];
  if(Number.isSafeInteger(book.cover) && book.cover > 0) sources.push('https://covers.openlibrary.org/b/id/' + book.cover + '-L.jpg?default=false');
  if(/^\d{13}$/.test(book.isbn)) sources.push('https://covers.openlibrary.org/b/isbn/' + book.isbn + '-L.jpg?default=false');
  return [...new Set(sources.filter(Boolean))];
}
function book3d(book){
  const shade = COVER_SHADES[[...book.title].reduce((sum, letter) => sum + letter.codePointAt(0), 0) % COVER_SHADES.length];
  const scene = make('span', 'book3d');
  scene.setAttribute('aria-hidden', 'true');
  scene.style.setProperty('--shade', shade);
  scene.style.setProperty('--thick', Math.round(Math.min(46, Math.max(22, (book.pages || 320) / 11))) + 'px');
  const body = make('span', 'b-body'), front = make('span', 'b-front'), spine = make('span', 'b-spine');
  front.append(make('span', 'b-title', book.title), make('span', 'b-author', book.author));
  spine.append(make('span', '', book.title));
  body.append(make('span', 'b-back'), make('span', 'b-pages'), make('span', 'b-top'), spine, front);
  scene.append(body);
  const sources = coverSources(book);
  const load = () => {
    const src = sources.shift();
    if(!src) return void findCover(book).then(found => { if(found){ sources.push(found); load(); } });
    const image = make('img');
    image.alt = '';
    image.loading = 'lazy';
    image.draggable = false;
    image.referrerPolicy = 'no-referrer';
    image.onload = () => { 
      if(image.naturalWidth <= 10) return image.onerror();
      // The book takes the shape of its cover, so nothing is cut, and its edge colours the spine.
      scene.style.setProperty('--ratio', Math.min(1.75, Math.max(1, image.naturalHeight / image.naturalWidth)));
      scene.style.setProperty('--art', 'url(' + JSON.stringify(src) + ')');
      scene.classList.add('has-cover');
      image.classList.add('ready');
    };
    image.onerror = () => { image.remove(); load(); };
    image.src = src;
    front.append(image);
  };
  load();
  return scene;
}
// A book saved without a cover looks for its own in the catalogues, one at a time.
const foundCovers = new Map(Object.entries(loadData('foundCovers', {})));
let coverQueue = Promise.resolve();
function findCover(book){
  const owned = ownedBook(book);
  if(!owned || !book.author || book.author === 'Autoría desconocida') return Promise.resolve('');
  const id = signature(book);
  if(foundCovers.has(id)) return Promise.resolve(foundCovers.get(id));
  return coverQueue = coverQueue.then(async () => {
    if(foundCovers.has(id)) return foundCovers.get(id);
    const query = {term:book.title + ' ' + book.author, filters:{}, page:1};
    let found = '', failed = false;
    for(const search of [searchApple, searchOpenLibrary]){
      try {
        const {books} = await search({...query, signal:AbortSignal.timeout(9000)});
        found = books.filter(item => signature(item) === id).flatMap(coverSources)[0] ?? '';
      } catch { failed = true; }
      if(found) break;
    }
    if(found || !failed) foundCovers.set(id, found);
    if(found) storeLocal('foundCovers', Object.fromEntries([...foundCovers].filter(([, url]) => url)));
    return found;
  });
}
// Drag the book in its page to turn it around.
function makeTurnable(scene){
  const body = $('.b-body', scene);
  let angle = 31, tilt = 4, start;
  const paint = () => { body.style.transform = 'rotateX(' + tilt + 'deg) rotateY(' + angle + 'deg)'; };
  scene.classList.add('turnable');
  scene.onpointerdown = event => { start = {x:event.clientX, y:event.clientY, angle, tilt}; scene.setPointerCapture(event.pointerId); scene.classList.add('turning'); };
  scene.onpointermove = event => {
    if(!start) return;
    angle = start.angle + (event.clientX - start.x) * .6;
    tilt = Math.max(-35, Math.min(35, start.tilt - (event.clientY - start.y) * .3));
    paint();
  };
  scene.onpointerup = scene.onpointercancel = () => { start = null; scene.classList.remove('turning'); };
  paint();
}

/* ---------- stars ---------- */
function starRating(book, onrate){
  const box = make('span', 'stars');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Valoración de ' + book.title);
  const rating = Number(book.rating) || 0;
  const paint = value => [...box.children].forEach((star, index) => star.classList.toggle('on', index < value));
  for(let value = 1; value <= 5; value++){
    const star = make('button', '', '★');
    star.type = 'button';
    star.setAttribute('aria-label', value === 1 ? '1 estrella' : value + ' estrellas');
    star.setAttribute('aria-pressed', String(value === rating));
    star.onpointerenter = event => { if(event.pointerType === 'mouse') paint(value); };
    star.onclick = event => { event.stopPropagation(); onrate(value === rating ? null : value); };
    box.append(star);
  }
  box.onpointerleave = () => paint(rating);
  paint(rating);
  return box;
}

/* ---------- collection ---------- */
function ownedBook(book){ return libraryBooks.find(item => item.key === book.key || (book.signature && signature(item) === book.signature)); }
function saveBooks(next){
  if(!storeData('books', next)) return false;
  libraryBooks = next;
  emit('books');
  return true;
}
// Adds the book when it is new and applies the changes.
function updateBook(book, changes){
  const owned = ownedBook(book);
  const {signature:_, score:__, ai:___, ...data} = owned ?? {...book, addedAt:Date.now(), rating:null, comment:''};
  const saved = {...data, status:bookStatus(data), ...changes};
  if(saved.status === 'read' && bookStatus(owned ?? {}) !== 'read') saved.finishedAt = Date.now();
  if(saved.status === 'reading') saved.startedAt ??= Date.now();
  const next = owned ? libraryBooks.map(item => item === owned ? saved : item) : [...libraryBooks, saved];
  if(!saveBooks(next)) return null;
  if(!owned) toast('«' + book.title + '» está en Mis libros.');
  return saved;
}
function rateBook(book, rating){
  const owned = ownedBook(book);
  return updateBook(book, {rating, ...(rating && bookStatus(owned ?? {}) !== 'reading' ? {status:'read'} : {})});
}

let bookTab = 'all';
function bookItem(book){
  const owned = ownedBook(book), shown = owned ?? book;
  const item = make('article', 'shelf-item');
  const open = make('button', 'shelf-book');
  open.type = 'button';
  open.setAttribute('aria-label', 'Abrir la ficha de ' + shown.title);
  open.append(book3d(shown));
  open.onclick = () => openBook(shown);
  const board = make('div', 'shelf-label');
  board.append(starRating(shown, rating => rateBook(shown, rating)), make('strong', '', shown.title), make('span', '', shown.author));
  const note = book.preorder ? 'Preventa' : book.ai ? 'Encontrado por la IA' : '';
  if(note) board.append(make('span', 'shelf-note', note));
  item.append(open, board);
  return item;
}
function renderGallery(){
  if(currentScreen !== 'libros') return;
  const tabs = {all:'Todos', ...BOOK_STATUS};
  $('#bookTabs').replaceChildren(...Object.entries(tabs).map(([value, label]) => {
    const total = value === 'all' ? libraryBooks.length : libraryBooks.filter(book => bookStatus(book) === value).length;
    const button = make('button', '', label + ' ' + total);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(value === bookTab));
    button.onclick = () => { bookTab = value; renderGallery(); };
    return button;
  }));
  const compare = {
    added:(a, b) => (b.addedAt || 0) - (a.addedAt || 0),
    rating:(a, b) => (b.rating || 0) - (a.rating || 0),
    title:(a, b) => a.title.localeCompare(b.title, 'es'),
    author:(a, b) => (a.author || '').localeCompare(b.author || '', 'es'),
  }[$('#bookSort').value];
  const shown = libraryBooks.filter(book => bookTab === 'all' || bookStatus(book) === bookTab).reverse().sort(compare);
  $('#bookGallery').replaceChildren(...(shown.length ? shown.map(bookItem)
    : [make('p', 'empty', libraryBooks.length ? 'No hay libros en este estado.' : 'Tu estantería está vacía. Busca un libro y ponle estrellas para guardarlo.')]));
  const goal = loadData('bookGoal', 12), read = booksReadThisYear();
  $('#goalButton').textContent = read + ' de ' + goal + ' libros este año';
  $('#goalButton').style.setProperty('--done', Math.min(100, read / goal * 100) + '%');
}
$('#bookSort').onchange = renderGallery;
$('#goalButton').onclick = async () => {
  const value = Number(await ask({title:'¿Cuántos libros quieres leer este año?', input:String(loadData('bookGoal', 12)), ok:'Guardar'}));
  if(Number.isInteger(value) && value > 0 && value <= 1000 && storeData('bookGoal', value)) renderGallery();
};

/* ---------- book page ---------- */
const bookDialog = $('#bookDialog');
$('.dialog-close', bookDialog).onclick = () => bookDialog.close();
function openBook(book){
  const owned = ownedBook(book), shown = owned ?? book;
  const scene = book3d(shown);
  makeTurnable(scene);
  const info = make('div', 'book-info');
  const title = make('h2', '', shown.title);
  title.id = 'bookDialogTitle';
  info.append(title, make('p', 'book-author', shown.author));
  const facts = [shown.year, shown.pages && shown.pages + ' páginas', shown.isbn && 'ISBN ' + shown.isbn].filter(Boolean).join(', ');
  if(facts) info.append(make('p', 'book-facts', facts));
  const reopen = saved => { if(saved) openBook(saved); };
  info.append(starRating(shown, rating => reopen(rateBook(shown, rating))));

  const states = make('div', 'book-states');
  states.setAttribute('role', 'group');
  states.setAttribute('aria-label', 'Estado de lectura');
  for(const [value, label] of Object.entries(BOOK_STATUS)){
    const button = make('button', '', value === 'read' ? 'Leído' : label);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(Boolean(owned) && bookStatus(owned) === value));
    button.onclick = () => reopen(updateBook(shown, {status:value}));
    states.append(button);
  }
  info.append(states);

  if(owned){
    const form = make('form', 'book-review');
    if(bookStatus(owned) === 'reading'){
      const pages = make('div', 'two');
      for(const [name, label] of [['page', 'Voy por la página'], ['pages', 'Total de páginas']]){
        const field = make('label', '', label), input = make('input');
        Object.assign(input, {type:'number', min:0, max:20000, name, value:owned[name] ?? ''});
        field.append(input);
        pages.append(field);
      }
      form.append(pages);
    }
    const label = make('label', '', 'Mi comentario'), comment = make('textarea');
    Object.assign(comment, {name:'comment', rows:3, maxLength:1000, value:owned.comment ?? ''});
    label.append(comment);
    const actions = make('div', 'row-end'), remove = make('button', 'link danger', 'Quitar de mis libros'), save = make('button', 'btn', 'Guardar');
    remove.type = 'button';
    remove.onclick = async () => {
      if(!await ask({title:'¿Quitar «' + owned.title + '»?', message:'Se borrarán también tu valoración y tu comentario.', ok:'Quitar', danger:true})) return;
      if(saveBooks(libraryBooks.filter(item => item.key !== owned.key))) bookDialog.close();
    };
    actions.append(remove, save);
    form.append(label, actions);
    form.onsubmit = event => {
      event.preventDefault();
      const changes = {comment:comment.value.trim()}, fields = form.elements;
      if(fields.page){
        changes.pages = Number(fields.pages.value) || undefined;
        changes.page = Math.min(Number(fields.page.value) || 0, changes.pages ?? Infinity);
        if(changes.pages && changes.page === changes.pages) changes.status = 'read';
      }
      const saved = updateBook(owned, changes);
      if(!saved) return;
      bookDialog.close();
      toast(changes.status === 'read' ? '¡Libro terminado!' : 'Cambios guardados.');
    };
    info.append(form);
  }
  if(shown.description) info.append(make('p', 'book-description', shown.description));
  const url = httpsUrl(shown.url);
  if(url){
    const link = make('a', 'link', 'Ver en ' + (shown.source || 'la web'));
    Object.assign(link, {href:url, target:'_blank', rel:'noopener noreferrer'});
    info.append(link);
  }
  $('#bookDialogBody').replaceChildren(scene, info);
  if(!bookDialog.open) bookDialog.showModal();
}

/* ---------- catalogues ---------- */
function signature(book){
  const title = normalizeText(String(book.title).split(/[:(\[]/)[0]);
  const author = normalizeText(String(book.author ?? '').split(/[,;&]| y /)[0]).split(' ').filter(word => word.length > 1);
  return title + '|' + (author.at(-1) ?? '');
}
function plainText(html){ return new DOMParser().parseFromString(html ?? '', 'text/html').body.textContent.trim().slice(0, 900); }
async function getJson(url, signal){
  const response = await fetch(url, {signal});
  if(!response.ok) throw new Error(String(response.status));
  return response.json();
}
const APPLE_GENRES = {
  manga:/manga|c[oó]mic|graphic/i, fantasy:/fantas/i, romance:/rom[aá]n/i, mystery:/myster|misterio|thriller|suspense|crime|polic/i,
  scifi:/sci-fi|science fiction|ciencia ficci/i, adventure:/adventure|aventura/i, classics:/classic|cl[aá]sic/i, nonfiction:/non-?fiction|no ficci|biograf|biograph|histor|ciencia|science|psicolog|salud/i,
};
const APPLE_AGES = {children:/infantil|children|kids/i, teen:/j[oó]ven|juvenil|young adult/i, adult:null};

async function searchApple({term, filters, signal}){
  if(filters.age === 'adult') return {books:[], more:false};
  const text = term || bookCategories[filters.category]?.label || (filters.age && bookAges[filters.age].label);
  if(!text) return {books:[], more:false};
  // Apple ignores the offset, so everything comes in one request.
  const params = new URLSearchParams({term:text, media:'ebook', country:'es', lang:'es_es', limit:200});
  const data = await getJson('https://itunes.apple.com/search?' + params, signal);
  const results = data.results ?? [];
  const books = results.filter(item => {
    const genres = (item.genres ?? []).join(' ');
    return item.trackName && (!filters.category || APPLE_GENRES[filters.category].test(genres)) && (!filters.age || APPLE_AGES[filters.age].test(genres));
  }).map(item => ({
    key:'apple:' + item.trackId, title:item.trackName, author:item.artistName || 'Autoría desconocida',
    coverUrl:item.artworkUrl100?.replace(/\/\d+x\d+bb\./, '/600x900bb.'), description:plainText(item.description),
    year:item.releaseDate ? new Date(item.releaseDate).getFullYear() : undefined, source:'Apple Books', url:item.trackViewUrl,
  }));
  return {books, more:false};
}
async function searchOpenLibrary({term, filters, page, signal}){
  const limit = 40;
  const subjects = list => '(' + list.map(subject => 'subject:' + JSON.stringify(subject)).join(' OR ') + ')';
  const isbn = term.replace(/[\s-]/g, '');
  const text = /^(97[89])?\d{9}[\dX]$/i.test(isbn) ? 'isbn:' + isbn : term.replace(/[:()[\]{}"^~*?\\/]/g, ' ').trim();
  const clauses = [text, bookCategories[filters.category] && subjects(bookCategories[filters.category].subjects), bookAges[filters.age] && subjects(bookAges[filters.age].subjects)].filter(Boolean);
  if(!clauses.length) return {books:[], more:false};
  const params = new URLSearchParams({q:clauses.join(' AND '), limit, page, lang:'es',
    fields:'key,title,author_name,cover_i,first_publish_year,number_of_pages_median,editions,editions.title,editions.cover_i,editions.isbn'});
  if(!text) params.set('sort', 'readinglog');
  const data = await getJson('https://openlibrary.org/search.json?' + params, signal);
  const books = (data.docs ?? []).filter(item => item.title && item.key).map(item => {
    const edition = item.editions?.docs?.[0], key = item.key.split('/').pop();
    return {
      key, title:edition?.title ?? item.title, author:item.author_name?.slice(0, 3).join(', ') || 'Autoría desconocida',
      cover:edition?.cover_i > 0 ? edition.cover_i : item.cover_i, isbn:edition?.isbn?.find(value => /^97[89]\d{10}$/.test(value)),
      year:item.first_publish_year, pages:item.number_of_pages_median, source:'Open Library', url:'https://openlibrary.org/works/' + key,
    };
  });
  return {books, more:page * limit < (data.numFound ?? 0)};
}
let googleBooksFull = false;
async function searchGoogle({term, filters, page, signal}){
  if(googleBooksFull || !term || filters.category || filters.age) return {books:[], more:false};
  const limit = 40, params = new URLSearchParams({q:term, maxResults:limit, startIndex:(page - 1) * limit, printType:'books'});
  const response = await fetch('https://www.googleapis.com/books/v1/volumes?' + params, {signal});
  // The free quota is shared and often runs out; the other catalogues cover it.
  if(response.status === 429 || response.status === 403){ googleBooksFull = true; return {books:[], more:false}; }
  if(!response.ok) throw new Error(String(response.status));
  const data = await response.json();
  const books = (data.items ?? []).filter(item => item.volumeInfo?.title).map(({id, volumeInfo:info}) => ({
    key:'google:' + id, title:info.title, author:info.authors?.slice(0, 3).join(', ') || 'Autoría desconocida',
    coverUrl:info.imageLinks?.thumbnail?.replace('http:', 'https:').replace('&edge=curl', ''), description:plainText(info.description),
    isbn:info.industryIdentifiers?.find(item => item.type === 'ISBN_13')?.identifier, year:parseInt(info.publishedDate) || undefined,
    pages:info.pageCount || undefined, source:'Google Books', url:'https://books.google.es/books?id=' + encodeURIComponent(id),
  }));
  return {books, more:(data.items?.length ?? 0) === limit && page < 5};
}
async function searchGutenberg({term, filters, page, signal}){
  if(!term || filters.category || filters.age) return {books:[], more:false};
  const data = await getJson('https://gutendex.com/books/?' + new URLSearchParams({search:term, page}), signal);
  return {more:Boolean(data.next), books:(data.results ?? []).filter(item => item.title).map(item => ({
    key:'gutenberg:' + item.id, title:item.title, author:item.authors?.slice(0, 3).map(author => author.name).join('; ') || 'Autoría desconocida',
    coverUrl:item.formats?.['image/jpeg'], source:'Project Gutenberg', url:'https://www.gutenberg.org/ebooks/' + item.id,
  }))};
}

/* ---------- search ---------- */
let search, searchTimer, bookFilters = {category:'', age:''};
const bookQuery = $('#bookQuery'), searchStatus = $('#bookSearchStatus'), aiStatus = $('#bookAiStatus'), moreBooks = $('#bookMore');

function relevance(book, term){
  if(!term) return book.cover || book.coverUrl ? 1 : 0;
  const query = normalizeText(term), title = normalizeText(book.title), author = normalizeText(book.author);
  const words = query.split(' '), all = title + ' ' + author;
  let score = words.filter(word => all.includes(word)).length / words.length * 50;
  if(title === query) score += 40; else if(title.startsWith(query)) score += 25; else if(title.includes(query)) score += 12;
  if(author === query) score += 30;
  if(book.cover || book.coverUrl) score += 8;
  if(/^(resumen|summary|gu[ií]a de|an[aá]lisis|an[aá]lise|study guide)/i.test(book.title)) score -= 45;
  return score;
}
function collect(state, books, ai = false){
  for(const item of books){
    const book = {...item, signature:signature(item), ai};
    const known = state.books.get(book.signature);
    if(known){
      // The same book in two catalogues: keep one and fill its gaps.
      if(ai && !known.ai) known.score += 60 - state.aiCount++;
      for(const [key, value] of Object.entries(book)) if(!known[key] && value) known[key] = value;
      continue;
    }
    book.score = relevance(book, state.term) + (ai ? 60 - state.aiCount++ : 0);
    state.books.set(book.signature, book);
  }
  renderResults(state);
}
function renderResults(state){
  if(search !== state) return;
  const sorted = [...state.books.values()].sort((a, b) => b.score - a.score);
  // Books already on the shelf are reused, so their covers do not start loading again.
  const nodes = sorted.map(book => {
    const look = JSON.stringify([ownedBook(book)?.rating, book.ai, coverSources(book)[0]]);
    const drawn = state.nodes.get(book);
    if(drawn?.look === look) return drawn.node;
    const node = bookItem(book);
    state.nodes.set(book, {look, node});
    return node;
  });
  $('#bookResults').replaceChildren(...nodes);
  $('#bookFoundTitle').textContent = sorted.length ? 'Resultados: ' + sorted.length + (sorted.length === 1 ? ' libro' : ' libros') : 'Resultados';
}
async function loadCatalogues(state){
  if(state.loading || state.signal.aborted) return;
  state.loading = true;
  moreBooks.hidden = true;
  searchStatus.textContent = 'Buscando en los catálogos…';
  let failures = 0;
  // Each catalogue has its own time limit, so a slow one never holds back the rest.
  await Promise.all(state.catalogues.filter(item => !item.done).map(async item => {
    try {
      const result = await item.run({...state, page:item.page, signal:AbortSignal.any([state.signal, AbortSignal.timeout(item.time)])});
      item.page++;
      item.done = !result.more;
      if(search === state) collect(state, result.books);
    } catch {
      failures++;
      item.done = ++item.failed > 1;
    }
  }));
  state.loading = false;
  if(search !== state) return;
  const total = state.books.size;
  searchStatus.textContent = total ? '' : failures > 1 ? 'Los catálogos no responden. Comprueba la conexión y vuelve a buscar.'
    : state.aiRunning ? '' : 'No hay resultados. Prueba con menos palabras, busca con IA o añade el libro a mano.';
  moreBooks.hidden = !total || state.catalogues.every(item => item.done);
}
function closeSearch(){
  clearTimeout(searchTimer);
  search?.controller.abort();
  search = undefined;
  $('#bookFound').hidden = true;
  $('#bookResults').replaceChildren();
  searchStatus.textContent = aiStatus.textContent = '';
}
function startSearch(){
  const term = bookQuery.value.trim(), filters = {...bookFilters};
  closeSearch();
  if(term.length < 2 && !filters.category && !filters.age) return;
  const controller = new AbortController();
  search = {term, filters, controller, signal:controller.signal, books:new Map(), nodes:new Map(), aiCount:0, catalogues:
    [[searchApple, 12000], [searchOpenLibrary, 20000], [searchGoogle, 10000], [searchGutenberg, 8000]]
      .map(([run, time]) => ({run, time, page:1, done:false, failed:0}))};
  $('#bookFound').hidden = false;
  collect(search, searchFeatured(term, filters));
  void loadCatalogues(search);
}
function searchFeatured(term, filters){
  const words = normalizeText(term).split(' ');
  return [...verifiedBooks, ...featuredBooks].filter(book =>
    (!filters.category || book.categories.includes(filters.category)) && (!filters.age || book.age === filters.age) &&
    (!term || words.every(word => normalizeText(book.title + ' ' + book.author + ' ' + book.key.slice(5)).split(' ').some(token => token.startsWith(word)))));
}
async function askAI(state){
  if(state.aiRunning || state.term.length < 2) return;
  state.aiRunning = true;
  aiStatus.textContent = 'La IA está buscando en librerías, editoriales y bibliotecas. Puede tardar un minuto.';
  try {
    const found = await searchBooksWithAI(state.term, state.filters, AbortSignal.any([state.signal, AbortSignal.timeout(100000)]));
    if(search !== state) return;
    const books = found.filter(item => typeof item.title === 'string' && item.title.trim()).map(item => {
      const url = httpsUrl(item.url), isbn = /^97[89]\d{10}$/.test(item.isbn) ? item.isbn : undefined;
      const host = url && new URL(url).hostname.replace(/^www\./, '');
      return {
        key:isbn ? 'isbn:' + isbn : url ? 'web:' + url : 'ia:' + signature(item), isbn, title:item.title, author:item.author || 'Autoría desconocida',
        year:Number.isInteger(item.year) ? item.year : undefined, preorder:item.preorder === true, coverUrl:httpsUrl(item.coverUrl) ?? undefined,
        cover:Number.isSafeInteger(item.cover) ? item.cover : undefined, url:url ?? undefined, source:host === 'casadellibro.com' ? 'Casa del Libro' : host,
      };
    });
    collect(state, books, true);
    aiStatus.textContent = books.length ? '' : 'La IA no encontró libros que coincidan. Prueba a describirlo de otra forma.';
    if(books.length) searchStatus.textContent = '';
  } catch(error) {
    if(search !== state) return;
    aiStatus.textContent = {
      account:'Para buscar con IA, inicia sesión en Cuenta. Estos resultados vienen de los catálogos.',
      limit:'Has llegado al límite de búsquedas con IA de hoy. Los catálogos siguen disponibles.',
      disabled:'La búsqueda con IA no está activada en el servidor. Los catálogos siguen disponibles.',
    }[error.message] ?? 'La IA no ha respondido. Vuelve a pulsar Buscar con IA para reintentarlo.';
  } finally { state.aiRunning = false; }
}
bookQuery.addEventListener('input', () => {
  clearTimeout(searchTimer);
  if(!bookQuery.value.trim()) startSearch();
  else searchTimer = setTimeout(startSearch, 550);
});
$('#bookSearch').onsubmit = event => {
  event.preventDefault();
  const term = bookQuery.value.trim();
  if(!term){ bookQuery.focus(); return; }
  if(search?.term !== term) startSearch();
  if(search) void askAI(search);
};
moreBooks.onclick = () => { if(search) void loadCatalogues(search); };
$('#closeResults').onclick = () => { bookQuery.value = ''; setFilters({category:'', age:''}); };

/* ---------- filters ---------- */
function setFilters(next){
  bookFilters = next;
  for(const button of $('#bookCategories').children) button.setAttribute('aria-pressed', String(button.dataset.category === next.category));
  $('#bookAge').value = next.age;
  startSearch();
}
for(const [value, {label}] of Object.entries(bookCategories)){
  const button = make('button', '', label);
  button.type = 'button';
  button.dataset.category = value;
  button.setAttribute('aria-pressed', 'false');
  button.onclick = () => setFilters({...bookFilters, category:bookFilters.category === value ? '' : value});
  $('#bookCategories').append(button);
}
$('#bookAge').add(new Option('Todas', ''));
for(const [value, {label}] of Object.entries(bookAges)) $('#bookAge').add(new Option(label, value));
$('#bookAge').onchange = event => setFilters({...bookFilters, age:event.target.value});

$('#manualBook').onclick = () => {
  const form = $('#manualForm');
  form.reset();
  form.elements.title.value = bookQuery.value.trim();
  $('#manualDialog').showModal();
};
$('#manualForm').onsubmit = event => {
  event.preventDefault();
  const fields = event.target.elements, title = fields.title.value.trim();
  if(!title) return;
  const saved = updateBook({
    key:'mano:' + newId(), title, author:fields.author.value.trim() || 'Autoría desconocida',
    pages:Number(fields.pages.value) || undefined, coverUrl:httpsUrl(fields.coverUrl.value) ?? undefined,
  }, {});
  if(saved) $('#manualDialog').close();
};

function renderBooks(){ renderGallery(); if(search) renderResults(search); }
on('books', renderBooks);
on('screen', name => { if(name === 'libros') renderBooks(); });
on('data', () => {
  if(session.mode === 'none'){ bookQuery.value = ''; closeSearch(); }
  renderBooks();
});
