import { getSession, requireFaculty } from '../auth/session.js';
import { initAuth, signInWithGoogle, signOut } from '../lib/auth.js';
import { applyTheme, escapeHtml, toggleThemeSafe } from './facultyHelpers.js';
import { listClasses } from '../services/classes.js';
import { getActiveAdapterName } from '../services/index.js';
import { seedDemoData } from '../services/mock/seedDemo.js';
import { getMockStore } from '../services/mock/store.js';

const FACULTY_NAV = [
  { href: './index.html', label: 'Today', id: 'today' },
  { href: './students.html', label: 'Students', id: 'students' },
  { href: './tasks.html', label: 'Tasks', id: 'tasks' },
  { href: './reports.html', label: 'Reports', id: 'reports' },
  { href: './roster.html', label: 'Roster & Classes', id: 'roster' },
  { href: './settings.html', label: 'Settings', id: 'settings' }
];

export function readHashFilters() {
  try {
    const raw = window.location.hash.replace(/^#/, '');
    if (!raw) return {};
    const params = new URLSearchParams(raw);
    const out = {};
    for (const [k, v] of params.entries()) out[k] = v;
    return out;
  } catch {
    return {};
  }
}

export function writeHashFilters(obj) {
  try {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(obj || {})) {
      if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
    }
    const next = params.toString();
    const targetHash = next ? `#${next}` : '';
    if (window.location.hash !== targetHash) {
      history.replaceState(null, '', `${window.location.pathname}${window.location.search}${targetHash}`);
    }
  } catch {
    // Ignore
  }
}

export function el(tag, attrs = {}, text = null) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'className') node.className = v;
    else if (k === 'style') node.setAttribute('style', v);
    else if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  if (text !== null && text !== undefined) node.textContent = String(text);
  return node;
}

export function confirmWithReason({
  title = 'Confirm Action',
  message = 'Please confirm this action.',
  requireReason = true,
  confirmLabel = 'Confirm',
  placeholder = 'Enter reason (required for audit log)...'
} = {}) {
  return new Promise((resolve) => {
    let dlg = document.getElementById('faculty-confirm-dialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'faculty-confirm-dialog';
      dlg.className = 'cinema-dialog';
      document.body.appendChild(dlg);
    }

    dlg.innerHTML = '';
    const h = el('h2', { className: 'title-card', style: 'margin:0 0 0.5rem;font-size:1.55rem;' }, title);
    const p = el('p', { className: 'muted', style: 'margin-top:0;' }, message);
    const form = el('form', { style: 'display:grid;gap:0.75rem;' });
    let input = null;
    if (requireReason) {
      input = el('input', {
        type: 'text',
        className: 'code-input',
        placeholder,
        required: 'true'
      });
      form.appendChild(input);
    }
    const errEl = el('p', { className: 'bad', style: 'margin:0;font-size:0.85rem;color:var(--bad);display:none;' });
    form.appendChild(errEl);

    const actions = el('div', { style: 'display:flex;justify-content:flex-end;gap:0.5rem;' });
    const cancelBtn = el('button', { type: 'button', className: 'btn' }, 'Cancel');
    const okBtn = el('button', { type: 'submit', className: 'btn btn-primary' }, confirmLabel);
    actions.append(cancelBtn, okBtn);
    form.appendChild(actions);
    dlg.append(h, p, form);

    const finish = (val) => {
      if (typeof dlg.close === 'function' && dlg.open) dlg.close();
      else dlg.removeAttribute('open');
      resolve(val);
    };

    cancelBtn.addEventListener('click', () => finish(null));
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const reason = input ? input.value.trim() : 'confirmed';
      if (requireReason && !reason) {
        errEl.textContent = 'A reason is required.';
        errEl.style.display = 'block';
        return;
      }
      finish({ confirmed: true, reason });
    });

    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
    input?.focus();
  });
}

function renderNoAccessScreen(mainHost, session, isSignedOut) {
  mainHost.innerHTML = '';
  const card = el('section', { className: 'card', style: 'max-width:540px;margin:3rem auto;text-align:center;' });
  card.appendChild(el('span', { className: `badge-chip ${isSignedOut ? 'gold' : 'bad'}` }, isSignedOut ? 'FACULTY SIGN IN' : 'NO DASHBOARD ACCESS'));
  card.appendChild(el('h1', { className: 'title-card', style: 'margin:0.65rem 0;font-size:2rem;' },
    isSignedOut ? 'Sign In for Faculty Dashboard' : 'Your account has no access to the dashboard'
  ));
  card.appendChild(el('p', { className: 'muted', style: 'margin-top:0;' },
    isSignedOut
      ? 'Sign in with your authorized faculty Google account (e.g. vasuch9959@rguktn.ac.in).'
      : `Signed in as ${session.email || 'guest'} (${session.role}). Only authorized faculty and admin accounts may view this dashboard.`
  ));

  const btnRow = el('div', { style: 'display:flex;flex-wrap:wrap;justify-content:center;gap:0.65rem;margin-top:1rem;' });
  if (isSignedOut) {
    const loginBtn = el('button', { type: 'button', className: 'btn btn-primary clapper-btn' }, 'Continue with Google');
    loginBtn.addEventListener('click', () => { void signInWithGoogle(); });
    btnRow.appendChild(loginBtn);
  } else {
    const stuLink = el('a', { href: '../index.html', className: 'btn btn-gold' }, 'Go to Student Learning Studio');
    const switchBtn = el('button', { type: 'button', className: 'btn btn-primary' }, 'Sign Out / Switch Account');
    switchBtn.addEventListener('click', async () => {
      await signOut();
      window.location.reload();
    });
    btnRow.append(stuLink, switchBtn);
  }
  card.appendChild(btnRow);
  mainHost.appendChild(card);
}

/**
 * Initializes the Faculty Dashboard shell, enforces requireFaculty(), populates class/term selectors,
 * and invokes `onReady({ session, classes, selectedClassId, selectedTerm, onFilterChange })`.
 */
export async function initFacultyShell(pageId, onReady) {
  applyTheme();
  const mainHost = document.getElementById('main-content');
  const headerHost = document.getElementById('site-header');
  const footerHost = document.getElementById('site-footer');

  if (getActiveAdapterName() === 'mock') {
    const store = await getMockStore();
    if (!store.classes.length) {
      await seedDemoData();
    }
  } else {
    await initAuth({ pageId: `faculty-${pageId}` });
  }

  const guard = requireFaculty();
  if (!guard.ok) {
    if (headerHost) headerHost.innerHTML = '';
    if (mainHost) renderNoAccessScreen(mainHost, guard.session, !guard.session.userId);
    return;
  }

  const session = guard.session;
  const hashFilters = readHashFilters();
  const classesRes = await listClasses({ includeArchived: pageId === 'roster' });
  const classes = classesRes.ok ? classesRes.data : [];
  const terms = [...new Set(classes.map((c) => c.term).filter(Boolean))];

  let selectedTerm = hashFilters.term || 'all';
  let selectedClassId = hashFilters.classId || (pageId === 'today' ? (classes[0]?.id || 'all') : 'all');

  if (headerHost) {
    headerHost.className = 'box-office-header faculty-no-print';
    headerHost.innerHTML = `
      <div class="container header-inner">
        <a href="./index.html" class="brand-wordmark" aria-label="webTcinema Faculty Dashboard">
          <span>web</span>
          <span class="brand-clap" aria-hidden="true">
            <span class="brand-clap-top"></span>
            <span class="brand-clap-letter">T</span>
          </span>
          <span>faculty</span>
        </a>
        <nav class="main-nav" aria-label="Faculty Navigation">
          ${FACULTY_NAV.map((item) => `<a class="nav-link" href="${item.href}" ${item.id === pageId ? 'aria-current="page"' : ''}>${escapeHtml(item.label)}</a>`).join('')}
        </nav>
        <div class="hud-bar">
          <span class="hud-pill" id="fac-user-pill"></span>
          <span class="badge-chip gold" id="fac-role-badge">${escapeHtml(session.role.toUpperCase())}</span>
          <select id="fac-term-select" aria-label="Term selector" style="min-height:38px;border-radius:6px;background:var(--ink-800);color:var(--ivory-100);border:1px solid var(--ink-600);padding:0.25rem 0.5rem;">
            <option value="all">All Terms</option>
            ${terms.map((t) => `<option value="${escapeHtml(t)}" ${t === selectedTerm ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}
          </select>
          <select id="fac-class-select" aria-label="Class selector" style="min-height:38px;border-radius:6px;background:var(--ink-800);color:var(--ivory-100);border:1px solid var(--ink-600);padding:0.25rem 0.5rem;">
            <option value="all">All Classes</option>
            ${classes.map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === selectedClassId ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
          </select>
          <button type="button" class="btn" id="fac-theme-btn">☀️ Light</button>
          <a href="../index.html?preview=student" class="btn btn-beam" title="Preview Student Studio">Student View</a>
          <button type="button" class="btn btn-primary" id="fac-signout-btn">Sign Out</button>
        </div>
      </div>
    `;

    const pill = document.getElementById('fac-user-pill');
    if (pill) pill.textContent = session.name || session.email;

    const themeBtn = document.getElementById('fac-theme-btn');
    const syncThemeBtn = () => {
      const isLight = document.documentElement.getAttribute('data-theme') === 'light';
      if (themeBtn) themeBtn.textContent = isLight ? '🌙 Dark' : '☀️ Light';
    };
    syncThemeBtn();
    themeBtn?.addEventListener('click', () => {
      toggleThemeSafe();
      syncThemeBtn();
    });

    document.getElementById('fac-signout-btn')?.addEventListener('click', async () => {
      await signOut();
      window.location.href = '../index.html';
    });
  }

  if (footerHost) {
    footerHost.className = 'cinema-footer faculty-no-print';
    footerHost.innerHTML = `
      <div class="container footer-inner">
        <div><strong>webTcinema Faculty Studio</strong> · Adapter: <code>${escapeHtml(getActiveAdapterName())}</code></div>
        <div>Timezone: <code>Asia/Kolkata</code> · Role: <code>${escapeHtml(session.role)}</code></div>
      </div>
    `;
  }

  const context = {
    session,
    classes,
    get selectedTerm() { return selectedTerm; },
    get selectedClassId() { return selectedClassId; },
    refreshCallbacks: new Set()
  };

  document.getElementById('fac-term-select')?.addEventListener('change', (ev) => {
    selectedTerm = ev.target.value;
    writeHashFilters({ ...readHashFilters(), term: selectedTerm });
    for (const cb of context.refreshCallbacks) cb(context);
  });

  document.getElementById('fac-class-select')?.addEventListener('change', (ev) => {
    selectedClassId = ev.target.value;
    writeHashFilters({ ...readHashFilters(), classId: selectedClassId });
    for (const cb of context.refreshCallbacks) cb(context);
  });

  if (typeof onReady === 'function') {
    await onReady(context);
  }
}
