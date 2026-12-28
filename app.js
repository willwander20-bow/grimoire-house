'use strict';
const API = 'https://api.github.com/repos/willwander20-bow/grimoire/contents/';
const $ = id => document.getElementById(id);
let db, book = null, notes = [], open = null, after = '', busy = false, again = false;

// ---- the phone's own copy ----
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
const get = k => run('kv', 'readonly', s => s.get(k));
const put = (k, v) => run('kv', 'readwrite', s => s.put(v, k));

// ---- GitHub ----
async function gh(path, opt = {}) {
  const key = await get('key');
  const r = await fetch(API + path, { cache: 'no-store', ...opt, headers: { Authorization: 'Bearer ' + key, 'X-GitHub-Api-Version': '2022-11-28', Accept: 'application/vnd.github+json', ...opt.headers } });
  if (r.status === 401) throw Error('GitHub refused the key. It may have expired. Paste a new one.');
  if (r.status === 403) throw Error('The key can\'t do that. It needs Contents: Read and write on the grimoire repo.');
  return r;
}
const b64 = s => { let o = ''; for (const b of new TextEncoder().encode(s)) o += String.fromCharCode(b); return btoa(o); };

async function send(n) {
  const path = 'from-phone/' + n.id + '.json';
  const { state, ...data } = n;
  const body = JSON.stringify({ message: 'Note from the phone', content: b64(JSON.stringify(data, null, 1)) });
  for (let i = 0; i < 3; i++) {
    const r = await gh(path, { method: 'PUT', body });
    if (r.ok) return;
    if (r.status === 404) throw Error('GitHub can\'t find the grimoire repo with this key.');
    // it got there on an earlier try and the answer was lost
    if (r.status === 422 && (await gh(path)).ok) return;
    if (r.status !== 409) throw Error('GitHub said no (' + r.status + ').');
    await new Promise(z => setTimeout(z, 800 * (i + 1)));
  }
  throw Error('GitHub was busy. The note is safe here.');
}

async function sync() {
  if (busy) { again = true; return; } // something changed mid-sync: go round once more
  if (!await get('key')) return say('No key yet, so nothing can be sent.');
  if (busy) { again = true; return; }
  busy = true; again = false; say('Syncing…');
  try {
    for (const n of notes.filter(n => n.state === 'phone')) {
      await send(n);
      n.state = 'sent';
      await run('notes', 'readwrite', s => s.put(n));
      draw();
    }
    const list = await gh('');
    if (list.status === 404) throw Error('GitHub can\'t find the grimoire repo with this key.');
    if (!list.ok) throw Error('GitHub said no (' + list.status + ').');
    const file = (await list.json()).find(f => f.name === 'book.json');
    if (!file) throw Error('The key works, but the book isn\'t in the repo yet.');
    if (!book || book.sha !== file.sha) {
      const r = await gh('book.json', { headers: { Accept: 'application/vnd.github.raw+json' } });
      if (!r.ok) throw Error('The book didn\'t download (' + r.status + ').');
      const fresh = await r.json();
      if (!fresh.pages?.length) throw Error('The new book looks empty. Keeping the old one.');
      book = { sha: file.sha, pages: fresh.pages };
      await put('book', book);
      if (open) show(open.path);
    }
    await put('checked', Date.now());
    say('Up to date.');
  } catch (e) {
    say(e instanceof TypeError ? 'No signal. Everything is safe on this phone.' : e.message);
  } finally { busy = false; draw(); }
  if (again) return sync();
}

// ---- the page ----
const say = t => { $('msg').textContent = t; };
const el = (tag, text, cls) => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; };
const title = p => p.path.split('/').pop().slice(0, -3);
const inVault = n => !!book?.pages.some(p => p.text.includes(n.id));

async function draw() {
  const [key, checked, kept] = [await get('key'), await get('checked'), await navigator.storage?.persisted?.()];
  const rows = [
    ['Book on this phone', book ? book.pages.length + ' pages' : 'not yet'],
    ['Key', key ? 'saved' : 'missing'],
    ['Last checked GitHub', checked ? new Date(checked).toLocaleString() : 'never'],
    ['Opens with no signal', navigator.serviceWorker?.controller ? 'yes' : 'reload once'],
    ['Phone promises to keep the copy', kept ? 'yes' : 'no'],
    ['Notes not sent', notes.filter(n => n.state === 'phone').length],
  ];
  $('checks').replaceChildren(...rows.map(r => el('li', r[0] + ': ' + r[1])));
  $('keyform').hidden = !!key; $('forget').hidden = !key;
  $('notes').replaceChildren(...(notes.length ? [...notes].reverse().map(n => {
    const where = inVault(n) ? 'In the vault' : n.state === 'sent' ? 'Sent. Waiting for the hourly copy' : 'Saved on this phone, not sent';
    return el('li', `${n.page.split('/').pop().slice(0, -3)}: ${n.text}\n${where}`);
  }) : [el('li', 'None yet.')]));
}
function find() {
  const q = $('q').value.trim().toLowerCase();
  const hits = !q || !book ? [] : book.pages.filter(p => title(p).toLowerCase().includes(q)).slice(0, 8);
  $('hits').replaceChildren(...hits.map(p => { const li = el('li', ''), b = el('button', title(p)); b.onclick = () => { $('hits').replaceChildren(); show(p.path); }; li.append(b); return li; }));
}
// same rule as sync.py: blank lines split blocks, a code fence stays whole
function blocks(t) {
  const out = []; let cur = [], fence = null;
  for (const line of t.split('\n')) {
    const s = line.trim(), m = s.match(/^(`{3,}|~{3,})/);
    if (m && !fence) fence = m[1]; else if (m && s === m[1] && m[1].startsWith(fence)) fence = null;
    if (s || fence) cur.push(line); else if (cur.length) { out.push(cur.join('\n').trim()); cur = []; }
  }
  if (cur.length) out.push(cur.join('\n').trim());
  return out;
}
function show(path) {
  open = book.pages.find(p => p.path === path) || null;
  $('page').hidden = !open; $('noteform').hidden = true;
  if (!open) return;
  $('ptitle').textContent = title(open);
  $('body').replaceChildren(...blocks(open.text.replace(/^---\n[\s\S]*?\n---\n/, '')).map(b => {
    const e = el('button', b.replace(/^> ?/gm, ''), /^> \[!safety/.test(b) ? 'red' : /^> \[!jw/.test(b) ? 'jw' : '');
    e.onclick = () => { after = b; $('where').textContent = 'Beside: ' + b.slice(0, 80); $('noteform').hidden = false; $('text').focus(); };
    return e;
  }));
}

$('q').oninput = find;
$('sync').onclick = sync;
$('cancel').onclick = () => { $('noteform').hidden = true; };
$('forget').onclick = async () => { await run('kv', 'readwrite', s => s.delete('key')); draw(); };
$('keyform').onsubmit = async e => { e.preventDefault(); await put('key', $('key').value.trim()); $('key').value = ''; await navigator.storage?.persist?.(); await draw(); sync(); };
$('noteform').onsubmit = async e => {
  e.preventDefault();
  const text = $('text').value.trim(); if (!text) return;
  const n = { id: 'n-' + crypto.randomUUID().slice(0, 18), page: open.path, after, header: $('header').value.trim(), text, written: new Date().toISOString(), state: 'phone' };
  try { await run('notes', 'readwrite', s => s.put(n)); } catch { return say('The phone would not save that. Copy it somewhere before you leave.'); }
  notes.push(n); e.target.reset(); e.target.hidden = true; say('Saved on this phone.'); await draw(); sync();
};
addEventListener('online', sync);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
(async () => {
  if ('serviceWorker' in navigator) { navigator.serviceWorker.addEventListener('controllerchange', draw); navigator.serviceWorker.register('sw.js'); }
  try {
    book = await get('book') || null;
    notes = (await run('notes', 'readonly', s => s.getAll())).sort((a, b) => a.written < b.written ? -1 : 1);
  } catch { return say('This browser won\'t let the app store anything, so it can\'t work here.'); }
  await draw(); if (await get('key')) sync();
})();
