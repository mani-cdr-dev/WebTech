import { requireAdmin } from '../../auth/session.js';
import { confirmWithReason, el, initFacultyShell, readHashFilters, writeHashFilters } from '../../lib/facultyUi.js';
import { archiveClass, createClass, duplicateClassForTerm, listClasses, updateClass } from '../../services/classes.js';
import { downloadCsv, downloadXlsx } from '../../services/exportUtils.js';
import { commitImport, listImports, previewImport, undoImport } from '../../services/roster.js';
import { autoMapHeaders, generateSampleImportCsv, parseRosterFile } from '../../services/rosterParser.js';
import { addStudent, anonymiseAndDelete, listStudents, moveStudent, setStudentStatus, updateStudent } from '../../services/students.js';

void initFacultyShell('roster', async (ctx) => {
  const hash = readHashFilters();
  let activeTab = hash.tab || 'import';
  const stage = document.getElementById('roster-stage');
  const tabStrip = document.getElementById('roster-tab-strip');

  const tplHeaders = [
    { key: 'roll_no', label: 'roll_no' },
    { key: 'name', label: 'name' },
    { key: 'email', label: 'email' },
    { key: 'class', label: 'class' }
  ];
  const tplRows = [
    { roll_no: 'N230001', name: 'Aarav Sharma', email: 'n230001@rguktn.ac.in', class: 'N23 CSE' },
    { roll_no: 'N230002', name: 'Bhavya Reddy', email: 'n230002@rguktn.ac.in', class: 'N23 CSE' }
  ];

  document.getElementById('tpl-csv-btn')?.addEventListener('click', () => downloadCsv('roster-template.csv', tplHeaders, tplRows));
  document.getElementById('tpl-xlsx-btn')?.addEventListener('click', () => { void downloadXlsx('roster-template.xlsx', tplHeaders, tplRows, 'Roster'); });
  document.getElementById('sample-csv-btn')?.addEventListener('click', () => {
    const csv = generateSampleImportCsv();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sample-60-plus-bad.csv';
    a.click();
    URL.revokeObjectURL(url);
  });

  function syncTabs() {
    tabStrip?.querySelectorAll('.scene-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === activeTab));
  }

  tabStrip?.querySelectorAll('.scene-tab').forEach((b) => {
    b.addEventListener('click', () => {
      activeTab = b.dataset.tab;
      syncTabs();
      void renderTab();
    });
  });

  async function renderImportWizard() {
    stage.innerHTML = '';
    let parsedFile = null;
    let selectedSheetIdx = 0;
    let mapping = { rollNo: '', name: '', email: '', class: '' };
    let targetClassId = ctx.classes[0]?.id || '';
    let sheetAsClass = false;
    let previewData = null;
    let statusFilter = 'all';

    const wizardHost = el('div', { style: 'display:grid;gap:1rem;' });
    stage.append(
      el('h2', { className: 'title-card', style: 'margin:0;font-size:1.55rem;' }, 'CSV / XLSX Roster Import Wizard'),
      el('p', { className: 'muted', style: 'margin:0;font-size:0.88rem;' }, 'Supports .csv (comma/semicolon/tab, BOM-safe) and .xlsx up to 2,000 rows & 5 MB. Imported text is sanitized.'),
      wizardHost
    );

    function drawWizard() {
      wizardHost.innerHTML = '';

      // Step 1: Upload
      const drop = el('label', { className: 'dropzone', style: 'display:block;' });
      const fileIn = el('input', { type: 'file', accept: '.csv,.xlsx,.xls', className: 'sr-only' });
      drop.append(
        el('strong', {}, parsedFile ? `Loaded: ${parsedFile.filename} (${parsedFile.sheets.length} sheet(s))` : 'Drop .csv or .xlsx here, or click to select'),
        fileIn
      );
      const errMsg = el('p', { className: 'muted', style: 'margin:0;color:var(--bad);display:none;' });

      const handleFile = async (f) => {
        if (!f) return;
        try {
          parsedFile = await parseRosterFile(f);
          selectedSheetIdx = 0;
          const sheet = parsedFile.sheets[0];
          mapping = autoMapHeaders(sheet?.headers || []);
          previewData = null;
          drawWizard();
        } catch (err) {
          errMsg.textContent = err.message;
          errMsg.style.display = 'block';
        }
      };

      fileIn.addEventListener('change', (ev) => { void handleFile(ev.target.files?.[0]); });
      drop.addEventListener('dragover', (ev) => { ev.preventDefault(); drop.classList.add('dragover'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('dragover'));
      drop.addEventListener('drop', (ev) => {
        ev.preventDefault();
        drop.classList.remove('dragover');
        void handleFile(ev.dataTransfer?.files?.[0]);
      });
      wizardHost.append(drop, errMsg);

      if (!parsedFile) return;

      // Step 2: Class & Header Mapping
      const sheet = parsedFile.sheets[selectedSheetIdx] || { headers: [], rows: [] };
      const mapCard = el('div', { className: 'card', style: 'background:var(--ink-950);' });
      mapCard.appendChild(el('h3', { className: 'title-card', style: 'margin:0 0 0.65rem;font-size:1.25rem;' }, 'Step 2: Class & Column Mapping'));

      const clsBar = el('div', { className: 'faculty-toolbar' });
      const clsSel = el('select');
      for (const c of ctx.classes) {
        const o = el('option', { value: c.id }, c.name);
        if (c.id === targetClassId) o.selected = true;
        clsSel.appendChild(o);
      }
      clsSel.addEventListener('change', () => { targetClassId = clsSel.value; });
      clsBar.append(el('label', {}, 'Target Class: '), clsSel);

      if (parsedFile.kind === 'xlsx') {
        const shCb = el('input', { type: 'checkbox' });
        shCb.checked = sheetAsClass;
        shCb.addEventListener('change', () => { sheetAsClass = shCb.checked; });
        const lbl = el('label', { style: 'display:inline-flex;align-items:center;gap:0.35rem;font-size:0.86rem;' });
        lbl.append(shCb, document.createTextNode('Each XLSX sheet name = class'));
        clsBar.appendChild(lbl);
      }
      mapCard.appendChild(clsBar);

      const mapGrid = el('div', { className: 'faculty-toolbar' });
      for (const [field, label] of [['rollNo', 'Roll No *'], ['name', 'Name *'], ['email', 'Email *'], ['class', 'Class (optional)']]) {
        const sel = el('select');
        sel.appendChild(el('option', { value: '' }, '(Not mapped)'));
        for (const h of sheet.headers) {
          const o = el('option', { value: h }, h);
          if (mapping[field] === h) o.selected = true;
          sel.appendChild(o);
        }
        sel.addEventListener('change', () => { mapping[field] = sel.value || null; });
        mapGrid.append(el('label', { style: 'font-size:0.85rem;' }, `${label}: `), sel);
      }
      const prevBtn = el('button', { type: 'button', className: 'btn btn-gold' }, 'Preview Import');
      prevBtn.addEventListener('click', async () => {
        let rowsToEval = [];
        if (sheetAsClass && parsedFile.kind === 'xlsx') {
          for (const sh of parsedFile.sheets) {
            const matchedCls = ctx.classes.find((c) => c.name.toLowerCase() === sh.sheetName.toLowerCase());
            for (const r of sh.rows) rowsToEval.push({ ...r, __sheetClassId: matchedCls?.id || targetClassId });
          }
        } else {
          rowsToEval = sheet.rows;
        }
        const res = await previewImport(rowsToEval, {
          mapping,
          targetClassId,
          filename: parsedFile.filename
        });
        if (res.ok) {
          previewData = res.data;
          drawWizard();
        }
      });
      mapCard.append(mapGrid, prevBtn);
      wizardHost.appendChild(mapCard);

      if (!previewData) return;

      // Step 3: Preview table & Commit
      const prevCard = el('div', { className: 'card', style: 'background:var(--ink-950);' });
      const counts = {};
      for (const r of previewData.rows) counts[r.status] = (counts[r.status] || 0) + 1;

      const filterBar = el('div', { className: 'faculty-toolbar' });
      const stSel = el('select');
      stSel.appendChild(el('option', { value: 'all' }, `All (${previewData.rows.length})`));
      for (const [st, cnt] of Object.entries(counts)) {
        const o = el('option', { value: st }, `${st} (${cnt})`);
        if (statusFilter === st) o.selected = true;
        stSel.appendChild(o);
      }
      stSel.addEventListener('change', () => { statusFilter = stSel.value; drawWizard(); });

      const commitBtn = el('button', { type: 'button', className: 'btn btn-primary clapper-btn' }, 'Commit Import');
      filterBar.append(el('label', {}, 'Filter Status: '), stSel, commitBtn);
      prevCard.append(
        el('h3', { className: 'title-card', style: 'margin:0 0 0.5rem;font-size:1.25rem;' }, 'Step 3: Review & Commit'),
        filterBar
      );

      const wrap = el('div', { className: 'faculty-table-wrap', style: 'max-height:45vh;' });
      const tbl = el('table', { className: 'faculty-table' });
      tbl.innerHTML = '<thead><tr><th>Use</th><th>Status</th><th>Roll No</th><th>Name</th><th>Email</th><th>Note</th></tr></thead>';
      const tb = el('tbody');
      const shown = previewData.rows.filter((r) => statusFilter === 'all' || r.status === statusFilter);
      for (const r of shown) {
        const tr = el('tr');
        const tdUse = el('td');
        const cb = el('input', { type: 'checkbox' });
        cb.checked = r.included;
        cb.addEventListener('change', () => { r.included = cb.checked; });
        tdUse.appendChild(cb);

        const stCls = r.status === 'New' ? 'ok' : ['Update', 'Move'].includes(r.status) ? 'gold' : 'bad';
        const tdSt = el('td');
        tdSt.appendChild(el('span', { className: `badge-chip ${stCls}` }, r.status));

        const makeEditTd = (field) => {
          const td = el('td');
          const inp = el('input', { type: 'text', value: r[field] || '', style: 'min-height:32px;width:100%;background:var(--ink-900);color:var(--ivory-100);border:1px solid var(--ink-600);border-radius:4px;padding:0.2rem 0.4rem;' });
          inp.addEventListener('input', () => { r[field] = inp.value; });
          td.appendChild(inp);
          return td;
        };

        tr.append(tdUse, tdSt, makeEditTd('rollNo'), makeEditTd('name'), makeEditTd('email'), el('td', { className: 'muted', style: 'font-size:0.8rem;' }, r.note || ''));
        tb.appendChild(tr);
      }
      tbl.appendChild(tb);
      wrap.appendChild(tbl);
      prevCard.appendChild(wrap);

      commitBtn.addEventListener('click', async () => {
        const res = await commitImport(previewData.previewId, previewData.rows);
        if (!res.ok) return;
        const { summary, skippedRows } = res.data;
        previewData = null;
        wizardHost.innerHTML = '';
        const resBox = el('div', { className: 'feedback-banner ok' });
        resBox.append(
          el('strong', {}, `Import complete: ${summary.added} added, ${summary.updated} updated, ${summary.moved} moved, ${summary.skipped} skipped.`)
        );
        if (skippedRows.length) {
          const dlSkip = el('button', { type: 'button', className: 'btn', style: 'margin-left:0.75rem;' }, 'Download Skipped CSV');
          dlSkip.addEventListener('click', () => downloadCsv('skipped-rows.csv', [
            { key: 'rollNo', label: 'Roll No' },
            { key: 'name', label: 'Name' },
            { key: 'email', label: 'Email' },
            { key: 'status', label: 'Status' },
            { key: 'note', label: 'Note' }
          ], skippedRows));
          resBox.appendChild(dlSkip);
        }
        wizardHost.appendChild(resBox);
      });

      wizardHost.appendChild(prevCard);
    }

    drawWizard();
  }

  async function renderManualTools() {
    const isAdmin = requireAdmin().ok;
    const stuRes = await listStudents({ classId: ctx.selectedClassId, pageSize: 500 });
    const students = stuRes.ok ? stuRes.data.items : [];

    stage.innerHTML = '';
    const addForm = el('form', { className: 'faculty-toolbar' });
    const rIn = el('input', { type: 'text', placeholder: 'Roll No (e.g. N230999)', required: 'true' });
    const nIn = el('input', { type: 'text', placeholder: 'Full Name', required: 'true' });
    const eIn = el('input', { type: 'text', placeholder: 'Email', required: 'true' });
    const cSel = el('select');
    for (const c of ctx.classes) cSel.appendChild(el('option', { value: c.id }, c.name));
    const addBtn = el('button', { type: 'submit', className: 'btn btn-gold' }, '+ Add Student');
    addForm.append(rIn, nIn, eIn, cSel, addBtn);
    const msg = el('p', { className: 'muted', style: 'margin:0 0 0.65rem;' });
    addForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const res = await addStudent({ rollNo: rIn.value, name: nIn.value, email: eIn.value, classId: cSel.value });
      if (!res.ok) { msg.textContent = res.error; return; }
      await renderManualTools();
    });

    const wrap = el('div', { className: 'faculty-table-wrap', style: 'max-height:55vh;' });
    const tbl = el('table', { className: 'faculty-table' });
    tbl.innerHTML = '<thead><tr><th>Roll</th><th>Name</th><th>Email</th><th>Status</th><th>Actions</th></tr></thead>';
    const tb = el('tbody');
    for (const s of students) {
      const tr = el('tr');
      const actTd = el('td', { style: 'display:flex;gap:0.35rem;flex-wrap:wrap;' });
      const editBtn = el('button', { type: 'button', className: 'btn', style: 'min-height:30px;padding:0.15rem 0.5rem;font-size:0.78rem;' }, 'Rename');
      editBtn.addEventListener('click', async () => {
        const conf = await confirmWithReason({ title: `Rename ${s.rollNo}`, message: `Current name: ${s.name}`, requireReason: true, placeholder: 'Enter new full name...' });
        if (conf?.confirmed) {
          await updateStudent(s.id, { name: conf.reason });
          await renderManualTools();
        }
      });
      const mvSel = el('select', { style: 'min-height:30px;font-size:0.78rem;' });
      for (const c of ctx.classes) {
        const o = el('option', { value: c.id }, c.name);
        if (c.id === s.classId) o.selected = true;
        mvSel.appendChild(o);
      }
      mvSel.addEventListener('change', async () => { await moveStudent(s.id, mvSel.value); });

      const togBtn = el('button', { type: 'button', className: 'btn', style: 'min-height:30px;padding:0.15rem 0.5rem;font-size:0.78rem;' }, s.status === 'active' ? 'Deactivate' : 'Activate');
      togBtn.addEventListener('click', async () => {
        await setStudentStatus(s.id, s.status === 'active' ? 'inactive' : 'active');
        await renderManualTools();
      });

      actTd.append(editBtn, mvSel, togBtn);
      if (isAdmin) {
        const delBtn = el('button', { type: 'button', className: 'btn btn-primary', style: 'min-height:30px;padding:0.15rem 0.5rem;font-size:0.78rem;' }, 'Anonymise/Del');
        delBtn.addEventListener('click', async () => {
          const conf = await confirmWithReason({ title: 'Admin: Anonymise or Delete', message: `Type DELETE to confirm removing ${s.rollNo} (${s.name})`, requireReason: true, placeholder: 'Type DELETE' });
          if (conf?.confirmed && conf.reason === 'DELETE') {
            await anonymiseAndDelete(s.id);
            await renderManualTools();
          }
        });
        actTd.appendChild(delBtn);
      }

      tr.append(el('td', { className: 'mono' }, s.rollNo), el('td', {}, s.name), el('td', {}, s.email), el('td', {}, s.status), actTd);
      tb.appendChild(tr);
    }
    tbl.appendChild(tb);
    wrap.appendChild(tbl);
    stage.append(el('h2', { className: 'title-card', style: 'margin:0 0 0.65rem;font-size:1.55rem;' }, 'Manual Student Management'), addForm, msg, wrap);
  }

  async function renderClassManager() {
    const res = await listClasses({ includeArchived: true });
    const classes = res.ok ? res.data : [];

    stage.innerHTML = '';
    const form = el('form', { className: 'faculty-toolbar' });
    const nameIn = el('input', { type: 'text', placeholder: 'Class Name (e.g. N23 CSE-D)', required: 'true' });
    const yrIn = el('input', { type: 'text', value: 'E2', placeholder: 'Year', style: 'width:80px;' });
    const secIn = el('input', { type: 'text', value: 'CSE', placeholder: 'Section', style: 'width:90px;' });
    const termIn = el('input', { type: 'text', value: '2026-27', placeholder: 'Term', style: 'width:100px;' });
    const addBtn = el('button', { type: 'submit', className: 'btn btn-gold' }, '+ Create Class');
    form.append(nameIn, yrIn, secIn, termIn, addBtn);
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      await createClass({ name: nameIn.value, year: yrIn.value, section: secIn.value, term: termIn.value });
      await renderClassManager();
    });

    const wrap = el('div', { className: 'faculty-table-wrap' });
    const tbl = el('table', { className: 'faculty-table' });
    tbl.innerHTML = '<thead><tr><th>Name</th><th>Year</th><th>Section</th><th>Term</th><th>Students</th><th>State</th><th>Actions</th></tr></thead>';
    const tb = el('tbody');
    for (const c of classes) {
      const tr = el('tr');
      const actTd = el('td', { style: 'display:flex;gap:0.35rem;flex-wrap:wrap;' });
      const renBtn = el('button', { type: 'button', className: 'btn', style: 'min-height:30px;padding:0.15rem 0.5rem;font-size:0.78rem;' }, 'Rename');
      renBtn.addEventListener('click', async () => {
        const conf = await confirmWithReason({ title: `Rename ${c.name}`, message: 'Enter new class name:', requireReason: true, placeholder: c.name });
        if (conf?.confirmed) {
          await updateClass(c.id, { name: conf.reason });
          await renderClassManager();
        }
      });
      const dupBtn = el('button', { type: 'button', className: 'btn', style: 'min-height:30px;padding:0.15rem 0.5rem;font-size:0.78rem;' }, 'Duplicate Term');
      dupBtn.addEventListener('click', async () => {
        const conf = await confirmWithReason({ title: `Duplicate ${c.name}`, message: 'Enter target term:', requireReason: true, placeholder: '2027-28' });
        if (conf?.confirmed) {
          await duplicateClassForTerm(c.id, conf.reason);
          await renderClassManager();
        }
      });
      const archBtn = el('button', { type: 'button', className: 'btn btn-primary', style: 'min-height:30px;padding:0.15rem 0.5rem;font-size:0.78rem;' }, c.archived ? 'Unarchive' : 'Archive');
      archBtn.addEventListener('click', async () => {
        await archiveClass(c.id, !c.archived);
        await renderClassManager();
      });
      actTd.append(renBtn, dupBtn, archBtn);

      tr.append(
        el('td', {}, c.name),
        el('td', {}, c.year),
        el('td', {}, c.section),
        el('td', {}, c.term),
        el('td', {}, String(c.studentCount ?? 0)),
        el('td', {}, c.archived ? 'Archived' : 'Active'),
        actTd
      );
      tb.appendChild(tr);
    }
    tbl.appendChild(tb);
    wrap.appendChild(tbl);
    stage.append(el('h2', { className: 'title-card', style: 'margin:0 0 0.65rem;font-size:1.55rem;' }, 'Class Manager'), form, wrap);
  }

  async function renderHistory() {
    const res = await listImports();
    const list = res.ok ? res.data : [];
    stage.innerHTML = '';
    stage.appendChild(el('h2', { className: 'title-card', style: 'margin:0 0 0.65rem;font-size:1.55rem;' }, 'Import History'));
    if (!list.length) {
      stage.appendChild(el('p', { className: 'muted' }, 'No roster imports recorded yet.'));
      return;
    }
    for (const imp of list) {
      const card = el('div', { className: 'card', style: 'background:var(--ink-950);margin-bottom:0.6rem;display:flex;justify-content:space-between;align-items:center;gap:0.75rem;flex-wrap:wrap;' });
      const s = imp.summary || {};
      const info = el('div');
      info.append(
        el('strong', {}, imp.filename),
        el('div', { className: 'muted', style: 'font-size:0.84rem;' }, `${new Date(imp.at).toLocaleString()} by ${imp.by} · +${s.added || 0} added, ${s.updated || 0} updated, ${s.moved || 0} moved, ${s.skipped || 0} skipped`)
      );
      const right = el('div');
      if (imp.undoneAt) {
        right.appendChild(el('span', { className: 'badge-chip warn' }, `Undone ${new Date(imp.undoneAt).toLocaleDateString()}`));
      } else {
        const undoBtn = el('button', { type: 'button', className: 'btn btn-primary' }, 'Undo Import');
        undoBtn.addEventListener('click', async () => {
          const conf = await confirmWithReason({ title: 'Undo Roster Import', message: `Undo import "${imp.filename}"?`, requireReason: false });
          if (!conf?.confirmed) return;
          await undoImport(imp.id);
          await renderHistory();
        });
        right.appendChild(undoBtn);
      }
      card.append(info, right);
      stage.appendChild(card);
    }
  }

  async function renderTab() {
    syncTabs();
    writeHashFilters({ ...readHashFilters(), classId: ctx.selectedClassId, tab: activeTab });
    if (activeTab === 'import') await renderImportWizard();
    else if (activeTab === 'manual') await renderManualTools();
    else if (activeTab === 'classes') await renderClassManager();
    else if (activeTab === 'history') await renderHistory();
  }

  ctx.refreshCallbacks.add(() => { void renderTab(); });
  await renderTab();
});
