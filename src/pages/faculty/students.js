import { confirmWithReason, el, initFacultyShell, readHashFilters, writeHashFilters } from '../../lib/facultyUi.js';
import { getRank } from '../../lib/state.js';
import { downloadCsv, downloadXlsx } from '../../services/exportUtils.js';
import { getActivityCalendar, getStudentSummary, getStudentTimeline, resetSceneProgress } from '../../services/progress.js';
import { addStudentNote, getStudent, listStudents, setStudentStatus } from '../../services/students.js';
import { listTasks, overrideCompletion } from '../../services/tasks.js';

const ALL_COLS = [
  { key: 'rollNo', label: 'Roll No' },
  { key: 'name', label: 'Name' },
  { key: 'email', label: 'Email' },
  { key: 'signStatus', label: 'Status' },
  { key: 'lastLoginAt', label: 'Last Active' },
  { key: 'streak', label: 'Streak' },
  { key: 'totalXp', label: 'Total XP' },
  { key: 'accuracy', label: 'Accuracy' },
  { key: 'tasksDone', label: 'Tasks' },
  { key: 'flagsCount', label: 'Flags' }
];

void initFacultyShell('students', async (ctx) => {
  const hash = readHashFilters();
  const searchInput = document.getElementById('stu-search');
  const statusSelect = document.getElementById('stu-status-filter');
  const flagSelect = document.getElementById('stu-flag-filter');
  if (searchInput && hash.q) searchInput.value = hash.q;
  if (statusSelect && hash.status) statusSelect.value = hash.status;
  if (flagSelect && hash.flag) flagSelect.value = hash.flag;

  let visibleCols = new Set(ALL_COLS.map((c) => c.key));
  let sortKey = 'rollNo';
  let sortDir = 1;
  let currentItems = [];
  const selectedIds = new Set();

  function renderColChooser() {
    const host = document.getElementById('stu-col-chooser');
    if (!host) return;
    host.innerHTML = '';
    for (const c of ALL_COLS) {
      const lbl = el('label', { style: 'display:flex;align-items:center;gap:0.4rem;font-size:0.85rem;cursor:pointer;' });
      const cb = el('input', { type: 'checkbox' });
      cb.checked = visibleCols.has(c.key);
      cb.addEventListener('change', () => {
        if (cb.checked) visibleCols.add(c.key);
        else if (visibleCols.size > 2) visibleCols.delete(c.key);
        renderTable();
      });
      lbl.append(cb, document.createTextNode(c.label));
      host.appendChild(lbl);
    }
  }

  function updateBulkBar() {
    const bar = document.getElementById('stu-bulk-bar');
    const cnt = document.getElementById('stu-bulk-count');
    if (!bar || !cnt) return;
    bar.hidden = selectedIds.size === 0;
    cnt.textContent = `${selectedIds.size} selected`;
  }

  function renderTable() {
    const thead = document.getElementById('stu-thead');
    const tbody = document.getElementById('stu-tbody');
    if (!thead || !tbody) return;

    const cols = ALL_COLS.filter((c) => visibleCols.has(c.key));
    thead.innerHTML = '';
    const trHead = el('tr');
    const checkAllTh = el('th');
    const checkAll = el('input', { type: 'checkbox', 'aria-label': 'Select all students' });
    checkAll.checked = currentItems.length > 0 && currentItems.every((r) => selectedIds.has(r.id));
    checkAll.addEventListener('change', () => {
      if (checkAll.checked) currentItems.forEach((r) => selectedIds.add(r.id));
      else selectedIds.clear();
      updateBulkBar();
      renderTable();
    });
    checkAllTh.appendChild(checkAll);
    trHead.appendChild(checkAllTh);

    for (const c of cols) {
      const th = el('th');
      const btn = el('button', { type: 'button', style: 'background:none;border:none;color:inherit;font:inherit;cursor:pointer;padding:0;' },
        `${c.label}${sortKey === c.key ? (sortDir > 0 ? ' ↑' : ' ↓') : ''}`
      );
      btn.addEventListener('click', () => {
        if (sortKey === c.key) sortDir *= -1;
        else { sortKey = c.key; sortDir = 1; }
        renderTable();
      });
      th.appendChild(btn);
      trHead.appendChild(th);
    }
    thead.appendChild(trHead);

    const sorted = [...currentItems].sort((a, b) => {
      const va = a[sortKey] ?? '';
      const vb = b[sortKey] ?? '';
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * sortDir;
      return String(va).localeCompare(String(vb)) * sortDir;
    });

    tbody.innerHTML = '';
    if (!sorted.length) {
      const tr = el('tr');
      const td = el('td', { colspan: cols.length + 1, className: 'muted' }, 'No students match the current filters.');
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    for (const s of sorted) {
      const tr = el('tr', { className: 'clickable' });
      const tdCb = el('td');
      const cb = el('input', { type: 'checkbox', 'aria-label': `Select ${s.name}` });
      cb.checked = selectedIds.has(s.id);
      cb.addEventListener('click', (ev) => ev.stopPropagation());
      cb.addEventListener('change', () => {
        if (cb.checked) selectedIds.add(s.id);
        else selectedIds.delete(s.id);
        updateBulkBar();
      });
      tdCb.appendChild(cb);
      tr.appendChild(tdCb);

      for (const c of cols) {
        const td = el('td');
        if (c.key === 'rollNo') {
          td.className = 'mono';
          td.textContent = s.rollNo;
        } else if (c.key === 'lastLoginAt') {
          td.textContent = s.lastLoginAt ? new Date(s.lastLoginAt).toLocaleDateString() : '—';
        } else if (c.key === 'accuracy') {
          td.textContent = `${Math.round((s.accuracy || 0) * 100)}%`;
        } else if (c.key === 'tasksDone') {
          td.textContent = `${s.tasksDone}/${s.tasksTotal}`;
        } else if (c.key === 'flagsCount') {
          if (s.flagsCount > 0) {
            td.appendChild(el('span', { className: 'badge-chip warn' }, `${s.flagsCount} flag${s.flagsCount > 1 ? 's' : ''}`));
          } else {
            td.textContent = '0';
          }
        } else if (c.key === 'signStatus') {
          const cls = s.signStatus === 'Active today' ? 'ok' : s.signStatus === 'Never signed in' ? 'bad' : 'gold';
          td.appendChild(el('span', { className: `badge-chip ${cls}` }, s.status === 'inactive' ? 'Inactive' : s.signStatus));
        } else {
          td.textContent = String(s[c.key] ?? '');
        }
        tr.appendChild(td);
      }

      tr.addEventListener('click', () => { void openStudentDrawer(s.id); });
      tbody.appendChild(tr);
    }
  }

  async function loadList() {
    const q = searchInput?.value || '';
    const status = statusSelect?.value || 'all';
    const flag = flagSelect?.value || 'all';
    writeHashFilters({ ...readHashFilters(), classId: ctx.selectedClassId, q, status, flag });

    const res = await listStudents({ classId: ctx.selectedClassId, search: q, status, flag, pageSize: 500 });
    const msg = document.getElementById('stu-msg');
    if (!res.ok) {
      if (msg) msg.textContent = res.error;
      return;
    }
    currentItems = res.data.items;
    if (msg) msg.textContent = `Showing ${currentItems.length} of ${res.data.total} students.`;
    renderTable();
    updateBulkBar();
  }

  async function openStudentDrawer(studentId) {
    const dlg = document.getElementById('student-detail-drawer');
    if (!dlg) return;
    const [stuRes, sumRes, calRes, tlRes, tasksRes] = await Promise.all([
      getStudent(studentId),
      getStudentSummary(studentId, 30),
      getActivityCalendar({ studentId }, 30),
      getStudentTimeline(studentId, { page: 1, pageSize: 25 }),
      listTasks({ classId: ctx.selectedClassId })
    ]);

    if (!stuRes.ok || !sumRes.ok) return;
    const stu = stuRes.data;
    const sum = sumRes.data;
    const rank = getRank(sum.xp).current.name;
    let activeTab = 'overview';

    function drawDrawer() {
      dlg.innerHTML = '';
      const head = el('div', { style: 'display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;margin-bottom:0.85rem;' });
      const titleWrap = el('div');
      titleWrap.append(
        el('div', { style: 'display:flex;gap:0.45rem;flex-wrap:wrap;margin-bottom:0.3rem;' }, null),
        el('h2', { id: 'drawer-stu-name', className: 'title-card', style: 'margin:0;font-size:1.65rem;' }, stu.name),
        el('p', { className: 'muted', style: 'margin:0.15rem 0 0;font-size:0.88rem;' }, `${stu.email} · ${stu.className || 'Class'}`)
      );
      titleWrap.firstChild.append(
        el('span', { className: 'badge-chip gold' }, stu.rollNo),
        el('span', { className: 'badge-chip ok' }, rank)
      );
      const closeBtn = el('button', { type: 'button', className: 'btn' }, 'Close');
      closeBtn.addEventListener('click', () => dlg.close());
      head.append(titleWrap, closeBtn);

      const tabs = el('div', { className: 'scene-strip', style: 'margin-bottom:0.85rem;' });
      const tabDefs = [
        ['overview', 'Overview'],
        ['progress', 'Progress'],
        ['timeline', 'Timeline'],
        ['tasks', 'Tasks'],
        ['calendar', 'Calendar'],
        ['notes', 'Notes'],
        ['actions', 'Actions']
      ];
      for (const [id, label] of tabDefs) {
        const b = el('button', { type: 'button', className: `scene-tab ${activeTab === id ? 'active' : ''}` }, label);
        b.addEventListener('click', () => { activeTab = id; drawDrawer(); });
        tabs.appendChild(b);
      }

      const body = el('div');
      if (activeTab === 'overview') {
        const grid = el('div', { className: 'faculty-kpi-grid' });
        const stats = [
          ['Total XP (30d)', String(sum.xp)],
          ['Rank', rank],
          ['Streak', `${sum.streak}d`],
          ['Accuracy', `${Math.round(sum.accuracy * 100)}%`],
          ['1st-Take Acc', `${Math.round(sum.firstTakeAccuracy * 100)}%`],
          ['Active Time', `${sum.activeMinutes}m`],
          ['Hints / Solve', String(sum.hintsPerSolve)]
        ];
        for (const [k, v] of stats) {
          const c = el('div', { className: 'faculty-kpi-card' });
          c.append(el('div', { className: 'muted', style: 'font-size:0.78rem;' }, k), el('div', { className: 'faculty-kpi-val', style: 'font-size:1.55rem;' }, v));
          grid.appendChild(c);
        }
        body.appendChild(grid);
      } else if (activeTab === 'progress') {
        const wrap = el('div', { className: 'faculty-table-wrap' });
        const tbl = el('table', { className: 'faculty-table' });
        tbl.innerHTML = '<thead><tr><th>Module</th><th>Scene</th><th>Stars</th><th>Best XP</th></tr></thead>';
        const tb = el('tbody');
        for (const sp of sum.scenes) {
          const tr = el('tr');
          tr.append(
            el('td', {}, sp.module),
            el('td', {}, sp.scene),
            el('td', {}, '★'.repeat(sp.stars || 0) + '☆'.repeat(Math.max(0, 3 - (sp.stars || 0)))),
            el('td', {}, String(sp.bestXp || 0))
          );
          tb.appendChild(tr);
        }
        if (!sum.scenes.length) {
          const tr = el('tr');
          tr.appendChild(el('td', { colspan: '4', className: 'muted' }, 'No completed scenes recorded yet.'));
          tb.appendChild(tr);
        }
        tbl.appendChild(tb);
        wrap.appendChild(tbl);
        body.appendChild(wrap);
      } else if (activeTab === 'timeline') {
        const items = tlRes.ok ? tlRes.data.items : [];
        const wrap = el('div', { className: 'faculty-table-wrap' });
        const tbl = el('table', { className: 'faculty-table' });
        tbl.innerHTML = '<thead><tr><th>When</th><th>Module</th><th>Challenge</th><th>Result</th><th>Take</th><th>XP</th></tr></thead>';
        const tb = el('tbody');
        for (const a of items) {
          const tr = el('tr');
          tr.append(
            el('td', {}, new Date(a.occurredAt).toLocaleString()),
            el('td', {}, a.module),
            el('td', { className: 'mono' }, a.challengeId),
            el('td', {}, a.correct ? '✓ Correct' : '✗ Wrong'),
            el('td', {}, String(a.takeNo)),
            el('td', {}, String(a.xpAwarded))
          );
          tb.appendChild(tr);
        }
        tbl.appendChild(tb);
        wrap.appendChild(tbl);
        body.appendChild(wrap);
      } else if (activeTab === 'tasks') {
        const wrap = el('div', { className: 'faculty-table-wrap' });
        const tbl = el('table', { className: 'faculty-table' });
        tbl.innerHTML = '<thead><tr><th>Date</th><th>Task</th><th>Status</th><th>Completed At</th></tr></thead>';
        const tb = el('tbody');
        for (const t of sum.tasks) {
          const tr = el('tr');
          tr.append(
            el('td', {}, t.taskDate),
            el('td', {}, t.title),
            el('td', {}, t.status),
            el('td', {}, t.completedAt ? new Date(t.completedAt).toLocaleString() : '—')
          );
          tb.appendChild(tr);
        }
        tbl.appendChild(tb);
        wrap.appendChild(tbl);
        body.appendChild(wrap);
      } else if (activeTab === 'calendar') {
        const cal = calRes.ok ? calRes.data : [];
        const grid = el('div', { className: 'cal-grid' });
        for (const d of cal) {
          const cls = d.attemptsCount > 5 || d.activeMinutes >= 20 ? 'heat-gold' : d.attemptsCount > 0 || d.activeMinutes >= 1 ? 'heat-silver' : 'heat-grey';
          grid.appendChild(el('div', { className: `cal-day ${cls}`, title: `${d.day}: ${d.attemptsCount} attempts, ${d.activeMinutes}m` }, d.day.slice(-2)));
        }
        body.appendChild(grid);
      } else if (activeTab === 'notes') {
        const form = el('form', { style: 'display:flex;gap:0.5rem;margin-bottom:0.85rem;' });
        const inp = el('input', { type: 'text', className: 'code-input', placeholder: 'Add private faculty note...', style: 'flex:1;' });
        const addBtn = el('button', { type: 'submit', className: 'btn btn-gold' }, 'Save Note');
        form.append(inp, addBtn);
        form.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const res = await addStudentNote(studentId, inp.value);
          if (res.ok) {
            stu.notes.unshift(res.data);
            drawDrawer();
          }
        });
        body.appendChild(form);
        for (const n of stu.notes || []) {
          const card = el('div', { className: 'card', style: 'background:var(--ink-950);margin-bottom:0.5rem;padding:0.75rem;' });
          card.append(
            el('div', { className: 'muted', style: 'font-size:0.78rem;' }, `${n.authorEmail} · ${new Date(n.createdAt).toLocaleString()}`),
            el('p', { style: 'margin:0.25rem 0 0;' }, n.note)
          );
          body.appendChild(card);
        }
      } else if (activeTab === 'actions') {
        const box = el('div', { style: 'display:grid;gap:0.85rem;' });
        const tasks = tasksRes.ok ? tasksRes.data : [];

        // Override task completion
        const ovCard = el('div', { className: 'card', style: 'background:var(--ink-950);' });
        ovCard.appendChild(el('h3', { className: 'title-card', style: 'margin:0 0 0.5rem;font-size:1.15rem;' }, 'Mark Task Complete (Audited)'));
        const tSel = el('select', { style: 'margin-right:0.5rem;min-height:38px;' });
        for (const t of tasks) tSel.appendChild(el('option', { value: t.id }, `${t.taskDate} — ${t.title}`));
        const ovBtn = el('button', { type: 'button', className: 'btn btn-gold' }, 'Override Completion');
        ovBtn.addEventListener('click', async () => {
          const conf = await confirmWithReason({
            title: 'Override Task Completion',
            message: `Mark "${tSel.selectedOptions[0]?.textContent || 'task'}" completed for ${stu.name}?`,
            requireReason: true
          });
          if (!conf?.confirmed) return;
          const res = await overrideCompletion(tSel.value, stu.id, conf.reason);
          if (res.ok) {
            await openStudentDrawer(studentId);
          }
        });
        ovCard.append(tSel, ovBtn);

        // Reset one scene's progress
        const rsCard = el('div', { className: 'card', style: 'background:var(--ink-950);' });
        rsCard.appendChild(el('h3', { className: 'title-card', style: 'margin:0 0 0.5rem;font-size:1.15rem;' }, 'Reset One Scene Progress (Audited)'));
        const modIn = el('input', { type: 'text', className: 'code-input', value: 'html-play', placeholder: 'Module (e.g. html-play)' });
        const scIn = el('input', { type: 'text', className: 'code-input', value: '1', placeholder: 'Scene (e.g. 1)' });
        const rsBtn = el('button', { type: 'button', className: 'btn btn-primary' }, 'Reset Scene');
        rsBtn.addEventListener('click', async () => {
          const conf = await confirmWithReason({
            title: 'Reset Scene Progress',
            message: `Reset ${modIn.value} scene ${scIn.value} for ${stu.name}?`,
            requireReason: true
          });
          if (!conf?.confirmed) return;
          const res = await resetSceneProgress(stu.id, modIn.value.trim(), scIn.value.trim(), conf.reason);
          if (res.ok) {
            await openStudentDrawer(studentId);
          }
        });
        rsCard.append(el('div', { style: 'display:flex;flex-wrap:wrap;gap:0.5rem;' }, null));
        rsCard.lastChild.append(modIn, scIn, rsBtn);

        box.append(ovCard, rsCard);
        body.appendChild(box);
      }

      dlg.append(head, tabs, body);
    }

    drawDrawer();
    if (!dlg.open) dlg.showModal();
  }

  searchInput?.addEventListener('input', () => { void loadList(); });
  statusSelect?.addEventListener('change', () => { void loadList(); });
  flagSelect?.addEventListener('change', () => { void loadList(); });

  const expHeaders = ALL_COLS.map((c) => ({ key: c.key, label: c.label }));
  document.getElementById('stu-export-csv')?.addEventListener('click', () => {
    downloadCsv('students.csv', expHeaders, currentItems);
  });
  document.getElementById('stu-export-xlsx')?.addEventListener('click', () => {
    void downloadXlsx('students.xlsx', expHeaders, currentItems, 'Students');
  });

  document.getElementById('bulk-copy-emails')?.addEventListener('click', async () => {
    const picked = currentItems.filter((s) => selectedIds.has(s.id));
    await navigator.clipboard?.writeText(picked.map((s) => s.email).filter(Boolean).join(', '));
    document.getElementById('stu-msg').textContent = `Copied ${picked.length} selected emails.`;
  });
  document.getElementById('bulk-export-csv')?.addEventListener('click', () => {
    const picked = currentItems.filter((s) => selectedIds.has(s.id));
    downloadCsv('students-selected.csv', expHeaders, picked);
  });
  document.getElementById('bulk-activate')?.addEventListener('click', async () => {
    for (const id of selectedIds) await setStudentStatus(id, 'active');
    selectedIds.clear();
    await loadList();
  });
  document.getElementById('bulk-deactivate')?.addEventListener('click', async () => {
    const conf = await confirmWithReason({ title: 'Deactivate Selected Students', message: `Deactivate ${selectedIds.size} student(s)?`, requireReason: false });
    if (!conf?.confirmed) return;
    for (const id of selectedIds) await setStudentStatus(id, 'inactive');
    selectedIds.clear();
    await loadList();
  });

  renderColChooser();
  ctx.refreshCallbacks.add(() => { void loadList(); });
  await loadList();
});
