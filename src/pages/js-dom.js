import domApi from '../data/domApi.json' with { type: 'json' };
import domData from '../data/domChallenges.json' with { type: 'json' };
import jsTracks from '../data/jsTracks.json' with { type: 'json' };
import { renderDomTreeVisualiser } from '../lib/domVisualiser.js';
import { domEquals } from '../lib/htmlCheck.js';
import { checkAstRules } from '../lib/jsCheck.js';
import { formatRuntimeResult, matchesExpectedPrediction, mountSandboxedHtmlPreview, runStageInSandbox } from '../lib/sandbox.js';
import { awardTrackXP, grantBadge, loadState, recordJsSolve, saveModuleProgress, spendHintXP } from '../lib/state.js';
import { playClap, playFail, playPremiere, playSuccess } from '../lib/sfx.js';
import { escapeHtml, initShell, renderReels, showPersistentSuccess, shuffle, triggerShake, triggerSuccessEffects } from '../lib/ui.js';

initShell('js-dom');

const stage = document.getElementById('dom-stage');
const sceneStrip = document.getElementById('dom-scene-strip');
const modeStrip = document.getElementById('dom-mode-strip');

const saved = loadState().modules.jsDom || {};
let currentScene = saved.scene || 1;
let currentMode = saved.mode || 'predict';
let predictIdx = saved.idx || 0;
let buildIdx = 0;
let explorerIdx = 0;
let bugIdx = 0;
let reelsLeft = 3;

function renderCurriculumStrip() {
  const host = document.getElementById('js-curriculum-strip');
  if (!host) return;
  const s = loadState();
  host.innerHTML = jsTracks.map((t) => {
    const isCurrent = t.id === 'dom';
    const done = t.id === 'scope' ? s.modules.jsScope.solvedIds.length : t.id === 'functions' ? s.modules.jsFunc.solvedIds.length : (s.modules[`js${t.id[0].toUpperCase()}${t.id.slice(1)}`]?.solvedIds?.length || 0);
    return `<a href="${escapeHtml(t.href)}" class="scene-tab ${isCurrent ? 'active' : ''}" style="text-decoration:none;">${escapeHtml(t.title)} ${done ? `✓ ${done}` : ''}</a>`;
  }).join('');
}

function updateReelsUi() {
  const host = document.getElementById('dom-reels');
  if (host) host.innerHTML = renderReels(reelsLeft);
}

function renderSceneStrip() {
  sceneStrip.innerHTML = domData.scenes.map((sc) =>
    `<button type="button" class="scene-tab ${sc.id === currentScene ? 'active' : ''}" data-scene="${sc.id}">${escapeHtml(sc.title)}</button>`
  ).join('');
  sceneStrip.querySelectorAll('.scene-tab').forEach((b) => {
    b.addEventListener('click', () => {
      currentScene = Number(b.dataset.scene);
      saveModuleProgress('jsDom', { scene: currentScene });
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
    saveModuleProgress('jsDom', { mode: currentMode });
    syncModeTabs();
    renderMode();
  });
});

function renderMode() {
  syncModeTabs();
  renderCurriculumStrip();
  if (currentMode === 'predict') renderPredictMode();
  else if (currentMode === 'explorer') renderDomExplorer();
  else if (currentMode === 'method') renderWhichMethod();
  else if (currentMode === 'build') renderBuildDom();
  else if (currentMode === 'live') renderLiveVsStatic();
  else if (currentMode === 'xss') renderSpotXss();
  else if (currentMode === 'bug') renderBugReel();
}

function renderPredictMode() {
  const pool = domData.predictChallenges;
  if (predictIdx >= pool.length) predictIdx = 0;
  const ch = pool[predictIdx];
  const isSolved = loadState().modules.jsDom.solvedIds.includes(ch.id);
  let hintsUsed = 0;
  let takes = 0;

  stage.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.75rem;margin-bottom:0.85rem;">
      <div>
        <span class="badge-chip gold">PREDICT THE DOM (${predictIdx + 1}/${pool.length}) · SCENE ${ch.scene}</span>
        ${isSolved ? '<span class="badge-chip ok">✓ Solved</span>' : ''}
        <h2 class="cinema-title" style="margin:0.35rem 0 0;font-size:1.65rem;">${escapeHtml(ch.title)}</h2>
      </div>
      <div style="display:flex;gap:0.45rem;">
        <button type="button" class="btn" id="dom-prev">← Prev</button>
        <button type="button" class="btn" id="dom-next">Next →</button>
      </div>
    </div>

    <p style="margin-top:0;font-weight:600;">${escapeHtml(ch.prompt)}</p>
    ${ch.fixtureHtml ? `<pre class="mono" style="background:var(--ink-900);border:1px solid var(--ink-600);border-radius:6px;padding:0.65rem;overflow-x:auto;font-size:0.84rem;"><code>${escapeHtml(ch.fixtureHtml)}</code></pre>` : ''}
    <pre class="mono" style="background:var(--ink-950);border:1px solid var(--ink-600);border-radius:6px;padding:0.85rem;overflow-x:auto;"><code>${escapeHtml(ch.starterCode)}</code></pre>

    <div style="display:flex;flex-wrap:wrap;gap:0.5rem;margin-top:0.75rem;">
      <input type="text" id="dom-guess" class="code-input" style="flex:1;min-width:220px;" placeholder="Type expected console output...">
      <button type="button" class="btn btn-primary clapper-btn" id="dom-run">Action! Run in Stage</button>
      <button type="button" class="btn" id="dom-hint">Director's Note (-5 XP)</button>
      <button type="button" class="btn" id="dom-reveal">Reveal Answer</button>
    </div>

    <div id="dom-hint-box" class="directors-note" hidden style="margin-top:0.75rem;"></div>
    <div id="dom-fb" style="margin-top:0.85rem;" aria-live="polite"></div>
  `;

  const goNext = () => {
    predictIdx = (predictIdx + 1) % pool.length;
    saveModuleProgress('jsDom', { idx: predictIdx });
    renderPredictMode();
  };

  document.getElementById('dom-prev').addEventListener('click', () => {
    predictIdx = (predictIdx - 1 + pool.length) % pool.length;
    saveModuleProgress('jsDom', { idx: predictIdx });
    renderPredictMode();
  });
  document.getElementById('dom-next').addEventListener('click', goNext);

  const hintBox = document.getElementById('dom-hint-box');
  document.getElementById('dom-hint').addEventListener('click', () => {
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

  document.getElementById('dom-reveal').addEventListener('click', () => {
    hintsUsed = 3;
    hintBox.hidden = false;
    hintBox.innerHTML = `<strong>Director's Cut (Answer):</strong> <code>${escapeHtml((ch.expect.logs || []).join(' '))}</code> — ${escapeHtml(ch.explanation)}`;
  });

  document.getElementById('dom-run').addEventListener('click', async () => {
    const guess = document.getElementById('dom-guess').value;
    const fb = document.getElementById('dom-fb');
    if (!guess.trim()) {
      fb.innerHTML = `<div class="feedback-banner warn">Type your prediction first!</div>`;
      return;
    }
    takes++;
    const res = await runStageInSandbox({ fixtureHtml: ch.fixtureHtml || '', code: ch.starterCode, asyncWaitMs: 30 });
    const ok = matchesExpectedPrediction(guess, ch.expect.logs || [], ch.expect.error) &&
      matchesExpectedPrediction(guess, res.logs || [], res.error);

    if (ok) {
      playSuccess();
      const { earned } = awardTrackXP('domXp', { firstTake: takes === 1, usedHint: hintsUsed > 0 });
      recordJsSolve('jsDom', ch.id);
      renderCurriculumStrip();
      triggerSuccessEffects(stage);
      showPersistentSuccess(fb, `<strong>✓ Exact DOM result! (+${earned} XP)</strong> ${escapeHtml(ch.explanation)}`, {
        buttonLabel: 'Close & Next Take →',
        onClose: goNext
      });
    } else {
      playFail();
      triggerShake(stage);
      reelsLeft = Math.max(0, reelsLeft - 1);
      updateReelsUi();
      fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ Not quite!</strong> Stage logged: <code>${escapeHtml(formatRuntimeResult(res) || '(none)')}</code></div>`;
      if (reelsLeft === 0) { reelsLeft = 3; updateReelsUi(); }
    }
  });
}

function renderDomExplorer() {
  const list = domData.explorerChallenges;
  const ch = list[explorerIdx % list.length];
  let showWs = true;

  function draw() {
    stage.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.75rem;">
        <span class="badge-chip gold">DOM EXPLORER (${explorerIdx + 1}/${list.length})</span>
        <div style="display:flex;gap:0.45rem;">
          <button type="button" class="btn" id="exp-ws">${showWs ? 'Hide Whitespace' : 'Show Whitespace'}</button>
          <button type="button" class="btn" id="exp-next">Next Tree →</button>
        </div>
      </div>
      <h2 class="cinema-title" style="margin:0 0 0.3rem;font-size:1.55rem;">${escapeHtml(ch.title)}</h2>
      <p style="margin-top:0;">${escapeHtml(ch.prompt)}</p>
      <div id="dom-tree-host" style="margin-bottom:0.85rem;"></div>
      <div style="display:flex;flex-wrap:wrap;gap:0.5rem;">
        <input type="text" id="exp-expr" class="code-input" style="flex:1;min-width:240px;" placeholder="document.querySelector('...')">
        <button type="button" class="btn btn-primary clapper-btn" id="exp-check">Action! Run Selector/Traversal</button>
      </div>
      <div id="exp-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
    `;

    renderDomTreeVisualiser(document.getElementById('dom-tree-host'), ch.fixtureHtml, {
      highlightSelector: ch.highlightSelector,
      showWhitespace: showWs
    });

    document.getElementById('exp-ws').addEventListener('click', () => { showWs = !showWs; draw(); });
    document.getElementById('exp-next').addEventListener('click', () => { explorerIdx = (explorerIdx + 1) % list.length; draw(); });

    document.getElementById('exp-check').addEventListener('click', async () => {
      const expr = document.getElementById('exp-expr').value.trim();
      const fb = document.getElementById('exp-fb');
      if (!expr) return;
      const code = `
        const target = document.querySelector(${JSON.stringify(ch.highlightSelector)});
        const actual = (${expr});
        console.log(actual === target ? 'EXACT_MATCH' : (actual && actual.tagName ? 'GOT:' + actual.tagName + ':' + actual.textContent : String(actual)));
      `;
      const res = await runStageInSandbox({ fixtureHtml: ch.fixtureHtml, code });
      if (!res.error && res.logs[0] === 'EXACT_MATCH') {
        playSuccess();
        const { earned } = awardTrackXP('domXp', { firstTake: true });
        triggerSuccessEffects(stage);
        showPersistentSuccess(fb, `<strong>✓ Exact node selected! (+${earned} XP)</strong>`, {
          buttonLabel: 'Close & Next Tree →',
          onClose: () => { explorerIdx = (explorerIdx + 1) % list.length; draw(); }
        });
      } else {
        playFail();
        fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ Did not return the highlighted node.</strong> ${escapeHtml(res.error || res.logs[0] || '')}</div>`;
      }
    });
  }
  draw();
}

function renderWhichMethod() {
  const flat = domApi.categories.flatMap((c) => c.items);
  const sample = shuffle(flat).slice(0, 5);
  const shuffledDefs = shuffle(sample);
  let pickedName = null;
  const matched = new Set();

  function draw() {
    const leftCount = sample.length - matched.size;
    stage.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.75rem;">
        <span class="badge-chip gold">WHICH METHOD? · DOM API ↔ PURPOSE &amp; RETURN</span>
        <span class="badge-chip ${leftCount === 0 ? 'ok' : 'gold'}">Still needed: ${leftCount} / ${sample.length}</span>
      </div>
      <div class="two-col">
        <div style="display:grid;gap:0.5rem;">
          ${sample.map((m) => `<button type="button" class="btn ${pickedName === m.name ? 'btn-beam' : ''} ${matched.has(m.name) ? 'btn-gold' : ''}" data-dm="${escapeHtml(m.name)}" ${matched.has(m.name) ? 'disabled' : ''}><code>${escapeHtml(m.name)}</code></button>`).join('')}
        </div>
        <div style="display:grid;gap:0.5rem;">
          ${shuffledDefs.map((m) => `<button type="button" class="btn" style="text-align:left;justify-content:flex-start;" data-dd="${escapeHtml(m.name)}" ${matched.has(m.name) ? 'disabled' : ''}><span>${escapeHtml(m.does)} <span class="badge-chip">${escapeHtml(m.returns)}</span></span></button>`).join('')}
        </div>
      </div>
      <div id="wm-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
    `;
    stage.querySelectorAll('[data-dm]').forEach((b) => b.addEventListener('click', () => { pickedName = b.dataset.dm; draw(); }));
    stage.querySelectorAll('[data-dd]').forEach((b) => b.addEventListener('click', () => {
      if (!pickedName) return;
      if (b.dataset.dd === pickedName) {
        matched.add(pickedName);
        pickedName = null;
        playSuccess();
        if (matched.size === sample.length) {
          const { earned } = awardTrackXP('domXp', { firstTake: true });
          triggerSuccessEffects(stage);
          showPersistentSuccess(document.getElementById('wm-fb'), `<strong>✓ All DOM APIs matched! (+${earned} XP)</strong>`, {
            buttonLabel: 'Close & New Set →',
            onClose: renderWhichMethod
          });
        } else {
          draw();
        }
      } else {
        pickedName = null;
        playFail();
        document.getElementById('wm-fb').innerHTML = `<div class="feedback-banner bad"><strong>✗ Mismatch!</strong> Check what that DOM API returns.</div>`;
      }
    }));
  }
  draw();
}

function renderBuildDom() {
  const list = domData.buildTasks;
  const task = list[buildIdx % list.length];
  stage.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.75rem;">
      <div>
        <span class="badge-chip gold">${task.id === 'dom-b4' ? 'BOSS · SEAT MAP' : `BUILD THE DOM (${buildIdx + 1}/${list.length})`}</span>
        ${task.ast?.forbid?.includes('innerHTML') ? '<span class="badge-chip warn">No innerHTML allowed</span>' : ''}
        <h2 class="cinema-title" style="margin:0.3rem 0 0;font-size:1.65rem;">${escapeHtml(task.title)}</h2>
      </div>
      <div style="display:flex;gap:0.45rem;">
        <button type="button" class="btn" id="bd-prev">← Prev</button>
        <button type="button" class="btn" id="bd-next">Next →</button>
      </div>
    </div>
    <p style="margin-top:0;">${escapeHtml(task.prompt)}</p>
    <div class="two-col">
      <div>
        <label for="bd-code" class="muted" style="display:block;font-size:0.84rem;margin-bottom:0.3rem;">Your DOM Code</label>
        <textarea id="bd-code" class="code-input" rows="10" style="width:100%;" spellcheck="false">${escapeHtml(task.starterCode)}</textarea>
        <div style="display:flex;gap:0.5rem;margin-top:0.65rem;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary clapper-btn" id="bd-run">Action! Build &amp; Compare DOM</button>
          <button type="button" class="btn" id="bd-hint">Director's Note</button>
        </div>
      </div>
      <div>
        <p class="muted" style="margin:0 0 0.3rem;font-size:0.84rem;">Sandboxed Preview &amp; Target</p>
        <div id="bd-preview" class="preview-frame"></div>
      </div>
    </div>
    <div id="bd-fb" style="margin-top:0.85rem;" aria-live="polite"></div>
  `;

  if (task.expectedDom) mountSandboxedHtmlPreview(document.getElementById('bd-preview'), task.expectedDom);
  else mountSandboxedHtmlPreview(document.getElementById('bd-preview'), task.fixtureHtml);

  document.getElementById('bd-prev').addEventListener('click', () => { buildIdx = (buildIdx - 1 + list.length) % list.length; renderBuildDom(); });
  document.getElementById('bd-next').addEventListener('click', () => { buildIdx = (buildIdx + 1) % list.length; renderBuildDom(); });
  document.getElementById('bd-hint').addEventListener('click', () => {
    document.getElementById('bd-fb').innerHTML = `<div class="directors-note">${escapeHtml(task.hints.join(' · '))}</div>`;
  });

  document.getElementById('bd-run').addEventListener('click', async () => {
    const code = document.getElementById('bd-code').value;
    const astCheck = checkAstRules(code, task.ast);
    const res = await runStageInSandbox({ fixtureHtml: task.fixtureHtml, code, steps: task.steps || [], asyncWaitMs: 40 });
    const fb = document.getElementById('bd-fb');

    mountSandboxedHtmlPreview(document.getElementById('bd-preview'), res.dom || task.fixtureHtml);

    if (!astCheck.ok) {
      playFail();
      fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ ${escapeHtml(astCheck.issues[0].message)}</strong> (${escapeHtml(astCheck.issues[0].tip)})</div>`;
      return;
    }
    if (res.error) {
      playFail();
      fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ Runtime error:</strong> ${escapeHtml(res.error)}</div>`;
      return;
    }

    if (task.expectedDom) {
      const eq = domEquals(res.dom, task.expectedDom);
      if (!eq.ok) {
        playFail();
        fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ DOM does not match target yet:</strong><ul style="margin:0.35rem 0 0;padding-left:1.2rem;">${eq.diffs.slice(0, 4).map((d) => `<li>${escapeHtml(d)}</li>`).join('')}</ul></div>`;
        return;
      }
    }

    if (task.checkTotal) {
      const p = new DOMParser().parseFromString(`<body>${res.dom}</body>`, 'text/html');
      const seatsCount = p.body.querySelectorAll('.seat').length;
      const totText = p.getElementById('total')?.textContent;
      if (seatsCount !== task.checkSeatsCount || totText !== task.checkTotal) {
        playFail();
        fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ Seat Map check failed:</strong> Found ${seatsCount} seats (expected ${task.checkSeatsCount}) and total "${escapeHtml(totText || '')}" after clicking A1 &amp; B3 (expected "${task.checkTotal}").</div>`;
        return;
      }
    }

    playPremiere();
    const { earned } = awardTrackXP('domXp', { firstTake: true, bonus: 10 });
    recordJsSolve('jsDom', task.id);
    if (task.ast?.forbid?.includes('innerHTML')) grantBadge('clean-cut');
    renderCurriculumStrip();
    triggerSuccessEffects(stage);
    showPersistentSuccess(fb, `<strong>🎬 DOM verified with domEquals! (+${earned} XP)</strong>`, {
      buttonLabel: 'Close & Next Task →',
      onClose: () => { buildIdx = (buildIdx + 1) % list.length; renderBuildDom(); }
    });
  });
}

function renderLiveVsStatic() {
  const items = ['Dune', 'Inception', 'Up'];
  let staticSnap = 3;

  function draw() {
    stage.innerHTML = `
      <span class="badge-chip gold">LIVE HTMLCollection vs STATIC NodeList</span>
      <h2 class="cinema-title" style="margin:0.35rem 0 0.25rem;font-size:1.6rem;">Why Live Collections Grow &amp; Static Lists Don't</h2>
      <p class="muted" style="margin-top:0;">Click <strong>Append &lt;li class="show"&gt;</strong> and watch <code>getElementsByClassName('show')</code> grow automatically while <code>querySelectorAll('.show')</code> remains frozen at 3.</p>
      <div class="two-col">
        <div class="card" style="background:var(--ink-900);">
          <strong><code>shows.getElementsByClassName('show')</code> (LIVE)</strong>
          <div style="font-size:2rem;color:var(--ok);font-family:var(--font-display);margin:0.35rem 0;">length = ${items.length}</div>
          <ul style="margin:0;padding-left:1.2rem;">${items.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>
        </div>
        <div class="card" style="background:var(--ink-900);">
          <strong><code>shows.querySelectorAll('.show')</code> (STATIC)</strong>
          <div style="font-size:2rem;color:var(--gold-500);font-family:var(--font-display);margin:0.35rem 0;">length = ${staticSnap}</div>
          <ul style="margin:0;padding-left:1.2rem;">${items.slice(0, staticSnap).map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>
        </div>
      </div>
      <div style="display:flex;gap:0.5rem;margin-top:0.85rem;flex-wrap:wrap;">
        <button type="button" class="btn btn-primary clapper-btn" id="lvs-add">+ Append &lt;li class="show"&gt;</button>
        <button type="button" class="btn" id="lvs-reset">Reset to 3</button>
      </div>
    `;
    document.getElementById('lvs-add').addEventListener('click', () => {
      items.push(`Encore #${items.length + 1}`);
      playClap();
      draw();
    });
    document.getElementById('lvs-reset').addEventListener('click', () => {
      items.splice(3);
      draw();
    });
  }
  draw();
}

function renderSpotXss() {
  const xss = domData.xssChallenges[0];
  stage.innerHTML = `
    <span class="badge-chip bad">SPOT THE XSS · SECURITY REEL</span>
    <h2 class="cinema-title" style="margin:0.35rem 0 0.25rem;font-size:1.65rem;">${escapeHtml(xss.title)}</h2>
    <p style="margin-top:0;">${escapeHtml(xss.prompt)}</p>
    <p class="muted" style="font-size:0.85rem;">Untrusted input: <code>${escapeHtml(xss.userInput)}</code></p>
    <textarea id="xss-code" class="code-input" rows="4" style="width:100%;" spellcheck="false">${escapeHtml(xss.broken)}</textarea>
    <div style="display:flex;gap:0.5rem;margin-top:0.65rem;flex-wrap:wrap;">
      <button type="button" class="btn btn-primary clapper-btn" id="xss-run">Action! Test XSS Safety</button>
      <button type="button" class="btn" id="xss-reveal">Reveal Safe Fix</button>
    </div>
    <div id="xss-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
  `;

  document.getElementById('xss-reveal').addEventListener('click', () => {
    document.getElementById('xss-fb').innerHTML = `<div class="directors-note"><code>${escapeHtml(xss.fix)}</code></div>`;
  });

  document.getElementById('xss-run').addEventListener('click', async () => {
    const userCode = document.getElementById('xss-code').value;
    const astCheck = checkAstRules(userCode, { forbid: ['innerHTML'] });
    const fullCode = `window.__USER_INPUT__ = ${JSON.stringify(xss.userInput)};\n${userCode}`;
    const res = await runStageInSandbox({ fixtureHtml: xss.fixtureHtml, code: fullCode, asyncWaitMs: 60 });
    const fb = document.getElementById('xss-fb');

    if (!astCheck.ok) {
      playFail();
      fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ Unsafe!</strong> Remove <code>innerHTML</code> and use <code>textContent</code> instead.</div>`;
      return;
    }

    const p = new DOMParser().parseFromString(`<body>${res.dom}</body>`, 'text/html');
    const badge = p.getElementById('badge');
    const safeRendered = badge && badge.querySelectorAll('img').length === 0 && badge.textContent.includes(xss.userInput);

    if (!res.error && safeRendered) {
      playSuccess();
      const { earned } = awardTrackXP('domXp', { firstTake: true });
      grantBadge('clean-cut');
      recordJsSolve('jsDom', xss.id);
      triggerSuccessEffects(stage);
      showPersistentSuccess(fb, `<strong>✓ XSS blocked cleanly! (+${earned} XP)</strong> Raw tags are safely displayed as text instead of parsed as HTML.`, {
        buttonLabel: 'Close',
        onClose: () => { fb.innerHTML = ''; }
      });
    } else {
      playFail();
      fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ Check output:</strong> Make sure #badge displays the escaped text safely via <code>textContent</code>.</div>`;
    }
  });
}

function renderBugReel() {
  const list = domData.bugReels;
  const bug = list[bugIdx % list.length];
  stage.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.75rem;">
      <div>
        <span class="badge-chip gold">DOM BUG REEL (${bugIdx + 1}/${list.length})</span>
        <h2 class="cinema-title" style="margin:0.3rem 0 0;font-size:1.55rem;">${escapeHtml(bug.title)}</h2>
      </div>
      <div style="display:flex;gap:0.45rem;">
        <button type="button" class="btn" id="dbug-prev">← Prev</button>
        <button type="button" class="btn" id="dbug-next">Next →</button>
      </div>
    </div>
    <textarea id="dbug-code" class="code-input" rows="5" style="width:100%;" spellcheck="false">${escapeHtml(bug.broken)}</textarea>
    <div style="display:flex;gap:0.5rem;margin-top:0.65rem;flex-wrap:wrap;">
      <button type="button" class="btn btn-primary clapper-btn" id="dbug-check">Action! Test Fix</button>
      <button type="button" class="btn" id="dbug-reveal">Reveal Fix</button>
    </div>
    <div id="dbug-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
  `;
  document.getElementById('dbug-prev').addEventListener('click', () => { bugIdx = (bugIdx - 1 + list.length) % list.length; renderBugReel(); });
  document.getElementById('dbug-next').addEventListener('click', () => { bugIdx = (bugIdx + 1) % list.length; renderBugReel(); });
  document.getElementById('dbug-reveal').addEventListener('click', () => {
    document.getElementById('dbug-fb').innerHTML = `<div class="directors-note"><code>${escapeHtml(bug.fix)}</code> — ${escapeHtml(bug.explanation)}</div>`;
  });
  document.getElementById('dbug-check').addEventListener('click', async () => {
    const code = document.getElementById('dbug-code').value;
    const res = await runStageInSandbox({ fixtureHtml: bug.fixtureHtml || '', code });
    const fb = document.getElementById('dbug-fb');
    if (!res.error && JSON.stringify(res.logs) === JSON.stringify(bug.expectLogs)) {
      playSuccess();
      const { earned } = awardTrackXP('domXp', { firstTake: true });
      recordJsSolve('jsDom', bug.id);
      renderCurriculumStrip();
      triggerSuccessEffects(stage);
      showPersistentSuccess(fb, `<strong>✓ Bug fixed! (+${earned} XP)</strong> ${escapeHtml(bug.explanation)}`, {
        buttonLabel: 'Close & Next Bug →',
        onClose: () => { bugIdx = (bugIdx + 1) % list.length; renderBugReel(); }
      });
    } else {
      playFail();
      fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ Still buggy:</strong> ${escapeHtml(res.error || `Expected ${JSON.stringify(bug.expectLogs)}, got ${JSON.stringify(res.logs)}`)}</div>`;
    }
  });
}

updateReelsUi();
renderSceneStrip();
renderMode();
