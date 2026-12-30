'use strict';
const { el, plain } = MD, $ = id => document.getElementById(id), view = $('view');
const VOL = { Herbalism: 'Volume I', Magic: 'Volume II', Astrology: 'Volume III', Spirits: 'Volume IV', Sources: 'The shelf', 'Inserted Pages': 'Your page' };
const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'").toLowerCase();

// ---- an index of the book ----
let B = { pages: [], by: new Map(), path: new Map() };
function index() {
  const pages = (Store.book?.pages || []).map(p => {
    const head = p.text.match(/^---\n([\s\S]*?)\n---\n/)?.[1] || '', one = k => (head.match(new RegExp('^' + k + ': *(.*)$', 'm'))?.[1] || '').replace(/^"(.*)"$/, '$1').replace(/\\"/g, '"');
    const aliases = [...(head.match(/^aliases:\n((?: +- .*\n?)+)/m)?.[1] || '').matchAll(/- "?(.*?)"?$/gm)].map(m => m[1]);
    const desc = one('description');
    return { path: p.path, name: p.path.split('/').pop().slice(0, -3), dir: p.path.split('/').slice(0, -1).join('/'), type: one('type'), desc, aliases, md: MD.body(p.text), stub: desc.startsWith('Stub') };
  });
  // pages you wrote that haven't come back from the vault yet
  for (const n of Store.notes) if (n.kind === 'page' && n.state !== 'vault') pages.push({ path: 'Inserted Pages/' + n.id, name: n.title, dir: 'Inserted Pages', type: 'note', desc: '', aliases: [], md: `# ${n.title}\n\n${n.page ? `Goes with [[${nameOf(n.page)}]]\n\n` : ''}${safe(n.text)}`, waiting: true });
  B = { pages, by: new Map(), path: new Map(pages.map(p => [p.path, p])) };
  for (const p of pages) for (const a of p.aliases) if (!B.by.has(fold(a))) B.by.set(fold(a), p);
  for (const p of pages) B.by.set(fold(p.name), p);
  B.herbs = pages.filter(p => p.type === 'herb'); B.full = B.herbs.filter(p => !p.stub); B.stubs = B.herbs.filter(p => p.stub);
  B.recipes = null; B.words = null;
}
const nameOf = path => path.split('/').pop().replace(/\.md$/, '');
const safe = s => s.replace(/`/g, "'").replace(/</g, '&lt;').replace(/~~~/g, '\\~\\~\\~'); // as sync.py will write it
const url = p => '#page/' + encodeURIComponent(p.path);
const WARNED = new Set(['Licorice', "St. John's Wort", 'Hawthorn', 'Elder', 'Goldenseal']);
const warned = p => WARNED.has(p.name) || /poisonous/i.test(p.desc);
function linkTo(p, text) { const a = el('a', warned(p) ? 'poison' : '', ...[].concat(text ?? p.name)); a.href = url(p); return a; }

const opts = {
  link(target, text) { const [name, spot] = target.split('#'), p = B.by.get(fold(name.split('/').pop())), kids = MD.inline(text, opts); if (p && spot?.startsWith('^')) { const a = linkTo(p, kids); a.href += '::' + spot.slice(1); return a; } return p ? linkTo(p, kids) : el('span', 'nolink', ...kids); },
  live: code => /"herb"/.test(code) ? String(B.full.length) : '',
  script(code) {
    if (/openTo/.test(code)) return fallsOpen();
    if (/stubs/.test(code)) return go('#pile', `Sort the pile`, `${unsorted().length} to go`);
    return el('p', 'mut', 'This part only works in Obsidian.');
  },
};
const opening = p => MD.blocks(p.md).find(b => !/^(#|>|\*[^*]|\[\[|```|\||- )/.test(b) && !b.includes('Home]]')) || '';
function fallsOpen() {
  const box = el('div', 'leaf'), pick = B.pages.filter(p => !p.stub && (p.type === 'herb' || p.dir === 'Spirits' || p.dir === 'Magic') && opening(p));
  if (!pick.length) return box;
  const turn = () => {
    const p = pick[Math.floor(Math.random() * pick.length)], again = el('button', '', 'Turn to another page'); again.onclick = turn;
    box.replaceChildren(el('p', 'mut', 'The book falls open to'), el('h3', '', linkTo(p)), ...MD.parse(opening(p), opts), again);
  };
  turn(); return box;
}
function go(href, title, small) { const a = el('a', 'plate', title, ...(small ? [el('small', '', small)] : [])); a.href = href; return a; }
const list = (pages, sub = p => p.desc) => el('ul', 'hits', ...pages.map(p => el('li', '', linkTo(p), ...(sub(p) ? [el('small', '', sub(p))] : []))));

// ---- your writing ----
const waiting = p => Store.notes.filter(n => (n.kind || 'note') === 'note' && n.page === p.path && n.state !== 'vault');
function noteBox(n) { return el('div', 'c c-jw', ...(n.header ? [el('div', 'ct', n.header)] : []), ...n.text.split('\n').map(t => el('p', '', t)), el('small', '', n.state === 'sent' ? 'On its way to the vault' : 'On this phone')); }
let penFor = null;
async function pen(target) {
  penFor = target;
  $('penhead').textContent = target.kind === 'page' ? 'A page of your own' : 'Write in the margin';
  $('where').textContent = target.kind === 'page' ? (target.page ? 'Goes with ' + nameOf(target.page) : 'It goes in the back of the book.') : target.after ? 'Beside: ' + plain(target.after).slice(0, 90) : 'At the end of ' + nameOf(target.page);
  $('headlabel').textContent = target.kind === 'page' ? 'Title' : 'Header, if you want one'; $('header').required = target.kind === 'page';
  const d = await Store.get('draft'), same = d && d.kind === target.kind && d.page === target.page && d.after === target.after;
  $('header').value = same ? d.header : ''; $('text').value = same ? d.text : '';
  $('pen').showModal(); (target.kind === 'page' ? $('header') : $('text')).focus();
}
const draft = () => penFor && Store.put('draft', { ...penFor, header: $('header').value, text: $('text').value });
$('penform').oninput = draft;
$('cancel').onclick = () => $('pen').close();
$('penform').onsubmit = async e => {
  e.preventDefault();
  const text = $('text').value.trim(), head = $('header').value.trim(), t = penFor;
  if (!text || !t || (t.kind === 'page' && !head)) return;
  penFor = null; // a second tap on Save does nothing
  try { await Store.add(t.kind === 'page' ? { kind: 'page', page: t.page, title: head, text } : { kind: 'note', page: t.page, after: t.after, header: head, text }); }
  catch { penFor = t; return toast('The phone would not save that. Copy it somewhere before you leave.'); }
  await Store.del('draft'); $('pen').close(); toast('Saved on this phone.');
  index(); render(true); Store.sync();
};
function toast(t) { $('toast').textContent = t; clearTimeout(toast.t); toast.t = setTimeout(() => { $('toast').textContent = ''; }, 4000); }

// ---- the pile of stubs ----
const booked = () => { const o = {}, p = B.by.get('stubs to fill or cull'); for (const m of (p?.md || '').matchAll(/^- \[\[([^\]]+)\]\]: (keep|cull|fill)$/gm)) o[m[1]] = m[2]; return o; };
function votes() { const o = booked(); for (const n of Store.notes) if (n.kind === 'vote' && n.state !== 'vault') o[nameOf(n.page)] = n.vote; return o; }
const unsorted = () => { const v = votes(); return B.stubs.filter(p => !v[p.name]); };
const SAID = { keep: 'Keep', cull: 'Cull', fill: 'Fill this first' };
function voteRow(p, after) {
  const now = votes()[p.name];
  return el('div', 'row', ...Object.entries(SAID).map(([k, t]) => { const b = el('button', now === k ? 'go' : '', t); b.setAttribute('aria-pressed', now === k); b.onclick = async () => { await Store.add({ kind: 'vote', page: p.path, vote: k }); after(); }; return b; }));
}

// ---- finding ----
function problems() {
  // its own page now; it used to be a chapter of Herbalism Home
  const h = B.by.get("what's going on")?.md || ''; if (!h) return [];
  const part = h.split('\n').filter(l => l.startsWith('>')).join('\n').replace(/^> ?/gm, '');
  return part.split(/^> \[!tab\][+-]? /m).slice(1).map(t => { const [name, ...rest] = t.split('\n'); return { name: name.trim(), md: rest.map(l => l.replace(/^> ?/, '')).join('\n') }; });
}
const section = (md, h) => { const m = md.split(new RegExp('^## ' + h + '\\s*$', 'm'))[1]; return m ? m.split(/^## /m)[0] : ''; };
function recipes() {
  if (B.recipes) return B.recipes;
  const names = [...B.herbs].sort((a, b) => b.name.length - a.name.length), rx = new RegExp("(?<![\\w-])(" + names.map(p => fold(p.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ")(?:s|es)?(?![\\w'-])", 'g');
  const herbAt = n => { const p = B.by.get(fold(n)); return p?.type === 'herb' ? p.name : null; };
  B.recipes = B.pages.filter(p => p.type === 'remedy').map(p => {
    const need = section(p.md, 'You need'), made = p.md.match(/Made with (.*)/)?.[1] || '', uses = new Set();
    for (const m of (made + need).matchAll(/\[\[([^\]|]+)/g)) { const h = herbAt(m[1]); if (h) uses.add(h); }
    for (const m of fold(plain(need)).replace(/vanilla beans?/g, 'vanilla').matchAll(rx)) uses.add(herbAt(m[1]));
    uses.delete(null); return { p, uses };
  });
  return B.recipes;
}
function search(q) {
  q = fold(q.trim()); if (q.length < 2) return [];
  B.words ||= B.pages.map(p => ({ p, name: fold(p.name), al: p.aliases.map(fold), flat: plain(p.md) })).map(w => ({ ...w, text: fold(w.flat) }));
  return B.words.map(w => {
    let s = 0;
    if (w.name === q) s = 100; else if (w.al.includes(q)) s = 90; else if (w.name.startsWith(q)) s = 80; else if (w.name.includes(q)) s = 70; else if (w.al.some(a => a.includes(q))) s = 60;
    const at = w.text.indexOf(q); if (!s && at < 0) return null;
    return { p: w.p, s: s + (w.p.stub ? 0 : 5) + (at >= 0 ? 3 : 0), alias: s === 90 || s === 60 ? w.p.aliases.find(a => fold(a).includes(q)) : '', snip: s ? '' : '…' + w.flat.slice(Math.max(0, at - 40), at + 70) + '…' };
  }).filter(Boolean).sort((a, b) => b.s - a.s || a.p.name.localeCompare(b.p.name));
}

// ---- views ----
const V = {};
V.library = async () => {
  if (!B.pages.length) return [el('h1', '', 'The Library'), el('p', '', 'The shelves are empty. Open Phone, paste the key, and the book will come down.'), go('#phone', 'Phone')];
  const place = await Store.get('place'), last = B.path.get(place?.path), trail = (await Store.get('trail') || []).map(p => B.path.get(p)).filter(p => p && p !== last).slice(0, 6), pile = unsorted().length;
  const vol = n => { const p = B.by.get(fold(n)); return p ? [go(url(p), p.name.replace(' Home', '').replace('Spirits', 'Gods and Spirits').replace('Grimoire Sources', 'The shelf it came from'), p.dir === 'Sources' ? '' : VOL[p.dir])] : []; };
  return [el('h1', '', 'The Library'),
    ...(last ? [go('#resume', last.name, 'Where you left off')] : []),
    el('div', 'grid', ...['Herbalism Home', 'Magic Home', 'Astrology Home', 'Spirits Home'].flatMap(vol)), ...vol('Grimoire Sources'),
    fallsOpen(),
    ...(pile ? [go('#pile', 'Sort the pile', pile + ' plants with only their magic so far')] : []),
    ...(trail.length ? [el('h2', '', 'Where you\'ve been'), list(trail, () => '')] : [])];
};
V.find = () => {
  const q = el('input'), out = el('div'); q.type = 'search'; q.id = 'q'; q.placeholder = 'Dandelion, or piss-in-bed'; q.autocomplete = 'off'; q.value = V.find.q || '';
  const l = el('label', '', 'Any word, Latin name or folk name'); l.htmlFor = 'q';
  const show = () => {
    V.find.q = q.value; const r = search(q.value);
    out.replaceChildren(...(q.value.trim().length < 2 ? [] : r.length ? [el('ul', 'hits', ...r.slice(0, 40).map(h => el('li', '', linkTo(h.p), el('small', '', h.alias ? 'Also called ' + h.alias : h.snip || h.p.desc)))), ...(r.length > 40 ? [el('p', 'mut', `And ${r.length - 40} more. Add a word.`)] : [])] : [el('p', 'mut', 'Nothing in the book by that name.')]));
  };
  let t; q.oninput = () => { clearTimeout(t); t = setTimeout(show, 120); }; show();
  return [el('h1', '', 'Find'), go('#going', 'What\'s going on?', 'Start from a problem'), go('#got', 'What have you got?', 'Start from the cupboard'), l, q, out];
};
V.going = () => { const ps = problems(); return [el('h1', '', 'What\'s going on?'), el('p', 'mut', 'Open the one that sounds like you. Read the red box on any page before you make anything.'), ...(ps.length ? [] : [el('p', '', 'The app can\'t find this list in the book. Tell Silas.')]), ...ps.map(p => { const d = el('details', 'c c-tab', el('summary', 'ct', p.name), ...MD.parse(p.md, opts)); d.name = 'going'; return d; })]; };
V.got = () => {
  const have = V.got.have ||= new Set(), q = el('input'), sug = el('ul', 'hits'), chips = el('div', 'row'), out = el('div');
  q.type = 'search'; q.id = 'herb'; q.autocomplete = 'off'; q.placeholder = 'Ginger'; const l = el('label', '', 'Add an herb'); l.htmlFor = 'herb';
  const used = [...new Set(recipes().flatMap(r => [...r.uses]))].sort();
  const show = () => {
    chips.replaceChildren(...[...have].map(h => { const b = el('button', 'go', h + ' ×'); b.setAttribute('aria-label', 'Take away ' + h); b.onclick = () => { have.delete(h); show(); }; return b; }));
    const s = fold(q.value.trim());
    sug.replaceChildren(...(s ? used.filter(h => !have.has(h) && (fold(h).startsWith(s) || B.by.get(fold(h)).aliases.some(a => fold(a).startsWith(s)))).slice(0, 6).map(h => { const b = el('button', '', h); b.onclick = () => { have.add(h); q.value = ''; show(); q.focus(); }; return el('li', '', b); }) : []));
    if (!have.size) return out.replaceChildren(el('p', 'mut', 'Two or three works best.'));
    const r = recipes().map(r => ({ ...r, hit: [...r.uses].filter(h => have.has(h)), miss: [...r.uses].filter(h => !have.has(h)) })).filter(r => r.hit.length).sort((a, b) => b.hit.length - a.hit.length || a.miss.length - b.miss.length || a.p.name.localeCompare(b.p.name));
    const alone = [...have].map(h => B.by.get(fold(h))).filter(p => /^## Single-herb remedies/m.test(p.md) && /^### /m.test(section(p.md, 'Single-herb remedies')));
    out.replaceChildren(el('p', 'mut', 'Best match first. Not sorted for safety, so read the red box.'), el('ul', 'hits', ...r.slice(0, 40).map(x => el('li', '', linkTo(x.p), el('small', '', 'Uses ' + x.hit.join(', ') + (x.miss.length ? '. Also needs ' + x.miss.join(', ') : ''))))), ...(r.length > 40 ? [el('p', 'mut', `And ${r.length - 40} more. Add another herb.`)] : []),
      ...(alone.length ? [el('h2', '', 'On their own'), list(alone, p => [...section(p.md, 'Single-herb remedies').matchAll(/^### (.*)$/gm)].map(m => plain(m[1])).join(', '))] : []));
  };
  q.oninput = show; show(); return [el('h1', '', 'What have you got?'), l, q, sug, chips, out];
};
V.page = arg => {
  const path = arg.split('::')[0], p = B.path.get(path); if (!p) return [el('h1', '', 'That page isn\'t here'), el('p', '', 'It may have been renamed or culled.'), go('#find', 'Find it')];
  let blocks = MD.blocks(p.md); const top = [], pend = waiting(p), art = el('article', p.type === 'index' ? 'book' : '');
  // remedies open on their red box, before anything you'd make
  const s = blocks.indexOf('## Safety'), first = blocks.findIndex(b => b.startsWith('## '));
  if (p.type === 'remedy' && s > first) { let e = blocks.findIndex((b, i) => i > s && b.startsWith('## ')); if (e < 0) e = blocks.length; const cut = blocks.splice(s, e - s); blocks.splice(first, 0, ...cut); }
  let safety = null; const placed = new Set();
  for (const b of blocks) {
    const w = el('div', 'b', ...MD.parse(b, opts)); art.append(w);
    if (b === '## Safety') safety = w;
    if (!p.waiting && !/^#/.test(b)) w.onclick = e => {
      if (e.target.closest('a,button,summary,.here') || String(getSelection())) return;
      const had = w.querySelector('.here'); art.querySelectorAll('.here').forEach(x => x.remove()); if (had) return;
      const x = el('button', 'here', 'Write beside this'); x.onclick = () => pen({ kind: 'note', page: p.path, after: b }); w.append(x);
    };
    for (const n of pend) if (n.after === b && !placed.has(n)) { placed.add(n); art.append(noteBox(n)); }
  }
  for (const n of pend) if (!placed.has(n)) art.append(noteBox(n));
  if (safety && p.type === 'herb') { const j = el('button', 'redjump', 'Read the red box before you make anything'); j.onclick = () => safety.scrollIntoView({ block: 'start' }); const at = [...art.children].findIndex(x => x.querySelector(':scope > h2')); art.children[at].before(j); }
  if (p.stub) art.append(el('h2', '', 'Keep it or cull it?'), voteRow(p, () => { toast('Noted.'); render(true); }), el('p', 'mut', 'Nothing is deleted until you confirm the list with Silas.'));
  const mates = B.pages.filter(x => x.dir === p.dir && x.stub === p.stub && x.type !== 'index').sort((a, b) => a.name.localeCompare(b.name)), i = mates.indexOf(p), turn = el('div', 'turn');
  if (i > 0) turn.append(go(url(mates[i - 1]), mates[i - 1].name, 'Back a page')); if (i >= 0 && i < mates.length - 1) turn.append(go(url(mates[i + 1]), mates[i + 1].name, 'Turn the page'));
  const acts = el('div', 'row');
  if (!p.waiting) { const a = el('button', '', 'Write on this page'), c = el('button', '', 'Add a page of your own'); a.onclick = () => pen({ kind: 'note', page: p.path, after: '' }); c.onclick = () => pen({ kind: 'page', page: p.path }); acts.append(a, c); }
  const own = B.pages.filter(x => x.dir === 'Inserted Pages' && x !== p && x.md.includes(`Goes with [[${p.name}]]`));
  return [...top, el('p', 'vol', VOL[p.path.split('/')[0]] || 'The cover'), art, ...(own.length ? [el('h2', '', 'Your pages here'), list(own, () => '')] : []), acts, turn];
};
V.pile = () => {
  const left = unsorted(), p = left[0], done = Object.entries(votes());
  const tally = el('p', 'mut', `${left.length} to go. ${done.filter(d => d[1] === 'keep').length} to keep, ${done.filter(d => d[1] === 'cull').length} to cull, ${done.filter(d => d[1] === 'fill').length} to fill first.`);
  if (!p) return [el('h1', '', 'The pile is sorted'), tally, el('p', '', 'Tell Silas, and he\'ll show you the cull list before anything goes.')];
  const skip = el('button', '', 'Skip for now'); skip.onclick = () => { B.stubs.push(B.stubs.splice(B.stubs.indexOf(p), 1)[0]); render(); };
  return [el('h1', '', 'Sort the pile'), tally, voteRow(p, () => render()), el('div', 'row', skip), el('article', '', ...MD.blocks(p.md.split(/^## Sources/m)[0]).flatMap(b => MD.parse(b, opts)))];
};
V.yours = () => {
  const mine = Store.notes.filter(n => n.kind !== 'vote').reverse(), own = B.pages.filter(p => p.dir === 'Inserted Pages'), nv = Store.notes.filter(n => n.kind === 'vote' && n.state === 'phone').length;
  const add = el('button', '', 'Start a page'); add.onclick = () => pen({ kind: 'page', page: '' });
  return [el('h1', '', 'Yours'), add, ...(own.length ? [el('h2', '', 'Your pages'), list(own, p => p.waiting ? 'Not in the vault yet' : '')] : []), el('h2', '', 'What you\'ve written here'),
    ...(nv ? [el('p', 'mut', nv + ' sorted plants not sent yet.')] : []),
    mine.length ? el('ul', 'hits', ...mine.map(n => { const p = B.path.get(n.page), li = el('li', '', ...(n.kind === 'page' ? [n.title] : p ? [linkTo(p)] : [nameOf(n.page)]), el('p', 'hand', n.text), el('small', '', { phone: 'On this phone, not sent', sent: 'Sent. The vault picks it up in a few hours', vault: 'In the vault' }[n.state]));
      if (n.state === 'phone') { const b = el('button', '', 'Take it back'); b.onclick = async () => { if (await Store.takeBack(n)) { index(); render(true); } else toast('It\'s being sent right now.'); }; li.append(b); } return li; })) : el('p', 'mut', 'Nothing yet. Tap a paragraph on any page.')];
};
V.phone = async () => {
  const [key, checked, kept] = [await Store.get('key'), await Store.get('checked'), await navigator.storage?.persisted?.()];
  const rows = [['Book on this phone', Store.book ? Store.book.pages.length + ' pages' : 'not yet'], ['Key', key ? 'saved' : 'missing'], ['Last checked GitHub', checked ? new Date(checked).toLocaleString() : 'never'], ['Opens with no signal', navigator.serviceWorker?.controller ? 'yes' : 'reload once'], ['Chrome promises to keep the copy', kept ? 'yes' : 'no'], ['Not sent yet', Store.notes.filter(n => n.state === 'phone').length]];
  const s = el('button', 'go', 'Sync now'); s.id = 'sync'; s.onclick = () => Store.sync();
  const out = [el('h1', '', 'Phone'), el('ul', 'hits checks', ...rows.map(r => el('li', '', r[0] + ': ' + r[1]))), s, Object.assign(el('p', '', Store.msg), { id: 'msg' })];
  if (key) { const f = el('button', '', 'Forget the key'); f.onclick = async () => { await Store.del('key'); render(true); }; out.push(f); }
  else { const f = el('form'), l = el('label', '', 'GitHub key for the grimoire repo'), i = el('input'); l.htmlFor = i.id = 'key'; i.type = 'password'; i.autocomplete = 'off'; i.required = true; f.append(l, i, el('button', 'go', 'Save the key')); f.onsubmit = async e => { e.preventDefault(); await Store.put('key', i.value.trim()); await navigator.storage?.persist?.(); await render(true); Store.sync(); }; out.push(f); }
  return out;
};

// ---- getting around ----
const spots = {}; let here = null, turnNo = 0;
const parts = () => { const [v, ...r] = (location.hash.slice(1) || 'library').split('/'); let a = r.join('/'); try { a = decodeURIComponent(a); } catch {} return [V[v] ? v : v === 'resume' ? v : 'library', a]; };
async function render(stay) {
  const mine = ++turnNo; let [v, arg] = parts(), y = stay ? scrollY : spots[location.hash] || 0;
  if (v === 'resume') { const pl = await Store.get('place'); if (pl) { spots['#page/' + encodeURIComponent(pl.path)] = pl.y; return location.replace('#page/' + encodeURIComponent(pl.path)); } v = 'library'; }
  const open = stay ? [...view.querySelectorAll('details')].map(d => d.open) : null;
  const kids = await V[v](arg); if (mine !== turnNo) return;
  view.replaceChildren(...kids);
  if (open) { const now = view.querySelectorAll('details'); if (now.length === open.length) now.forEach((d, i) => { d.open = open[i]; }); }
  here = location.hash; document.title = (view.querySelector('h1')?.textContent || 'Grimoire') + ' · Grimoire house';
  const room = '#' + ({ page: 'library', pile: 'library', going: 'find', got: 'find' }[v] || v);
  for (const a of $('bar').children) if (a.hash === room) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  scrollTo(0, y);
  const [path, spot] = arg.split('::'), at = spot && [...view.querySelectorAll('[data-at]')].find(e => e.dataset.at === spot)?.parentElement;
  if (at) { at.classList.add('found'); if (!stay && !spots[here]) { at.scrollIntoView({ block: 'center' }); y = scrollY; } }
  arg = path;
  if (v === 'page' && !stay && B.path.has(arg)) { const t = await Store.get('trail') || []; await Store.put('trail', [arg, ...t.filter(x => x !== arg)].slice(0, 12)); await Store.put('place', { path: arg, y }); }
}
history.scrollRestoration = 'manual';
let st; addEventListener('scroll', () => { if (here !== location.hash) return; spots[here] = scrollY; clearTimeout(st); st = setTimeout(() => { let [v, a] = parts(); a = a.split('::')[0]; if (v === 'page' && here === location.hash && B.path.has(a)) Store.put('place', { path: a, y: scrollY }); }, 400); }, { passive: true });
addEventListener('hashchange', () => render());
addEventListener('online', () => Store.sync());
document.addEventListener('visibilitychange', () => Store.sync());
Store.newBook = () => { index(); render(true); };
Store.changed = () => { const [v] = parts(); if (v === 'phone' && $('key')?.value) { $('msg').textContent = Store.msg; } else if (v === 'phone' || v === 'yours') render(true); };
(async () => {
  if ('serviceWorker' in navigator) { navigator.serviceWorker.addEventListener('controllerchange', () => Store.changed()); navigator.serviceWorker.register('sw.js'); }
  try { await Store.load(); } catch { return view.append(el('p', '', 'This browser won\'t let the app store anything, so it can\'t work here.')); }
  index(); await render(); if (await Store.get('key')) Store.sync();
})();
