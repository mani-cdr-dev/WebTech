import browserData from '../data/browserChallenges.json' with { type: 'json' };
import jsTracks from '../data/jsTracks.json' with { type: 'json' };
import { formatRuntimeResult, matchesExpectedPrediction, runStageInSandbox } from '../lib/sandbox.js';
import { awardTrackXP, loadState, recordJsSolve, saveModuleProgress, spendHintXP } from '../lib/state.js';
import { playClap, playFail, playSuccess } from '../lib/sfx.js';
import { escapeHtml, initShell, renderReels, showPersistentSuccess, shuffle, triggerShake, triggerSuccessEffects } from '../lib/ui.js';

initShell('js-browser');

const stage = document.getElementById('br-stage');
const sceneStrip = document.getElementById('br-scene-strip');
const modeStrip = document.getElementById('br-mode-strip');

const saved = loadState().modules.jsBrowser || {};
let currentScene = saved.scene || 1;
let currentMode = saved.mode || 'predict';
let predictIdx = saved.idx || 0;
let modIdx = 0;
let reelsLeft = 3;

function renderCurriculumStrip() {
  const host = document.getElementById('js-curriculum-strip');
  if (!host) return;
  const s = loadState();
  host.innerHTML = jsTracks.map((t) => {
    const isCurrent = t.id === 'browser';
    const done = t.id === 'scope' ? s.modules.jsScope.solvedIds.length : t.id === 'functions' ? s.modules.jsFunc.solvedIds.length : (s.modules[`js${t.id[0].toUpperCase()}${t.id.slice(1)}`]?.solvedIds?.length || 0);
    return `<a href="${escapeHtml(t.href)}" class="scene-tab ${isCurrent ? 'active' : ''}" style="text-decoration:none;">${escapeHtml(t.title)} ${done ? `✓ ${done}` : ''}</a>`;
  }).join('');
}

function updateReelsUi() {
  const host = document.getElementById('br-reels');
  if (host) host.innerHTML = renderReels(reelsLeft);
}

function renderSceneStrip() {
  sceneStrip.innerHTML = browserData.scenes.map((sc) =>
    `<button type="button" class="scene-tab ${sc.id === currentScene ? 'active' : ''}" data-scene="${sc.id}">${escapeHtml(sc.title)}</button>`
  ).join('');
  sceneStrip.querySelectorAll('.scene-tab').forEach((b) => {
    b.addEventListener('click', () => {
      currentScene = Number(b.dataset.scene);
      predictIdx = 0;
      if (currentScene === 7 && currentMode === 'bom') currentMode = 'predict';
      saveModuleProgress('jsBrowser', { scene: currentScene, idx: 0 });
      renderSceneStrip();
      renderMode();
    });
  });
}

function syncModeTabs() {
  modeStrip.querySelectorAll('.scene-tab').forEach((b) => b.classList.toggle('active', b.dataset.mode === currentMode));
}

modeStrip.querySelectorAll('.scene-tab').forEach((b) => {
  b.addEventListener('click', () => {
    currentMode = b.dataset.mode;
    saveModuleProgress('jsBrowser', { mode: currentMode });
    syncModeTabs();
    renderMode();
  });
});

function renderMode() {
  syncModeTabs();
  renderCurriculumStrip();
  if (currentMode === 'predict') renderPredictMode();
  else if (currentMode === 'modules') renderModuleSyntaxAssembler();
  else if (currentMode === 'bom') renderBomGuide();
}

function renderPredictMode() {
  const scenePool = browserData.predictChallenges.filter((c) => c.scene === currentScene);
  const pool = scenePool.length > 0 ? scenePool : browserData.predictChallenges;
  if (predictIdx >= pool.length) predictIdx = 0;
  const ch = pool[predictIdx];
  const isSolved = loadState().modules.jsBrowser.solvedIds.includes(ch.id);
  let hintsUsed = 0;
  let takes = 0;

  stage.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.75rem;margin-bottom:0.85rem;">
      <div>
        <span class="badge-chip gold">PREDICT BROWSER &amp; ASYNC · SCENE ${ch.scene} (${predictIdx + 1}/${pool.length})</span>
        ${ch.fetchRoutes ? '<span class="badge-chip">Mocked fetch() routes active</span>' : ''}
        ${isSolved ? '<span class="badge-chip ok">✓ Solved</span>' : ''}
        <h2 class="cinema-title" style="margin:0.35rem 0 0;font-size:1.65rem;">${escapeHtml(ch.title)}</h2>
      </div>
      <div style="display:flex;gap:0.45rem;">
        <button type="button" class="btn" id="br-prev">← Prev</button>
        <button type="button" class="btn" id="br-next">Next →</button>
      </div>
    </div>
    <p style="margin-top:0;font-weight:600;">${escapeHtml(ch.prompt)}</p>
    <pre class="mono" style="background:var(--ink-950);border:1px solid var(--ink-600);border-radius:6px;padding:0.85rem;overflow-x:auto;"><code>${escapeHtml(ch.starterCode)}</code></pre>
    <div style="display:flex;flex-wrap:wrap;gap:0.5rem;margin-top:0.75rem;">
      <input type="text" id="br-guess" class="code-input" style="flex:1;min-width:220px;" placeholder="Type expected console output...">
      <button type="button" class="btn btn-primary clapper-btn" id="br-run">Action! Run in Sandbox</button>
      <button type="button" class="btn" id="br-hint">Director's Note (-5 XP)</button>
      <button type="button" class="btn" id="br-reveal">Reveal Answer</button>
    </div>
    <div id="br-hint-box" class="directors-note" hidden style="margin-top:0.75rem;"></div>
    <div id="br-fb" style="margin-top:0.85rem;" aria-live="polite"></div>
  `;

  const goNext = () => {
    predictIdx = (predictIdx + 1) % pool.length;
    saveModuleProgress('jsBrowser', { idx: predictIdx });
    renderPredictMode();
  };

  document.getElementById('br-prev').addEventListener('click', () => {
    predictIdx = (predictIdx - 1 + pool.length) % pool.length;
    saveModuleProgress('jsBrowser', { idx: predictIdx });
    renderPredictMode();
  });
  document.getElementById('br-next').addEventListener('click', goNext);

  const hintBox = document.getElementById('br-hint-box');
  document.getElementById('br-hint').addEventListener('click', () => {
    if (hintsUsed >= 3) {
      hintBox.hidden = false;
      hintBox.textContent = "Director's Note: Maximum 3 hints used for this challenge (no extra XP charged).";
      return;
    }
    if (!spendHintXP(5).ok) {
      hintBox.hidden = false;
      hintBox.textContent = "Need 5 XP for a hint (or click Reveal Answer).";
      return;
    }
    hintBox.hidden = false;
    hintBox.textContent = `Hint ${hintsUsed + 1}/3: ${ch.hints[hintsUsed] || ch.explanation}`;
    hintsUsed++;
  });

  document.getElementById('br-reveal').addEventListener('click', () => {
    hintsUsed = 3;
    hintBox.hidden = false;
    hintBox.innerHTML = `<strong>Director's Cut (Answer):</strong> <code>${escapeHtml((ch.expect.logs || []).join(' '))}</code> — ${escapeHtml(ch.explanation)}`;
  });

  document.getElementById('br-run').addEventListener('click', async () => {
    const guess = document.getElementById('br-guess').value;
    const fb = document.getElementById('br-fb');
    if (!guess.trim()) {
      fb.innerHTML = `<div class="feedback-banner warn">Type your prediction first!</div>`;
      return;
    }
    takes++;
    const res = await runStageInSandbox({
      code: ch.starterCode,
      fetchRoutes: ch.fetchRoutes || {},
      asyncWaitMs: ch.asyncWaitMs || 30
    });
    const ok = matchesExpectedPrediction(guess, ch.expect.logs || [], ch.expect.error) &&
      matchesExpectedPrediction(guess, res.logs || [], res.error);
    if (ok) {
      playSuccess();
      const { earned } = awardTrackXP('browserXp', { firstTake: takes === 1, usedHint: hintsUsed > 0 });
      recordJsSolve('jsBrowser', ch.id);
      renderCurriculumStrip();
      triggerSuccessEffects(stage);
      showPersistentSuccess(fb, `<strong>✓ Exact! (+${earned} XP)</strong> ${escapeHtml(ch.explanation)}`, {
        buttonLabel: 'Close & Next Take →',
        onClose: goNext
      });
    } else {
      playFail();
      triggerShake(stage);
      reelsLeft = Math.max(0, reelsLeft - 1);
      updateReelsUi();
      fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ Not quite!</strong> Sandbox logged: <code>${escapeHtml(formatRuntimeResult(res) || '(none)')}</code></div>`;
      if (reelsLeft === 0) { reelsLeft = 3; updateReelsUi(); }
    }
  });
}

function renderModuleSyntaxAssembler() {
  const item = browserData.moduleSyntax[modIdx % browserData.moduleSyntax.length];
  const pool = shuffle(item.chips.map((txt, idx) => ({ idx, txt, used: false })));
  const built = [];

  function draw() {
    stage.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.75rem;">
        <span class="badge-chip gold">ES MODULES SYNTAX ASSEMBLER (${modIdx + 1}/${browserData.moduleSyntax.length})</span>
        <button type="button" class="btn" id="mod-reveal">Reveal Answer</button>
      </div>
      <p class="muted" style="margin-top:0;">(Syntax Assembler mode — ES modules cannot execute directly inside opaque sandboxed scripts.)</p>
      <p style="font-weight:600;">${escapeHtml(item.prompt)}</p>
      <div class="chip-rack">${built.map((b, i) => `<button type="button" class="tile-chip" data-rem="${i}">${escapeHtml(b.txt)}</button>`).join('') || '<span class="muted">Tap tokens below in order...</span>'}</div>
      <div class="chip-rack" style="margin-top:0.65rem;">${pool.filter((p) => !p.used).map((p) => `<button type="button" class="tile-chip" data-add="${p.idx}">${escapeHtml(p.txt)}</button>`).join('')}</div>
      <div style="display:flex;gap:0.5rem;margin-top:0.85rem;">
        <button type="button" class="btn btn-primary clapper-btn" id="mod-check">Cut! Assemble</button>
        <button type="button" class="btn" id="mod-clear">Clear</button>
      </div>
      <div id="mod-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
      <div class="card" style="background:var(--ink-900);margin-top:1rem;">
        <strong>Key ES Module Facts:</strong>
        <ul style="margin:0.4rem 0 0;padding-left:1.2rem;">
          ${browserData.moduleFacts.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}
        </ul>
      </div>
    `;
    stage.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => {
      const p = pool.find((x) => x.idx === Number(b.dataset.add));
      if (p) { p.used = true; built.push(p); playClap(); draw(); }
    }));
    stage.querySelectorAll('[data-rem]').forEach((b) => b.addEventListener('click', () => {
      const [r] = built.splice(Number(b.dataset.rem), 1);
      if (r) r.used = false;
      draw();
    }));
    document.getElementById('mod-clear').addEventListener('click', () => { built.splice(0, built.length); pool.forEach((p) => { p.used = false; }); draw(); });
    document.getElementById('mod-reveal').addEventListener('click', () => {
      document.getElementById('mod-fb').innerHTML = `<div class="directors-note"><code>${escapeHtml(item.answer)}</code></div>`;
    });
    document.getElementById('mod-check').addEventListener('click', () => {
      const norm = (s) => s.replace(/\s+/g, '');
      const joined = built.map((b) => b.txt).join(' ');
      const fb = document.getElementById('mod-fb');
      if (norm(joined) === norm(item.answer)) {
        playSuccess();
        const { earned } = awardTrackXP('browserXp', { firstTake: true });
        recordJsSolve('jsBrowser', item.id);
        renderCurriculumStrip();
        triggerSuccessEffects(stage);
        showPersistentSuccess(fb, `<strong>✓ Valid ES Module syntax! (+${earned} XP)</strong> <code>${escapeHtml(item.answer)}</code>`, {
          buttonLabel: 'Close & Next Syntax →',
          onClose: () => { modIdx = (modIdx + 1) % browserData.moduleSyntax.length; renderModuleSyntaxAssembler(); }
        });
      } else {
        playFail();
        fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ Check ES module token order.</strong></div>`;
      }
    });
  }
  draw();
}

function renderBomGuide() {
  stage.innerHTML = `
    <span class="badge-chip gold">BOM &amp; WEB STORAGE GUIDE</span>
    <h2 class="cinema-title" style="margin:0.35rem 0 0.5rem;font-size:1.65rem;">Browser Object Model &amp; Storage Rules</h2>
    <div style="display:grid;gap:0.65rem;">
      ${browserData.bomQuickCards.map((c) => `
        <div class="card" style="background:var(--ink-900);padding:0.85rem;">
          <code style="color:var(--gold-300);font-size:1rem;">${escapeHtml(c.api)}</code>
          <p style="margin:0.25rem 0 0;">${escapeHtml(c.summary)}</p>
        </div>
      `).join('')}
    </div>
    <div class="feedback-banner warn" style="margin-top:0.85rem;">
      <strong>Web Storage Essentials:</strong> <code>localStorage</code> persists across restarts; <code>sessionStorage</code> lasts for the tab session. Values are always coerced to strings (~5 MB/origin, synchronous, readable by any script on the origin — never store secrets).
    </div>
  `;
}

updateReelsUi();
renderSceneStrip();
renderMode();
