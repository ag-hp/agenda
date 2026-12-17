// Run with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const Sync = require('../js/sync.js');

// Imitates the agenda_data table. Like Postgres, it returns object keys in another order.
function server({versions = true, random = Math.random, failures = 0} = {}){
  const rows = new Map();
  let clock = 1;
  const reorder = value => Array.isArray(value) ? value.map(reorder) : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().reverse().map(key => [key, reorder(value[key])])) : value;
  const state = {
    rows, online:true, failures,
    payload:name => reorder(Sync.clone(rows.get(name)?.payload)),
    put(name, payload){ rows.set(name, {payload:Sync.clone(payload), xmin:String(clock++)}); },
  };
  const network = {data:null, error:{message:'TypeError: fetch failed', code:''}};
  state.client = {from:() => {
    const filters = {};
    let action = 'select', value, fields = '';
    const run = () => {
      if(!versions && ('xmin' in filters || fields.includes('xmin'))) return {data:null, error:{code:'42703'}};
      if(action === 'select') return {error:null, data:[...rows].filter(([name]) => !filters.collection || name === filters.collection)
        .map(([collection, row]) => ({collection, payload:state.payload(collection), xmin:row.xmin}))};
      if(action === 'insert' && rows.has(value.collection)) return {data:null, error:{code:'23505'}};
      if(action !== 'update'){ state.put(value.collection, value.payload); return {data:null, error:null}; }
      if(rows.get(filters.collection)?.xmin !== filters.xmin) return {data:[], error:null};
      state.put(filters.collection, value.payload);
      return {data:[{xmin:rows.get(filters.collection).xmin}], error:null};
    };
    const query = {
      select(list){ fields = list; return query; },
      eq(name, wanted){ filters[name] = wanted; return query; },
      insert(row){ action = 'insert'; value = Sync.clone(row); return query; },
      update(row){ action = 'update'; value = Sync.clone(row); return query; },
      upsert(row){ action = 'upsert'; value = Sync.clone(row); return query; },
      async then(done){
        await new Promise(resolve => setImmediate(resolve));
        if(!state.online || random() < state.failures / 2) return done(network);
        const result = run();
        await new Promise(resolve => setImmediate(resolve));
        done(random() < state.failures / 2 ? network : result); // Saved, but the answer gets lost.
      },
    };
    return query;
  }};
  return state;
}
function journal(){
  const entries = new Map();
  return {
    entries,
    save(owner, tab, patch){ patch ? entries.set(tab, JSON.stringify(patch)) : entries.delete(tab); },
    list:async () => [...entries].map(([tab, text]) => ({tab, patch:JSON.parse(text)})),
    remove:async entry => { entries.delete(entry.tab); },
  };
}
const device = (remote, log = journal(), more = {}) => Sync.create({client:remote.client, owner:'u', journal:log, retryAfter:1e6, ...more});
const note = (id, body, more) => ({id, title:body, body, ...more});
const bodies = remote => (remote.payload('notes') ?? []).map(item => item.body);

for(const versions of [true, false]) test('two devices keep both changes, row versions ' + versions, async () => {
  const remote = server({versions});
  remote.put('notes', [note(1, 'one'), note(2, 'two')]);
  const a = device(remote), b = device(remote);
  const inA = await a.open(), inB = await b.open();
  a.push('notes', [...inA.notes, note(10, 'from A')]);
  await a.flush();
  b.push('notes', [inB.notes[0], note(2, 'two edited'), note(11, 'from B')]);
  b.push('events', {'2026-11-17':[{id:'x', label:'Dentista'}]});
  assert.equal(await b.flush(), true);
  assert.deepEqual(bodies(remote).sort(), ['from A', 'from B', 'one', 'two edited']);
  assert.equal((await a.refresh()).notes.length, 4);
  assert.equal(remote.payload('events')['2026-11-17'][0].label, 'Dentista');
});
test('the same note edited on two devices keeps both texts', async () => {
  const remote = server();
  remote.put('notes', [note(1, 'original')]);
  const a = device(remote), b = device(remote);
  await a.open(); await b.open();
  a.push('notes', [note(1, 'text A')]); await a.flush();
  b.push('notes', [note(1, 'text B')]); await b.flush();
  assert.equal(bodies(remote).length, 2);
  assert.ok(bodies(remote).includes('text B') && bodies(remote).some(body => body.startsWith('text A')));
  b.push('notes', [note(1, 'text B2')]); await b.flush();
  assert.equal(bodies(remote).length, 2, 'no more copies while typing');
});
test('different fields of a note are combined', () => {
  const [merged, ...rest] = Sync.apply('notes', [note(1, 'new text', {pinned:false})], Sync.diff('notes', [note(1, 'text', {title:'t', pinned:false})], [note(1, 'text', {title:'t', pinned:true})]));
  assert.equal(merged.body, 'new text'); assert.equal(merged.pinned, true); assert.equal(rest.length, 0);
});
test('deleting a note does not discard an edit made elsewhere', () => {
  assert.equal(Sync.apply('notes', [note(1, 'edited')], Sync.diff('notes', [note(1, 'old')], [])).length, 1);
  assert.equal(Sync.apply('notes', [note(1, 'old')], Sync.diff('notes', [note(1, 'old')], [])).length, 0);
});
test('old data with repeated ids, missing ids and equal events is kept whole', () => {
  const notes = [note(1, 'a'), note(1, 'b'), {title:'no id'}, null], day = {'2026-0-1':[{label:'x'}, {label:'x'}]};
  assert.ok(Sync.same(Sync.apply('notes', notes, Sync.diff('notes', [], [note(9, 'c')])), [...notes, note(9, 'c')]));
  assert.ok(Sync.same(Sync.apply('events', day, Sync.diff('events', day, {...day, '2026-0-2':[{label:'y'}]}))['2026-0-1'], day['2026-0-1']));
});
test('repeating a saved change does nothing', () => {
  const before = {d:[{label:'a'}]}, after = {d:[{label:'a'}, {label:'b'}]}, change = Sync.diff('events', before, after);
  const once = Sync.apply('events', {d:[{label:'a'}, {label:'c'}]}, change);
  assert.equal(once.d.length, 3);
  assert.ok(Sync.same(Sync.apply('events', once, change), once));
});
test('changes made offline survive closing the page', async () => {
  const remote = server(), log = journal();
  remote.put('notes', [note(1, 'one')]);
  const a = device(remote, log);
  await a.open();
  remote.online = false;
  a.push('notes', [note(1, 'one'), note(2, 'offline')]);
  assert.equal(await a.flush(), false);
  a.stop();
  remote.put('notes', [note(1, 'one'), note(3, 'elsewhere')]);
  remote.online = true;
  const next = device(remote, log), data = await next.open();
  assert.equal(data.notes.length, 3);
  await next.flush();
  assert.equal(bodies(remote).length, 3);
  assert.equal(log.entries.size, 0);
});
test('unsent changes of the previous version are added', async () => {
  const remote = server();
  remote.put('notes', [note(1, 'one'), note(2, 'newer')]);
  remote.put('events', {d:[{label:'a'}]});
  const a = device(remote, journal(), {legacy:{notes:[note(1, 'one'), note(2, 'pending')], events:{d:[{label:'a'}, {label:'b'}]}}});
  await a.open(); await a.flush();
  assert.deepEqual(bodies(remote).sort(), ['newer', 'one', 'pending']);
  assert.equal(remote.payload('events').d.length, 2);
});
test('a copy is kept before another device removes something', async () => {
  const remote = server(), copies = [];
  remote.put('notes', [note(1, 'one')]);
  const a = device(remote, journal(), {keepCopy:async (data, reason) => copies.push([reason, data.notes.length])});
  await a.open();
  remote.put('notes', []);
  await a.refresh();
  assert.deepEqual(copies, [['daily', 1], ['update', 1]]);
});
test('characters the database rejects are removed', () => {
  assert.deepEqual(Sync.clone(['a\0b', '\ud83d', '😀']), ['ab', '�', '😀']);
});

// Several devices add notes, events and books at random with a failing network and sudden closes.
for(const versions of [true, false]) test('random use never loses anything, row versions ' + versions, async () => {
  for(let seed = 1; seed <= (versions ? 60 : 1); seed++){
    let state = seed;
    const random = () => (state = state * 48271 % 2147483647) / 2147483647;
    const remote = server({versions, random, failures:.3});
    const retry = async run => { for(;;) try { return await run(); } catch { /* Network failure. */ } };
    const expected = new Set();
    const logs = [journal(), journal(), journal()], devices = [];
    const start = async place => {
      devices[place]?.sync.stop();
      for(;;){
        const sync = device(remote, logs[place]);
        try { devices[place] = {sync, data:await sync.open()}; return; } catch { sync.stop(); }
      }
    };
    for(const place of logs.keys()) await start(place);
    for(let step = 0; step < 120; step++){
      const place = versions ? Math.floor(random() * 3) : 0, {sync, data} = devices[place], action = random(), text = 'r' + step;
      if(action < .3){ data.notes = [...data.notes, note(Sync.newRecordId(), text)]; sync.push('notes', data.notes); expected.add(text); }
      else if(action < .45){ const day = 'd' + Math.floor(random() * 3); data.events = {...data.events, [day]:[...(data.events[day] ?? []), {label:text}]}; sync.push('events', data.events); expected.add(text); }
      else if(action < .55){ data.books = [...data.books, {key:text, title:text}]; sync.push('books', data.books); expected.add(text); }
      else if(action < .7 && data.notes.length){
        const at = Math.floor(random() * data.notes.length);
        data.notes = data.notes.map((item, index) => index === at ? {...item, body:item.body + '+' + text} : item);
        sync.push('notes', data.notes); expected.add(text);
      } else if(action < .8) await sync.flush();
      else if(action < .9){ const fresh = await sync.refresh().catch(() => {}); if(fresh) devices[place].data = fresh; }
      else if(action < .95) await start(place);
      else remote.online = random() < .7 || !remote.online;
      if(action > .95) { /* Opening needs a connection. */ remote.online = true; }
    }
    remote.online = true;
    for(const {sync} of devices) while(!await sync.flush()) await retry(async () => {});
    const final = JSON.stringify([...remote.rows.values()]);
    for(const text of expected) assert.match(final, new RegExp(text + '(?!\\d)'), 'seed ' + seed + ' lost ' + text);
  }
});
