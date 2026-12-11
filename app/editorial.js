// Editorial publishing preparation (editorial mode only): review → edit → approve →
// destination → preview → publication package. The app never publishes: the editor
// runs the repository workflow (scripts/contract_to_record.py → scripts/publish.py).
import { validateWordExploration } from './lib/contract.js';
import { prepareRecord, approveDocument, publishCommand } from './lib/publish-prep.js';

function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
let uid = 0;
const field = (labelText, input) => { const id = `ed-${++uid}`; input.id = id; const l = el('label', labelText); l.htmlFor = id; const w = el('div', null, 'ed-field'); w.append(l, input); return w; };
function download(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

export function editorialPanel(entry, ctx) {
  const doc = entry.document;
  const wrap = el('details', null, 'panel editorial');
  wrap.id = 'editorial';
  wrap.append(el('summary', 'Editorial publishing'));
  const intro = el('p', 'Prepare this draft for publication. Approval and destination are explicit; publication happens in the repository with the command shown at the end.', 'muted');
  wrap.append(intro);
  const step = (n, title) => { const s = el('section', null, 'ed-step'); s.append(el('h3', `${n}. ${title}`)); wrap.append(s); return s; };

  // 1. Review
  const review = step(1, 'Review');
  for (const item of ['Definitions and usage', 'Etymology', 'Reading points', 'References', 'Mathematics and models']) {
    const c = el('input'); c.type = 'checkbox';
    const l = el('label', null, 'check'); l.append(c, document.createTextNode(' ' + item));
    review.append(l);
  }
  review.append(el('p', 'Checklist for your own review; it is not saved.', 'muted'));

  // 2. Edit
  const edit = step(2, 'Edit or export');
  const area = el('textarea', null, 'ed-json');
  area.value = JSON.stringify(doc, null, 2); area.rows = 12; area.spellcheck = false;
  edit.append(field('Research document (JSON)', area));
  const editMsg = el('p', null, 'muted'); editMsg.setAttribute('role', 'status');
  const saveEdit = el('button', 'Validate and save edits'); saveEdit.type = 'button';
  saveEdit.addEventListener('click', async () => {
    let next;
    try { next = JSON.parse(area.value); } catch { editMsg.textContent = 'The text is not valid JSON.'; return; }
    const problems = validateWordExploration(next, ctx.schema, { registry: ctx.registry });
    if (problems.length) { editMsg.textContent = 'Not saved: ' + problems.slice(0, 3).join('; '); return; }
    if (next.word !== entry.word) { editMsg.textContent = 'Not saved: the word must stay the same.'; return; }
    await ctx.drafts.put({ ...entry, document: next, editedAt: new Date().toISOString() });
    ctx.announce('Draft edits saved on this device.'); ctx.route();
  });
  const exp = el('button', 'Export JSON'); exp.type = 'button';
  exp.addEventListener('click', () => download(`draft-${entry.word}.json`, doc));
  const row = el('div', null, 'draft-actions'); row.append(saveEdit, exp);
  edit.append(row, editMsg);

  // 3. Approve
  const approve = step(3, 'Approve');
  const approved = doc.review.status === 'approved';
  if (approved) {
    approve.append(el('p', `Approved by ${doc.review.reviewers.join(', ')} on ${new Date(doc.review.reviewedAt).toLocaleString()}.`, 'notice info'));
  } else {
    approve.append(el('p', 'Mark each reference you have checked against its claim, then approve. Approval is recorded in the document.', 'muted'));
    const refs = [...doc.etymology.references, ...doc.definitions.flatMap((d) => d.references), ...(doc.retrievedData || []).map((x) => x.reference)];
    const boxes = [];
    for (const r of refs) {
      const c = el('input'); c.type = 'checkbox'; c.value = r.url;
      const l = el('label', null, 'check'); l.append(c, document.createTextNode(` Checked: ${r.title}${r.claim ? ` — ${r.claim}` : ''}`));
      boxes.push(c); approve.append(l);
    }
    const reviewer = el('input'); reviewer.maxLength = 80; reviewer.autocomplete = 'name';
    const notes = el('input'); notes.maxLength = 300;
    approve.append(field('Reviewer', reviewer), field('Review notes (optional)', notes));
    const msg = el('p', null, 'field-error'); msg.hidden = true; msg.setAttribute('role', 'alert');
    const go = el('button', 'Approve this document', 'primary'); go.type = 'button';
    go.addEventListener('click', async () => {
      if (!reviewer.value.trim()) { msg.textContent = 'Enter the reviewer name.'; msg.hidden = false; return; }
      const next = approveDocument(doc, { reviewer: reviewer.value, notes: notes.value.trim() || null, checkedUrls: boxes.filter((b) => b.checked).map((b) => b.value) });
      const problems = validateWordExploration(next, ctx.schema, { registry: ctx.registry });
      if (problems.length) { msg.textContent = 'Not approved: ' + problems[0]; msg.hidden = false; return; }
      await ctx.drafts.put({ ...entry, document: next, approvedAt: next.review.reviewedAt });
      ctx.announce(`Approved #${entry.word}.`); ctx.route();
      requestAnimationFrame(() => { const d = document.getElementById('editorial'); if (d) d.open = true; });
    });
    approve.append(go, msg);
  }

  // 4. Destination
  const dest = step(4, 'Destination');
  const coll = el('select');
  for (const c of ctx.config.collections) { const o = el('option', c.name); o.value = c.id; coll.append(o); }
  coll.value = 'beyond';
  const date = el('input'); date.type = 'date'; date.value = today();
  const zodiac = el('input'); zodiac.placeholder = 'e.g. Sagittarius A (2026)'; zodiac.maxLength = 60;
  const zField = field('Zodiac label (daily only)', zodiac);
  const status = el('input'); status.placeholder = 'Editorially reviewed research'; status.maxLength = 80;
  const subjects = el('fieldset', null, 'ed-subjects'); subjects.append(el('legend', 'Subjects (first is primary)'));
  const subBoxes = ctx.config.subjects.map((s) => { const c = el('input'); c.type = 'checkbox'; c.value = s; const l = el('label', null, 'check'); l.append(c, document.createTextNode(' ' + s)); subjects.append(l); return c; });
  const syncDest = () => { zField.hidden = coll.value !== 'daily'; subjects.hidden = coll.value === 'daily'; };
  coll.addEventListener('change', syncDest); syncDest();
  dest.append(field('Collection', coll), field('Publication date', date), zField, subjects, field('Status line (optional)', status));

  // 5–6. Preview and package
  const prev = step(5, 'Preview');
  const preview = el('div', null, 'ed-preview'); preview.id = 'ed-preview';
  const pkg = step(6, 'Publish with the repository workflow');
  const pkgBody = el('div'); pkg.append(pkgBody);
  const show = el('button', 'Preview published research'); show.type = 'button';
  show.addEventListener('click', () => {
    const opts = { date: date.value, collection: coll.value, zodiac: zodiac.value, subjects: coll.value === 'daily' ? [] : subBoxes.filter((b) => b.checked).map((b) => b.value), status: status.value.trim() };
    const r = prepareRecord(doc, opts, { config: ctx.config, schema: ctx.schema, registry: ctx.registry });
    preview.replaceChildren(); pkgBody.replaceChildren();
    if (!r.ok) { const e = el('p', 'Not ready: ' + r.error, 'notice'); e.dataset.state = 'not-ready'; preview.append(e); return; }
    const frame = el('div', null, 'ed-preview-frame');
    frame.append(el('p', `Preview — not published · ${ctx.config.collections.find((c) => c.id === opts.collection)?.name} · /research/${entry.word}/`, 'eyebrow'), ...ctx.renderRecord(r.record));
    frame.querySelectorAll('.draft-actions').forEach((n) => n.remove()); // no save/share for an unpublished preview
    preview.append(frame);
    ctx.typeset?.(frame);
    const cmd = publishCommand(entry.word, opts);
    const getDoc = el('button', `Download approved-${entry.word}.json`); getDoc.type = 'button'; getDoc.addEventListener('click', () => download(`approved-${entry.word}.json`, doc));
    const getRec = el('button', `Download record-${entry.word}.json`); getRec.type = 'button'; getRec.addEventListener('click', () => download(`record-${entry.word}.json`, r.record));
    const pre = el('pre', `${cmd}\ngit add -A && git commit -m "Publish #${entry.word} (${opts.collection === 'daily' ? 'Daily' : 'Beyond'} #vss365)" && git push`, 'ed-command');
    pre.id = 'ed-command';
    const copy = el('button', 'Copy commands'); copy.type = 'button';
    copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(pre.textContent); ctx.announce('Commands copied.'); } catch { ctx.announce('Select the commands to copy them.'); } });
    const actions = el('div', null, 'draft-actions'); actions.append(getDoc, getRec, copy);
    pkgBody.append(el('p', 'In a checkout of the repository: save the approved document, run the commands, review the diff, then push. Other drafts stay private.', 'muted'), actions, pre);
  });
  prev.append(show, preview);
  pkg.append(el('p', 'Preview first to prepare the files and commands.', 'muted'));
  return wrap;
}
