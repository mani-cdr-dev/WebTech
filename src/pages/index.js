import { initShell, escapeHtml } from '../lib/ui.js';
import { BADGE_DEFS, getRank, loadState, onStateChange } from '../lib/state.js';
import { MODULES } from '../modules/registry.js';

initShell('index');

function getModuleProgress(mod, state) {
  if (mod.id === 'html') {
    const done = Object.keys(state.modules.html.stars || {}).length;
    return { done, total: mod.totalScenes };
  }
  if (mod.id === 'css') {
    const done = Object.keys(state.modules.css.stars || {}).length;
    return { done, total: mod.totalScenes };
  }
  if (mod.id === 'forms') {
    const done = Object.keys(state.modules.forms.stars || {}).length;
    return { done, total: mod.totalScenes };
  }
  if (mod.id === 'javascript') {
    const scopeDone = state.modules.jsScope.solvedIds.length;
    const funcDone = state.modules.jsFunc.solvedIds.length;
    return { done: scopeDone + funcDone, total: 35 + 12 };
  }
  if (['js-popups', 'js-events', 'js-dom', 'js-core', 'js-browser'].includes(mod.id)) {
    const map = {
      'js-popups': 'jsPopups',
      'js-events': 'jsEvents',
      'js-dom': 'jsDom',
      'js-core': 'jsCore',
      'js-browser': 'jsBrowser'
    };
    const key = map[mod.id];
    const done = state.modules[key]?.solvedIds?.length || 0;
    return { done, total: mod.totalScenes };
  }
  return null;
}

function renderLobby(state = loadState()) {
  const { current, next } = getRank(state.xp);
  const rankEl = document.getElementById('lobby-rank');
  if (rankEl) rankEl.textContent = `${current.name} (${state.xp} XP)`;

  const activeGames = MODULES.filter((m) => m.status === 'active' && m.totalScenes > 0);
  let totalUnits = 0;
  let doneUnits = 0;
  for (const mod of activeGames) {
    const p = getModuleProgress(mod, state);
    if (p) {
      doneUnits += p.done;
      totalUnits += p.total;
    }
  }
  const pct = totalUnits > 0 ? Math.min(100, Math.round((doneUnits / totalUnits) * 100)) : 0;
  const fillEl = document.getElementById('lobby-progress-fill');
  const txtEl = document.getElementById('lobby-progress-text');
  if (fillEl) fillEl.style.width = `${pct}%`;
  if (txtEl) {
    txtEl.textContent = `${doneUnits} / ${totalUnits} studio items cleared (${pct}%)${next ? ` · ${next.minXp - state.xp} XP to ${next.name}` : ''}`;
  }

  const grid = document.getElementById('poster-grid');
  if (grid) {
    grid.innerHTML = MODULES.map((mod) => {
      const p = getModuleProgress(mod, state);
      const isComingSoon = mod.status !== 'active';
      const pctMod = p && p.total ? Math.round((p.done / p.total) * 100) : 0;
      return `
        <article class="ticket-stub" style="display:flex;flex-direction:column;justify-content:space-between;gap:0.85rem;${isComingSoon ? 'opacity:0.78;' : ''}">
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;margin-bottom:0.45rem;">
              <span class="muted mono" style="font-size:0.75rem;">${escapeHtml(mod.posterTag)}</span>
              <span class="badge-chip ${isComingSoon ? 'warn' : 'gold'}">${escapeHtml(mod.badge)}</span>
            </div>
            <h3 class="title-card" style="margin:0;font-size:1.65rem;">${escapeHtml(mod.title)}</h3>
            <p class="muted" style="margin:0.25rem 0 0.65rem;font-size:0.86rem;">${escapeHtml(mod.subtitle)}</p>
            <p style="margin:0;font-size:0.93rem;">${escapeHtml(mod.description)}</p>
          </div>
          <div>
            ${p ? `<p class="muted" style="margin:0 0 0.75rem;font-size:0.84rem;">Cleared: ${p.done} / ${p.total} (${pctMod}%)</p>` : ''}
            ${isComingSoon
              ? `<button type="button" class="btn" disabled style="width:100%;">Coming Soon</button>`
              : `<a href="${escapeHtml(mod.href)}" class="btn btn-primary clapper-btn" style="width:100%;">Enter Screening Room</a>`
            }
          </div>
        </article>
      `;
    }).join('');
  }

  const badgesHost = document.getElementById('lobby-badges');
  if (badgesHost) {
    badgesHost.innerHTML = BADGE_DEFS.map((b) => {
      const earned = state.badges.includes(b.id);
      return `
        <div class="badge-chip ${earned ? 'gold' : ''}" style="padding:0.45rem 0.8rem;">
          <span>${earned ? '★' : '☆'}</span>
          <span><strong>${escapeHtml(b.name)}</strong> — <span class="muted">${escapeHtml(b.desc)}</span></span>
        </div>
      `;
    }).join('');
  }
}

renderLobby();
onStateChange(renderLobby);
