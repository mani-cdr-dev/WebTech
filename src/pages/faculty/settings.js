import { ADMIN_EMAIL, getAdapterPreference, requireAdmin, setDevMockSession } from '../../auth/session.js';
import { confirmWithReason, el, initFacultyShell } from '../../lib/facultyUi.js';
import { getSupabaseConfig } from '../../lib/supabase.js';
import { listAudit } from '../../services/audit.js';
import { downloadCsv } from '../../services/exportUtils.js';
import { getActiveAdapterName } from '../../services/index.js';
import { seedDemoData } from '../../services/mock/seedDemo.js';
import { addFaculty, getSettings, listFaculty, removeFaculty, updateSettings } from '../../services/settings.js';

void initFacultyShell('settings', async () => {
  const stage = document.getElementById('settings-stage');
  const isAdmin = requireAdmin().ok;

  async function renderAll() {
    stage.innerHTML = '';
    const [setRes, facRes, audRes] = await Promise.all([
      getSettings(),
      listFaculty(),
      isAdmin ? listAudit({ pageSize: 100 }) : Promise.resolve({ ok: false, data: { items: [] } })
    ]);

    const s = setRes.ok ? setRes.data : {};

    // 1. General & Google Sheets Settings
    const cfgCard = el('section', { className: 'card' });
    cfgCard.appendChild(el('h2', { className: 'title-card', style: 'margin:0 0 0.75rem;font-size:1.5rem;' }, 'Dashboard & Google Sheets Settings'));
    const form = el('form', { style: 'display:grid;gap:0.75rem;' });
    const row1 = el('div', { className: 'two-col' });
    const domIn = el('input', { type: 'text', className: 'code-input', value: s.allowedDomain || 'rguktn.ac.in', placeholder: 'Allowed domain' });
    const excIn = el('input', { type: 'text', className: 'code-input', value: (s.domainExceptions || []).join(', '), placeholder: 'Exception emails (comma-separated)' });
    row1.append(domIn, excIn);

    const row2 = el('div', { className: 'two-col' });
    const tzIn = el('input', { type: 'text', className: 'code-input', value: s.timezone || 'Asia/Kolkata', placeholder: 'Timezone' });
    const inactIn = el('input', { type: 'number', className: 'code-input', value: String(s.inactivityDays ?? 3), placeholder: 'Inactivity days' });
    row2.append(tzIn, inactIn);

    const row3 = el('div', { className: 'two-col' });
    const refIn = el('input', { type: 'number', className: 'code-input', value: String(s.autoRefreshSeconds ?? 30), placeholder: 'Auto-refresh seconds' });
    const idleIn = el('input', { type: 'number', className: 'code-input', value: String(s.idleSignoutMinutes ?? 0), placeholder: 'Idle sign-out minutes (0=off)' });
    row3.append(refIn, idleIn);

    const lbCb = el('input', { type: 'checkbox' });
    lbCb.checked = Boolean(s.leaderboardVisible);
    const lbLbl = el('label', { style: 'display:inline-flex;align-items:center;gap:0.4rem;font-size:0.9rem;' });
    lbLbl.append(lbCb, document.createTextNode('Leaderboard visible to students (off by default)'));

    const sheetsBox = el('div', { className: 'card', style: 'background:var(--ink-950);' });
    const tokenVal = s.googleSheetsConfig?.sync_token || '';
    const tokenIn = el('input', { type: 'text', className: 'code-input', value: tokenVal, placeholder: 'Google Sheets Sync Token (24+ chars)', style: 'flex:1;' });
    const genBtn = el('button', { type: 'button', className: 'btn btn-beam' }, 'Generate Sync Token');
    genBtn.addEventListener('click', () => {
      const rand = `${crypto.randomUUID().replace(/-/g, '')}${Date.now().toString(36)}`;
      tokenIn.value = rand;
    });
    const copyGsBtn = el('button', { type: 'button', className: 'btn' }, 'Copy Apps Script Config');
    copyGsBtn.addEventListener('click', async () => {
      const cfg = getSupabaseConfig();
      const snippet = `const SUPABASE_URL = '${cfg.url || 'https://YOUR-PROJECT.supabase.co'}';\nconst SUPABASE_ANON_KEY = '${cfg.anonKey || 'YOUR-ANON-KEY'}';\nconst SHEETS_SYNC_TOKEN = '${tokenIn.value || 'GENERATE_FIRST'}';`;
      await navigator.clipboard?.writeText(snippet);
      copyGsBtn.textContent = '✓ Copied';
    });
    sheetsBox.append(
      el('strong', { style: 'display:block;margin-bottom:0.4rem;' }, 'Google Sheets Live Sync Token (for supabase/google_sheets_sync.gs)'),
      el('div', { style: 'display:flex;flex-wrap:wrap;gap:0.5rem;' }, null)
    );
    sheetsBox.lastChild.append(tokenIn, genBtn, copyGsBtn);

    const setMsg = el('p', { className: 'muted', style: 'margin:0;font-size:0.86rem;' });
    const saveBtn = el('button', { type: 'submit', className: 'btn btn-gold', disabled: !isAdmin ? 'true' : null }, isAdmin ? 'Save Settings (Admin)' : 'View Only (Admin edits settings)');
    form.append(row1, row2, row3, lbLbl, sheetsBox, saveBtn, setMsg);
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (!isAdmin) return;
      const res = await updateSettings({
        allowedDomain: domIn.value.trim(),
        domainExceptions: excIn.value.split(',').map((x) => x.trim()).filter(Boolean),
        timezone: tzIn.value.trim() || 'Asia/Kolkata',
        inactivityDays: Number(inactIn.value || 3),
        autoRefreshSeconds: Number(refIn.value || 30),
        idleSignoutMinutes: Number(idleIn.value || 0),
        leaderboardVisible: lbCb.checked,
        googleSheetsConfig: { ...(s.googleSheetsConfig || {}), sync_token: tokenIn.value.trim() }
      });
      setMsg.textContent = res.ok ? 'Settings saved.' : res.error;
    });
    cfgCard.appendChild(form);
    stage.appendChild(cfgCard);

    // 2. Faculty Management (Admin)
    const facCard = el('section', { className: 'card' });
    facCard.appendChild(el('h2', { className: 'title-card', style: 'margin:0 0 0.65rem;font-size:1.5rem;' }, 'Authorized Faculty & Admins'));
    if (isAdmin) {
      const fForm = el('form', { className: 'faculty-toolbar' });
      const fnIn = el('input', { type: 'text', placeholder: 'Faculty Name', required: 'true' });
      const feIn = el('input', { type: 'text', placeholder: 'Faculty Google Email', required: 'true' });
      const frSel = el('select');
      frSel.append(el('option', { value: 'faculty' }, 'faculty'), el('option', { value: 'admin' }, 'admin'));
      const fAdd = el('button', { type: 'submit', className: 'btn btn-gold' }, '+ Add Faculty');
      fForm.append(fnIn, feIn, frSel, fAdd);
      fForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const res = await addFaculty({ name: fnIn.value, email: feIn.value, role: frSel.value });
        if (res.ok) await renderAll();
      });
      facCard.appendChild(fForm);
    }
    const fList = facRes.ok ? facRes.data : [];
    for (const f of fList) {
      const row = el('div', { className: 'faculty-list-item', style: 'margin-bottom:0.4rem;' });
      row.append(
        el('div', {}, `${f.name} · ${f.email} (${f.role.toUpperCase()})`),
        isAdmin
          ? (() => {
            const rm = el('button', { type: 'button', className: 'btn btn-primary', style: 'min-height:30px;padding:0.15rem 0.5rem;font-size:0.78rem;' }, 'Remove');
            rm.addEventListener('click', async () => {
              const conf = await confirmWithReason({ title: 'Remove Faculty', message: `Remove ${f.email}?`, requireReason: false });
              if (conf?.confirmed) {
                await removeFaculty(f.id);
                await renderAll();
              }
            });
            return rm;
          })()
          : el('span', { className: 'badge-chip' }, f.role)
      );
      facCard.appendChild(row);
    }
    stage.appendChild(facCard);

    // 3. Audit Log (Admin)
    if (isAdmin) {
      const audCard = el('section', { className: 'card' });
      const audItems = audRes.ok ? audRes.data.items : [];
      const bar = el('div', { className: 'faculty-toolbar' });
      const actorIn = el('input', { type: 'text', placeholder: 'Filter by actor email...' });
      const expAud = el('button', { type: 'button', className: 'btn' }, 'Export Audit CSV');
      expAud.addEventListener('click', () => downloadCsv('audit-log.csv', [
        { key: 'at', label: 'Timestamp' },
        { key: 'by', label: 'Actor' },
        { key: 'action', label: 'Action' },
        { key: 'target', label: 'Target' }
      ], audItems));
      bar.append(actorIn, expAud);

      const wrap = el('div', { className: 'faculty-table-wrap', style: 'max-height:40vh;' });
      const tbl = el('table', { className: 'faculty-table' });
      const tb = el('tbody');
      const drawAud = () => {
        const q = actorIn.value.toLowerCase();
        tb.innerHTML = '';
        for (const a of audItems.filter((x) => !q || x.by.toLowerCase().includes(q))) {
          const tr = el('tr');
          tr.append(
            el('td', {}, new Date(a.at).toLocaleString()),
            el('td', {}, a.by),
            el('td', { className: 'mono' }, a.action),
            el('td', {}, a.target)
          );
          tb.appendChild(tr);
        }
      };
      tbl.innerHTML = '<thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th></tr></thead>';
      tbl.appendChild(tb);
      wrap.appendChild(tbl);
      actorIn.addEventListener('input', drawAud);
      drawAud();

      audCard.append(el('h2', { className: 'title-card', style: 'margin:0 0 0.65rem;font-size:1.5rem;' }, 'Audit Log'), bar, wrap);
      stage.appendChild(audCard);
    }

    // 4. Dev / Demo Controls (Mock mode only)
    if (getAdapterPreference() === 'mock' || getActiveAdapterName() === 'mock') {
      const devCard = el('section', { className: 'card' });
      devCard.appendChild(el('h2', { className: 'title-card', style: 'margin:0 0 0.65rem;font-size:1.4rem;' }, 'Dev Demo Adapter Controls'));
      const devBar = el('div', { className: 'faculty-toolbar' });
      const seed180 = el('button', { type: 'button', className: 'btn btn-beam' }, 'Seed Demo (3×60 × 30d)');
      const seed200 = el('button', { type: 'button', className: 'btn' }, 'Seed Benchmark (200 × 30d)');
      const roleSel = el('select');
      for (const r of ['admin', 'faculty', 'student', 'none']) roleSel.appendChild(el('option', { value: r }, `Switch Mock Role: ${r}`));
      roleSel.addEventListener('change', () => {
        setDevMockSession({ email: ADMIN_EMAIL, name: `Demo (${roleSel.value})`, role: roleSel.value, verified: roleSel.value !== 'none' });
        window.location.reload();
      });
      seed180.addEventListener('click', async () => { await seedDemoData({ classesCount: 3, studentsPerClass: 60, days: 30 }); await renderAll(); });
      seed200.addEventListener('click', async () => { await seedDemoData({ classesCount: 4, studentsPerClass: 50, days: 30 }); await renderAll(); });
      devBar.append(seed180, seed200, roleSel);
      devCard.appendChild(devBar);
      stage.appendChild(devCard);
    }
  }

  await renderAll();
});
