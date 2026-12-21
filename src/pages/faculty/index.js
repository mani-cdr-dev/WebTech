import { el, initFacultyShell, readHashFilters, writeHashFilters } from '../../lib/facultyUi.js';
import { copyForGoogleSheets, downloadCsv } from '../../services/exportUtils.js';
import { toDayKey } from '../../services/metrics.js';
import { getClassToday } from '../../services/progress.js';
import { describeTaskRule } from '../../services/rules.js';
import { getSettings } from '../../services/settings.js';

let refreshTimer = null;

function formatCountdown(dueAt) {
  if (!dueAt) return '';
  const diffMs = new Date(dueAt).getTime() - Date.now();
  if (Number.isNaN(diffMs)) return '';
  if (diffMs <= 0) return 'Deadline passed';
  const hrs = Math.floor(diffMs / 3600000);
  const mins = Math.floor((diffMs % 3600000) / 60000);
  return `${hrs}h ${mins}m remaining`;
}

function renderDonut(host, legendHost, counts) {
  const total = Math.max(1, counts.completed + counts.inProgress + counts.notStarted);
  const pctDone = (counts.completed / total) * 100;
  const pctProg = (counts.inProgress / total) * 100;
  const pctNone = Math.max(0, 100 - pctDone - pctProg);

  const r = 38;
  const c = 2 * Math.PI * r;
  const seg = (p) => `${((p / 100) * c).toFixed(2)} ${c.toFixed(2)}`;

  host.innerHTML = `
    <svg width="104" height="104" viewBox="0 0 100 100" role="img" aria-label="Completed ${counts.completed}, In Progress ${counts.inProgress}, Not Started ${counts.notStarted}">
      <circle cx="50" cy="50" r="${r}" fill="none" stroke="var(--ink-600)" stroke-width="14"></circle>
      <circle cx="50" cy="50" r="${r}" fill="none" stroke="var(--ok)" stroke-width="14"
        stroke-dasharray="${seg(pctDone)}" transform="rotate(-90 50 50)"></circle>
      <circle cx="50" cy="50" r="${r}" fill="none" stroke="var(--warn)" stroke-width="14"
        stroke-dasharray="${seg(pctProg)}" stroke-dashoffset="-${((pctDone / 100) * c).toFixed(2)}" transform="rotate(-90 50 50)"></circle>
      <text x="50" y="54" text-anchor="middle" fill="var(--ivory-100)" font-size="14" font-weight="700">${Math.round(pctDone)}%</text>
    </svg>
  `;

  legendHost.innerHTML = '';
  legendHost.append(
    el('div', { style: 'display:grid;gap:0.25rem;font-size:0.88rem;' }, null)
  );
  const wrap = legendHost.firstChild;
  wrap.append(
    el('div', {}, `✓ Completed: ${counts.completed}`),
    el('div', {}, `◔ In Progress: ${counts.inProgress}`),
    el('div', {}, `○ Not Started: ${counts.notStarted} (${Math.round(pctNone)}%)`)
  );
}

function renderBucketColumn(title, badgeClass, items) {
  const col = el('div', { className: 'card', style: 'background:var(--ink-900);padding:0.85rem;' });
  const header = el('div', { style: 'display:flex;justify-content:space-between;align-items:center;margin-bottom:0.6rem;' });
  header.append(
    el('strong', {}, title),
    el('span', { className: `badge-chip ${badgeClass}` }, String(items.length))
  );
  col.appendChild(header);

  const list = el('div', { style: 'display:grid;gap:0.4rem;max-height:360px;overflow-y:auto;' });
  if (!items.length) {
    list.appendChild(el('p', { className: 'muted', style: 'font-size:0.85rem;margin:0;' }, 'None'));
  } else {
    for (const s of items) {
      const row = el('div', { className: 'faculty-list-item' });
      const left = el('div');
      left.append(
        el('strong', { className: 'mono', style: 'font-size:0.82rem;margin-right:0.4rem;' }, s.rollNo || ''),
        el('span', {}, s.name || '')
      );
      row.appendChild(left);
      if (s.late) {
        row.appendChild(el('span', { className: 'badge-chip warn', style: 'font-size:0.72rem;padding:0.1rem 0.4rem;' }, 'late'));
      }
      list.appendChild(row);
    }
  }
  col.appendChild(list);
  return col;
}

void initFacultyShell('today', async (ctx) => {
  const datePicker = document.getElementById('today-date-picker');
  const hash = readHashFilters();
  const todayStr = hash.date || toDayKey(new Date(), 'Asia/Kolkata');
  if (datePicker) datePicker.value = todayStr;

  let lastData = null;

  async function loadToday() {
    const selectedDate = datePicker?.value || todayStr;
    writeHashFilters({ ...readHashFilters(), classId: ctx.selectedClassId, date: selectedDate });

    const res = await getClassToday(ctx.selectedClassId, selectedDate);
    const taskCard = document.getElementById('today-task-card');
    const kpisHost = document.getElementById('today-kpis');
    const bucketsHost = document.getElementById('today-buckets');
    const updatedEl = document.getElementById('today-last-updated');

    if (!res.ok) {
      taskCard.innerHTML = '';
      taskCard.appendChild(el('div', { className: 'feedback-banner bad' }, res.error));
      return;
    }

    lastData = res.data;
    const { task, buckets, kpis } = res.data;

    taskCard.innerHTML = '';
    if (task) {
      const top = el('div', { style: 'display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.75rem;' });
      const info = el('div');
      info.append(
        el('span', { className: 'badge-chip gold', style: 'margin-bottom:0.35rem;' }, `TASK OF THE DAY · ${task.taskDate}`),
        el('h2', { className: 'cinema-title', style: 'margin:0.25rem 0;font-size:1.65rem;' }, task.title),
        el('p', { style: 'margin:0.25rem 0;' }, describeTaskRule(task.rule)),
        task.instructions ? el('p', { className: 'muted', style: 'margin:0;font-size:0.88rem;' }, task.instructions) : null
      );
      const right = el('div', { style: 'text-align:right;' });
      right.append(
        el('span', { className: 'badge-chip warn' }, formatCountdown(task.dueAt)),
        el('div', { className: 'muted', style: 'font-size:0.8rem;margin-top:0.35rem;' }, `Due: ${new Date(task.dueAt).toLocaleString()}`)
      );
      top.append(info, right);
      taskCard.appendChild(top);
    } else {
      taskCard.appendChild(el('p', { className: 'muted', style: 'margin:0;' }, 'No published task scheduled for this date. Create one in Tasks.'));
    }

    kpisHost.innerHTML = '';
    const kpiDefs = [
      ['Active Today', `${kpis.activeToday} / ${kpis.totalStudents}`],
      ['Avg XP Today', String(kpis.avgXpToday)],
      ['Avg Accuracy', `${Math.round((kpis.avgAccuracy || 0) * 100)}%`],
      ['Avg Active Min', `${kpis.avgActiveMinutes}m`],
      ['Week Completions', String(kpis.tasksCompletedWeek)]
    ];
    for (const [label, val] of kpiDefs) {
      const card = el('div', { className: 'faculty-kpi-card' });
      card.append(el('div', { className: 'muted', style: 'font-size:0.8rem;' }, label), el('div', { className: 'faculty-kpi-val' }, val));
      kpisHost.appendChild(card);
    }

    renderDonut(
      document.getElementById('today-donut-host'),
      document.getElementById('today-donut-legend'),
      {
        completed: buckets.completed.length,
        inProgress: buckets.inProgress.length,
        notStarted: buckets.notStarted.length
      }
    );

    bucketsHost.innerHTML = '';
    bucketsHost.append(
      renderBucketColumn('Completed', 'ok', buckets.completed),
      renderBucketColumn('In Progress', 'warn', buckets.inProgress),
      renderBucketColumn('Not Started', 'bad', buckets.notStarted)
    );

    if (updatedEl) {
      updatedEl.textContent = `Last updated: ${new Date().toLocaleTimeString()}`;
    }
  }

  const msgEl = document.getElementById('today-action-msg');
  const setMsg = (txt) => { if (msgEl) msgEl.textContent = txt; };

  document.getElementById('today-copy-emails')?.addEventListener('click', async () => {
    if (!lastData) return;
    const pending = [...lastData.buckets.inProgress, ...lastData.buckets.notStarted];
    const emails = pending.map((s) => s.email).filter(Boolean).join(', ');
    await navigator.clipboard?.writeText(emails);
    setMsg(`Copied ${pending.length} pending student emails.`);
  });

  document.getElementById('today-download-pending')?.addEventListener('click', () => {
    if (!lastData) return;
    const pending = [...lastData.buckets.inProgress, ...lastData.buckets.notStarted];
    downloadCsv(`pending-${lastData.date}.csv`, [
      { key: 'rollNo', label: 'Roll No' },
      { key: 'name', label: 'Name' },
      { key: 'email', label: 'Email' },
      { key: 'status', label: 'Status' }
    ], pending);
    setMsg(`Downloaded pending-${lastData.date}.csv (${pending.length} students).`);
  });

  document.getElementById('today-copy-reminder')?.addEventListener('click', async () => {
    if (!lastData) return;
    const t = lastData.task;
    const link = new URL('../index.html', window.location.href).href;
    const msg = t
      ? `Reminder: Please complete today's webTcinema task "${t.title}" before ${new Date(t.dueAt).toLocaleString()}. Open: ${link}`
      : `Reminder: Please complete today's webTcinema practice at ${link}`;
    await navigator.clipboard?.writeText(msg);
    setMsg('Copied reminder message to clipboard.');
  });

  document.getElementById('today-copy-gsheets')?.addEventListener('click', async () => {
    if (!lastData) return;
    const allRows = [...lastData.buckets.completed, ...lastData.buckets.inProgress, ...lastData.buckets.notStarted]
      .map((r) => ({
        date: lastData.date,
        task: lastData.task?.title || 'Daily Practice',
        rollNo: r.rollNo,
        name: r.name,
        email: r.email,
        status: r.status,
        late: r.late ? 'YES' : 'NO',
        xpToday: r.xpToday ?? 0,
        activeMinutes: r.activeMinutes ?? 0
      }));
    await copyForGoogleSheets([
      { key: 'date', label: 'Date' },
      { key: 'task', label: 'Task' },
      { key: 'rollNo', label: 'Roll No' },
      { key: 'name', label: 'Student Name' },
      { key: 'email', label: 'Email' },
      { key: 'status', label: 'Status' },
      { key: 'late', label: 'Late' },
      { key: 'xpToday', label: 'XP Today' },
      { key: 'activeMinutes', label: 'Active Min' }
    ], allRows);
    setMsg(`Copied ${allRows.length} rows — paste directly into Google Sheets (Ctrl+V in cell A1).`);
  });

  document.getElementById('today-print-btn')?.addEventListener('click', () => window.print());
  document.getElementById('today-refresh-btn')?.addEventListener('click', () => { void loadToday(); });
  datePicker?.addEventListener('change', () => { void loadToday(); });

  ctx.refreshCallbacks.add(() => { void loadToday(); });
  await loadToday();

  const settingsRes = await getSettings();
  const intervalSec = Number(settingsRes.ok ? settingsRes.data.autoRefreshSeconds : 30) || 30;
  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = setInterval(() => {
    if (document.visibilityState === 'visible') void loadToday();
  }, Math.max(10, intervalSec) * 1000);
});
