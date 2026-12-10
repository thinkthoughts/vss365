// vss365 app — Today, Explore, Library, Saved.
// Content comes from /research.json (authoritative) and model specs; all
// rendering uses textContent and trusted renderers.
import { words, latest, findWord, otherResearch, sortWords, pathOf, search, parseWordInput, newPublications } from './lib/records.js';
import { loadResearch, freshness } from './lib/data.js';
import { createSavedStore } from './lib/saved.js';
import { loadRegistry } from './models/registry.js';
import { renderModel } from './models/render.js';

export const APP_VERSION = '0.1.0';
const SEEN_KEY = 'vss-app-seen-ids-v1';
const $ = (s) => document.querySelector(s);
const view = $('#view');
const statusLine = $('#status');
const store = (() => { try { return window.localStorage; } catch { return null; } })();
const saved = createSavedStore(store);

const state = { result: null, registry: null, fresh: [], libraryOrder: 'chronological', query: '', lookup: null, loading: false, firstRender: true };

// ---------- DOM helpers ----------
function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
function a(text, href) { const n = el('a', text); n.href = href; return n; }
function section(cls = 'panel', ...kids) { const s = el('section', null, cls); s.append(...kids.filter(Boolean)); return s; }

/** Internal /research/<word>/ links stay inside the app when the word is published. */
function smartLink(text, url) {
  const m = /^\/research\/([a-z][a-z-]*)\/$/.exec(url);
  const records = state.result?.records ?? [];
  if (m && findWord(records, m[1])) return a(text, `#/word/${m[1]}`);
  return a(text, url);
}

// ---------- Theme (shares the website's stored preference) ----------
const themeButton = $('#theme');
function syncTheme() {
  const dark = document.documentElement.dataset.theme === 'dark';
  themeButton.textContent = dark ? '◐ Light' : '◐ Dark';
  themeButton.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#251638' : '#7131b6');
}
themeButton.addEventListener('click', () => {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  try { store?.setItem('vss-theme', t); } catch { /* ignore */ }
  syncTheme();
});
syncTheme();

// ---------- MathJax (same CDN build and delimiters as /assets/site.js) ----------
let mathjax;
function typeset(root) {
  if (!root || !/\\\(|\\\[/.test(root.textContent)) return;
  if (!mathjax) {
    window.MathJax = {
      loader: { load: ['ui/safe'] },
      tex: { inlineMath: [['\\(', '\\)']], displayMath: [['\\[', '\\]']], packages: { '[-]': ['autoload', 'require'] } },
      startup: { typeset: false },
    };
    mathjax = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/mathjax@3.2.2/es5/tex-chtml.js';
      s.onload = () => window.MathJax.startup.promise.then(resolve, reject);
      s.onerror = () => reject(new Error('MathJax unavailable; TeX shown as text.'));
      document.head.append(s);
    });
  }
  mathjax.then(() => window.MathJax.typesetPromise([root])).catch((e) => console.info(e.message ?? e));
}

// ---------- Record rendering ----------
const ZODIAC = { Aries: '♈', Taurus: '♉', Gemini: '♊', Cancer: '♋', Leo: '♌', Virgo: '♍', Libra: '♎', Scorpio: '♏', Sagittarius: '♐', Capricorn: '♑', Aquarius: '♒', Pisces: '♓' };
const zodiac = (r) => r.zodiac ? `${ZODIAC[r.zodiac.split(' ')[0]] ?? ''} ${r.zodiac}`.trim() : '';
const longDate = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });

function saveButton(r) {
  const b = el('button', null, 'save');
  b.type = 'button';
  const sync = () => {
    const on = saved.has(r.id);
    b.setAttribute('aria-pressed', String(on));
    b.textContent = on ? '♥ Saved' : '♡ Save';
    b.setAttribute('aria-label', on ? `Remove #${r.word ?? r.title} from saved` : `Save #${r.word ?? r.title} on this device`);
  };
  b.addEventListener('click', () => {
    const result = saved.toggle(r);
    if (result === null) announce('Saving is unavailable: this browser blocks local storage.');
    sync();
  });
  sync();
  return b;
}

function pairsTable(r) {
  const wrap = el('div', null, 'tablewrap');
  const t = el('table');
  const head = el('tr');
  for (const h of ['Good imagination (fiction)', 'Specific observation (non-fiction)']) { const th = el('th', h); th.scope = 'col'; head.append(th); }
  const thead = el('thead'); thead.append(head);
  const tbody = el('tbody');
  for (const p of r.pairs) { const tr = el('tr'); p.forEach((x) => tr.append(el('td', x))); tbody.append(tr); }
  t.append(thead, tbody);
  wrap.append(t);
  return wrap;
}

function mathPanel(m) {
  const p = section('panel math');
  p.append(el('h2', m.title));
  if (m.description) p.append(el('p', m.description));
  p.append(el('div', `\\[${m.tex}\\]`, 'math-tex'));
  if (m.note) p.append(el('p', m.note, 'muted'));
  if (m.model) {
    if (!state.registry || !renderModel(state.registry, m.model, p)) {
      const link = el('p', 'This interactive model is available on the published research page.', 'muted');
      p.append(link);
    }
  }
  return p;
}

function renderRecord(r) {
  const nodes = [];
  const head = el('div', null, 'record-head');
  const titleBox = el('div');
  titleBox.append(el('div', [r.subject, zodiac(r), r.date && longDate(r.date)].filter(Boolean).join(' · '), 'eyebrow'), el('h1', r.word ? `#${r.word}` : r.title));
  head.append(titleBox, saveButton(r));
  nodes.push(head);
  if (r.description) nodes.push(el('p', r.description, 'lead'));

  if (r.etymology) {
    const s = section('panel', el('h2', 'Etymology'), el('p', r.etymology));
    for (const u of r.sources || []) { const p = el('p'); const ref = (() => { try { const x = new URL(u); return x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/$/, ''); } catch { return u; } })(); p.append(document.createTextNode(r.usage ? 'Etymology reference: ' : 'Etymology reference (review pending): '), a(ref, u)); s.append(p); }
    nodes.push(s);
  }
  if (r.usage?.length) {
    const s = section('panel', el('h2', 'Usage (English)'));
    for (const u of r.usage) { const p = el('p'); p.append(smartLink(u.label, u.url), document.createTextNode(' — ' + u.text)); s.append(p); }
    nodes.push(s);
  }
  if (r.pairs?.length) {
    nodes.push(section('panel', el('h2', 'Reading points'), el('p', 'A good imagination encourages a specific observation of local relationships.'), pairsTable(r),
      el('p', 'Illustrative examples of relationships to investigate; not records of measurements or quotations from published poems.', 'muted')));
  }
  for (const m of r.math || []) nodes.push(mathPanel(m));
  if (r.shortIdeas?.length) {
    const ul = el('ul', null, 'chips');
    r.shortIdeas.forEach((x) => ul.append(el('li', x)));
    nodes.push(section('panel', el('h2', 'Short — Revolution (Now)'), ul));
  }
  if (r.culture?.length) {
    const s = section('panel', el('h2', 'Cultural correspondence'));
    for (const c of r.culture) { s.append(el('h3', c.title), el('p', c.text)); if (c.url) s.append(a(c.linkLabel || 'Source', c.url)); }
    nodes.push(s);
  }
  const links = [...(r.researchLinks || []), ...(r.observationSources || [])];
  if (links.length) {
    const s = section('panel', el('h2', 'Research correspondence'));
    for (const u of links) { const p = el('p'); p.append(smartLink(u.label, u.url)); if (u.text) p.append(document.createTextNode(' — ' + u.text)); s.append(p); }
    nodes.push(s);
  }
  if (r.poem?.text) nodes.push(section('panel short-work', el('h2', 'Short'), el('div', r.poem.text, 'archive-poem'), el('p', [r.poem.author, r.poem.date].filter(Boolean).join(' · '), 'date')));
  const more = el('p');
  more.append(a(`Read #${r.word ?? r.title} on vss365.now →`, pathOf(r)));
  nodes.push(more);
  return nodes;
}

function card(r, { note } = {}) {
  const li = el('li');
  const t = el('article', null, 'tile');
  const h = el('h3');
  h.append(a(r.word ? `#${r.word}` : r.title, r.word ? `#/word/${r.word}` : pathOf(r)));
  t.append(el('div', [r.date ? longDate(r.date) : r.subject, zodiac(r)].filter(Boolean).join(' · '), 'eyebrow'), h);
  if (r.description) t.append(el('p', r.description));
  if (note) t.append(el('p', note, 'date'));
  li.append(t);
  return li;
}
const cardList = (records, opts) => { const ul = el('ul', null, 'cards'); records.forEach((r) => ul.append(card(r, opts?.(r)))); return ul; };

function unavailable() {
  return section('notice', el('strong', 'Published research is unavailable right now.'), el('p', 'Check your connection, then refresh. Saved words remain readable in Saved.'));
}

// ---------- Views ----------
const views = {
  today() {
    document.title = 'Today — vss365';
    const recs = state.result?.records ?? [];
    const r = latest(recs);
    if (!r) return [el('h1', 'Today'), unavailable()];
    const nodes = [];
    if (state.fresh.length) {
      const n = section('notice info');
      n.append(el('strong', state.fresh.length === 1 ? 'New publication' : `${state.fresh.length} new publications`), document.createTextNode(': '));
      state.fresh.forEach((f, i) => { if (i) n.append(document.createTextNode(', ')); n.append(a('#' + f.word, '#/word/' + f.word)); });
      nodes.push(n);
    }
    nodes.push(el('div', 'Today’s word', 'eyebrow'), ...renderRecord(r));
    const recent = words(recs).slice(1, 5);
    if (recent.length) nodes.push(section('', el('h2', 'Recent words'), cardList(recent)));
    return nodes;
  },

  word(word) {
    const recs = state.result?.records ?? [];
    const r = findWord(recs, word);
    if (r) { document.title = `#${r.word} — vss365`; return renderRecord(r); }
    const s = saved.list().find((i) => i.word === word);
    if (s) { document.title = `#${word} — vss365`; return [section('notice', el('p', 'Showing your saved copy; the live record is currently unavailable.')), ...renderRecord(s.record)]; }
    document.title = `#${word} — vss365`;
    return [notPublished(word)];
  },

  explore() {
    document.title = 'Explore — vss365';
    const recs = state.result?.records ?? [];
    const nodes = [el('h1', 'Explore')];

    // Word lookup (future AI-assisted generation entry point).
    const form = el('form');
    form.setAttribute('role', 'search');
    form.setAttribute('aria-label', 'Look up a word');
    const label = el('label', 'Look up a word');
    const input = el('input');
    Object.assign(input, { name: 'word', type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: false, placeholder: 'e.g. glimmer', maxLength: 41, id: 'lookup-word' });
    input.setAttribute('enterkeyhint', 'go');
    label.append(input);
    const go = el('button', 'Look up'); go.type = 'submit';
    form.append(label, go);
    const err = el('p', null, 'field-error'); err.id = 'lookup-error'; err.hidden = true; err.setAttribute('role', 'alert');
    input.setAttribute('aria-describedby', 'lookup-error');
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const p = parseWordInput(input.value);
      if (!p.ok) { err.textContent = p.reason; err.hidden = false; input.setAttribute('aria-invalid', 'true'); input.focus(); return; }
      location.hash = `#/word/${p.word}`;
    });
    nodes.push(form, err);

    // Search over published research.
    const sLabel = el('label', 'Search published research');
    const q = el('input');
    Object.assign(q, { type: 'search', id: 'search', value: state.query, placeholder: 'Word, etymology, reading point or date' });
    sLabel.append(q);
    const bar = el('div', null, 'toolbar'); bar.append(sLabel);
    const count = el('p', null, 'muted'); count.setAttribute('aria-live', 'polite'); count.id = 'search-count';
    const results = el('div');
    const run = () => {
      state.query = q.value;
      if (!recs.length) { results.replaceChildren(unavailable()); count.textContent = ''; return; }
      const found = search(recs, q.value);
      count.textContent = found.length === 1 ? '1 result' : `${found.length} results`;
      results.replaceChildren(found.length ? cardList(found) : el('p', 'No published research matches this search.'));
    };
    q.addEventListener('input', run);
    run();
    nodes.push(bar, count, results);
    return nodes;
  },

  library() {
    document.title = 'Library — vss365';
    const recs = state.result?.records ?? [];
    const nodes = [el('h1', 'Library')];
    if (!recs.length) return [...nodes, unavailable()];
    const label = el('label', 'Order');
    const sel = el('select'); sel.id = 'library-order';
    for (const [v, t] of [['chronological', 'Chronological (newest first)'], ['alphabetical', 'Alphabetical']]) { const o = el('option', t); o.value = v; sel.append(o); }
    sel.value = state.libraryOrder;
    label.append(sel);
    const bar = el('div', null, 'toolbar'); bar.append(label);
    const list = el('div'); list.id = 'library-list';
    const render = () => { state.libraryOrder = sel.value; list.replaceChildren(cardList(sortWords(recs, sel.value))); };
    sel.addEventListener('change', render);
    render();
    nodes.push(bar, list);
    const other = otherResearch(recs);
    if (other.length) nodes.push(section('', el('h2', 'Literacy and Verification'), cardList(other)));
    return nodes;
  },

  saved() {
    document.title = 'Saved — vss365';
    const items = saved.list();
    const nodes = [el('h1', 'Saved'), el('p', 'Saved on this device only — no account required. Clearing site data removes saved words.', 'muted')];
    if (!items.length) { nodes.push(el('p', 'Saved words appear here. Use ♡ Save on any word.')); return nodes; }
    const recs = state.result?.records ?? [];
    const ul = el('ul', null, 'cards');
    for (const i of items) {
      const live = recs.find((r) => r.id === i.id) ?? i.record;
      const li = card(live, { note: 'Saved ' + new Date(i.savedAt).toLocaleDateString() });
      const rm = el('button', 'Remove'); rm.type = 'button';
      rm.setAttribute('aria-label', `Remove #${live.word ?? live.title} from saved`);
      rm.addEventListener('click', () => { saved.remove(i.id); route(); announce(`Removed #${live.word ?? live.title}.`); });
      li.firstChild.append(rm);
      ul.append(li);
    }
    nodes.push(ul);
    return nodes;
  },
};

function notPublished(word) {
  const s = section('notice');
  s.dataset.state = 'not-published';
  s.append(el('h1', '#' + word), el('p', `#${word} is not yet published on vss365.now.`, 'lead'),
    el('p', 'Published research appears here after editorial review. AI-assisted word exploration is planned for a later phase; this app shows published records only.'));
  const p = el('p'); p.append(a('Search published research →', '#/explore')); s.append(p);
  return s;
}

// ---------- Router ----------
function route() {
  const hash = location.hash || '#/today';
  const [, name = 'today', arg] = /^#\/([a-z]+)(?:\/([^?]*))?/.exec(hash) || [];
  let nodes;
  let tab = name;
  if (name === 'word') { nodes = views.word(decodeURIComponent(arg || '').toLowerCase()); tab = 'explore'; }
  else if (views[name]) nodes = views[name]();
  else { nodes = views.today(); tab = 'today'; }
  view.replaceChildren(...nodes);
  for (const t of document.querySelectorAll('.tabs a')) {
    if (t.dataset.tab === tab) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
  }
  if (!state.firstRender) { view.focus({ preventScroll: true }); window.scrollTo(0, 0); }
  state.firstRender = false;
  typeset(view);
}
window.addEventListener('hashchange', route);

// ---------- Status line ----------
let transient = '';
function announce(msg) { transient = msg; renderStatus(); setTimeout(() => { transient = ''; renderStatus(); }, 6000); }
function renderStatus() {
  const r = state.result;
  if (state.loading && !r) { statusLine.textContent = 'Loading published research…'; return; }
  const f = freshness(r);
  statusLine.dataset.level = f.level;
  const parts = [];
  const when = r.fetchedAt ? new Date(r.fetchedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : null;
  if (f.level === 'live') parts.push(`Published research · updated ${when}`);
  else if (f.level === 'cached') parts.push(`Offline copy from ${when} — newer research may exist.`);
  else parts.push('Published research unavailable.');
  if (r.rejected?.length) parts.push(`${r.rejected.length} malformed record${r.rejected.length > 1 ? 's' : ''} skipped.`);
  if (transient) parts.push(transient);
  statusLine.textContent = parts.join(' ');
  statusLine.dataset.stale = String(f.stale);
}

// ---------- Data ----------
async function refresh() {
  state.loading = true;
  const result = await loadResearch({ storage: store });
  state.loading = false;
  if (result.source === 'none' && state.result?.records?.length) {
    state.result = { ...state.result, source: state.result.source === 'network' ? 'local-snapshot' : state.result.source };
  } else {
    state.result = result;
  }
  if (result.records.length) {
    let seen = null;
    try { seen = JSON.parse(store?.getItem(SEEN_KEY) ?? 'null'); } catch { /* ignore */ }
    const ids = words(result.records).map((r) => r.id);
    if (Array.isArray(seen)) {
      const fresh = newPublications(seen, result.records);
      if (fresh.length) state.fresh = [...fresh, ...state.fresh.filter((f) => !fresh.some((x) => x.id === f.id))];
    }
    try { store?.setItem(SEEN_KEY, JSON.stringify(ids)); } catch { /* ignore */ }
  }
  renderStatus();
  route();
}

$('#refresh').addEventListener('click', () => { announce('Refreshing…'); refresh(); });
window.addEventListener('online', () => refresh());
document.addEventListener('visibilitychange', () => {
  const age = state.result?.fetchedAt ? Date.now() - new Date(state.result.fetchedAt) : Infinity;
  if (document.visibilityState === 'visible' && age > 10 * 60 * 1000) refresh();
});

// ---------- Service worker (scope /app/ only) ----------
if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('/app/sw.js', { scope: '/app/' }).catch((e) => console.warn('Service worker unavailable', e));
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) announce('App updated to the latest version.'); });
}

// ---------- Start ----------
(async () => {
  try { state.registry = await loadRegistry(); } catch (e) { console.warn('Model registry unavailable', e); }
  if (state.registry?.rejected.length) console.warn('Rejected model specs', state.registry.rejected);
  await refresh();
})();

window.vssApp = { state, version: APP_VERSION, refresh };
