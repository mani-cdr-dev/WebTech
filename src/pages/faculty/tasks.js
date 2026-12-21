import { confirmWithReason, el, initFacultyShell, readHashFilters, writeHashFilters } from '../../lib/facultyUi.js';
import { CATALOG_CHALLENGES, listCatalogTags, MODULE_SCENES } from '../../services/catalog.js';
import { copyForGoogleSheets, downloadCsv, downloadXlsx } from '../../services/exportUtils.js';
import { toDayKey } from '../../services/metrics.js';
import { describeTaskRule } from '../../services/rules.js';
import { closeTask, createTask, getTaskStatus, listTasks, overrideCompletion, updateTask } from '../../services/tasks.js';

function buildRuleFormState(initialRule = null) {
  return initialRule || { type: 'solve_n', n: 5, module: 'css-play', scene: 'selectors', tag: null, minAccuracy: 0.7 };
}

void initFacultyShell('tasks', async (ctx) => {
  const hash = readHashFilters();
  let viewMode = hash.view === 'cal' ? 'cal' : 'list';
  let tasksCache = [];
  let selectedTaskId = hash.taskId || null;

  const builderHost = document.getElementById('task-builder-card');
  const listHost = document.getElementById('task-list-host');
  const detailHost = document.getElementById('task-detail-host');

  function openTaskBuilder(seedTask = null) {
    builderHost.hidden = false;
    builderHost.innerHTML = '';

    const todayStr = toDayKey(new Date(), 'Asia/Kolkata');
    const rule = buildRuleFormState(seedTask?.rule ? structuredClone(seedTask.rule) : null);

    const h = el('h2', { className: 'title-card', style: 'margin:0 0 0.75rem;font-size:1.55rem;' },
      seedTask ? `Duplicate / Edit: ${seedTask.title}` : 'Create Daily Task'
    );
    const form = el('form', { style: 'display:grid;gap:0.75rem;' });

    const row1 = el('div', { className: 'two-col' });
    const titleIn = el('input', { type: 'text', className: 'code-input', placeholder: 'Task Title', value: seedTask ? `${seedTask.title} (Copy)` : '', required: 'true' });
    const dateIn = el('input', { type: 'date', className: 'code-input', value: seedTask?.taskDate || todayStr, required: 'true' });
    row1.append(titleIn, dateIn);

    const instIn = el('textarea', { className: 'code-input', rows: '2', placeholder: 'Short instructions (markdown/plain text)...' });
    instIn.value = seedTask?.instructions || '';

    const rowTimes = el('div', { className: 'two-col' });
    const openTimeIn = el('input', { type: 'text', className: 'code-input', value: '00:00', placeholder: 'Opens HH:MM (IST)' });
    const dueTimeIn = el('input', { type: 'text', className: 'code-input', value: '23:59', placeholder: 'Due HH:MM (IST)' });
    rowTimes.append(openTimeIn, dueTimeIn);

    const classWrap = el('div', { style: 'display:flex;flex-wrap:wrap;gap:0.6rem;align-items:center;' });
    classWrap.appendChild(el('strong', { style: 'font-size:0.86rem;' }, 'Classes:'));
    const classChecks = ctx.classes.map((c) => {
      const lbl = el('label', { style: 'display:inline-flex;align-items:center;gap:0.35rem;font-size:0.85rem;' });
      const cb = el('input', { type: 'checkbox', value: c.id });
      cb.checked = !seedTask?.classIds?.length || seedTask.classIds.includes(c.id);
      lbl.append(cb, document.createTextNode(c.name));
      classWrap.appendChild(lbl);
      return cb;
    });

    const optsWrap = el('div', { style: 'display:flex;flex-wrap:wrap;gap:1rem;' });
    const allowLateCb = el('input', { type: 'checkbox' });
    allowLateCb.checked = seedTask ? seedTask.allowLate !== false : true;
    const pubCb = el('input', { type: 'checkbox' });
    pubCb.checked = seedTask ? seedTask.published !== false : true;
    const l1 = el('label', { style: 'display:inline-flex;align-items:center;gap:0.35rem;font-size:0.86rem;' });
    l1.append(allowLateCb, document.createTextNode('Allow late completion'));
    const l2 = el('label', { style: 'display:inline-flex;align-items:center;gap:0.35rem;font-size:0.86rem;' });
    l2.append(pubCb, document.createTextNode('Publish immediately'));
    optsWrap.append(l1, l2);

    // Rule builder
    const ruleBox = el('div', { className: 'card', style: 'background:var(--ink-950);' });
    const rulePreview = el('div', { className: 'directors-note', style: 'margin-top:0.65rem;' });
    let activeRule = rule;

    function renderRuleControls() {
      ruleBox.innerHTML = '';
      ruleBox.appendChild(el('strong', { style: 'display:block;margin-bottom:0.5rem;' }, 'Completion Rule Builder'));
      const typeSel = el('select', { style: 'min-height:38px;margin-bottom:0.6rem;' });
      for (const t of ['solve_n', 'complete_scene', 'earn_xp', 'challenge_ids', 'all_of', 'any_of']) {
        const opt = el('option', { value: t }, t);
        if (activeRule.type === t) opt.selected = true;
        typeSel.appendChild(opt);
      }
      typeSel.addEventListener('change', () => {
        const nextType = typeSel.value;
        if (nextType === 'complete_scene') activeRule = { type: 'complete_scene', module: 'html-play', scene: '1', minStars: 2 };
        else if (nextType === 'solve_n') activeRule = { type: 'solve_n', n: 5, module: 'css-play', scene: 'selectors', tag: null, minAccuracy: 0.7 };
        else if (nextType === 'earn_xp') activeRule = { type: 'earn_xp', xp: 50, module: null };
        else if (nextType === 'challenge_ids') activeRule = { type: 'challenge_ids', ids: ['sc-01', 'sc-02'] };
        else activeRule = { type: nextType, rules: [
          { type: 'earn_xp', xp: 30, module: null },
          { type: 'solve_n', n: 3, module: 'html-play', scene: null, tag: null, minAccuracy: 0.5 }
        ] };
        renderRuleControls();
      });
      ruleBox.appendChild(typeSel);

      const fields = el('div', { className: 'faculty-toolbar', style: 'margin-bottom:0;' });
      const makeModuleSel = (val, onChange) => {
        const s = el('select');
        s.appendChild(el('option', { value: '' }, 'Any Module'));
        for (const m of Object.keys(MODULE_SCENES)) {
          const o = el('option', { value: m }, m);
          if (val === m) o.selected = true;
          s.appendChild(o);
        }
        s.addEventListener('change', () => onChange(s.value || null));
        return s;
      };
      const makeSceneSel = (mod, val, onChange) => {
        const s = el('select');
        s.appendChild(el('option', { value: '' }, 'Any Scene'));
        for (const sc of MODULE_SCENES[mod] || []) {
          const o = el('option', { value: sc.id }, sc.label);
          if (String(val) === String(sc.id)) o.selected = true;
          s.appendChild(o);
        }
        s.addEventListener('change', () => onChange(s.value || null));
        return s;
      };

      if (activeRule.type === 'complete_scene') {
        const mSel = makeModuleSel(activeRule.module, (v) => { activeRule.module = v; renderRuleControls(); });
        const scSel = makeSceneSel(activeRule.module, activeRule.scene, (v) => { activeRule.scene = v; updatePreview(); });
        const starsIn = el('input', { type: 'number', min: '1', max: '3', value: String(activeRule.minStars ?? 2), title: 'Min Stars' });
        starsIn.addEventListener('input', () => { activeRule.minStars = Number(starsIn.value) || 1; updatePreview(); });
        fields.append(mSel, scSel, el('label', {}, 'Min Stars:'), starsIn);
      } else if (activeRule.type === 'solve_n') {
        const nIn = el('input', { type: 'number', min: '1', value: String(activeRule.n ?? 5), style: 'width:80px;' });
        nIn.addEventListener('input', () => { activeRule.n = Number(nIn.value) || 1; updatePreview(); });
        const mSel = makeModuleSel(activeRule.module, (v) => { activeRule.module = v; activeRule.scene = null; renderRuleControls(); });
        const scSel = makeSceneSel(activeRule.module, activeRule.scene, (v) => { activeRule.scene = v; updatePreview(); });
        const tagSel = el('select');
        tagSel.appendChild(el('option', { value: '' }, 'Any Tag'));
        for (const t of listCatalogTags()) {
          const o = el('option', { value: t }, t);
          if (activeRule.tag === t) o.selected = true;
          tagSel.appendChild(o);
        }
        tagSel.addEventListener('change', () => { activeRule.tag = tagSel.value || null; updatePreview(); });
        const accIn = el('input', { type: 'number', min: '0', max: '100', value: String(Math.round((activeRule.minAccuracy || 0) * 100)), style: 'width:80px;' });
        accIn.addEventListener('input', () => { activeRule.minAccuracy = (Number(accIn.value) || 0) / 100; updatePreview(); });
        fields.append(el('span', {}, 'Count:'), nIn, mSel, scSel, tagSel, el('span', {}, 'Min Acc %:'), accIn);
      } else if (activeRule.type === 'earn_xp') {
        const xpIn = el('input', { type: 'number', min: '5', value: String(activeRule.xp ?? 50), style: 'width:90px;' });
        xpIn.addEventListener('input', () => { activeRule.xp = Number(xpIn.value) || 10; updatePreview(); });
        const mSel = makeModuleSel(activeRule.module, (v) => { activeRule.module = v; updatePreview(); });
        fields.append(el('span', {}, 'XP:'), xpIn, mSel);
      } else if (activeRule.type === 'challenge_ids') {
        const idsIn = el('input', { type: 'text', className: 'code-input', style: 'flex:1;', value: (activeRule.ids || []).join(', '), placeholder: 'Comma-separated IDs e.g. sc-01, pop-01a' });
        idsIn.addEventListener('input', () => {
          activeRule.ids = idsIn.value.split(',').map((s) => s.trim()).filter(Boolean);
          updatePreview();
        });
        const samplePick = el('select');
        samplePick.appendChild(el('option', { value: '' }, '+ Add from catalog...'));
        for (const ch of CATALOG_CHALLENGES.slice(0, 60)) {
          samplePick.appendChild(el('option', { value: ch.id }, `${ch.id} (${ch.module})`));
        }
        samplePick.addEventListener('change', () => {
          if (!samplePick.value) return;
          activeRule.ids = [...new Set([...(activeRule.ids || []), samplePick.value])];
          idsIn.value = activeRule.ids.join(', ');
          samplePick.value = '';
          updatePreview();
        });
        fields.append(idsIn, samplePick);
      } else {
        const jsonArea = el('textarea', { className: 'code-input', rows: '4', style: 'width:100%;' });
        jsonArea.value = JSON.stringify(activeRule.rules || [], null, 2);
        jsonArea.addEventListener('input', () => {
          try {
            activeRule.rules = JSON.parse(jsonArea.value);
            updatePreview();
          } catch {
            // Wait for valid JSON
          }
        });
        fields.append(jsonArea);
      }

      ruleBox.append(fields, rulePreview);
      updatePreview();
    }

    function updatePreview() {
      rulePreview.textContent = `Preview: ${describeTaskRule(activeRule)}`;
    }

    renderRuleControls();

    const actions = el('div', { style: 'display:flex;justify-content:flex-end;gap:0.5rem;' });
    const cancelBtn = el('button', { type: 'button', className: 'btn' }, 'Cancel');
    cancelBtn.addEventListener('click', () => { builderHost.hidden = true; });
    const saveBtn = el('button', { type: 'submit', className: 'btn btn-gold' }, 'Save Task');
    actions.append(cancelBtn, saveBtn);

    form.append(row1, instIn, rowTimes, classWrap, optsWrap, ruleBox, actions);
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const d = dateIn.value;
      const opensAt = `${d}T${openTimeIn.value || '00:00'}:00+05:30`;
      const dueAt = `${d}T${dueTimeIn.value || '23:59'}:59+05:30`;
      const classIds = classChecks.filter((cb) => cb.checked).map((cb) => cb.value);

      const res = await createTask({
        title: titleIn.value.trim(),
        instructions: instIn.value.trim(),
        taskDate: d,
        opensAt,
        dueAt,
        allowLate: allowLateCb.checked,
        published: pubCb.checked,
        classIds,
        rule: activeRule
      });
      if (res.ok) {
        builderHost.hidden = true;
        selectedTaskId = res.data.id;
        await loadTasks();
      }
    });

    builderHost.append(h, form);
  }

  async function renderTaskDetail(taskId) {
    selectedTaskId = taskId;
    writeHashFilters({ ...readHashFilters(), classId: ctx.selectedClassId, view: viewMode, taskId });
    const res = await getTaskStatus(taskId, ctx.selectedClassId);
    if (!res.ok) return;

    const { task, rows } = res.data;
    detailHost.hidden = false;
    detailHost.innerHTML = '';

    const top = el('div', { style: 'display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.75rem;margin-bottom:0.85rem;' });
    const info = el('div');
    info.append(
      el('span', { className: 'badge-chip gold' }, `${task.taskDate} · ${task.published ? 'Published' : 'Draft'}`),
      el('h2', { className: 'title-card', style: 'margin:0.35rem 0 0;font-size:1.55rem;' }, task.title),
      el('p', { className: 'muted', style: 'margin:0.2rem 0 0;font-size:0.88rem;' }, describeTaskRule(task.rule))
    );

    const btns = el('div', { className: 'faculty-toolbar', style: 'margin:0;' });
    const expHeaders = [
      { key: 'rollNo', label: 'Roll No' },
      { key: 'name', label: 'Name' },
      { key: 'email', label: 'Email' },
      { key: 'className', label: 'Class' },
      { key: 'status', label: 'Status' },
      { key: 'completedAt', label: 'Completed At' },
      { key: 'attempts', label: 'Attempts' },
      { key: 'accuracy', label: 'Accuracy %', type: 'number', accessor: (r) => Math.round((r.accuracy || 0) * 100) },
      { key: 'xpToday', label: 'XP Today', type: 'number' },
      { key: 'activeMinutes', label: 'Active Min', type: 'number' }
    ];

    const gsBtn = el('button', { type: 'button', className: 'btn btn-gold' }, 'Copy for Google Sheets');
    gsBtn.addEventListener('click', async () => {
      await copyForGoogleSheets(expHeaders, rows);
      gsBtn.textContent = '✓ Copied for Sheets!';
      setTimeout(() => { gsBtn.textContent = 'Copy for Google Sheets'; }, 2000);
    });
    const csvBtn = el('button', { type: 'button', className: 'btn' }, 'CSV');
    csvBtn.addEventListener('click', () => downloadCsv(`task-${task.taskDate}.csv`, expHeaders, rows));
    const xlsxBtn = el('button', { type: 'button', className: 'btn' }, 'XLSX');
    xlsxBtn.addEventListener('click', () => { void downloadXlsx(`task-${task.taskDate}.xlsx`, expHeaders, rows, 'Task Status'); });
    const dupBtn = el('button', { type: 'button', className: 'btn' }, 'Duplicate');
    dupBtn.addEventListener('click', () => openTaskBuilder(task));
    const closeBtn = el('button', { type: 'button', className: 'btn btn-primary' }, 'Close Early');
    closeBtn.addEventListener('click', async () => {
      const conf = await confirmWithReason({ title: 'Close Task Early', message: `Close "${task.title}" now?`, requireReason: false });
      if (!conf?.confirmed) return;
      await closeTask(task.id);
      await loadTasks();
    });
    btns.append(gsBtn, csvBtn, xlsxBtn, dupBtn, closeBtn);
    top.append(info, btns);

    const wrap = el('div', { className: 'faculty-table-wrap', style: 'max-height:55vh;' });
    const tbl = el('table', { className: 'faculty-table' });
    tbl.innerHTML = '<thead><tr><th>Roll No</th><th>Student</th><th>Status</th><th>Completed At</th><th>Attempts</th><th>Acc</th><th>XP</th><th>Action</th></tr></thead>';
    const tb = el('tbody');
    for (const r of rows) {
      const tr = el('tr');
      const stBadge = el('span', {
        className: `badge-chip ${r.status.startsWith('Completed') ? (r.late ? 'warn' : 'ok') : r.status === 'In Progress' ? 'gold' : 'bad'}`
      }, `${r.status}${r.manualOverride ? ' · Override' : ''}`);
      const stTd = el('td');
      stTd.appendChild(stBadge);

      const actTd = el('td');
      if (!r.status.startsWith('Completed')) {
        const ovBtn = el('button', { type: 'button', className: 'btn', style: 'min-height:32px;padding:0.2rem 0.55rem;font-size:0.8rem;' }, 'Mark Complete');
        ovBtn.addEventListener('click', async () => {
          const conf = await confirmWithReason({ title: 'Override Completion', message: `Mark "${task.title}" complete for ${r.name}?`, requireReason: true });
          if (!conf?.confirmed) return;
          await overrideCompletion(task.id, r.studentId, conf.reason);
          await renderTaskDetail(task.id);
        });
        actTd.appendChild(ovBtn);
      } else {
        actTd.textContent = r.overrideReason ? `Reason: ${r.overrideReason}` : '—';
      }

      tr.append(
        el('td', { className: 'mono' }, r.rollNo),
        el('td', {}, r.name),
        stTd,
        el('td', {}, r.completedAt ? new Date(r.completedAt).toLocaleString() : '—'),
        el('td', {}, String(r.attempts)),
        el('td', {}, `${Math.round((r.accuracy || 0) * 100)}%`),
        el('td', {}, String(r.xpToday)),
        actTd
      );
      tb.appendChild(tr);
    }
    tbl.appendChild(tb);
    wrap.appendChild(tbl);
    detailHost.append(top, wrap);
  }

  function renderTasksList() {
    listHost.innerHTML = '';
    if (!tasksCache.length) {
      listHost.appendChild(el('p', { className: 'muted', style: 'margin:0;' }, 'No tasks created yet. Click "+ Create Task".'));
      return;
    }

    if (viewMode === 'cal') {
      const grid = el('div', { className: 'faculty-three-col' });
      for (const t of tasksCache) {
        const card = el('article', { className: 'card', style: 'background:var(--ink-950);cursor:pointer;' });
        card.append(
          el('div', { style: 'display:flex;justify-content:space-between;' }, null),
          el('h3', { className: 'title-card', style: 'margin:0.35rem 0;font-size:1.25rem;' }, t.title),
          el('p', { className: 'muted', style: 'margin:0;font-size:0.84rem;' }, `${t.completedCount}/${t.totalStudents} completed (${Math.round(t.completionRate * 100)}%)`)
        );
        card.firstChild.append(
          el('span', { className: 'badge-chip gold' }, t.taskDate),
          el('span', { className: `badge-chip ${t.published ? 'ok' : 'warn'}` }, t.published ? 'Published' : 'Draft')
        );
        card.addEventListener('click', () => { void renderTaskDetail(t.id); });
        grid.appendChild(card);
      }
      listHost.appendChild(grid);
      return;
    }

    const wrap = el('div', { className: 'faculty-table-wrap' });
    const tbl = el('table', { className: 'faculty-table' });
    tbl.innerHTML = '<thead><tr><th>Date</th><th>Title</th><th>Rule</th><th>Completion</th><th>State</th><th>Actions</th></tr></thead>';
    const tb = el('tbody');
    for (const t of tasksCache) {
      const tr = el('tr', { className: 'clickable' });
      const actTd = el('td');
      const pubBtn = el('button', { type: 'button', className: 'btn', style: 'min-height:32px;padding:0.2rem 0.5rem;font-size:0.78rem;' }, t.published ? 'Unpublish' : 'Publish');
      pubBtn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        await updateTask(t.id, { published: !t.published });
        await loadTasks();
      });
      actTd.appendChild(pubBtn);

      tr.append(
        el('td', { className: 'mono' }, t.taskDate),
        el('td', {}, t.title),
        el('td', { className: 'muted', style: 'font-size:0.82rem;' }, describeTaskRule(t.rule)),
        el('td', {}, `${t.completedCount}/${t.totalStudents} (${Math.round(t.completionRate * 100)}%)`),
        el('td', {}, t.closedEarly ? 'Closed' : t.published ? 'Published' : 'Draft'),
        actTd
      );
      tr.addEventListener('click', () => { void renderTaskDetail(t.id); });
      tb.appendChild(tr);
    }
    tbl.appendChild(tb);
    wrap.appendChild(tbl);
    listHost.appendChild(wrap);
  }

  async function loadTasks() {
    const res = await listTasks({ classId: ctx.selectedClassId });
    if (!res.ok) return;
    tasksCache = res.data;
    renderTasksList();
    if (selectedTaskId && tasksCache.some((t) => t.id === selectedTaskId)) {
      await renderTaskDetail(selectedTaskId);
    } else if (tasksCache[0]) {
      await renderTaskDetail(tasksCache[0].id);
    }
  }

  document.getElementById('task-new-btn')?.addEventListener('click', () => openTaskBuilder());
  document.getElementById('task-view-list')?.addEventListener('click', () => { viewMode = 'list'; renderTasksList(); });
  document.getElementById('task-view-cal')?.addEventListener('click', () => { viewMode = 'cal'; renderTasksList(); });

  ctx.refreshCallbacks.add(() => { void loadTasks(); });
  await loadTasks();
});
