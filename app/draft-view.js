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

const STATUS = {
  checked: ['checked', 'checked'],
  retrieved: ['retrieved · matched', 'retrieved'],
  suggested: ['suggested · unverified', 'unverified'],
};

function refItem(r) {
  const li = el('li');
  const [label, kind] = STATUS[r.reviewStatus] || STATUS.suggested;
  li.append(link(r.title, r.url), document.createTextNode(' '), badge(label, kind));
  const meta = [r.identifier, r.claim && `supports: ${r.claim}`].filter(Boolean).join(' · ');
  if (meta) li.append(el('span', meta, 'ref-meta'));
  return li;
}

/** Compact reference list grouped by status; collapsed when long. */
export function referenceBlock(refs, title = 'References') {
  const counts = ['retrieved', 'checked', 'suggested'].map((k) => [k, refs.filter((r) => (r.reviewStatus || 'suggested') === k).length]).filter(([, n]) => n);
  const d = el('details', null, 'refs-block');
  if (refs.length <= 3) d.open = true;
  d.append(el('summary', `${title} (${refs.length}) · ${counts.map(([k, n]) => `${n} ${k}`).join(' · ')}`));
  const ul = el('ul', null, 'refs');
  const order = { checked: 0, retrieved: 1, suggested: 2 };
  [...refs].sort((a, b) => order[a.reviewStatus] - order[b.reviewStatus]).forEach((r) => ul.append(refItem(r)));
  d.append(ul);
  return d;
}

function collapsible(summary, items, cls) {
  const d = el('details', null, cls || 'notes-block');
  d.append(el('summary', `${summary} (${items.length})`));
  const ul = el('ul');
  items.forEach((x) => ul.append(el('li', x)));
  d.append(ul);
  return d;
}

const RELATIONSHIP = {
  composition: 'Composition', counting: 'Counting', ratio: 'Ratio', 'unit-conversion': 'Unit conversion', geometry: 'Geometry',
  'rate-of-change': 'Rate of change', statistics: 'Statistics', 'physical-property': 'Physical property', 'physical-law': 'Physical law', other: 'Relationship',
};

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
  if (doc.generation.method !== 'human-authored' && doc.review.status === 'draft') {
    nodes.push(el('p', 'Unreviewed AI draft: verify etymology, definitions and suggested references before relying on them.', 'notice compact'));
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

  nodes.push(panel('Etymology', el('p', doc.etymology.text), referenceBlock(doc.etymology.references)));

  if (doc.definitions.length) {
    const ol = el('ol');
    for (const d of doc.definitions) {
      const li = el('li');
      li.append(el('em', d.partOfSpeech + ' '), document.createTextNode(d.text));
      if (d.references.length) li.append(referenceBlock(d.references));
      ol.append(li);
    }
    nodes.push(panel('Definitions', ol));
  }
  if (doc.usage.length) {
    const ul = el('ul');
    doc.usage.forEach((u) => ul.append(el('li', u.text + (u.register ? ` — ${u.register}` : ''))));
    nodes.push(panel('Usage', ul));
  }
  if (doc.readingPoints.length) {
    const wrap = el('div', null, 'tablewrap');
    wrap.tabIndex = 0; wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', 'Reading points table (scrolls horizontally)');
    const t = el('table');
    const thead = el('thead'); const hr = el('tr');
    for (const h of ['Good imagination (fiction)', 'Specific observation (non-fiction, to check)']) { const th = el('th', h); th.scope = 'col'; hr.append(th); }
    thead.append(hr);
    const tb = el('tbody');
    for (const r of doc.readingPoints) { const tr = el('tr'); tr.append(el('td', r.fiction), el('td', r.nonfiction)); tb.append(tr); }
    t.append(thead, tb); wrap.append(t);
    nodes.push(panel('Reading points', wrap));
  }

  if (doc.retrievedData?.length) {
    const wrap = el('div', null, 'tablewrap');
    wrap.tabIndex = 0; wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', 'Retrieved data table');
    const t = el('table'); const hr = el('tr');
    for (const h of ['Data', 'Subject', 'Value', 'Source']) { const th = el('th', h); th.scope = 'col'; hr.append(th); }
    const thead = el('thead'); thead.append(hr);
    const tb = el('tbody');
    for (const x of doc.retrievedData) {
      const tr = el('tr');
      const src = el('td'); src.append(link(x.reference.identifier || x.reference.title, x.reference.url), document.createTextNode(' '), badge(STATUS[x.reference.reviewStatus][0], STATUS[x.reference.reviewStatus][1]));
      tr.append(el('td', x.kind.replace('-', ' ')), el('td', x.subject), el('td', x.value + (x.unit ? ` ${x.unit}` : '')), src);
      tb.append(tr);
    }
    t.append(thead, tb); wrap.append(t);
    nodes.push(panel('Retrieved data', el('p', 'Fetched from a database by a fixed lookup and matched to the claim shown. Retrieval is not an editorial check.', 'muted'), wrap));
  }

  const total = doc.mathematics.length;
  doc.mathematics.forEach((m, i) => {
    const p = panel(null);
    p.classList.add('math');
    p.dataset.relationship = m.relationshipType || 'other';
    p.append(el('div', `Mathematical relationship ${i + 1} of ${total} · ${RELATIONSHIP[m.relationshipType] || 'Relationship'}`, 'eyebrow'), el('h2', m.title));
    const b = el('p', null, 'badges');
    b.append(badge(m.claimKind.replace('-', ' '), 'kind'), verificationBadge(m));
    p.append(b, el('p', m.description));
    const expr = el('div', null, 'math-block');
    expr.append(el('h3', 'Expression (written)'), el('div', `\\[${m.tex}\\]`, 'math-tex'));
    p.append(expr);
    const corr = el('div', null, 'math-block');
    corr.append(el('h3', 'Correspondence to a physical system'),
      el('p', m.correspondence || (m.correspondence === null ? 'This relationship stays within arithmetic or notation.' : 'Not stated in this draft.')));
    p.append(corr);
    for (const ev of m.verification.evidence) { const e = el('p', null, 'muted'); e.append(document.createTextNode(`Evidence (${ev.kind}): `), link(ev.reference, ev.reference)); p.append(e); }
    if (m.model) {
      const notes = [];
      const ok = registry && registry.get(m.model.id) && registry.get(m.model.id).version === m.model.version &&
        renderModel(registry, m.model.id, p, { params: m.model.parameters, inputs: m.model.inputs, onInvalid: (msg) => notes.push(msg) });
      if (!ok) p.append(el('p', `Interactive model “${m.model.id}” is unavailable in this version of the app.`, 'muted'));
      notes.forEach((n) => p.append(el('p', `Model values reset to defaults: ${n}`, 'muted')));
    } else {
      p.append(el('p', 'No supported interactive model for this expression.', 'muted'));
    }
    if (m.assumptions.length || m.limitations.length) {
      const row = el('div', null, 'collapsibles');
      if (m.assumptions.length) row.append(collapsible('Assumptions', m.assumptions));
      if (m.limitations.length) row.append(collapsible('Limitations', m.limitations));
      p.append(row);
    }
    nodes.push(p);
  });
  if (!total) nodes.push(panel('Mathematics', el('p', doc.mathematicsNote || 'No mathematical relationship is proposed for this word.')));

  if (doc.measurements?.length) {
    const ul = el('ul');
    for (const x of doc.measurements) { const li = el('li'); li.append(el('strong', x.quantity + ': '), document.createTextNode(`${x.relationship} Method: ${x.method}`)); ul.append(li); }
    nodes.push(panel('Proposed measurements', el('p', 'Quantities an investigator could measure. Proposals, not results.', 'muted'), ul));
  }
  if (doc.observations.length) {
    const ul = el('ul');
    for (const o of doc.observations) { const li = el('li', o.text); li.append(referenceBlock(o.evidence, 'Evidence')); ul.append(li); }
    nodes.push(panel('Physical records', ul));
  }
  const extra = el('div', null, 'collapsibles');
  if (doc.assumptions.length) extra.append(collapsible('Assumptions', doc.assumptions));
  if (doc.limitations.length) extra.append(collapsible('Limitations', doc.limitations));
  if (doc.generationNotes?.length) extra.append(collapsible('Checks applied to this draft', doc.generationNotes, 'notes-block checks'));
  if (extra.children.length) nodes.push(panel('Notes', extra));
  nodes.push(el('p', `Contract ${doc.contract} · generator ${doc.generation.generator ?? 'n/a'} · request ${doc.generation.requestId ?? entry.id}`, 'muted'));
  return nodes;
}
