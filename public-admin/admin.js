/* AAGD admin panel. Plain JavaScript, no build step. All text is inserted with textContent (never innerHTML). */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const h = (tag, props, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    kids.flat(9).forEach(c => { if (c == null || c === false) return; e.append(c.nodeType ? c : document.createTextNode(String(c))); });
    return e;
  };
  const view = $('#view'), dlg = $('#dlg');

  /* ---------- api + ui helpers ---------- */
  async function api(path, { method = 'GET', body, form } = {}) {
    const o = { method, headers: { 'X-Requested-With': 'fetch' }, credentials: 'same-origin' };
    if (body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(body); }
    if (form) o.body = form;
    const r = await fetch('/api/admin' + path, o);
    if (r.status === 401) { location.href = '/admin/login'; throw new Error('Signed out'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Request failed');
    return j;
  }
  function toast(msg, err) {
    const t = h('div', { class: 'toast' + (err ? ' err' : ''), text: msg });
    $('#toasts').append(t); setTimeout(() => t.remove(), err ? 6000 : 3200);
  }
  const fail = e => toast(e.message || 'Something went wrong', true);
  const badge = (text, cls) => h('span', { class: 'badge ' + (cls || String(text).toLowerCase()), text });
  const yn = v => badge(v ? 'Yes' : 'No', v ? 'yes' : 'no');
  const fmt = s => { if (!s) return ''; const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
  const fmtTime = s => s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const range = (a, b) => !a ? '—' : (b && b !== a ? fmt(a) + ' – ' + fmt(b) : fmt(a));

  function openDialog(title, body, foot) {
    dlg.replaceChildren(
      h('div', { class: 'dlg-head' }, h('h2', { text: title }), h('button', { class: 'btn sm', type: 'button', 'aria-label': 'Close', text: 'Close', onclick: () => dlg.close() })),
      h('div', { class: 'dlg-body' }, body), foot ? h('div', { class: 'dlg-foot' }, foot) : null);
    if (!dlg.open) dlg.showModal();
  }
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  function confirmBox(title, text, okLabel) {
    return new Promise(res => {
      const done = v => { dlg.removeEventListener('close', onClose); dlg.close(); res(v); };
      const onClose = () => res(false);
      dlg.addEventListener('close', onClose, { once: true });
      openDialog(title, h('p', { text }), [h('button', { class: 'btn', type: 'button', text: 'Cancel', onclick: () => done(false) }),
        h('button', { class: 'btn primary danger', type: 'button', text: okLabel || 'Delete', onclick: () => { dlg.removeEventListener('close', onClose); dlg.close(); res(true); } })]);
    });
  }
  function page(title, sub, actions) {
    return h('div', { class: 'top' }, h('div', null, h('h1', { text: title }), sub ? h('p', { text: sub }) : null), h('div', { class: 'actions' }, actions));
  }
  const table = (heads, rows, emptyText) => rows.length
    ? h('div', { class: 'tablewrap' }, h('table', null, h('thead', null, h('tr', null, heads.map(x => h('th', { text: x })))), h('tbody', null, rows)))
    : h('div', { class: 'empty', text: emptyText || 'Nothing here yet.' });
  const td = (...c) => h('td', null, c);
  const two = (a, b) => td(a, b ? h('small', { text: b }) : null);

  /* ---------- schema-driven CRUD ---------- */
  const KIND = { clinical: 'Clinical skills', practice: 'Practice skills' };
  const CRUD = {
    programs: {
      title: 'Programs', one: 'program', sub: 'Clinical and practice skills programs shown on the Programs pages.',
      heads: ['Title', 'Type', 'Intake', 'Enrolled', 'Enrolling', 'Published'],
      row: r => [two(r.title, r.subtitle), td(KIND[r.kind]), td(r.status === 'open' ? badge('Always open', 'upcoming') : badge(r.status), h('small', { text: r.intake_start ? range(r.intake_start, r.intake_end) : r.intake })),
        td(r.capacity ? r.counts.active + ' / ' + r.capacity : String(r.counts.active), r.counts.waitlisted ? h('small', { text: r.counts.waitlisted + ' waitlisted' }) : null), td(yn(r.enrollment_open)), td(yn(r.published))],
      fields: [
        { k: 'title', label: 'Title', req: true, full: true }, { k: 'kind', label: 'Type', type: 'select', opts: KIND, def: 'clinical' },
        { k: 'sort_order', label: 'Display order', type: 'number', def: 0, help: 'Lower numbers show first.' },
        { k: 'subtitle', label: 'Subtitle', full: true }, { k: 'overview', label: 'Overview', type: 'textarea', full: true, rows: 5 },
        { k: 'quote', label: 'Quote / tagline', full: true },
        { k: 'items', label: 'Modules & curriculum', type: 'modules-editor', full: true, help: 'Add, edit, reorder or remove modules. These appear in the curriculum list on the program page.' },
        { k: 'objectives', label: 'Learning objectives (one per line)', type: 'lines', parts: 1, full: true, rows: 5 },
        { k: 'skills', label: 'Skills after training (one per line)', type: 'lines', parts: 1, full: true, rows: 5 },
        { k: 'handson', label: 'Hands-on skills (one per line: Skill | Module or level)', type: 'lines', parts: 2, full: true, rows: 5 },
        { k: 'cases', label: 'Case work (one per line: Title | caption)', type: 'lines', parts: 2, full: true, rows: 4 },
        { k: 'method', label: 'Training method', type: 'textarea', full: true, rows: 3 },
        { k: 'image', label: 'Banner image', type: 'image', full: true },
        { k: 'flyers', label: 'Flyers & images', type: 'images-list', full: true, help: 'Shown in the "Flyers & images" gallery on the program page. Upload a picture or paste a link.' },
        { k: 'materials', label: 'Downloads & materials', type: 'files-list', full: true, help: 'PDF, Word, PowerPoint or Excel files (up to 15 MB), or any web link.' },
        { k: 'duration', label: 'Duration' }, { k: 'mode', label: 'Mode (in-person / hybrid)' }, { k: 'schedule', label: 'Schedule' }, { k: 'fee', label: 'Fee' },
        { k: 'eligibility', label: 'Eligibility' }, { k: 'certificate', label: 'Certificate name' },
        { k: 'certificate_note', label: 'Certificate note', type: 'textarea', full: true, rows: 3 }, { k: 'batch_note', label: 'Batch note', type: 'textarea', full: true, rows: 2 },
        { k: 'intake_start', label: 'Intake starts', type: 'date', help: 'Leave both dates empty for an always-open program.' }, { k: 'intake_end', label: 'Intake ends', type: 'date' },
        { k: 'intake', label: 'Next intake (text, used when no dates)' }, { k: 'capacity', label: 'Seats (0 = unlimited)', type: 'number', def: 0 },
        { k: 'enrollment_open', label: 'Enrollment is open', type: 'check', def: true }, { k: 'published', label: 'Show on website', type: 'check', def: true },
        { k: 'slug', label: 'Web address name (slug)', help: 'Optional. Leave empty to build it from the title.' }
      ]
    },
    events: {
      title: 'Events', one: 'event', sub: 'Classes, projects and initiatives shown on the Events page and the home page.',
      heads: ['Title', 'Type', 'Dates', 'Status', 'Enrolled', 'Enrolling', 'Published'],
      row: r => [two(r.title, r.place), td(r.type), td(range(r.start, r.end)), td(badge(r.status)), td(r.capacity ? r.counts.active + ' / ' + r.capacity : String(r.counts.active)), td(yn(r.enrollment_open)), td(yn(r.published))],
      fields: [
        { k: 'title', label: 'Title', req: true, full: true }, { k: 'type', label: 'Type', type: 'select', opts: { Class: 'Class', Project: 'Project / initiative' }, def: 'Class' },
        { k: 'capacity', label: 'Seats (0 = unlimited)', type: 'number', def: 0 },
        { k: 'start', label: 'Start date', type: 'date', req: true }, { k: 'end', label: 'End date', type: 'date' },
        { k: 'time', label: 'Time' }, { k: 'place', label: 'Place' }, { k: 'description', label: 'Description', type: 'textarea', full: true, rows: 4 },
        { k: 'image', label: 'Image', type: 'image', full: true }, { k: 'link', label: 'Details link (optional)', full: true },
        { k: 'enrollment_open', label: 'Enrollment is open', type: 'check', def: false }, { k: 'published', label: 'Show on website', type: 'check', def: true }
      ]
    },
    mentors: {
      title: 'Mentors', one: 'mentor', sub: 'Shown on the Mentors page.',
      heads: ['Name', 'Role', 'Order', 'Published'],
      row: r => [td(r.name), td(r.role), td(String(r.sort_order)), td(yn(r.published))],
      fields: [{ k: 'name', label: 'Name', req: true, full: true }, { k: 'role', label: 'Role', def: 'MiCD Nepal mentor' }, { k: 'sort_order', label: 'Display order', type: 'number', def: 0 },
        { k: 'bio', label: 'Short bio', type: 'textarea', full: true }, { k: 'photo', label: 'Photo', type: 'image', full: true }, { k: 'published', label: 'Show on website', type: 'check', def: true }]
    },
    projects: {
      title: 'Projects', one: 'project', sub: 'Shown on the Projects page.',
      heads: ['Title', 'Label', 'Order', 'Published'],
      row: r => [td(r.title), td(r.label), td(String(r.sort_order)), td(yn(r.published))],
      fields: [{ k: 'title', label: 'Title', req: true, full: true }, { k: 'label', label: 'Label (e.g. Joint project)', def: 'Project' }, { k: 'sort_order', label: 'Display order', type: 'number', def: 0 },
        { k: 'description', label: 'Description', type: 'textarea', full: true }, { k: 'image', label: 'Image', type: 'image', full: true }, { k: 'link', label: 'Link (optional)', full: true },
        { k: 'published', label: 'Show on website', type: 'check', def: true }]
    }
  };

  const toForm = (f, row) => {
    if (!row) return f.def !== undefined ? f.def : '';
    if (f.type === 'lines') return (row[f.k] || []).map(x => Array.isArray(x) ? x.join(' | ').replace(/(\s*\|\s*)+$/, '') : x).join('\n');
    if (f.k === 'modules') return (row.modules || []).join('\n');
    const v = row[f.k]; return v == null ? '' : v;
  };
  const fromForm = (f, el) => {
    if (f.type === 'check') return el.checked;
    if (f.type === 'number') return el.value === '' ? 0 : Number(el.value);
    const v = el.value;
    if (f.type === 'lines' && f.parts) return v.split('\n').map(l => l.trim()).filter(Boolean).map(l => f.parts === 1 ? l : l.split('|').map(x => x.trim()).concat(['', '', '']).slice(0, f.parts));
    if (f.k === 'modules') return v.split('\n').map(l => l.trim()).filter(Boolean);
    return v.trim();
  };

  function imageField(input) {
    const thumb = h('img', { class: 'thumb', alt: '' });
    const sync = () => { if (input.value) { thumb.src = input.value.startsWith('http') ? input.value : '/' + input.value.replace(/^\//, ''); thumb.classList.remove('hidden'); } else thumb.classList.add('hidden'); };
    thumb.onerror = () => thumb.classList.add('hidden');
    input.addEventListener('input', sync); sync();
    const file = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', class: 'hidden' });
    file.addEventListener('change', async () => {
      if (!file.files[0]) return;
      const fd = new FormData(); fd.append('image', file.files[0]);
      try { const r = await api('/upload', { method: 'POST', form: fd }); input.value = r.url; sync(); toast('Image uploaded'); } catch (e) { fail(e); }
      file.value = '';
    });
    return h('div', { class: 'imgrow' }, thumb, input, h('button', { class: 'btn sm', type: 'button', text: 'Upload', onclick: () => file.click() }), file);
  }

  /* ---------- repeatable editors: modules, flyers & images, downloads ---------- */
  function repeater(initial, build, addText, emptyText) {
    const rows = [], list = h('div', { class: 'rep-list' }), empty = h('p', { class: 'rep-empty', text: emptyText });
    const sync = () => { list.replaceChildren(...rows.map(r => r.el)); empty.classList.toggle('hidden', rows.length > 0); rows.forEach((r, i) => r.num(i + 1, i === 0, i === rows.length - 1)); };
    const add = d => {
      const row = build(d);
      row.up.onclick = () => { const i = rows.indexOf(row); if (i > 0) { rows.splice(i - 1, 0, rows.splice(i, 1)[0]); sync(); } };
      row.down.onclick = () => { const i = rows.indexOf(row); if (i < rows.length - 1) { rows.splice(i + 1, 0, rows.splice(i, 1)[0]); sync(); } };
      row.del.onclick = () => { rows.splice(rows.indexOf(row), 1); sync(); };
      rows.push(row); sync(); return row;
    };
    (initial || []).forEach(add);
    const el = h('div', { class: 'rep' }, list, empty, h('button', { class: 'btn sm', type: 'button', text: addText, onclick: () => add(null).el.querySelector('input,textarea').focus() }));
    return { el, get: () => rows.map(r => r.get()).filter(x => x != null) };
  }
  function repHead(label) {
    const no = h('b', { class: 'rep-no' }), up = h('button', { class: 'btn sm', type: 'button', 'aria-label': 'Move up', title: 'Move up', text: '↑' }),
      down = h('button', { class: 'btn sm', type: 'button', 'aria-label': 'Move down', title: 'Move down', text: '↓' }),
      del = h('button', { class: 'btn sm danger', type: 'button', 'aria-label': 'Remove', title: 'Remove', text: 'Remove' });
    return { up, down, del, node: h('div', { class: 'rep-head' }, no, h('span', { class: 'rep-btns' }, up, down, del)),
      num: (n, first, last) => { no.textContent = label + ' ' + n; up.disabled = first; down.disabled = last; } };
  }
  const fld = (label, control, cls) => h('label', { class: 'field' + (cls ? ' ' + cls : '') }, h('span', { text: label }), control);
  const txt = (v, ph) => { const i = h('input', { type: 'text', placeholder: ph || null }); i.value = v || ''; return i; };
  const area = (v, rows, ph) => { const t = h('textarea', { rows, placeholder: ph || null }); t.value = v || ''; return t; };

  /* a module's "hours" line is stored as one text line ("Hours: 6  ·  Format: …"), so it stays compatible with older data */
  const SEP = '  ·  ';
  function parseMeta(meta) {
    const o = { label: 'Hours', hours: '', format: '', assessment: '', extra: [] };
    String(meta || '').split(/\s+·\s+/).map(x => x.trim()).filter(Boolean).forEach(seg => {
      let m;
      if ((m = seg.match(/^(Hours|Duration)\s*:\s*(.*)$/i))) { o.label = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(); o.hours = m[2]; }
      else if ((m = seg.match(/^Format\s*:\s*(.*)$/i))) o.format = m[1];
      else if ((m = seg.match(/^Assessment\s*:\s*(.*)$/i))) o.assessment = m[1];
      else o.extra.push(seg);
    });
    return o;
  }
  function moduleRow(d) {
    const [t, desc, meta, topics] = d || ['', '', '', ''], m = parseMeta(meta), hd = repHead('Module');
    const title = txt(t, 'e.g. Digital basics & data acquisition'), description = area(desc, 2, 'Short description shown under the module name'),
      hours = txt(m.hours, 'e.g. 6 hours'), format = txt(m.format, 'e.g. Lecture + hands-on'), assess = txt(m.assessment, 'e.g. Case review'),
      extra = txt(m.extra.join(SEP), 'Anything else for this line'), top = area(topics, 3, 'Topics covered, separated by semicolons');
    const el = h('div', { class: 'rep-item' }, hd.node, h('div', { class: 'rep-grid' },
      fld('Module title *', title, 'full'), fld('Description', description, 'full'), fld('Hours / duration', hours), fld('Format', format), fld('Assessment', assess), fld('Other info (optional)', extra),
      fld('Topics (separate with ;)', top, 'full')));
    return { el, up: hd.up, down: hd.down, del: hd.del, num: hd.num, get() {
      const v = { t: title.value.trim(), d: description.value.trim(), h: hours.value.trim(), f: format.value.trim(), a: assess.value.trim(), x: extra.value.trim(), p: top.value.trim() };
      if (!v.t && !v.d && !v.h && !v.f && !v.a && !v.x && !v.p) return null;
      if (!v.t) throw new Error('Every module needs a title.');
      const segs = []; if (v.h) segs.push(m.label + ': ' + v.h); if (v.f) segs.push('Format: ' + v.f); if (v.a) segs.push('Assessment: ' + v.a); if (v.x) segs.push(v.x);
      return [v.t, v.d, segs.join(SEP), v.p];
    } };
  }
  const assetUrl = u => !u ? '' : /^https?:/i.test(u) ? u : '/' + u.replace(/^\//, '');
  function flyerRow(url) {
    const hd = repHead('Image'), input = txt(url, 'Image link, or use Upload'), thumb = h('img', { class: 'thumb', alt: '' }), file = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', class: 'hidden' });
    const sync = () => { if (input.value.trim()) { thumb.src = assetUrl(input.value.trim()); thumb.classList.remove('hidden'); } else thumb.classList.add('hidden'); };
    thumb.onerror = () => thumb.classList.add('hidden'); input.addEventListener('input', sync); sync();
    file.addEventListener('change', async () => {
      if (!file.files[0]) return; const fd = new FormData(); fd.append('image', file.files[0]);
      try { const r = await api('/upload', { method: 'POST', form: fd }); input.value = r.url; sync(); toast('Image uploaded'); } catch (e) { fail(e); } file.value = '';
    });
    const el = h('div', { class: 'rep-item' }, hd.node, h('div', { class: 'imgrow' }, thumb, input, h('button', { class: 'btn sm', type: 'button', text: 'Upload', onclick: () => file.click() }), file));
    return { el, up: hd.up, down: hd.down, del: hd.del, num: hd.num, get: () => input.value.trim() || null };
  }
  function materialRow(d) {
    const [t, ty, u] = d || ['', '', ''], hd = repHead('File');
    const title = txt(t, 'e.g. Course handbook'), type = txt(ty, 'PDF'), link = txt(u, 'Link, or use Upload file'), file = h('input', { type: 'file', accept: '.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx', class: 'hidden' });
    type.setAttribute('list', 'filetypes');
    file.addEventListener('change', async () => {
      if (!file.files[0]) return; const fd = new FormData(); fd.append('file', file.files[0]);
      try { const r = await api('/upload-file', { method: 'POST', form: fd }); link.value = r.url; if (!type.value.trim()) type.value = r.type; if (!title.value.trim()) title.value = r.name; toast('File uploaded'); } catch (e) { fail(e); } file.value = '';
    });
    const el = h('div', { class: 'rep-item' }, hd.node, h('div', { class: 'rep-grid' }, fld('Title *', title), fld('Type / label', type),
      h('div', { class: 'field full' }, h('span', { text: 'File or link *' }), h('div', { class: 'imgrow' }, link, h('button', { class: 'btn sm', type: 'button', text: 'Upload file', onclick: () => file.click() }), file))));
    return { el, up: hd.up, down: hd.down, del: hd.del, num: hd.num, get() {
      const v = [title.value.trim(), type.value.trim(), link.value.trim()];
      if (!v[0] && !v[2]) return null;
      if (!v[0] || !v[2]) throw new Error('Each download needs a title and a file or link.');
      return [v[0], v[1] || 'File', v[2]];
    } };
  }
  const EDITORS = {
    'modules-editor': row => repeater((row && ((row.items && row.items.length) ? row.items : (row.modules || []).map(m => [m, '', '', '']))) || [], moduleRow, '+ Add module', 'No modules yet.'),
    'images-list': row => repeater((row && row.flyers) || [], flyerRow, '+ Add image', 'No flyers or images yet.'),
    'files-list': row => { const r = repeater((row && row.materials) || [], materialRow, '+ Add download', 'No downloads yet.');
      r.el.append(h('datalist', { id: 'filetypes' }, ['PDF', 'DOCX', 'PPTX', 'XLSX', 'Link'].map(x => h('option', { value: x })))); return r; }
  };

  function openForm(name, row, onSaved) {
    const cfg = CRUD[name], inputs = {}, wraps = {};
    const grid = h('div', { class: 'form-grid' });
    const custom = {};
    cfg.fields.forEach(f => {
      if (EDITORS[f.type]) {
        const ctl = EDITORS[f.type](row); custom[f.k] = ctl;
        const w = h('div', { class: 'field full' }, h('span', { text: f.label }), f.help ? h('small', { text: f.help }) : null, ctl.el);
        wraps[f.k] = w; grid.append(w); return;
      }
      let el;
      const val = toForm(f, row);
      if (f.type === 'textarea' || f.type === 'lines') { el = h('textarea', { rows: f.rows || 4 }); el.value = val; }
      else if (f.type === 'select') { el = h('select', null, Object.entries(f.opts).map(([k, v]) => h('option', { value: k, text: v }))); el.value = val; }
      else if (f.type === 'check') { el = h('input', { type: 'checkbox' }); el.checked = !!val; }
      else { el = h('input', { type: f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text', min: f.type === 'number' ? 0 : null }); el.value = val; }
      inputs[f.k] = el;
      let w;
      if (f.type === 'check') w = h('label', { class: 'check' + (f.full ? ' full' : '') }, el, f.label);
      else {
        const control = f.type === 'image' ? imageField(el) : el;
        w = h('label', { class: 'field' + (f.full ? ' full' : '') }, h('span', { text: f.label + (f.req ? ' *' : '') }), control, f.help ? h('small', { text: f.help }) : null);
      }
      wraps[f.k] = w; grid.append(w);
    });
    const refresh = () => { const d = {}; cfg.fields.forEach(f => { if (inputs[f.k]) d[f.k] = inputs[f.k].type === 'checkbox' ? inputs[f.k].checked : inputs[f.k].value; });
      cfg.fields.forEach(f => { if (f.showIf) wraps[f.k].classList.toggle('hidden', !f.showIf(d)); }); };
    grid.addEventListener('input', refresh); grid.addEventListener('change', refresh); refresh();
    const msg = h('p', { class: 'msg err' });
    const save = h('button', { class: 'btn primary', type: 'button', text: row ? 'Save changes' : 'Create ' + cfg.one });
    save.onclick = async () => {
      const body = {};
      try { cfg.fields.forEach(f => { body[f.k] = custom[f.k] ? custom[f.k].get() : fromForm(f, inputs[f.k]); }); }
      catch (e) { msg.textContent = e.message; return; }
      if (name === 'programs') body.modules = body.items.map(x => x[0]);   // keep the simple module-name list in step with the details
      if (!row && name === 'programs' && !body.slug) delete body.slug;
      if (row && name === 'programs' && !body.slug) delete body.slug;
      save.disabled = true; msg.textContent = '';
      try { await api('/' + name + (row ? '/' + row.id : ''), { method: row ? 'PUT' : 'POST', body }); dlg.close(); toast(row ? 'Saved' : 'Created'); onSaved(); }
      catch (e) { msg.textContent = e.message; save.disabled = false; }
    };
    openDialog((row ? 'Edit ' : 'Add ') + cfg.one, [grid, msg], [h('button', { class: 'btn', type: 'button', text: 'Cancel', onclick: () => dlg.close() }), save]);
  }

  async function crudView(name) {
    const cfg = CRUD[name];
    const rows = await api('/' + name);
    const body = rows.map(r => h('tr', null, cfg.row(r), td(h('div', { class: 'actions' },
      (name === 'programs' || name === 'events') ? h('a', { class: 'btn sm', href: '#/enrollments?kind=' + (name === 'programs' ? 'program' : 'event') + '&ref=' + r.id, text: 'Enrollments' }) : null,
      h('button', { class: 'btn sm', type: 'button', text: 'Edit', onclick: () => openForm(name, r, () => go()) }),
      h('button', { class: 'btn sm danger', type: 'button', text: 'Delete', onclick: async () => {
        const note = (name === 'programs' || name === 'events') ? ' Existing enrollments are kept in the Enrollments list.' : '';
        if (await confirmBox('Delete ' + cfg.one + '?', '"' + (r.title || r.name) + '" will be removed from the website.' + note)) { try { await api('/' + name + '/' + r.id, { method: 'DELETE' }); toast('Deleted'); go(); } catch (e) { fail(e); } }
      } })))));
    view.replaceChildren(page(cfg.title, cfg.sub, h('button', { class: 'btn primary', type: 'button', text: 'Add ' + cfg.one, onclick: () => openForm(name, null, () => go()) })),
      h('div', { class: 'panel' }, table(cfg.heads.concat(['']), body, 'No ' + cfg.title.toLowerCase() + ' yet. Click "Add ' + cfg.one + '".')));
  }

  /* ---------- dashboard ---------- */
  async function dashboard() {
    const s = await api('/stats'), c = s.counts;
    setCounts(c);
    const stat = (n, label) => h('div', { class: 'stat' }, h('b', { text: String(n) }), h('span', { text: label }));
    const live = s.live.map(x => {
      const cap = x.capacity, pct = cap ? Math.min(100, Math.round(x.counts.active / cap * 100)) : null;
      return h('tr', null, two(x.title, x.sub), td(badge(x.status === 'open' ? 'Open' : x.status, x.status === 'open' ? 'upcoming' : x.status)), td(range(x.start, x.end)),
        td(h('b', { text: String(x.counts.active) }), cap ? ' / ' + cap : ' enrolled', cap ? h('div', { class: 'bar', title: pct + '% full' }, h('i', { style: 'width:' + pct + '%' })) : null),
        td(x.counts.pending ? badge(x.counts.pending + ' pending', 'pending') : '', x.counts.waitlisted ? badge(x.counts.waitlisted + ' waitlist', 'waitlisted') : ''),
        td(h('a', { class: 'btn sm', href: '#/enrollments?kind=' + x.kind + '&ref=' + x.id, text: 'View' })));
    });
    const max = Math.max(1, ...s.byItem.map(b => b.c)), dmax = Math.max(1, ...s.daily.map(d => d.count));
    view.replaceChildren(page('Dashboard', 'Today is ' + fmt(s.today) + '.'),
      h('div', { class: 'cards' }, stat(c.ongoing, 'Ongoing now'), stat(c.upcoming, 'Upcoming'), stat(c.enrollments, 'Total enrollments'), stat(c.pending, 'Awaiting confirmation'),
        stat(c.confirmed, 'Confirmed'), stat(c.waitlisted, 'On waitlist'), stat(c.newMessages, 'New messages'), stat(c.programsPublished + ' / ' + c.programs, 'Programs published')),
      h('div', { class: 'panel' }, h('h2', { text: 'Ongoing & upcoming' }), table(['Program / event', 'Status', 'Dates', 'Enrolled', 'Needs attention', ''], live, 'Nothing is ongoing or upcoming. Add dates to a program or event to see it here.')),
      h('div', { class: 'cols' },
        h('div', { class: 'panel' }, h('h2', { text: 'Recent enrollments' }), table(['Ref', 'Name', 'Enrolled in', 'Status', 'When'], s.recent.map(r => h('tr', null, td(r.ref), two(r.name, r.email), td(r.ref_title), td(badge(r.status)), td(fmtTime(r.created_at)))), 'No enrollments yet.'),
          h('p', null, h('a', { href: '#/enrollments', text: 'See all enrollments →' }))),
        h('div', null,
          h('div', { class: 'panel' }, h('h2', { text: 'Most enrolled' }), s.byItem.length ? s.byItem.map(b => h('div', { class: 'barrow' }, h('div', null, h('div', { class: 't', text: b.title }), h('div', { class: 'bar' }, h('i', { style: 'width:' + Math.round(b.c / max * 100) + '%' }))), h('b', { text: String(b.c) }))) : h('div', { class: 'empty', text: 'No data yet.' })),
          h('div', { class: 'panel' }, h('h2', { text: 'Last 14 days' }), h('div', { class: 'spark' }, s.daily.map(d => h('span', { style: 'height:' + Math.round(d.count / dmax * 100) + '%', title: fmt(d.date) + ': ' + d.count }))), h('div', { class: 'sparklab' }, h('span', { text: fmt(s.daily[0].date) }), h('span', { text: 'Today' }))))));
  }
  function setCounts(c) {
    [['#c-enr', c.pending], ['#c-msg', c.newMessages]].forEach(([sel, n]) => { const e = $(sel); e.textContent = n; e.classList.toggle('hidden', !n); });
  }

  /* ---------- enrollments ---------- */
  async function enrollments(q) {
    const [programs, events] = await Promise.all([api('/programs'), api('/events')]);
    const f = { kind: q.get('kind') || '', ref: q.get('ref') || '', status: q.get('status') || '', q: q.get('q') || '' };
    const qs = () => new URLSearchParams(Object.fromEntries(Object.entries(f).filter(([, v]) => v))).toString();
    const sel = (key, opts) => { const s = h('select', { 'aria-label': key }, opts.map(([v, t]) => h('option', { value: v, text: t }))); s.value = f[key]; s.onchange = () => { f[key] = s.value; if (key === 'kind') f.ref = ''; location.hash = '#/enrollments' + (qs() ? '?' + qs() : ''); }; return s; };
    const refSel = h('select', { 'aria-label': 'Item' }, h('option', { value: '', text: 'All programs & events' }),
      f.kind !== 'event' ? h('optgroup', { label: 'Programs' }, programs.map(p => h('option', { value: 'program:' + p.id, text: p.title }))) : null,
      f.kind !== 'program' ? h('optgroup', { label: 'Events' }, events.map(e => h('option', { value: 'event:' + e.id, text: e.title }))) : null);
    refSel.value = f.ref && f.kind ? f.kind + ':' + f.ref : '';
    refSel.onchange = () => { const [k, r] = refSel.value ? refSel.value.split(':') : ['', '']; f.kind = k; f.ref = r; location.hash = '#/enrollments' + (qs() ? '?' + qs() : ''); };
    const search = h('input', { type: 'search', placeholder: 'Search name, email, phone…', value: f.q, 'aria-label': 'Search' });
    search.onkeydown = e => { if (e.key === 'Enter') { f.q = search.value.trim(); location.hash = '#/enrollments' + (qs() ? '?' + qs() : ''); } };
    const data = await api('/enrollments' + (qs() ? '?' + qs() : ''));
    const STATUS = ['pending', 'confirmed', 'waitlisted', 'cancelled'];
    const rows = data.rows.map(r => {
      const st = h('select', { class: 'statussel', 'aria-label': 'Status for ' + r.name }, STATUS.map(x => h('option', { value: x, text: x[0].toUpperCase() + x.slice(1) })));
      st.value = r.status;
      st.onchange = async () => { try { await api('/enrollments/' + r.id, { method: 'PUT', body: { status: st.value } }); toast('Status updated'); refreshCounts(); } catch (e) { fail(e); st.value = r.status; } };
      return h('tr', null, td(r.ref), two(r.name, r.profession), two(r.email, r.phone), two(r.ref_title, r.kind === 'event' ? 'Event' : 'Program'), td(st), td(fmtTime(r.created_at)),
        td(h('div', { class: 'actions' }, h('button', { class: 'btn sm', type: 'button', text: 'Details', onclick: () => enrollDetail(r) }),
          h('button', { class: 'btn sm danger', type: 'button', text: 'Delete', onclick: async () => { if (await confirmBox('Delete enrollment?', r.name + ' (' + r.ref + ') will be permanently removed.')) { try { await api('/enrollments/' + r.id, { method: 'DELETE' }); toast('Deleted'); go(); } catch (e) { fail(e); } } } }))));
    });
    view.replaceChildren(page('Enrollments', data.total + ' found', h('a', { class: 'btn', href: '/api/admin/enrollments.csv' + (qs() ? '?' + qs() : ''), text: 'Export CSV' })),
      h('div', { class: 'filters' }, refSel, sel('status', [['', 'Any status'], ['pending', 'Pending'], ['confirmed', 'Confirmed'], ['waitlisted', 'Waitlisted'], ['cancelled', 'Cancelled']]), search,
        h('button', { class: 'btn', type: 'button', text: 'Search', onclick: () => { f.q = search.value.trim(); location.hash = '#/enrollments' + (qs() ? '?' + qs() : ''); } })),
      h('div', { class: 'panel' }, table(['Ref', 'Name', 'Contact', 'Enrolled in', 'Status', 'When', ''], rows, 'No enrollments match.')));
  }
  function enrollDetail(r) {
    const notes = h('textarea', { rows: 3 }); notes.value = r.notes || '';
    const kv = [['Reference', r.ref], ['Enrolled in', r.ref_title + (r.kind === 'event' ? ' (event)' : ' (program)')], ['Name', r.name], ['Email', r.email], ['Phone', r.phone],
      ['Profession', r.profession || '—'], ['Registration no.', r.license_no || '—'], ['Organization', r.organization || '—'], ['City', r.city || '—'], ['Message', r.message || '—'], ['Status', r.status], ['Enrolled at', fmtTime(r.created_at)]];
    const save = h('button', { class: 'btn primary', type: 'button', text: 'Save notes', onclick: async () => { try { await api('/enrollments/' + r.id, { method: 'PUT', body: { notes: notes.value } }); r.notes = notes.value; toast('Notes saved'); dlg.close(); } catch (e) { fail(e); } } });
    openDialog('Enrollment ' + r.ref, [h('dl', { class: 'kv' }, kv.map(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })])), h('label', { class: 'field' }, h('span', { text: 'Internal notes (not shown to the applicant)' }), notes)], [h('button', { class: 'btn', type: 'button', text: 'Close', onclick: () => dlg.close() }), save]);
  }
  async function refreshCounts() { try { setCounts((await api('/stats')).counts); } catch (_) { /* ignore */ } }

  /* ---------- messages ---------- */
  async function messages() {
    const rows = await api('/messages');
    const card = m => {
      const set = async st => { try { await api('/messages/' + m.id, { method: 'PUT', body: { status: st } }); go(); } catch (e) { fail(e); } };
      return h('article', { class: 'msgcard ' + m.status }, h('header', null, h('div', null, h('b', { text: m.name }), ' ', h('a', { href: 'mailto:' + m.email, text: m.email }), m.phone ? ' · ' + m.phone : ''), h('div', null, badge(m.status), ' ', h('small', { text: fmtTime(m.created_at) }))),
        m.subject ? h('b', { text: m.subject }) : null, h('p', { text: m.message }),
        h('div', { class: 'actions', style: 'justify-content:flex-start' }, m.status !== 'read' ? h('button', { class: 'btn sm', type: 'button', text: 'Mark read', onclick: () => set('read') }) : null,
          m.status !== 'archived' ? h('button', { class: 'btn sm', type: 'button', text: 'Archive', onclick: () => set('archived') }) : h('button', { class: 'btn sm', type: 'button', text: 'Restore', onclick: () => set('new') }),
          h('a', { class: 'btn sm', href: 'mailto:' + m.email + '?subject=' + encodeURIComponent('Re: ' + (m.subject || 'Your message to AAGD')), text: 'Reply' }),
          h('button', { class: 'btn sm danger', type: 'button', text: 'Delete', onclick: async () => { if (await confirmBox('Delete message?', 'This cannot be undone.')) { try { await api('/messages/' + m.id, { method: 'DELETE' }); go(); } catch (e) { fail(e); } } } })));
    };
    view.replaceChildren(page('Messages', 'Sent from the Contact page.'), ...(rows.length ? rows.map(card) : [h('div', { class: 'panel empty', text: 'No messages yet.' })]));
    refreshCounts();
  }

  /* ---------- settings ---------- */
  async function settings() {
    const s = await api('/settings');
    const F = [['address', 'Address'], ['phone', 'Phone'], ['email', 'Email'], ['hours', 'Office hours'], ['map_url', 'Google Maps link'], ['facebook', 'Facebook link'], ['instagram', 'Instagram link'], ['linkedin', 'LinkedIn link']];
    const inp = {}; const form = h('div', { class: 'form-grid' }, F.map(([k, l]) => { inp[k] = h('input', { type: 'text' }); inp[k].value = s[k] || ''; return h('label', { class: 'field' + (['address', 'hours'].includes(k) ? ' full' : '') }, h('span', { text: l }), inp[k]); }));
    const msg = h('p', { class: 'msg' });
    const save = h('button', { class: 'btn primary', type: 'button', text: 'Save contact details', onclick: async () => { try { const body = {}; F.forEach(([k]) => { body[k] = inp[k].value.trim(); }); await api('/settings', { method: 'PUT', body }); msg.className = 'msg ok'; msg.textContent = 'Saved.'; } catch (e) { msg.className = 'msg err'; msg.textContent = e.message; } } });
    const cur = h('input', { type: 'password', autocomplete: 'current-password' }), nw = h('input', { type: 'password', autocomplete: 'new-password' }), nw2 = h('input', { type: 'password', autocomplete: 'new-password' });
    const pmsg = h('p', { class: 'msg' });
    const change = h('button', { class: 'btn primary', type: 'button', text: 'Change password', onclick: async () => {
      if (nw.value !== nw2.value) { pmsg.className = 'msg err'; pmsg.textContent = 'The new passwords do not match.'; return; }
      try { await api('/password', { method: 'POST', body: { current: cur.value, next: nw.value } }); pmsg.className = 'msg ok'; pmsg.textContent = 'Password changed.'; cur.value = nw.value = nw2.value = ''; }
      catch (e) { pmsg.className = 'msg err'; pmsg.textContent = e.message; } } });
    view.replaceChildren(page('Settings', 'Contact details are shown on the Contact page and in the footer.'),
      h('div', { class: 'panel' }, h('h2', { text: 'Contact details' }), form, msg, save),
      h('div', { class: 'panel' }, h('h2', { text: 'Change password' }), h('div', { class: 'form-grid' },
        h('label', { class: 'field full' }, h('span', { text: 'Current password' }), cur), h('label', { class: 'field' }, h('span', { text: 'New password (10+ characters)' }), nw), h('label', { class: 'field' }, h('span', { text: 'Repeat new password' }), nw2)), pmsg, change));
  }

  /* ---------- router ---------- */
  async function go() {
    const [path, qs] = (location.hash.slice(2) || 'dashboard').split('?'), q = new URLSearchParams(qs || '');
    document.querySelectorAll('.side a[data-v]').forEach(a => { if (a.dataset.v === path) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    try {
      if (CRUD[path]) await crudView(path);
      else if (path === 'enrollments') await enrollments(q);
      else if (path === 'messages') await messages();
      else if (path === 'settings') await settings();
      else await dashboard();
      if (path !== 'dashboard') refreshCounts();
    } catch (e) { if (e.message !== 'Signed out') view.replaceChildren(h('div', { class: 'panel empty', text: e.message })); }
  }
  window.addEventListener('hashchange', go);
  $('#logout').addEventListener('click', async e => { e.preventDefault(); try { await api('/logout', { method: 'POST' }); } catch (_) { /* ignore */ } location.href = '/admin/login'; });
  api('/me').then(m => { $('#who').textContent = 'Signed in as ' + m.username; }).catch(() => {});
  go();
})();