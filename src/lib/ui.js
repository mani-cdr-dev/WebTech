import {
  BADGE_DEFS,
  exportProgressJson,
  getRank,
  importProgressJson,
  loadState,
  onStateChange,
  resetAllProgress,
  toggleSound,
  toggleTheme
} from './state.js';
import { playClap } from './sfx.js';
import { mountAuthGate } from './authUi.js';

const NAV_ITEMS = [
  { href: './index.html', label: 'Lobby', id: 'index' },
  { href: './html-play.html', label: 'HTML', id: 'html-play' },
  { href: './css-play.html', label: 'CSS', id: 'css-play' },
  { href: './forms.html', label: 'Forms', id: 'forms' },
  { href: './javascript.html', label: 'JS Studio', id: 'javascript' },
  { href: './js-popups.html', label: 'Pop-ups', id: 'js-popups' },
  { href: './js-events.html', label: 'Events', id: 'js-events' },
  { href: './js-dom.html', label: 'DOM', id: 'js-dom' },
  { href: './js-core.html', label: 'Core JS', id: 'js-core' },
  { href: './js-browser.html', label: 'Async', id: 'js-browser' },
  { href: './reference.html', label: 'Reference', id: 'reference' }
];

let liveAnnouncer = null;

export function announce(text) {
  if (!liveAnnouncer) return;
  liveAnnouncer.textContent = '';
  requestAnimationFrame(() => {
    if (liveAnnouncer) liveAnnouncer.textContent = text;
  });
}

export function triggerSuccessEffects(targetEl) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  if (targetEl) {
    targetEl.classList.remove('anim-spotlight');
    void targetEl.offsetWidth;
    targetEl.classList.add('anim-spotlight');
  }
  const layer = document.createElement('div');
  layer.className = 'confetti-layer';
  const colors = ['#E6B450', '#35C2B5', '#9B2335', '#F5EEDC', '#3FCF8E'];
  for (let i = 0; i < 22; i++) {
    const piece = document.createElement('span');
    piece.className = 'confetti-piece';
    piece.style.left = `${Math.random() * 100}%`;
    piece.style.background = colors[i % colors.length];
    piece.style.animationDelay = `${Math.random() * 180}ms`;
    layer.appendChild(piece);
  }
  document.body.appendChild(layer);
  setTimeout(() => layer.remove(), 1150);
}

export function triggerShake(targetEl) {
  if (!targetEl || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  targetEl.classList.remove('anim-shake');
  void targetEl.offsetWidth;
  targetEl.classList.add('anim-shake');
}

export function showPersistentSuccess(fbHost, innerHtml, { buttonLabel = 'Close & Next →', onClose } = {}) {
  if (!fbHost) return;
  fbHost.innerHTML = `
    <div class="feedback-banner ok" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.75rem;">
      <div style="flex:1;min-width:220px;">${innerHtml}</div>
      <button type="button" class="btn btn-gold" data-banner-close>${escapeHtml(buttonLabel)}</button>
    </div>
  `;
  const btn = fbHost.querySelector('[data-banner-close]');
  btn?.addEventListener('click', () => {
    if (onClose) onClose();
  });
  btn?.focus();
}

export function renderReels(reelsLeft, maxReels = 3) {
  let html = '<span class="reels-bar" aria-label="Reels remaining: ' + reelsLeft + ' of ' + maxReels + '">';
  for (let i = 0; i < maxReels; i++) {
    const active = i < reelsLeft;
    html += `<span class="reel-icon ${active ? '' : 'lost'}" title="${active ? 'Reel intact' : 'Reel lost'}" aria-hidden="true">${active ? '🎞' : '✕'}</span>`;
  }
  html += `<span class="sr-only">${reelsLeft} of ${maxReels} Reels</span></span>`;
  return html;
}

export function shuffle(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildProgressDialog() {
  let dlg = document.getElementById('box-office-progress-dialog');
  if (dlg) return dlg;
  dlg = document.createElement('dialog');
  dlg.id = 'box-office-progress-dialog';
  dlg.className = 'cinema-dialog';
  dlg.setAttribute('aria-labelledby', 'progress-dialog-title');
  document.body.appendChild(dlg);
  return dlg;
}

function openProgressDialog() {
  const dlg = buildProgressDialog();
  const state = loadState();
  const { current, next } = getRank(state.xp);
  const badgeHtml = BADGE_DEFS.map((b) => {
    const earned = state.badges.includes(b.id);
    return `<div class="badge-chip ${earned ? 'gold' : ''}" title="${escapeHtml(b.desc)}">${earned ? '★' : '☆'} ${escapeHtml(b.name)}</div>`;
  }).join('');

  dlg.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:1rem;margin-bottom:1rem;">
      <h2 id="progress-dialog-title" class="title-card" style="margin:0;font-size:1.75rem;">Box Office Progress</h2>
      <button type="button" class="btn" id="close-progress-dlg">Close</button>
    </div>
    <p style="margin-top:0;">Rank: <strong style="color:var(--gold-500);">${escapeHtml(current.name)}</strong> · Box Office: <strong>${state.xp} XP</strong> · Streak: <strong>${state.streak} day${state.streak === 1 ? '' : 's'}</strong></p>
    ${next ? `<p class="muted" style="font-size:0.9rem;">Next rank: ${escapeHtml(next.name)} at ${next.minXp} XP (${Math.max(0, next.minXp - state.xp)} XP to go)</p>` : '<p class="badge-chip gold">Top Rank Reached: Legend!</p>'}
    <h3 class="title-card" style="font-size:1.15rem;margin:1rem 0 0.5rem;">Awards &amp; Badges</h3>
    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:1.2rem;">${badgeHtml}</div>
    <div style="display:flex;flex-wrap:wrap;gap:0.6rem;border-top:1px solid var(--ink-600);padding-top:1rem;">
      <button type="button" class="btn btn-beam" id="export-progress-btn">Export JSON</button>
      <label class="btn" style="cursor:pointer;">
        Import JSON
        <input type="file" id="import-progress-input" accept="application/json,.json" class="sr-only">
      </label>
      <button type="button" class="btn btn-primary" id="reset-progress-btn" style="margin-left:auto;">Reset Progress</button>
    </div>
    <p id="progress-msg" class="muted" role="status" style="margin:0.75rem 0 0;font-size:0.88rem;"></p>
  `;

  dlg.querySelector('#close-progress-dlg').addEventListener('click', () => dlg.close());
  dlg.querySelector('#export-progress-btn').addEventListener('click', () => {
    const blob = new Blob([exportProgressJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'webtcinema-progress.json';
    a.click();
    URL.revokeObjectURL(url);
    dlg.querySelector('#progress-msg').textContent = 'Exported webtcinema-progress.json.';
  });

  dlg.querySelector('#import-progress-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      importProgressJson(text);
      dlg.querySelector('#progress-msg').textContent = 'Progress imported! Refreshing stats...';
      openProgressDialog();
    } catch {
      dlg.querySelector('#progress-msg').textContent = 'Invalid JSON progress file.';
    }
  });

  dlg.querySelector('#reset-progress-btn').addEventListener('click', () => {
    const msg = dlg.querySelector('#progress-msg');
    if (dlg.dataset.confirmReset !== 'yes') {
      dlg.dataset.confirmReset = 'yes';
      msg.textContent = 'Click Reset Progress again to confirm wiping local Box Office data.';
      return;
    }
    delete dlg.dataset.confirmReset;
    resetAllProgress();
    openProgressDialog();
  });

  if (!dlg.open) dlg.showModal();
}

export function applyTheme(theme) {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', theme === 'light' ? 'light' : 'dark');
}

export function initShell(pageId) {
  applyTheme(loadState().theme);
  // Skip link
  if (!document.querySelector('.skip-link')) {
    const skip = document.createElement('a');
    skip.href = '#main-content';
    skip.className = 'skip-link';
    skip.textContent = 'Skip to main stage';
    document.body.prepend(skip);
  }

  // Live announcer
  liveAnnouncer = document.getElementById('aria-announcer');
  if (!liveAnnouncer) {
    liveAnnouncer = document.createElement('div');
    liveAnnouncer.id = 'aria-announcer';
    liveAnnouncer.className = 'sr-only';
    liveAnnouncer.setAttribute('aria-live', 'polite');
    document.body.appendChild(liveAnnouncer);
  }

  const headerHost = document.getElementById('site-header');
  if (headerHost) {
    headerHost.className = 'box-office-header';
    headerHost.innerHTML = `
      <div class="container header-inner">
        <a href="./index.html" class="brand-wordmark" aria-label="webTcinema — Web Technologies Through Cinema home">
          <span>web</span>
          <span class="brand-clap" aria-hidden="true">
            <span class="brand-clap-top"></span>
            <span class="brand-clap-letter">T</span>
          </span>
          <span>cinema</span>
        </a>
        <nav class="main-nav" aria-label="Primary">
          ${NAV_ITEMS.map((item) => `<a class="nav-link" href="${item.href}" ${item.id === pageId ? 'aria-current="page"' : ''}>${item.label}</a>`).join('')}
        </nav>
        <div class="hud-bar">
          <span class="hud-pill" title="Box Office Score">🎟 <strong id="hud-xp">0</strong> XP</span>
          <span class="hud-pill" title="Current Rank">🎬 <span id="hud-rank">Extra</span></span>
          <span class="hud-pill" title="Daily Streak">🔥 <span id="hud-streak">0</span>d</span>
          <button type="button" class="btn" id="hud-theme-btn" aria-pressed="false" title="Switch between Dark and Light mode">☀️ Light</button>
          <button type="button" class="btn" id="hud-sound-btn" aria-pressed="false" title="Toggle cinema sound effects">🔇 Sound</button>
          <button type="button" class="btn btn-beam" id="hud-progress-btn">Progress</button>
          <button type="button" class="btn btn-gold" id="hud-auth-btn">Sign In</button>
        </div>
      </div>
    `;

    const refreshHud = (s = loadState()) => {
      applyTheme(s.theme);
      const { current } = getRank(s.xp);
      const xpEl = document.getElementById('hud-xp');
      const rankEl = document.getElementById('hud-rank');
      const streakEl = document.getElementById('hud-streak');
      const soundBtn = document.getElementById('hud-sound-btn');
      const themeBtn = document.getElementById('hud-theme-btn');
      if (xpEl) xpEl.textContent = String(s.xp);
      if (rankEl) rankEl.textContent = current.name;
      if (streakEl) streakEl.textContent = String(s.streak);
      if (soundBtn) {
        soundBtn.setAttribute('aria-pressed', String(s.soundEnabled));
        soundBtn.textContent = s.soundEnabled ? '🔊 Sound' : '🔇 Sound';
      }
      if (themeBtn) {
        const isLight = s.theme === 'light';
        themeBtn.setAttribute('aria-pressed', String(isLight));
        themeBtn.textContent = isLight ? '🌙 Dark' : '☀️ Light';
      }
    };

    refreshHud();
    onStateChange(refreshHud);

    document.getElementById('hud-theme-btn')?.addEventListener('click', () => {
      const nextTheme = toggleTheme();
      applyTheme(nextTheme);
      announce(`Switched to ${nextTheme} mode.`);
    });

    document.getElementById('hud-sound-btn')?.addEventListener('click', () => {
      const enabled = toggleSound();
      if (enabled) playClap();
      announce(`Sound effects ${enabled ? 'enabled' : 'disabled'}.`);
    });
    document.getElementById('hud-progress-btn')?.addEventListener('click', openProgressDialog);
  }

  const footerHost = document.getElementById('site-footer');
  if (footerHost) {
    footerHost.className = 'cinema-footer';
    footerHost.innerHTML = `
      <div class="container footer-inner">
        <div><strong>webTcinema</strong> — Web Technologies Through Cinema. HTML, CSS &amp; JS practice studio.</div>
        <div>Progress synced with Supabase &amp; cached locally · Student code isolated in sandboxed iframes.</div>
      </div>
    `;
  }

  mountAuthGate(pageId);
}
