import { confirmWithReason, el, initFacultyShell, readHashFilters, writeHashFilters } from '../../lib/facultyUi.js';
import { getSupabaseConfig } from '../../lib/supabase.js';
import { MODULE_SCENES } from '../../services/catalog.js';
import { copyForGoogleSheets, downloadCsv, downloadXlsx } from '../../services/exportUtils.js';
import { getActiveAdapterName } from '../../services/index.js';
import { DEFAULT_RUBRIC, masteryColor, toDayKey } from '../../services/metrics.js';
import { getActivityCalendar, getChallengeStats, getSceneMatrix, getTrends } from '../../services/progress.js';
import {
  compareClasses,
  computeMarks,
  dismissIntegrityFlag,
  getAtRisk,
  getDailyTaskSheet,
  getIntegrityFlags,
  getNeverSignedIn,
  getTopImprovers,
  listSnapshots,
  saveMarksSnapshot
} from '../../services/reports.js';
import { getSettings } from '../../services/settings.js';
import { addStudentNote } from '../../services/students.js';
import { getTaskStatus, listTasks } from '../../services/tasks.js';

void initFacultyShell('reports', async (ctx) => {
  const hash = readHashFilters();
  let activeTab = hash.tab || 'sheets';
  const rangeSelect = document.getElementById('rep-range-select');
  if (rangeSelect && hash.range) rangeSelect.value = hash.range;

  const stage = document.getElementById('rep-stage');
  const tabStrip = document.getElementById('rep-tab-strip');

  function syncTabs() {
    tabStrip?.querySelectorAll('.scene-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === activeTab));
  }

  tabStrip?.querySelectorAll('.scene-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.tab;
      syncTabs();
      void renderTab();
    });
  });

  async function renderGoogleSheetsTab() {
    const todayStr = toDayKey(new Date(), 'Asia/Kolkata');
    const dateInput = el('input', { type: 'date', value: todayStr });
    const toolbar = el('div', { className: 'faculty-toolbar' });
    const copyBtn = el('button', { type: 'button', className: 'btn btn-gold' }, 'Copy for Google Sheets (Ctrl+V)');
    const csvBtn = el('button', { type: 'button', className: 'btn' }, 'Download CSV');
    const xlsxBtn = el('button', { type: 'button', className: 'btn' }, 'Download XLSX');
    const scriptBtn = el('button', { type: 'button', className: 'btn btn-beam' }, 'Copy Google Apps Script (Auto-Sync)');
    const statusMsg = el('span', { className: 'muted', style: 'font-size:0.85rem;' });
    toolbar.append(el('label', {}, 'Task Date: '), dateInput, copyBtn, csvBtn, xlsxBtn, scriptBtn, statusMsg);

    const tableHost = el('div', { className: 'faculty-table-wrap', style: 'max-height:52vh;' });
    stage.innerHTML = '';
    stage.append(
      el('h2', { className: 'title-card', style: 'margin:0 0 0.35rem;font-size:1.55rem;' }, 'Daily Task Tracking for Google Sheets'),
      el('p', { className: 'muted', style: 'margin:0 0 0.85rem;' }, 'Track every student against today\'s assigned task and export directly to Google Sheets or connect live via Apps Script.'),
      toolbar,
      tableHost
    );

    let sheetRows = [];
    const headers = [
      { key: 'task_date', label: 'Task Date' },
      { key: 'class_name', label: 'Class' },
      { key: 'task_title', label: 'Task Title' },
      { key: 'roll_no', label: 'Roll No' },
      { key: 'student_id', label: 'Student ID' },
      { key: 'full_name', label: 'Student Name' },
      { key: 'email', label: 'Email' },
      { key: 'status', label: 'Status' },
      { key: 'completed_at', label: 'Completed At' },
      { key: 'late', label: 'Late' },
      { key: 'accuracy_pct', label: 'Accuracy %', type: 'number' },
      { key: 'attempts_count', label: 'Attempts', type: 'number' },
      { key: 'active_minutes', label: 'Active Min', type: 'number' },
      { key: 'xp_today', label: 'XP Today', type: 'number' }
    ];

    async function loadSheet() {
      const d = dateInput.value || todayStr;
      if (getActiveAdapterName() === 'supabase') {
        const res = await getDailyTaskSheet(d, ctx.selectedClassId);
        sheetRows = res.ok ? res.data : [];
      } else {
        const tasksRes = await listTasks({ classId: ctx.selectedClassId, from: d, to: d });
        const tasks = tasksRes.ok ? tasksRes.data : [];
        sheetRows = [];
        for (const t of tasks) {
          const stRes = await getTaskStatus(t.id, ctx.selectedClassId);
          if (!stRes.ok) continue;
          for (const r of stRes.data.rows) {
            sheetRows.push({
              task_date: t.taskDate,
              class_name: r.className || 'Class',
              task_title: t.title,
              roll_no: '',
              student_id: r.rollNo,
              full_name: r.name,
              email: r.email,
              status: r.status,
              completed_at: r.completedAt || '',
              late: r.late ? 'YES' : 'NO',
              accuracy_pct: Math.round((r.accuracy || 0) * 100),
              attempts_count: r.attempts,
              active_minutes: r.activeMinutes,
              xp_today: r.xpToday
            });
          }
        }
      }

      tableHost.innerHTML = '';
      const tbl = el('table', { className: 'faculty-table' });
      tbl.innerHTML = `<thead><tr>${headers.map((h) => `<th>${h.label}</th>`).join('')}</tr></thead>`;
      const tb = el('tbody');
      if (!sheetRows.length) {
        const tr = el('tr');
        tr.appendChild(el('td', { colspan: String(headers.length), className: 'muted' }, 'No published task rows found for this date. Create or publish a task in Tasks.'));
        tb.appendChild(tr);
      } else {
        for (const r of sheetRows) {
          const tr = el('tr');
          for (const h of headers) {
            tr.appendChild(el('td', {}, r[h.key] ?? ''));
          }
          tb.appendChild(tr);
        }
      }
      tbl.appendChild(tb);
      tableHost.appendChild(tbl);
      statusMsg.textContent = `${sheetRows.length} rows ready`;
    }

    dateInput.addEventListener('change', () => { void loadSheet(); });
    copyBtn.addEventListener('click', async () => {
      await copyForGoogleSheets(headers, sheetRows);
      statusMsg.textContent = `Copied ${sheetRows.length} rows! Open Google Sheets and press Ctrl+V.`;
    });
    csvBtn.addEventListener('click', () => downloadCsv(`daily-tasks-${dateInput.value}.csv`, headers, sheetRows));
    xlsxBtn.addEventListener('click', () => { void downloadXlsx(`daily-tasks-${dateInput.value}.xlsx`, headers, sheetRows, 'Daily Tasks'); });
    scriptBtn.addEventListener('click', async () => {
      const cfg = getSupabaseConfig();
      const settingsRes = await getSettings();
      const token = settingsRes.ok ? (settingsRes.data.googleSheetsConfig?.sync_token || 'GENERATE_TOKEN_IN_SETTINGS') : 'GENERATE_TOKEN_IN_SETTINGS';
      const gsSnippet = `const SUPABASE_URL = '${cfg.url || 'https://YOUR-PROJECT.supabase.co'}';\nconst SUPABASE_ANON_KEY = '${cfg.anonKey || 'YOUR-ANON-KEY'}';\nconst SHEETS_SYNC_TOKEN = '${token}';\n// Paste full syncDailyTaskTracking() from supabase/google_sheets_sync.gs`;
      await navigator.clipboard?.writeText(gsSnippet);
      statusMsg.textContent = 'Copied Supabase URL + Sync Token snippet for Google Apps Script (see supabase/google_sheets_sync.gs).';
    });

    await loadSheet();
  }

  async function renderHeatmapTab() {
    let modFilter = 'all';
    const modSel = el('select');
    modSel.appendChild(el('option', { value: 'all' }, 'All Modules'));
    for (const m of Object.keys(MODULE_SCENES)) modSel.appendChild(el('option', { value: m }, m));

    const tbHost = el('div', { className: 'faculty-table-wrap', style: 'max-height:60vh;' });
    stage.innerHTML = '';
    const bar = el('div', { className: 'faculty-toolbar' });
    bar.append(el('label', {}, 'Module: '), modSel);
    stage.append(el('h2', { className: 'title-card', style: 'margin:0 0 0.65rem;font-size:1.55rem;' }, 'Mastery Heat Map (0–3 Stars)'), bar, tbHost);

    async function draw() {
      const res = await getSceneMatrix(ctx.selectedClassId, modFilter);
      if (!res.ok) return;
      const { scenes, rows } = res.data;
      const sorted = [...rows].sort((a, b) => b.totalStars - a.totalStars);
      tbHost.innerHTML = '';
      const tbl = el('table', { className: 'faculty-table' });
      const thead = el('thead');
      const trH = el('tr');
      trH.append(el('th', {}, 'Roll'), el('th', {}, 'Student'), el('th', {}, '★'));
      for (const sc of scenes) trH.appendChild(el('th', { title: `${sc.module}: ${sc.label}` }, sc.scene));
      thead.appendChild(trH);

      const tb = el('tbody');
      for (const r of sorted) {
        const tr = el('tr');
        tr.append(el('td', { className: 'mono' }, r.rollNo), el('td', {}, r.name), el('td', {}, String(r.totalStars)));
        for (const sc of scenes) {
          const stars = r.starsByScene[`${sc.module}:${sc.scene}`] || 0;
          const td = el('td');
          td.appendChild(el('span', { className: `heat-cell heat-${masteryColor(stars)}`, title: `${sc.module} ${sc.scene}: ${stars} stars` }, String(stars)));
          tr.appendChild(td);
        }
        tb.appendChild(tr);
      }
      tbl.append(thead, tb);
      tbHost.appendChild(tbl);
    }

    modSel.addEventListener('change', () => { modFilter = modSel.value; void draw(); });
    await draw();
  }

  async function renderHardestTab() {
    const range = Number(rangeSelect?.value || 30);
    const res = await getChallengeStats(ctx.selectedClassId, range);
    stage.innerHTML = '';
    stage.appendChild(el('h2', { className: 'title-card', style: 'margin:0 0 0.65rem;font-size:1.55rem;' }, 'Hardest Challenges (Difficulty Index)'));
    if (!res.ok) return;

    const wrap = el('div', { className: 'faculty-table-wrap' });
    const tbl = el('table', { className: 'faculty-table' });
    tbl.innerHTML = '<thead><tr><th>Challenge</th><th>Module</th><th>Scene</th><th>Attempts</th><th>Success</th><th>Avg Hints</th><th>Avg Time</th><th>Difficulty</th></tr></thead>';
    const tb = el('tbody');
    for (const c of res.data) {
      const tr = el('tr', { className: 'clickable' });
      tr.append(
        el('td', {}, `${c.title} (${c.challengeId})`),
        el('td', {}, c.module),
        el('td', {}, c.scene),
        el('td', {}, String(c.attempts)),
        el('td', {}, `${Math.round(c.successRate * 100)}%`),
        el('td', {}, String(c.avgHints)),
        el('td', {}, `${Math.round(c.avgTimeMs / 1000)}s`),
        el('td', { className: 'mono' }, String(c.difficultyIndex))
      );
      tr.addEventListener('click', () => {
        const dlg = document.getElementById('rep-detail-dialog');
        if (!dlg) return;
        dlg.innerHTML = '';
        dlg.append(
          el('h2', { className: 'title-card', style: 'margin:0 0 0.5rem;' }, `${c.title} (${c.module} · ${c.scene})`),
          el('p', { className: 'muted' }, `Sample wrong attempts (${c.sampleWrong.length}):`)
        );
        for (const w of c.sampleWrong) {
          dlg.appendChild(el('div', { className: 'faculty-list-item', style: 'margin-bottom:0.35rem;' },
            `${new Date(w.occurredAt).toLocaleString()} · Take ${w.takeNo} · Hints ${w.hintsUsed}`
          ));
        }
        const cl = el('button', { type: 'button', className: 'btn', style: 'margin-top:0.75rem;' }, 'Close');
        cl.addEventListener('click', () => dlg.close());
        dlg.appendChild(cl);
        dlg.showModal();
      });
      tb.appendChild(tr);
    }
    tbl.appendChild(tb);
    wrap.appendChild(tbl);
    stage.appendChild(wrap);
  }

  async function renderTrendsTab() {
    const range = Number(rangeSelect?.value || 14);
    const [trRes, cmpRes, calRes, impRes, neverRes] = await Promise.all([
      getTrends(ctx.selectedClassId, range),
      compareClasses([], range),
      getActivityCalendar({ classId: ctx.selectedClassId }, range),
      getTopImprovers(ctx.selectedClassId, 7),
      getNeverSignedIn(ctx.selectedClassId)
    ]);

    stage.innerHTML = '';
    const days = trRes.ok ? trRes.data : [];
    const maxAct = Math.max(1, ...days.map((d) => d.activeStudents));
    const barW = 24;
    const svgW = Math.max(320, days.length * 32);

    const chartDiv = el('div', { style: 'overflow-x:auto;margin-bottom:1rem;' });
    chartDiv.innerHTML = `
      <svg width="${svgW}" height="150" role="img" aria-label="Daily active students trend chart">
        ${days.map((d, i) => {
          const h = Math.round((d.activeStudents / maxAct) * 100);
          return `<g>
            <rect x="${i * 32 + 8}" y="${115 - h}" width="${barW}" height="${h}" rx="3" fill="var(--gold-500)"></rect>
            <text x="${i * 32 + 20}" y="135" text-anchor="middle" fill="var(--ivory-400)" font-size="9">${d.day.slice(5)}</text>
            <title>${d.day}: ${d.activeStudents} active, ${d.completions} completions, ${Math.round(d.accuracy * 100)}% acc</title>
          </g>`;
        }).join('')}
      </svg>
    `;

    stage.append(
      el('h2', { className: 'title-card', style: 'margin:0 0 0.5rem;font-size:1.45rem;' }, 'Weekly Trend & Class Comparison'),
      chartDiv
    );

    // Accessible data-table fallback + compare classes
    const cmpWrap = el('div', { className: 'faculty-table-wrap', style: 'margin-bottom:1rem;' });
    const cmpTbl = el('table', { className: 'faculty-table' });
    cmpTbl.innerHTML = '<thead><tr><th>Class</th><th>Students</th><th>Avg XP</th><th>Accuracy</th><th>Avg Active Min</th><th>Task Completions</th></tr></thead>';
    const cmpTb = el('tbody');
    for (const c of (cmpRes.ok ? cmpRes.data : [])) {
      const tr = el('tr');
      tr.append(
        el('td', {}, c.className),
        el('td', {}, String(c.studentCount)),
        el('td', {}, String(c.avgXp)),
        el('td', {}, `${Math.round(c.accuracy * 100)}%`),
        el('td', {}, `${c.activeMinutesAvg}m`),
        el('td', {}, String(c.taskCompletions))
      );
      cmpTb.appendChild(tr);
    }
    cmpTbl.appendChild(cmpTb);
    cmpWrap.appendChild(cmpTbl);
    stage.appendChild(cmpWrap);

    // Top 5 Improvers + Never Signed In
    const split = el('div', { className: 'two-col' });
    const impCard = el('div', { className: 'card', style: 'background:var(--ink-950);' });
    impCard.appendChild(el('h3', { className: 'title-card', style: 'margin:0 0 0.5rem;' }, 'Top 5 Improvers (7d)'));
    for (const s of (impRes.ok ? impRes.data : [])) {
      impCard.appendChild(el('div', { className: 'faculty-list-item', style: 'margin-bottom:0.35rem;' },
        `${s.rollNo} · ${s.name} (+${s.deltaXp} XP)`
      ));
    }

    const nevCard = el('div', { className: 'card', style: 'background:var(--ink-950);' });
    const nevList = neverRes.ok ? neverRes.data : [];
    const nevHead = el('div', { style: 'display:flex;justify-content:space-between;align-items:center;margin-bottom:0.5rem;' });
    const copyNev = el('button', { type: 'button', className: 'btn', style: 'min-height:34px;padding:0.2rem 0.6rem;' }, `Copy Emails (${nevList.length})`);
    copyNev.addEventListener('click', async () => {
      await navigator.clipboard?.writeText(nevList.map((s) => s.email).filter(Boolean).join(', '));
      copyNev.textContent = '✓ Copied';
    });
    nevHead.append(el('h3', { className: 'title-card', style: 'margin:0;' }, 'Never Signed In'), copyNev);
    nevCard.appendChild(nevHead);
    for (const s of nevList.slice(0, 15)) {
      nevCard.appendChild(el('div', { className: 'faculty-list-item', style: 'margin-bottom:0.3rem;' }, `${s.rollNo} · ${s.name}`));
    }

    split.append(impCard, nevCard);
    stage.appendChild(split);

    // Participation calendar
    const cal = calRes.ok ? calRes.data : [];
    const calHead = el('h3', { className: 'title-card', style: 'margin:1rem 0 0.45rem;' }, 'Class Participation Calendar');
    const calGrid = el('div', { className: 'cal-grid' });
    for (const d of cal) {
      const cls = d.activeCount > 10 ? 'heat-gold' : d.activeCount > 0 ? 'heat-silver' : 'heat-grey';
      calGrid.appendChild(el('div', { className: `cal-day ${cls}`, title: `${d.day}: ${d.activeCount} active` }, String(d.activeCount)));
    }
    stage.append(calHead, calGrid);
  }

  async function renderAtRiskTab() {
    const res = await getAtRisk(ctx.selectedClassId);
    stage.innerHTML = '';
    stage.appendChild(el('h2', { className: 'title-card', style: 'margin:0 0 0.65rem;font-size:1.55rem;' }, 'At-Risk Students'));
    const list = res.ok ? res.data : [];
    if (!list.length) {
      stage.appendChild(el('p', { className: 'muted' }, 'No students currently flagged at-risk.'));
      return;
    }
    for (const s of list) {
      const card = el('div', { className: 'card', style: 'background:var(--ink-950);margin-bottom:0.65rem;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.75rem;' });
      const left = el('div');
      left.append(el('strong', {}, `${s.rollNo} · ${s.name}`), el('div', { className: 'muted', style: 'font-size:0.84rem;' }, `${s.email} · Last active: ${s.lastLoginAt ? new Date(s.lastLoginAt).toLocaleDateString() : 'Never'}`));
      const chips = el('div', { style: 'display:flex;flex-wrap:wrap;gap:0.35rem;margin-top:0.35rem;' });
      for (const r of s.atRiskReasons || []) chips.appendChild(el('span', { className: 'badge-chip bad' }, r));
      left.appendChild(chips);

      const right = el('div', { style: 'display:flex;gap:0.45rem;' });
      const copyBtn = el('button', { type: 'button', className: 'btn' }, 'Copy Email');
      copyBtn.addEventListener('click', () => { void navigator.clipboard?.writeText(s.email); copyBtn.textContent = '✓'; });
      const noteBtn = el('button', { type: 'button', className: 'btn btn-gold' }, 'Add Note');
      noteBtn.addEventListener('click', async () => {
        const conf = await confirmWithReason({ title: `Note for ${s.name}`, message: 'Enter faculty observation:', requireReason: true });
        if (conf?.confirmed) await addStudentNote(s.id, conf.reason);
      });
      right.append(copyBtn, noteBtn);
      card.append(left, right);
      stage.appendChild(card);
    }
  }

  async function renderIntegrityTab() {
    const res = await getIntegrityFlags(ctx.selectedClassId, Number(rangeSelect?.value || 30));
    stage.innerHTML = '';
    stage.appendChild(
      el('h2', { className: 'title-card', style: 'margin:0 0 0.35rem;font-size:1.55rem;' }, 'Integrity Hints (Faculty Review Only)'),
      el('p', { className: 'muted', style: 'margin:0 0 0.85rem;' }, 'Heuristics highlight unusual patterns for review—never automatic penalties.')
    );
    const list = res.ok ? res.data : [];
    if (!list.length) {
      stage.appendChild(el('p', { className: 'muted' }, 'No active integrity hints.'));
      return;
    }
    for (const f of list) {
      const card = el('div', { className: 'card', style: 'background:var(--ink-950);margin-bottom:0.6rem;display:flex;justify-content:space-between;align-items:center;gap:0.75rem;flex-wrap:wrap;' });
      const left = el('div');
      left.append(
        el('strong', {}, `${f.rollNo} · ${f.name}`),
        el('p', { style: 'margin:0.2rem 0 0;font-size:0.88rem;' }, f.summary)
      );
      const disBtn = el('button', { type: 'button', className: 'btn' }, 'Dismiss with Note');
      disBtn.addEventListener('click', async () => {
        const conf = await confirmWithReason({ title: 'Dismiss Integrity Hint', message: `Dismiss hint for ${f.name}?`, requireReason: true });
        if (!conf?.confirmed) return;
        await dismissIntegrityFlag(f.studentId, f.key, conf.reason);
        await renderIntegrityTab();
      });
      card.append(left, disBtn);
      stage.appendChild(card);
    }
  }

  async function renderMarksTab() {
    const settingsRes = await getSettings();
    const rubric = { ...(settingsRes.ok ? settingsRes.data.marksRubric : DEFAULT_RUBRIC) };
    const range = Number(rangeSelect?.value || 30);

    stage.innerHTML = '';
    stage.appendChild(el('h2', { className: 'title-card', style: 'margin:0 0 0.65rem;font-size:1.55rem;' }, 'Marks Rubric & Locked Snapshots'));

    const rubBar = el('div', { className: 'faculty-toolbar' });
    const inputs = {};
    for (const [k, label] of [['taskCompletion', 'Tasks'], ['accuracy', 'Accuracy'], ['consistency', 'Consistency'], ['independence', 'Independence']]) {
      const inp = el('input', { type: 'number', value: String(rubric[k]), style: 'width:72px;' });
      inputs[k] = inp;
      rubBar.append(el('label', {}, `${label}:`), inp);
    }
    const recomputeBtn = el('button', { type: 'button', className: 'btn btn-beam' }, 'Preview Marks');
    const lockBtn = el('button', { type: 'button', className: 'btn btn-gold' }, 'Lock Snapshot');
    const csvBtn = el('button', { type: 'button', className: 'btn' }, 'CSV');
    const xlsxBtn = el('button', { type: 'button', className: 'btn' }, 'XLSX');
    rubBar.append(recomputeBtn, lockBtn, csvBtn, xlsxBtn);

    const errEl = el('p', { className: 'muted', style: 'margin:0 0 0.65rem;' });
    const tbHost = el('div', { className: 'faculty-table-wrap', style: 'margin-bottom:1rem;' });
    const snapHost = el('div');

    stage.append(rubBar, errEl, tbHost, snapHost);

    let currentMarks = null;
    const headers = [
      { key: 'rollNo', label: 'Roll No' },
      { key: 'name', label: 'Name' },
      { key: 'taskCompletion', label: 'Tasks', type: 'number' },
      { key: 'accuracy', label: 'Accuracy', type: 'number' },
      { key: 'consistency', label: 'Consistency', type: 'number' },
      { key: 'independence', label: 'Independence', type: 'number' },
      { key: 'total', label: 'Total', type: 'number' }
    ];

    async function loadMarks() {
      const r = {
        taskCompletion: Number(inputs.taskCompletion.value || 0),
        accuracy: Number(inputs.accuracy.value || 0),
        consistency: Number(inputs.consistency.value || 0),
        independence: Number(inputs.independence.value || 0)
      };
      const sum = r.taskCompletion + r.accuracy + r.consistency + r.independence;
      if (sum !== 100) {
        errEl.textContent = `Rubric weights must sum to 100 (currently ${sum}).`;
        return;
      }
      const res = await computeMarks(ctx.selectedClassId, r, range);
      if (!res.ok) { errEl.textContent = res.error; return; }
      currentMarks = res.data;
      errEl.textContent = `Period: ${currentMarks.periodFrom} to ${currentMarks.periodTo}`;

      tbHost.innerHTML = '';
      const tbl = el('table', { className: 'faculty-table' });
      tbl.innerHTML = `<thead><tr>${headers.map((h) => `<th>${h.label}</th>`).join('')}</tr></thead>`;
      const tb = el('tbody');
      for (const row of currentMarks.rows) {
        const tr = el('tr');
        for (const h of headers) tr.appendChild(el('td', {}, String(row[h.key] ?? '')));
        tb.appendChild(tr);
      }
      tbl.appendChild(tb);
      tbHost.appendChild(tbl);

      const snapsRes = await listSnapshots();
      snapHost.innerHTML = '';
      snapHost.appendChild(el('h3', { className: 'title-card', style: 'margin:0 0 0.5rem;' }, 'Locked Snapshots'));
      for (const s of (snapsRes.ok ? snapsRes.data : [])) {
        snapHost.appendChild(el('div', { className: 'faculty-list-item', style: 'margin-bottom:0.35rem;' },
          `${s.title} (${s.periodFrom}..${s.periodTo}) · Locked by ${s.lockedBy} · ${s.rows?.length || 0} students`
        ));
      }
    }

    recomputeBtn.addEventListener('click', () => { void loadMarks(); });
    lockBtn.addEventListener('click', async () => {
      if (!currentMarks) return;
      const conf = await confirmWithReason({ title: 'Lock Marks Snapshot', message: 'Store immutable marks snapshot now?', requireReason: false });
      if (!conf?.confirmed) return;
      await saveMarksSnapshot({
        classId: ctx.selectedClassId,
        title: `Marks (${currentMarks.periodFrom} to ${currentMarks.periodTo})`,
        periodFrom: currentMarks.periodFrom,
        periodTo: currentMarks.periodTo,
        rubric: currentMarks.rubric,
        rows: currentMarks.rows
      });
      await loadMarks();
    });
    csvBtn.addEventListener('click', () => currentMarks && downloadCsv('marks.csv', headers, currentMarks.rows));
    xlsxBtn.addEventListener('click', () => { if (currentMarks) void downloadXlsx('marks.xlsx', headers, currentMarks.rows, 'Marks'); });

    await loadMarks();
  }

  async function renderTab() {
    syncTabs();
    writeHashFilters({ ...readHashFilters(), classId: ctx.selectedClassId, tab: activeTab, range: rangeSelect?.value || 30 });
    if (activeTab === 'sheets') await renderGoogleSheetsTab();
    else if (activeTab === 'heatmap') await renderHeatmapTab();
    else if (activeTab === 'hardest') await renderHardestTab();
    else if (activeTab === 'trends') await renderTrendsTab();
    else if (activeTab === 'risk') await renderAtRiskTab();
    else if (activeTab === 'integrity') await renderIntegrityTab();
    else if (activeTab === 'marks') await renderMarksTab();
  }

  document.getElementById('rep-print-btn')?.addEventListener('click', () => window.print());
  rangeSelect?.addEventListener('change', () => { void renderTab(); });
  ctx.refreshCallbacks.add(() => { void renderTab(); });

  await renderTab();
});
