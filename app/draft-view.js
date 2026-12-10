// Rendering of word-exploration contract documents (AI drafts and imports).
// Text goes through textContent; models go through the trusted registry renderer.
import { renderModel } from '../assets/models/render.js';

function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
function link(text, href) { const a = el('a', text); a.href = href; if (/^https:/.test(href)) a.rel = 'noopener noreferrer'; return a; }
function panel(title, ...kids) { const s = el('section', null, 'panel'); if (title) s.append(el('h2', title)); s.append(...kids.filter(Boolean)); return s; }

export function badge(text, kind) {
  const b = el('span', text, `badge badge-${kind}`);
  b.dataset.badge = kind;
  return b;
}

/** Status badges that distinguish published, draft, saved, reviewed and verified research. */
export function statusBadges(doc, { saved = false } = {}) {
  const row = el('p', null, 'badges');
  if (doc.publication.state === 'published') row.append(badge('Published research', 'published'));
  if (doc.generation.method !== 'human-authored') row.append(badge(doc.generation.method === 'ai-assisted' ? 'AI-assisted draft' : 'AI-generated draft', 'draft'));
  if (doc.generation.generator === 'mock') row.append(badge('Mock (development) draft', 'mock'));
  if (doc.review.status === 'approved') row.append(badge('Editorially reviewed', 'reviewed'));
  else if (doc.review.status === 'in-review') row.append(badge('In editorial review', 'reviewed'));
  else row.append(badge('Unreviewed', 'unreviewed'));
  if (saved) row.append(badge('Saved on this device', 'saved'));
  return row;
}

export function verificationBadge(m) {
  const v = m.verification;
  const kinds = new Set(v.evidence.map((e) => e.kind));
  if (v.status === 'formally-verified' && kinds.has('formal-proof')) return badge('Formally verified', 'verified');
  if (v.status === 'numerically-checked' && kinds.has('numerical-test')) return badge('Numerically checked', 'checked');
  return badge(m.claimKind === 'proved-relationship' ? 'Proof pending' : 'Unverified expression', 'unverified');
}

function referenceList(refs) {
  const ul = el('ul', null, 'refs');
  for (const r of refs) {
    const li = el('li');
    li.append(link(r.title, r.url), document.createTextNode(' '), r.reviewStatus === 'checked' ? badge('checked', 'checked') : badge('suggested · unverified', 'unverified'));
    ul.append(li);
  }
  return ul;
}

export function renderDraft(entry, { registry, saved, actions, publishedRecord } = {}) {
  const doc = entry.document;
  const nodes = [];
  const head = el('div', null, 'record-head');
  const box = el('div');
  box.append(el('div', `Research draft · ${new Date(doc.generation.generatedAt || entry.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`, 'eyebrow'), el('h1', `#${doc.word}`));
  head.append(box);
  if (actions) head.append(actions);
  nodes.push(head, statusBadges(doc, { saved }));
  nodes.push(el('p', doc.summary || '', 'lead'));
  if (doc.generation.method !== 'human-authored') {
    nodes.push(el('p', 'This draft was generated automatically and has not been checked by an editor. Treat etymology, definitions and references as suggestions to verify.', 'notice'));
  }
  if (publishedRecord) {
    const p = el('p', null, 'notice info');
    p.append(document.createTextNode('Published research exists for this word: '), link(`#${doc.word} (published)`, `#/word/${doc.word}`));
    nodes.push(p);
  }
  if (doc.pronunciation) {
    const p = el('p');
    p.append(el('strong', 'Pronunciation: '), document.createTextNode(doc.pronunciation.ipa + (doc.pronunciation.dialect ? ` (${doc.pronunciation.dialect}) ` : ' ')),
      doc.pronunciation.status === 'checked' ? badge('checked', 'checked') : badge('unverified', 'unverified'));
    nodes.push(p);
  }

  nodes.push(panel('Etymology', el('p', doc.etymology.text), el('h3', 'References'), referenceList(doc.etymology.references)));

  if (doc.definitions.length) {
    const ol = el('ol');
    for (const d of doc.definitions) {
      const li = el('li');
      li.append(el('em', d.partOfSpeech + ' '), document.createTextNode(d.text));
      if (d.references.length) li.append(referenceList(d.references));
      ol.append(li);
    }
    nodes.push(panel('Definitions (convention)', ol));
  }
  if (doc.usage.length) {
    const ul = el('ul');
    doc.usage.forEach((u) => ul.append(el('li', u.text + (u.register ? ` — ${u.register}` : ''))));
    nodes.push(panel('Usage (convention)', ul));
  }
  if (doc.readingPoints.length) {
    const wrap = el('div', null, 'tablewrap');
    wrap.tabIndex = 0; wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', 'Reading points table (scrolls horizontally)');
    const t = el('table');
    const thead = el('thead'); const hr = el('tr');
    for (const h of ['Good imagination (fiction)', 'Specific observation (non-fiction)']) { const th = el('th', h); th.scope = 'col'; hr.append(th); }
    thead.append(hr);
    const tb = el('tbody');
    for (const r of doc.readingPoints) { const tr = el('tr'); tr.append(el('td', r.fiction), el('td', r.nonfiction)); tb.append(tr); }
    t.append(thead, tb); wrap.append(t);
    nodes.push(panel('Reading points', wrap, el('p', 'Non-fiction points are statements to check, not records of measurements.', 'muted')));
  }

  for (const m of doc.mathematics) {
    const p = panel(null);
    p.classList.add('math');
    const h = el('h2', m.title);
    p.append(h, el('p', null, 'badges'));
    p.lastChild.append(badge(m.claimKind.replace('-', ' '), 'kind'), verificationBadge(m));
    p.append(el('p', m.description), el('div', `\\[${m.tex}\\]`, 'math-tex'));
    for (const ev of m.verification.evidence) { const e = el('p', null, 'muted'); e.append(document.createTextNode(`Evidence (${ev.kind}): `), link(ev.reference, ev.reference)); p.append(e); }
    if (m.assumptions.length) { p.append(el('h3', 'Assumptions')); const ul = el('ul'); m.assumptions.forEach((x) => ul.append(el('li', x))); p.append(ul); }
    if (m.limitations.length) { p.append(el('h3', 'Limitations')); const ul = el('ul'); m.limitations.forEach((x) => ul.append(el('li', x))); p.append(ul); }
    if (m.model) {
      const ok = registry && registry.get(m.model.id) && registry.get(m.model.id).version === m.model.version && renderModel(registry, m.model.id, p, { params: m.model.parameters });
      if (!ok) p.append(el('p', `Interactive model “${m.model.id}” is unavailable in this version of the app.`, 'muted'));
    } else {
      p.append(el('p', 'No supported interactive model for this expression.', 'muted'));
    }
    nodes.push(p);
  }
  if (!doc.mathematics.length) nodes.push(panel('Mathematics', el('p', doc.mathematicsNote || 'No mathematical relationship is proposed for this word.')));

  if (doc.measurements?.length) {
    const ul = el('ul');
    for (const x of doc.measurements) { const li = el('li'); li.append(el('strong', x.quantity + ': '), document.createTextNode(`${x.relationship} Method: ${x.method}`)); ul.append(li); }
    nodes.push(panel('Proposed measurements', el('p', 'Measurable relationships an investigator could test. These are proposals, not measured results.', 'muted'), ul));
  }
  if (doc.observations.length) {
    const ul = el('ul');
    for (const o of doc.observations) { const li = el('li', o.text); li.append(referenceList(o.evidence)); ul.append(li); }
    nodes.push(panel('Physical records', ul));
  }
  const notes = [...doc.assumptions.map((x) => ['Assumption', x]), ...doc.limitations.map((x) => ['Limitation', x])];
  if (notes.length) {
    const ul = el('ul');
    notes.forEach(([k, x]) => { const li = el('li'); li.append(el('strong', k + ': '), document.createTextNode(x)); ul.append(li); });
    nodes.push(panel('Assumptions and limitations', ul));
  }
  const meta = el('p', `Contract ${doc.contract} · generator ${doc.generation.generator ?? 'n/a'} · request ${doc.generation.requestId ?? entry.id}`, 'muted');
  nodes.push(meta);
  return nodes;
}
