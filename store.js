'use strict';
// The phone's own copy, and the trip to GitHub and back.
const Store = (() => {
  const API = 'https://api.github.com/repos/willwander20-bow/grimoire/contents/';
  let db, busy = false, again = false;
  const S = { book: null, notes: [], msg: '', changed() {}, newBook() {} };

  const ready = new Promise((ok, no) => {
    const r = indexedDB.open('grimoire-house', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('notes', { keyPath: 'id' }); };
    r.onsuccess = () => ok(db = r.result);
    r.onerror = () => no(r.error);
  });
  // resolves when the write is really on disk, not just requested
  const run = (store, mode, f) => ready.then(() => new Promise((ok, no) => {
    const t = db.transaction(store, mode), q = f(t.objectStore(store));
    t.oncomplete = () => ok(q.result);
    t.onerror = t.onabort = () => no(t.error);
  }));
  S.get = k => run('kv', 'readonly', s => s.get(k));
  S.put = (k, v) => run('kv', 'readwrite', s => s.put(v, k));
  S.del = k => run('kv', 'readwrite', s => s.delete(k));
  const keep = n => run('notes', 'readwrite', s => s.put(n));
  const say = t => { S.msg = t; S.changed(); };

  S.load = async () => {
    S.book = await S.get('book') || null;
    S.notes = (await run('notes', 'readonly', s => s.getAll())).sort((a, b) => a.written < b.written ? -1 : 1);
    await settle();
  };
  // kinds: note (beside a paragraph), page (your own), vote (a stub plant)
  S.add = async data => {
    const d = new Date(), n = { id: 'n-' + crypto.randomUUID().slice(0, 18), ...data, written: d.toISOString(), day: [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(x => String(x).padStart(2, '0')).join('-'), state: 'phone' };
    await keep(n); S.notes.push(n); return n;
  };
  S.takeBack = async n => {
    if (busy || n.state !== 'phone') return false;
    await run('notes', 'readwrite', s => s.delete(n.id));
    S.notes = S.notes.filter(x => x !== n); return true;
  };

  async function gh(path, opt = {}) {
    const key = await S.get('key');
    const r = await fetch(API + path, { cache: 'no-store', ...opt, headers: { Authorization: 'Bearer ' + key, 'X-GitHub-Api-Version': '2022-11-28', Accept: 'application/vnd.github+json', ...opt.headers } });
    if (r.status === 401) throw Error('GitHub refused the key. It may have expired. Paste a new one.');
    if (r.status === 403) throw Error('The key can\'t do that. It needs Contents: Read and write on the grimoire repo.');
    return r;
  }
  const b64 = s => { let o = ''; for (const b of new TextEncoder().encode(s)) o += String.fromCharCode(b); return btoa(o); };
  async function upload(id, data) {
    const path = 'from-phone/' + id + '.json';
    const body = JSON.stringify({ message: 'From the phone', content: b64(JSON.stringify(data, null, 1)) });
    for (let i = 0; i < 3; i++) {
      const r = await gh(path, { method: 'PUT', body });
      if (r.ok) return;
      if (r.status === 404) throw Error('GitHub can\'t find the grimoire repo with this key.');
      // it got there on an earlier try and the answer was lost
      if (r.status === 422 && (await gh(path)).ok) return;
      if (r.status !== 409) throw Error('GitHub said no (' + r.status + ').');
      await new Promise(z => setTimeout(z, 800 * (i + 1)));
    }
    throw Error('GitHub was busy. Your writing is safe here.');
  }
  // once the vault has it, the vault's copy is the only one that counts
  async function settle() {
    if (!S.book) return;
    for (const n of S.notes) if (n.state === 'sent' && S.book.pages.some(p => p.text.includes(n.id))) { n.state = 'vault'; await keep(n); }
  }

  S.sync = async () => {
    if (busy) { again = true; return; } // something changed mid-sync: go round once more
    if (!await S.get('key')) return say('No key yet. Open Phone and paste one.');
    if (busy) { again = true; return; }
    busy = true; again = false; say('Syncing…');
    try {
      const out = S.notes.filter(n => n.state === 'phone'), votes = out.filter(n => n.kind === 'vote');
      for (const n of out.filter(n => n.kind !== 'vote')) {
        const { state, ...data } = n;
        await upload(n.id, data); n.state = 'sent'; await keep(n); S.changed();
      }
      if (votes.length) { // one trip for the whole pile; saying a vote twice does no harm
        const id = 'n-' + crypto.randomUUID().slice(0, 18);
        await upload(id, { id, kind: 'votes', written: votes.at(-1).written, day: votes.at(-1).day, votes: votes.map(v => ({ page: v.page, vote: v.vote })) });
        for (const v of votes) { v.state = 'sent'; v.trip = id; await keep(v); }
      }
      const list = await gh('');
      if (list.status === 404) throw Error('GitHub can\'t find the grimoire repo with this key.');
      if (!list.ok) throw Error('GitHub said no (' + list.status + ').');
      const file = (await list.json()).find(f => f.name === 'book.json');
      if (!file) throw Error('The key works, but the book isn\'t in the repo yet.');
      if (S.book?.sha !== file.sha) {
        const r = await gh('book.json', { headers: { Accept: 'application/vnd.github.raw+json' } });
        if (!r.ok) throw Error('The book didn\'t download (' + r.status + ').');
        const fresh = await r.json();
        if (!fresh.pages?.length) throw Error('The new book looks empty. Keeping the old one.');
        const book = { sha: file.sha, pages: fresh.pages };
        await S.put('book', book); S.book = book; S.newBook();
      }
      await settle();
      // filed by the copy job, but no longer in the book: votes, or a note you've since deleted
      const trips = {};
      for (const n of S.notes.filter(n => n.state === 'sent')) {
        const id = n.trip || n.id;
        if (await (trips[id] ??= gh('received/' + id + '.json').then(r => r.ok))) { n.state = 'vault'; await keep(n); }
      }
      await S.put('checked', Date.now());
      say('Up to date.');
    } catch (e) {
      say(e instanceof TypeError ? 'No signal. Everything is safe on this phone.' : e.message);
    } finally { busy = false; S.changed(); }
    if (again) return S.sync();
  };
  return S;
})();
