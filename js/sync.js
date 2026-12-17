/* Synchronization without losses. Only the records that changed are sent, and they are merged
   with what the account holds at that moment, so two devices never overwrite each other.
   Nothing here touches the page: tests/sync.test.js runs it in Node. */
const Sync = (() => {
  const COLLECTIONS = ['events', 'notes', 'books'];
  // Content that cannot be combined: when both sides change it, both versions are kept.
  const CONTENT = ['body', 'strokes', 'texts', 'stickies'];

  /* ---------- comparing ---------- */
  // Postgres rejects null characters and broken surrogate pairs; one would block every later save.
  function cleanValue(key, value){
    if(key === 'el') return undefined;
    if(typeof value !== 'string') return value;
    const text = value.includes('\0') ? value.replaceAll('\0', '') : value;
    return text.toWellFormed?.() ?? text;
  }
  const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value, cleanValue));
  const empty = collection => collection === 'events' ? {} : [];
  // Postgres returns object keys in another order, so texts cannot be compared directly.
  function same(a, b){
    if(a === b) return true;
    if(!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
    if(Array.isArray(a)) return a.length === b.length && a.every((item, index) => same(item, b[index]));
    for(const key of new Set([...Object.keys(a), ...Object.keys(b)])) if(!same(a[key], b[key])) return false;
    return true;
  }
  let lastId = 0;
  // Unique between devices, unlike «highest id plus one».
  function newRecordId(){
    lastId = Math.max(lastId + 1, Date.now() * 1000 + Math.floor(Math.random() * 1000));
    return lastId;
  }

  /* ---------- records ---------- */
  function index(collection, value){
    if(collection === 'events') return new Map(Object.entries(value ?? {}));
    const found = new Map();
    for(const item of Array.isArray(value) ? value : []){
      const name = JSON.stringify((collection === 'notes' ? item?.id : item?.key) ?? item);
      let key = name;
      for(let copy = 1; found.has(key); copy++) key = name + '#' + copy; // Repeated ids are kept too.
      found.set(key, item);
    }
    return found;
  }
  // {record:{from, to}}. A missing "from" is an addition and a missing "to", a deletion.
  function diff(collection, before, after){
    const old = index(collection, before), next = index(collection, after), changes = {};
    for(const key of new Set([...old.keys(), ...next.keys()])){
      const from = old.get(key), to = next.get(key);
      if(!same(from, to)) changes[key] = {from, to};
    }
    return changes;
  }
  function compose(first = {}, second = {}){
    const result = {};
    for(const collection of new Set([...Object.keys(first), ...Object.keys(second)])){
      const changes = {...first[collection]};
      for(const [key, change] of Object.entries(second[collection] ?? {})){
        const from = key in changes ? changes[key].from : change.from;
        if(same(from, change.to)) delete changes[key];
        else changes[key] = {from, to:change.to};
      }
      if(Object.keys(changes).length) result[collection] = changes;
    }
    return result;
  }

  /* ---------- merging ---------- */
  function mergeDay(from = [], to = [], remote = []){
    if(same(remote, from) || same(remote, to)) return to;
    const times = (list, item) => list.filter(other => same(other, item)).length;
    const result = [...remote];
    for(const item of from){
      if(times(result, item) > times(to, item)) result.splice(result.findIndex(other => same(other, item)), 1);
    }
    for(const item of to){
      if(times(to, item) > times(from, item) && times(result, item) < times(to, item)) result.push(item);
    }
    return result;
  }
  function mergeRecord(from = {}, to, remote){
    const merged = {};
    let conflict = false;
    for(const key of new Set([...Object.keys(remote), ...Object.keys(to)])){
      const mine = to[key], theirs = remote[key];
      if(same(from[key], mine)) merged[key] = theirs;
      else if(same(from[key], theirs) || same(mine, theirs)) merged[key] = mine;
      else if(key === 'updatedAt') merged[key] = Math.max(Number(mine) || 0, Number(theirs) || 0);
      else if(key === 'comment' && mine && theirs) merged[key] = theirs + '\n' + mine;
      else {
        merged[key] = mine;
        conflict ||= CONTENT.includes(key);
      }
      if(merged[key] === undefined) delete merged[key];
    }
    return {merged, conflict};
  }
  function apply(collection, remote, changes = {}){
    const records = index(collection, remote);
    const added = [];
    for(const [key, {from, to}] of Object.entries(changes)){
      const theirs = records.get(key);
      if(collection === 'events'){
        const day = mergeDay(from, to, theirs);
        if(day.length) records.set(key, day);
        else records.delete(key);
      } else if(to === undefined){
        // Something edited on another device survives a deletion made without seeing that edit.
        if(same(theirs, from)) records.delete(key);
      } else if(theirs === undefined || same(theirs, from)) records.set(key, to);
      else if(same(theirs, to)) continue;
      else if(collection === 'notes' && from === undefined){
        // Two different notes that received the same id.
        if(![...records.values()].some(item => same({...item, id:0}, {...to, id:0}))) added.push({...to, id:newRecordId()});
      } else {
        const {merged, conflict} = mergeRecord(from, to, theirs);
        records.set(key, merged);
        if(conflict) added.push({
          ...theirs, id:newRecordId(), pinned:false,
          ...(typeof theirs.body === 'string' && {body:theirs.body + '<p>(Versión guardada desde otro dispositivo)</p>'}),
        });
      }
    }
    return clone(collection === 'events' ? Object.fromEntries(records) : [...records.values(), ...added]);
  }
  function applyAll(data, patch){
    return Object.fromEntries(COLLECTIONS.map(name => [name, apply(name, data[name] ?? empty(name), patch[name])]));
  }
  // Changes that only add: used for copies that do not say what they started from.
  function additions(data){
    const patch = {};
    for(const name of COLLECTIONS) if(data?.[name]) patch[name] = diff(name, empty(name), clone(data[name]));
    return patch;
  }
  const isEmpty = patch => !Object.values(patch).some(changes => Object.keys(changes).length);
  function loses(before, after){
    return COLLECTIONS.some(name => Object.values(diff(name, before[name], after[name])).some(change => change.from !== undefined));
  }

  /* ---------- engine ---------- */
  // journal keeps unsent changes on this device; keepCopy stores a full copy before anything risky.
  function create({client, owner, journal, keepCopy = async () => {}, onStatus = () => {}, legacy, retryAfter = 20000}){
    const tab = Math.random().toString(36).slice(2);
    let mine, rows = {}, pending = {}, sending = {}, flushing, timer, stopped = false, versions = true;

    const table = () => client.from('agenda_data');
    async function read(collection){
      for(;;){
        let query = table().select(versions ? 'collection,payload,xmin' : 'collection,payload').eq('user_id', owner);
        if(collection) query = query.eq('collection', collection);
        const {data, error} = await query;
        if(error && versions && error.code){ versions = false; continue; }
        if(error) throw error;
        for(const name of collection ? [collection] : COLLECTIONS) delete rows[name];
        for(const row of data) rows[row.collection] = {payload:row.payload, version:row.xmin};
        return;
      }
    }
    const content = () => Object.fromEntries(COLLECTIONS.map(name => [name, clone(rows[name]?.payload ?? empty(name))]));
    function remember(){ journal.save(owner, tab, isEmpty(compose(sending, pending)) ? null : compose(sending, pending)); }

    async function write(collection, changes){
      if(!versions) await read(collection);
      for(let attempt = 0; attempt < 8 && !stopped; attempt++){
        const row = rows[collection], payload = apply(collection, row?.payload ?? empty(collection), changes);
        if(row && same(payload, row.payload)) return;
        if(!row){
          const {error} = await table().insert({user_id:owner, collection, payload});
          if(error && error.code !== '23505') throw error;
          await read(collection); // Also when another device created it first.
          continue;
        }
        if(versions){
          // Only writes when nobody has changed the row since it was read.
          const {data, error} = await table().update({payload}).eq('user_id', owner).eq('collection', collection).eq('xmin', row.version).select('xmin');
          if(error && !error.code) throw error;
          if(!error && data.length){ rows[collection] = {payload, version:data[0].xmin}; return; }
          await read(collection);
          // The row is as it was, so the server does not support this kind of write.
          if(error || same(rows[collection]?.payload, row.payload) && rows[collection]?.version === row.version) versions = false;
          continue;
        }
        const {error} = await table().upsert({user_id:owner, collection, payload}, {onConflict:'user_id,collection'});
        if(error) throw error;
        await read(collection); // The next turn checks that the changes are really there.
      }
      throw new Error('busy');
    }
    function flush(){
      clearTimeout(timer);
      if(flushing) return flushing;
      if(stopped || isEmpty(pending)) return Promise.resolve(!stopped);
      onStatus('saving');
      return flushing = (async () => {
        try {
          while(!isEmpty(pending) && !stopped){
            sending = pending;
            pending = {};
            for(const collection of Object.keys(sending)){
              await write(collection, sending[collection]);
              if(stopped) return false;
              const {[collection]:_, ...rest} = sending;
              sending = rest;
              remember();
            }
          }
          if(stopped) return false;
          onStatus('saved');
          return true;
        } catch(error) {
          pending = compose(sending, pending);
          sending = {};
          if(stopped) return false;
          remember();
          onStatus('failed', error);
          timer = setTimeout(flush, retryAfter);
          timer.unref?.();
          return false;
        } finally { flushing = undefined; }
      })();
    }
    return {
      // Downloads the account and adds whatever was left unsent on this device.
      async open(){
        await read();
        const account = content();
        const left = await journal.list(owner);
        let data = account;
        for(const entry of left) data = applyAll(data, entry.patch);
        if(legacy) data = applyAll(data, additions(legacy));
        await keepCopy(account, left.length || legacy ? 'recovery' : 'daily');
        mine = clone(data);
        pending = Object.fromEntries(COLLECTIONS.map(name => [name, diff(name, account[name], data[name])]).filter(([, changes]) => Object.keys(changes).length));
        remember();
        await journal.settled?.();
        for(const entry of left) await journal.remove(entry);
        onStatus(isEmpty(pending) ? 'saved' : 'saving');
        void flush();
        return clone(data);
      },
      push(collection, value){
        const next = clone(value), changes = diff(collection, mine[collection], next);
        if(!Object.keys(changes).length) return;
        mine[collection] = next;
        pending = compose(pending, {[collection]:changes});
        remember();
        void flush();
      },
      flush,
      get waiting(){ return Boolean(flushing) || !isEmpty(pending); },
      // Returns the new contents when the account has changed elsewhere, or nothing.
      // Without download it uses what the last save found.
      async refresh(canReplace = () => true, download = true){
        if(stopped || flushing || !isEmpty(pending)) return;
        if(download) await read();
        if(stopped || flushing || !isEmpty(pending) || !canReplace()) return;
        const data = content();
        if(same(data, mine)) return;
        if(loses(mine, data)) await keepCopy(clone(mine), 'update');
        if(stopped || flushing || !isEmpty(pending) || !canReplace()) return;
        mine = clone(data);
        return data;
      },
      stop(){ stopped = true; clearTimeout(timer); },
    };
  }
  return {COLLECTIONS, same, clone, diff, compose, apply, applyAll, additions, newRecordId, create};
})();
if(typeof module !== 'undefined') module.exports = Sync;
