'use strict';
// Turns a page of the book into elements. Text only ever becomes text, never markup or code.
const MD = (() => {
  const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };

  // Same rule as sync.py: blank lines split blocks, a code fence stays whole.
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
  const body = t => t.replace(/^---\n[\s\S]*?\n---\n/, '');

  const INLINE = [
    [/%%[\s\S]*?%%/, () => ''],
    [/`([^`]+)`/, (m, o) => m[1].startsWith('$=') ? o.live(m[1]) : el('code', '', m[1])],
    [/\\([\\`*_{}\[\]()#+\-.!|~<>$])/, m => m[1]],
    [/\[\[([^\]|\\]+)(?:\\?\|([^\]]+))?\]\]/, (m, o) => o.link(m[1].trim(), m[2] ?? m[1])],
    [/\[([^\]]+)\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)\)/, (m, o) => ext(m[2], inline(m[1], o))],
    [/https?:\/\/[^\s<>)\]]*[^\s<>)\].,;:]/, m => ext(m[0], [m[0]])],
    [/<br ?\/?>/, () => el('br')],
    [/&lt;/, () => '<'],
    [/\*\*\*(?=\S)([^*]*[^*\s])\*\*((?:\*\*[^*]+\*\*|[^*])*)\*(?!\*)/, (m, o) => el('em', '', el('strong', '', ...inline(m[1], o)), ...inline(m[2], o))],
    [/\*\*(?=\S)([\s\S]*?\S)\*\*(?!\*)/, (m, o) => el('strong', '', ...inline(m[1], o))],
    [/\*(?=[^\s*])((?:\*\*[^*]+\*\*|[^*])+?)(?<!\s)\*(?!\*)/, (m, o) => el('em', '', ...inline(m[1], o))],
    [/ \^([a-zA-Z0-9-]+)(?=\n|$)/, m => { const e = el('span'); e.dataset.at = m[1]; return e; }], // the spot a link points to
    [/\n/, () => el('br')],
  ];
  function ext(url, kids) { const a = el('a', 'out', ...kids); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; }
  function inline(s, o) {
    const out = [];
    while (s) {
      let best = null, make;
      for (const [r, f] of INLINE) { const m = r.exec(s); if (m && (!best || m.index < best.index)) { best = m; make = f; } }
      if (!best) { out.push(s); break; }
      if (best.index) out.push(s.slice(0, best.index));
      out.push(make(best, o));
      s = s.slice(best.index + best[0].length);
    }
    return out;
  }

  const ITEM = /^(\s*)([-*]|\d+\.)\s+(.*)$/;
  const isTable = (l, i) => /^\s*\|/.test(l[i]) && /^\s*\|?[\s:|-]*-[\s:|-]*$/.test(l[i + 1] || '');
  const cells = r => r.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));

  function parse(text, o) {
    const l = text.split('\n'), out = []; let i = 0;
    while (i < l.length) {
      const s = l[i]; let m;
      if (!s.trim()) { i++; continue; }
      if ((m = s.match(/^\s*(`{3,}|~{3,})\s*(\w*)/))) {
        const code = []; i++;
        while (i < l.length && l[i].trim() !== m[1]) code.push(l[i++]);
        i++; out.push(m[2] === 'dataviewjs' ? o.script(code.join('\n')) : el('pre', '', code.join('\n'))); continue;
      }
      if ((m = s.match(/^(#{1,6})\s+(.*)$/))) { out.push(el('h' + m[1].length, '', ...inline(m[2], o))); i++; continue; }
      if (/^\s*>/.test(s)) {
        const q = []; while (i < l.length && /^\s*>/.test(l[i])) q.push(l[i++].replace(/^\s*> ?/, ''));
        out.push(quote(q, o)); continue;
      }
      if (isTable(l, i)) {
        const head = cells(s), rows = []; i += 2;
        while (i < l.length && /^\s*\|/.test(l[i])) rows.push(cells(l[i++]));
        const cell = (t, c, n) => { const e = el(t, '', ...inline(c, o)); if (t === 'td') e.dataset.l = plain(head[n] || ''); return e; };
        out.push(el('div', 'scroll', el('table', head.length > 3 ? 'stack' : '', el('thead', '', el('tr', '', ...head.map(c => cell('th', c)))), el('tbody', '', ...rows.map(r => el('tr', '', ...r.map((c, n) => cell('td', c, n)))))))); continue;
      }
      if ((m = s.match(ITEM))) {
        const base = m[1].length, num = /\d/.test(m[2]), list = el(num ? 'ol' : 'ul');
        if (num) list.start = parseInt(m[2]);
        while (i < l.length && (m = l[i].match(ITEM)) && m[1].length === base && /\d/.test(m[2]) === num) {
          const item = [m[3]]; i++;
          while (i < l.length && l[i].trim() && (l[i].match(/^\s*/)[0].length > base)) item.push(l[i++].slice(base + 2));
          list.append(el('li', '', ...parse(item.map((x, n) => n ? x.replace(/^ (?=[-*] )/, '') : x).join('\n'), o).flatMap((e, n) => n === 0 && e.tagName === 'P' ? [...e.childNodes] : [e])));
          while (i < l.length && !l[i].trim() && ITEM.test(l[i + 1] || '') && l[i + 1].match(ITEM)[1].length === base) i++;
        }
        out.push(list); continue;
      }
      const p = [s.trim()]; i++;
      while (i < l.length && l[i].trim() && !/^\s*(>|#{1,6}\s|[-*]\s|1\.\s|`{3}|~{3})/.test(l[i]) && !isTable(l, i)) p.push(l[i++].trim());
      out.push(el('p', '', ...inline(p.join('\n'), o)));
    }
    return out;
  }
  function quote(q, o) {
    const m = q[0].match(/^\[!([\w-]+)(?:\|([^\]]*))?\]([+-]?)\s*(.*)$/);
    if (!m) return el('blockquote', '', ...parse(q.join('\n'), o));
    const [, kind, meta = '', fold, head] = m, inner = parse(q.slice(1).join('\n'), o), cls = 'c c-' + kind;
    if (kind === 'subtitle') return el('div', cls, ...inner);
    const bare = /\bbare\b/.test(meta) || !head;
    if (!fold || kind === 'safety') return el('div', cls, ...(bare ? [] : [el('div', 'ct', ...inline(head, o))]), ...inner);
    const d = el('details', cls, el('summary', 'ct', ...inline(head || kind, o)), ...inner);
    d.open = fold === '+';
    return d;
  }
  // words only, for search and labels
  const plain = s => s.replace(/ \^[a-zA-Z0-9-]+$/gm, '').replace(/%%[\s\S]*?%%/g, '').replace(/```[\s\S]*?```/g, '').replace(/`\$=[^`]*`/g, '').replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, '$1').replace(/\[([^\]]+)\]\(https?:[^)]*\)/g, '$1').replace(/\[![\w-]+[^\]]*\][+-]?/g, '').replace(/<br>/g, ' ').replace(/&lt;/g, '<').replace(/^[>\s]*(#+ )?/gm, '').replace(/[*`|\\]/g, '').replace(/\s+/g, ' ').trim();
  return { el, blocks, body, parse, inline, plain };
})();
