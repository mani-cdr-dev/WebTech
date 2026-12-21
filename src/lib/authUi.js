import {
  getAuthState,
  initAuth,
  onAuthChange,
  signInWithGoogle,
  signOut,
  verifyWithStudentId
} from './auth.js';
import { flushPendingCloudSync, getSyncStatus, onSyncStatusChange } from './progressSync.js';
import { escapeHtml } from './ui.js';

function openDialog(dlg) {
  if (!dlg) return;
  if (!dlg.open) {
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
  }
}

function closeDialog(dlg) {
  if (!dlg) return;
  if (dlg.open || dlg.hasAttribute('open')) {
    if (typeof dlg.close === 'function') dlg.close();
    else dlg.removeAttribute('open');
  }
}

function ensureGateDialog() {
  let dlg = document.getElementById('auth-gate-dialog');
  if (dlg) return dlg;
  dlg = document.createElement('dialog');
  dlg.id = 'auth-gate-dialog';
  dlg.className = 'cinema-dialog';
  dlg.setAttribute('aria-labelledby', 'auth-gate-title');
  dlg.addEventListener('cancel', (ev) => {
    // Prevent Escape from closing the gate while locked
    if (!getAuthState().verified) ev.preventDefault();
  });
  document.body.appendChild(dlg);
  return dlg;
}

function ensureAccountDialog() {
  let dlg = document.getElementById('student-account-dialog');
  if (dlg) return dlg;
  dlg = document.createElement('dialog');
  dlg.id = 'student-account-dialog';
  dlg.className = 'cinema-dialog';
  dlg.setAttribute('aria-labelledby', 'student-account-title');
  document.body.appendChild(dlg);
  return dlg;
}

export function openAccountDialog() {
  const st = getAuthState();
  if (!st.user) return;
  const dlg = ensureAccountDialog();
  const p = st.profile || {};
  const sync = getSyncStatus();
  const displayName = p.full_name || st.user.user_metadata?.full_name || st.user.email || 'Student';
  const syncBadge = sync.state === 'error'
    ? `<span class="badge-chip bad">Sync Error</span>`
    : sync.state === 'syncing'
      ? `<span class="badge-chip warn">Syncing...</span>`
      : `<span class="badge-chip ok">✓ Cloud Synced</span>`;

  dlg.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:1rem;margin-bottom:0.85rem;">
      <h2 id="student-account-title" class="title-card" style="margin:0;font-size:1.65rem;">Student Pass</h2>
      <button type="button" class="btn" id="close-account-dlg">Close</button>
    </div>
    <div class="card" style="background:var(--ink-950);margin-bottom:1rem;">
      <div style="display:flex;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.5rem;">
        <span class="badge-chip ${st.verified ? 'ok' : 'warn'}">${st.verified ? '✓ Verified Student' : 'Verification Pending'}</span>
        ${p.student_id ? `<span class="badge-chip gold">ID: ${escapeHtml(p.student_id)}</span>` : ''}
        ${p.section ? `<span class="badge-chip">${escapeHtml(p.section)}</span>` : ''}
        ${syncBadge}
      </div>
      <p style="margin:0.25rem 0 0;"><strong>${escapeHtml(displayName)}</strong></p>
      <p class="muted" style="margin:0.15rem 0 0;font-size:0.9rem;">${escapeHtml(st.user.email || '')}</p>
      ${p.batch ? `<p class="muted" style="margin:0.15rem 0 0;font-size:0.85rem;">Batch: ${escapeHtml(p.batch)}</p>` : ''}
    </div>
    ${sync.state === 'error' ? `<div class="feedback-banner bad" style="margin-bottom:0.85rem;">Could not sync to Supabase: ${escapeHtml(sync.error || 'Unknown error')}</div>` : ''}
    <p class="muted" style="font-size:0.86rem;margin-top:0;">
      Your Box Office XP, badges, and solved challenges sync automatically to Supabase.
    </p>
    <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:0.6rem;">
      <button type="button" class="btn btn-beam" id="account-sync-btn">Sync Now</button>
      <button type="button" class="btn btn-primary" id="account-signout-btn">Sign Out</button>
    </div>
  `;
  dlg.querySelector('#close-account-dlg')?.addEventListener('click', () => closeDialog(dlg));
  dlg.querySelector('#account-sync-btn')?.addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Syncing...';
    await flushPendingCloudSync({ forceFromLocal: true });
    openAccountDialog();
  });
  dlg.querySelector('#account-signout-btn')?.addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Saving & Signing Out...';
    await signOut();
    closeDialog(dlg);
  });
  openDialog(dlg);
}

function setMainLocked(locked) {
  const main = document.getElementById('main-content');
  if (!main) return;
  if (locked) {
    main.setAttribute('aria-hidden', 'true');
    if ('inert' in main) main.inert = true;
  } else {
    main.removeAttribute('aria-hidden');
    if ('inert' in main) main.inert = false;
  }
}

function renderGateContent(dlg, st) {
  if (!st.configured) {
    dlg.innerHTML = `
      <span class="badge-chip warn">SUPABASE SETUP REQUIRED</span>
      <h2 id="auth-gate-title" class="title-card" style="margin:0.5rem 0;font-size:1.75rem;">Configure Supabase Backend</h2>
      <p class="muted" style="margin-top:0;">
        Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> (in <code>.env.local</code> locally, or in Render Environment Variables followed by a rebuild), run <code>supabase/schema.sql</code> and <code>supabase/seed_students.sql</code> in Supabase SQL Editor, and enable Google OAuth.
      </p>
      <p class="muted" style="font-size:0.86rem;margin-bottom:0;">
        See <code>supabase/README.md</code> for the complete step-by-step setup guide.
      </p>
    `;
    return;
  }

  if (st.loading) {
    dlg.innerHTML = `
      <span class="badge-chip gold">TICKET BOOTH</span>
      <h2 id="auth-gate-title" class="title-card" style="margin:0.5rem 0;font-size:1.75rem;">Checking Studio Pass...</h2>
      <p class="muted" style="margin:0;">Verifying your Google session and student roster status.</p>
    `;
    return;
  }

  if (!st.user) {
    dlg.innerHTML = `
      <span class="badge-chip gold">ADMIT ONE · STUDENT ACCESS</span>
      <h2 id="auth-gate-title" class="title-card" style="margin:0.5rem 0;font-size:1.85rem;">Sign In to webTcinema</h2>
      <p class="muted" style="margin-top:0;">
        Sign in with your Google account to verify your student enrollment and sync your Box Office XP, badges, and challenge progress across devices.
      </p>
      ${st.error ? `<div class="feedback-banner bad" style="margin-bottom:0.85rem;">${escapeHtml(st.error)}</div>` : ''}
      <button type="button" class="btn btn-primary clapper-btn" id="gate-google-btn" style="width:100%;">
        Continue with Google
      </button>
    `;
    const btn = dlg.querySelector('#gate-google-btn');
    btn?.addEventListener('click', async () => {
      btn.disabled = true;
      btn.textContent = 'Redirecting to Google...';
      const { error } = await signInWithGoogle();
      if (error) {
        btn.disabled = false;
        btn.textContent = 'Continue with Google';
        renderGateContent(dlg, { ...getAuthState(), error: error.message });
      }
    });
    return;
  }

  // Signed in with Google, pending Student ID verification
  dlg.innerHTML = `
    <span class="badge-chip warn">STUDENT VERIFICATION</span>
    <h2 id="auth-gate-title" class="title-card" style="margin:0.5rem 0;font-size:1.8rem;">Verify Your Student ID</h2>
    <p class="muted" style="margin-top:0;">
      Signed in as <strong>${escapeHtml(st.user.email || '')}</strong>. Enter your Roll Number / Student ID from the class roster to unlock the studio.
    </p>
    ${st.error ? `<div class="feedback-banner bad" style="margin-bottom:0.85rem;">${escapeHtml(st.error)}</div>` : ''}
    <form id="gate-verify-form" style="display:grid;gap:0.75rem;">
      <label for="gate-student-id" style="font-size:0.9rem;font-weight:600;">Student ID / Roll Number</label>
      <input type="text" id="gate-student-id" class="code-input" placeholder="e.g. N210001" autocomplete="off" value="${escapeHtml(st._lastStudentId || '')}" required>
      <div style="display:flex;flex-wrap:wrap;gap:0.6rem;">
        <button type="submit" class="btn btn-gold" id="gate-verify-submit" style="flex:1;">Verify Student Access</button>
        <button type="button" class="btn" id="gate-switch-account">Switch Google Account</button>
      </div>
    </form>
  `;
  const form = dlg.querySelector('#gate-verify-form');
  const input = dlg.querySelector('#gate-student-id');
  const submitBtn = dlg.querySelector('#gate-verify-submit');
  form?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!input) return;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Verifying...';
    st._onStudentIdInput?.(input.value);
    await verifyWithStudentId(input.value);
  });
  dlg.querySelector('#gate-switch-account')?.addEventListener('click', async () => {
    await signOut();
  });
  input?.focus();
}

const CACHED_BADGE_KEY = 'webtcinema.cachedBadge';

function readCachedBadge() {
  try {
    return localStorage.getItem(CACHED_BADGE_KEY) || '';
  } catch {
    return '';
  }
}

function writeCachedBadge(label) {
  try {
    if (label) localStorage.setItem(CACHED_BADGE_KEY, String(label));
    else localStorage.removeItem(CACHED_BADGE_KEY);
  } catch {
    // Ignore restricted storage
  }
}

export function mountAuthGate(pageId) {
  let sawLockedState = false;
  let lastEnteredStudentId = '';

  const updateAuthButton = (st = getAuthState(), sync = getSyncStatus()) => {
    const authBtn = document.getElementById('hud-auth-btn');
    if (!authBtn) return;
    if (!st.configured) {
      authBtn.textContent = 'Setup DB';
      authBtn.title = 'Supabase configuration needed';
    } else if (st.loading) {
      const cached = readCachedBadge();
      if (cached) {
        authBtn.textContent = `🎓 ${cached}`;
        authBtn.title = 'Syncing session...';
      } else {
        authBtn.textContent = 'Sign In';
        authBtn.title = 'Checking session...';
      }
    } else if (st.verified && st.profile) {
      const label = st.profile.student_id || st.user?.email || 'Student';
      if (sync.state === 'error') {
        authBtn.textContent = `⚠ ${label}`;
        authBtn.title = `Cloud sync issue: ${sync.error || 'Click to retry'}`;
      } else {
        authBtn.textContent = `🎓 ${label}`;
        authBtn.title = 'View Student Pass or Sign Out';
      }
    } else if (st.user) {
      authBtn.textContent = 'Verify ID';
      authBtn.title = 'Verify your Student ID';
    } else {
      authBtn.textContent = 'Sign In';
      authBtn.title = 'Sign in with Google';
    }
  };

  onSyncStatusChange((sync) => {
    updateAuthButton(getAuthState(), sync);
  });

  const authBtn = document.getElementById('hud-auth-btn');
  authBtn?.addEventListener('click', () => {
    const st = getAuthState();
    if (st.verified && st.user) {
      openAccountDialog();
    } else if (!st.loading) {
      const dlg = ensureGateDialog();
      renderGateContent(dlg, st);
      openDialog(dlg);
    }
  });

  onAuthChange((st) => {
    updateAuthButton(st);
    const dlg = ensureGateDialog();

    if (st.loading) {
      // Never flash the "Checking Studio Pass..." modal while background session check runs
      closeDialog(dlg);
      setMainLocked(!readCachedBadge());
      return;
    }

    if (st.verified) {
      writeCachedBadge(st.profile?.student_id || st.user?.email || 'Student');
      setMainLocked(false);
      closeDialog(dlg);
      if (sawLockedState && st.hydratedChanged && pageId !== 'index') {
        window.location.reload();
        return;
      }
      window.dispatchEvent(new CustomEvent('webt:auth-ready', { detail: st }));
      return;
    }

    writeCachedBadge('');
    sawLockedState = true;
    setMainLocked(true);
    renderGateContent(dlg, {
      ...st,
      _lastStudentId: lastEnteredStudentId,
      _onStudentIdInput: (val) => { lastEnteredStudentId = String(val || '').trim(); }
    });
    openDialog(dlg);
  });

  void initAuth();
}
