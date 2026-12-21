import coreData from '../data/coreChallenges.json' with { type: 'json' };
import jsTracks from '../data/jsTracks.json' with { type: 'json' };
import { checkAstRules } from '../lib/jsCheck.js';
import { formatRuntimeResult, matchesExpectedPrediction, runStageInSandbox } from '../lib/sandbox.js';
import { awardTrackXP, loadState, recordJsSolve, saveModuleProgress, spendHintXP } from '../lib/state.js';
import { playClap, playFail, playPremiere, playSuccess } from '../lib/sfx.js';
import { escapeHtml, initShell, renderReels, showPersistentSuccess, shuffle, triggerShake, triggerSuccessEffects } from '../lib/ui.js';

initShell('js-core');

const stage = document.getElementById('core-stage');
const sceneStrip = document.getElementById('core-scene-strip');
const modeStrip = document.getElementById('core-mode-strip');

const saved = loadState().modules.jsCore || {};
let currentScene = saved.scene || 1;
let currentMode = saved.mode || 'predict';
let predictIdx = saved.idx || 0;
let taskIdx = 0;
let pipeIdx = 0;
let bugIdx = 0;
let reelsLeft = 3;

function renderCurriculumStrip() {
  const host = document.getElementById('js-curriculum-strip');
  if (!host) return;
  const s = loadState();
  host.innerHTML = jsTracks.map((t) => {
    const isCurrent = t.id === 'core';
    const done = t.id === 'scope' ? s.modules.jsScope.solvedIds.length : t.id === 'functions' ? s.modules.jsFunc.solvedIds.length : (s.modules[`js${t.id[0].toUpperCase()}${t.id.slice(1)}`]?.solvedIds?.length || 0);
    return `<a href="${escapeHtml(t.href)}" class="scene-tab ${isCurrent ? 'active' : ''}" style="text-decoration:none;">${escapeHtml(t.title)} ${done ? `✓ ${done}` : ''}</a>`;
  }).join('');
}

function updateReelsUi() {
  const host = document.getElementById('core-reels');
  if (host) host.innerHTML = renderReels(reelsLeft);
}

function renderSceneStrip() {
  sceneStrip.innerHTML = coreData.scenes.map((sc) =>
    `<button type="button" class="scene-tab ${sc.id === currentScene ? 'active' : ''}" data-scene="${sc.id}">${escapeHtml(sc.title)}</button>`
  ).join('');
  sceneStrip.querySelectorAll('.scene-tab').forEach((b) => {
    b.addEventListener('click', () => {
      currentScene = Number(b.dataset.scene);
      predictIdx = 0;
      saveModuleProgress('jsCore', { scene: currentScene, idx: 0 });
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
    saveModuleProgress('jsCore', { mode: currentMode });
    syncModeTabs();
    renderMode();
  });
});

function renderMode() {
  syncModeTabs();
  renderCurriculumStrip();
  if (currentMode === 'predict') renderPredictMode();
  else if (currentMode === 'task') renderTypeTask();
  else if (currentMode === 'match') renderMethodMatcher();
  else if (currentMode === 'scramble') renderMethodScramble();
  else if (currentMode === 'pipeline') renderPipelineBuilder();
  else if (currentMode === 'bug') renderBugReel();
}

function renderPredictMode() {
  const scenePool = coreData.predictChallenges.filter((c) => c.scene === currentScene);
  const pool = scenePool.length > 0 ? scenePool : coreData.predictChallenges;
  if (predictIdx >= pool.length) predictIdx = 0;
  const ch = pool[predictIdx];
  const isSolved = loadState().modules.jsCore.solvedIds.includes(ch.id);
  let hintsUsed = 0;
  let takes = 0;

  stage.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.75rem;margin-bottom:0.85rem;">
      <div>
        <span class="badge-chip gold">PREDICT THE TAKE · SCENE ${ch.scene} (${predictIdx + 1}/${pool.length})</span>
        ${isSolved ? '<span class="badge-chip ok">✓ Solved</span>' : ''}
        <h2 class="cinema-title" style="margin:0.35rem 0 0;font-size:1.65rem;">${escapeHtml(ch.title)}</h2>
      </div>
      <div style="display:flex;gap:0.45rem;">
        <button type="button" class="btn" id="core-prev">← Prev</button>
        <button type="button" class="btn" id="core-next">Next →</button>
      </div>
    </div>
    <p style="margin-top:0;font-weight:600;">${escapeHtml(ch.prompt)}</p>
    <pre class="mono" style="background:var(--ink-950);border:1px solid var(--ink-600);border-radius:6px;padding:0.85rem;overflow-x:auto;"><code>${escapeHtml(ch.starterCode)}</code></pre>
    <div style="display:flex;flex-wrap:wrap;gap:0.5rem;margin-top:0.75rem;">
      <input type="text" id="core-guess" class="code-input" style="flex:1;min-width:220px;" placeholder="Type expected console output...">
      <button type="button" class="btn btn-primary clapper-btn" id="core-run">Action! Run in Sandbox</button>
      <button type="button" class="btn" id="core-hint">Director's Note (-5 XP)</button>
      <button type="button" class="btn" id="core-reveal">Reveal Answer</button>
    </div>
    <div id="core-hint-box" class="directors-note" hidden style="margin-top:0.75rem;"></div>
    <div id="core-fb" style="margin-top:0.85rem;" aria-live="polite"></div>
  `;

  const goNext = () => {
    predictIdx = (predictIdx + 1) % pool.length;
    saveModuleProgress('jsCore', { idx: predictIdx });
    renderPredictMode();
  };

  document.getElementById('core-prev').addEventListener('click', () => {
    predictIdx = (predictIdx - 1 + pool.length) % pool.length;
    saveModuleProgress('jsCore', { idx: predictIdx });
    renderPredictMode();
  });
  document.getElementById('core-next').addEventListener('click', goNext);

  const hintBox = document.getElementById('core-hint-box');
  document.getElementById('core-hint').addEventListener('click', () => {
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

  document.getElementById('core-reveal').addEventListener('click', () => {
    hintsUsed = 3;
    hintBox.hidden = false;
    hintBox.innerHTML = `<strong>Director's Cut (Answer):</strong> <code>${escapeHtml((ch.expect.logs || []).join(' '))}</code> — ${escapeHtml(ch.explanation)}`;
  });

  document.getElementById('core-run').addEventListener('click', async () => {
    const guess = document.getElementById('core-guess').value;
    const fb = document.getElementById('core-fb');
    if (!guess.trim()) {
      fb.innerHTML = `<div class="feedback-banner warn">Type your prediction first!</div>`;
      return;
    }
    takes++;
    const res = await runStageInSandbox({ code: ch.starterCode });
    const ok = matchesExpectedPrediction(guess, ch.expect.logs || [], ch.expect.error) &&
      matchesExpectedPrediction(guess, res.logs || [], res.error);
    if (ok) {
      playSuccess();
      const { earned } = awardTrackXP('coreXp', { firstTake: takes === 1, usedHint: hintsUsed > 0 });
      recordJsSolve('jsCore', ch.id);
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

function renderTypeTask() {
  const list = coreData.typeTasks;
  const task = list[taskIdx % list.length];
  stage.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.75rem;">
      <div>
        <span class="badge-chip gold">${task.id === 'ct-task-3' ? 'BOSS · DEBUG DETECTIVE' : `TYPE THE TASK (${taskIdx + 1}/${list.length})`}</span>
        <h2 class="cinema-title" style="margin:0.3rem 0 0;font-size:1.65rem;">${escapeHtml(task.title)}</h2>
      </div>
      <div style="display:flex;gap:0.45rem;">
        <button type="button" class="btn" id="tt-prev">← Prev</button>
        <button type="button" class="btn" id="tt-next">Next →</button>
      </div>
    </div>
    <p style="margin-top:0;">${escapeHtml(task.prompt)}</p>
    <textarea id="tt-code" class="code-input" rows="7" style="width:100%;" spellcheck="false">${escapeHtml(task.starterCode)}</textarea>
    <div style="display:flex;gap:0.5rem;margin-top:0.65rem;flex-wrap:wrap;">
      <button type="button" class="btn btn-primary clapper-btn" id="tt-run">Action! Run Test Harness</button>
      <button type="button" class="btn" id="tt-hint">Director's Note</button>
    </div>
    <div id="tt-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
  `;
  document.getElementById('tt-prev').addEventListener('click', () => { taskIdx = (taskIdx - 1 + list.length) % list.length; renderTypeTask(); });
  document.getElementById('tt-next').addEventListener('click', () => { taskIdx = (taskIdx + 1) % list.length; renderTypeTask(); });
  document.getElementById('tt-hint').addEventListener('click', () => {
    document.getElementById('tt-fb').innerHTML = `<div class="directors-note">${escapeHtml(task.hints.join(' · '))}</div>`;
  });

  document.getElementById('tt-run').addEventListener('click', async () => {
    const code = document.getElementById('tt-code').value;
    const astCheck = checkAstRules(code, task.ast);
    const fb = document.getElementById('tt-fb');
    if (!astCheck.ok) {
      playFail();
      fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ ${escapeHtml(astCheck.issues[0].message)}</strong></div>`;
      return;
    }

    const harnessLines = task.testCases.map((tc, i) => `console.log('CASE_${i}:' + JSON.stringify(${task.fnName}(...${JSON.stringify(tc.args)})));`).join('\n');
    const res = await runStageInSandbox({ code: `${code}\n${harnessLines}` });
    if (res.error) {
      playFail();
      fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ Runtime error:</strong> ${escapeHtml(res.error)}</div>`;
      return;
    }

    const failures = [];
    task.testCases.forEach((tc, i) => {
      const line = res.logs.find((l) => l.startsWith(`CASE_${i}:`));
      const actual = line ? line.slice(`CASE_${i}:`.length) : 'undefined';
      const expStr = JSON.stringify(tc.expected);
      if (actual !== expStr) failures.push(`${task.fnName}(${tc.args.map((a) => JSON.stringify(a)).join(', ')}) expected ${expStr}, got ${actual}`);
    });

    if (failures.length === 0) {
      playPremiere();
      const { earned } = awardTrackXP('coreXp', { firstTake: true, bonus: 10 });
      recordJsSolve('jsCore', task.id);
      renderCurriculumStrip();
      triggerSuccessEffects(stage);
      showPersistentSuccess(fb, `<strong>🎬 All ${task.testCases.length} test cases passed! (+${earned} XP)</strong>`, {
        buttonLabel: 'Close & Next Task →',
        onClose: () => { taskIdx = (taskIdx + 1) % list.length; renderTypeTask(); }
      });
    } else {
      playFail();
      fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ Test mismatch:</strong> ${escapeHtml(failures[0])}</div>`;
    }
  });
}

function renderMethodMatcher() {
  const items = shuffle(coreData.methodMatches).slice(0, 5);
  const shuffledDefs = shuffle(items);
  let pickedName = null;
  const matched = new Set();

  function draw() {
    const leftCount = items.length - matched.size;
    stage.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.75rem;">
        <span class="badge-chip gold">METHOD MATCHER</span>
        <span class="badge-chip ${leftCount === 0 ? 'ok' : 'gold'}">Still needed: ${leftCount} / ${items.length}</span>
      </div>
      <div class="two-col">
        <div style="display:grid;gap:0.5rem;">
          ${items.map((m) => `<button type="button" class="btn ${pickedName === m.name ? 'btn-beam' : ''} ${matched.has(m.name) ? 'btn-gold' : ''}" data-cm="${escapeHtml(m.name)}" ${matched.has(m.name) ? 'disabled' : ''}><code>${escapeHtml(m.name)}</code></button>`).join('')}
        </div>
        <div style="display:grid;gap:0.5rem;">
          ${shuffledDefs.map((m) => `<button type="button" class="btn" style="text-align:left;justify-content:flex-start;" data-cd="${escapeHtml(m.name)}" ${matched.has(m.name) ? 'disabled' : ''}><span>${escapeHtml(m.does)} <span class="badge-chip">${escapeHtml(m.returns)}</span></span></button>`).join('')}
        </div>
      </div>
      <div id="cm-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
    `;
    stage.querySelectorAll('[data-cm]').forEach((b) => b.addEventListener('click', () => { pickedName = b.dataset.cm; draw(); }));
    stage.querySelectorAll('[data-cd]').forEach((b) => b.addEventListener('click', () => {
      if (!pickedName) return;
      if (b.dataset.cd === pickedName) {
        matched.add(pickedName);
        pickedName = null;
        playSuccess();
        if (matched.size === items.length) {
          const { earned } = awardTrackXP('coreXp', { firstTake: true });
          triggerSuccessEffects(stage);
          showPersistentSuccess(document.getElementById('cm-fb'), `<strong>✓ Methods matched! (+${earned} XP)</strong>`, {
            buttonLabel: 'Close & Shuffle →',
            onClose: renderMethodMatcher
          });
        } else draw();
      } else {
        pickedName = null;
        playFail();
        document.getElementById('cm-fb').innerHTML = `<div class="feedback-banner bad"><strong>✗ Mismatch!</strong> Check what that method does.</div>`;
      }
    }));
  }
  draw();
}

function renderMethodScramble() {
  const names = ['includes', 'padStart', 'replaceAll', 'structuredClone', 'findIndex', 'allSettled', 'toISOString', 'stringify'];
  let idx = 0;

  function load() {
    const word = names[idx % names.length];
    const tiles = shuffle(word.split('')).map((ch, i) => ({ id: i, ch, used: false }));
    const built = [];

    function draw() {
      stage.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.75rem;">
          <span class="badge-chip gold">METHOD SCRAMBLE (${idx + 1}/${names.length})</span>
          <button type="button" class="btn" id="ms-reveal">Reveal Answer</button>
        </div>
        <p style="font-weight:600;margin-top:0;">Unscramble the built-in JS method/function (${word.length} characters):</p>
        <div class="chip-rack">${built.map((b, i) => `<button type="button" class="tile-chip" data-rem="${i}">${escapeHtml(b.ch)}</button>`).join('') || '<span class="muted">Tap letters below...</span>'}</div>
        <div class="chip-rack" style="margin-top:0.65rem;">${tiles.filter((t) => !t.used).map((t) => `<button type="button" class="tile-chip" data-add="${t.id}">${escapeHtml(t.ch)}</button>`).join('')}</div>
        <div style="display:flex;gap:0.5rem;margin-top:0.85rem;">
          <button type="button" class="btn btn-primary clapper-btn" id="ms-check">Cut! Check</button>
          <button type="button" class="btn" id="ms-clear">Clear</button>
        </div>
        <div id="ms-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
      `;
      stage.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => {
        const t = tiles.find((x) => x.id === Number(b.dataset.add));
        if (t) { t.used = true; built.push(t); playClap(); draw(); }
      }));
      stage.querySelectorAll('[data-rem]').forEach((b) => b.addEventListener('click', () => {
        const [r] = built.splice(Number(b.dataset.rem), 1);
        if (r) r.used = false;
        draw();
      }));
      document.getElementById('ms-clear').addEventListener('click', () => { built.splice(0, built.length); tiles.forEach((t) => { t.used = false; }); draw(); });
      document.getElementById('ms-reveal').addEventListener('click', () => {
        document.getElementById('ms-fb').innerHTML = `<div class="directors-note">Answer: <code>${escapeHtml(word)}</code></div>`;
      });
      document.getElementById('ms-check').addEventListener('click', () => {
        const guess = built.map((b) => b.ch).join('');
        const fb = document.getElementById('ms-fb');
        if (guess === word) {
          playSuccess();
          const { earned } = awardTrackXP('coreXp', { firstTake: true });
          triggerSuccessEffects(stage);
          showPersistentSuccess(fb, `<strong>✓ ${escapeHtml(word)} (+${earned} XP)</strong>`, {
            buttonLabel: 'Close & Next →',
            onClose: () => { idx++; load(); }
          });
        } else {
          playFail();
          fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ Built "${escapeHtml(guess)}".</strong></div>`;
        }
      });
    }
    draw();
  }
  load();
}

function renderPipelineBuilder() {
  const puzzle = coreData.pipelinePuzzles[pipeIdx % coreData.pipelinePuzzles.length];
  const pool = shuffle(puzzle.steps.map((txt, idx) => ({ idx, txt, used: false })));
  const built = [];

  function draw() {
    stage.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.75rem;">
        <span class="badge-chip gold">PIPELINE BUILDER (${pipeIdx + 1}/${coreData.pipelinePuzzles.length})</span>
        <button type="button" class="btn" id="pb-switch">Switch Pipeline</button>
      </div>
      <h2 class="cinema-title" style="margin:0 0 0.3rem;font-size:1.55rem;">${escapeHtml(puzzle.title)}</h2>
      <p style="margin-top:0;">${escapeHtml(puzzle.prompt)}</p>
      <div class="chip-rack" style="flex-direction:column;align-items:stretch;">
        ${built.map((b, i) => `<button type="button" class="tile-chip" style="justify-content:flex-start;" data-rem="${i}">${escapeHtml(b.txt)}</button>`).join('') || '<span class="muted">Click pipeline steps below in order...</span>'}
      </div>
      <div class="chip-rack" style="flex-direction:column;align-items:stretch;margin-top:0.65rem;">
        ${pool.filter((p) => !p.used).map((p) => `<button type="button" class="tile-chip" style="justify-content:flex-start;" data-add="${p.idx}">${escapeHtml(p.txt)}</button>`).join('')}
      </div>
      <div style="display:flex;gap:0.5rem;margin-top:0.85rem;">
        <button type="button" class="btn btn-primary clapper-btn" id="pb-check">Cut! Verify Pipeline</button>
        <button type="button" class="btn" id="pb-clear">Clear</button>
      </div>
      <div id="pb-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
    `;
    document.getElementById('pb-switch').addEventListener('click', () => { pipeIdx = (pipeIdx + 1) % coreData.pipelinePuzzles.length; renderPipelineBuilder(); });
    stage.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => {
      const p = pool.find((x) => x.idx === Number(b.dataset.add));
      if (p) { p.used = true; built.push(p); playClap(); draw(); }
    }));
    stage.querySelectorAll('[data-rem]').forEach((b) => b.addEventListener('click', () => {
      const [r] = built.splice(Number(b.dataset.rem), 1);
      if (r) r.used = false;
      draw();
    }));
    document.getElementById('pb-clear').addEventListener('click', () => { built.splice(0, built.length); pool.forEach((p) => { p.used = false; }); draw(); });
    document.getElementById('pb-check').addEventListener('click', () => {
      const ok = built.length === puzzle.steps.length && built.every((b, i) => b.txt === puzzle.steps[i]);
      const fb = document.getElementById('pb-fb');
      if (ok) {
        playSuccess();
        const { earned } = awardTrackXP('coreXp', { firstTake: true });
        triggerSuccessEffects(stage);
        showPersistentSuccess(fb, `<strong>✓ Clean pipeline! (+${earned} XP)</strong> <code>${escapeHtml(puzzle.steps.join(''))}</code>`, {
          buttonLabel: 'Close & Next Pipeline →',
          onClose: () => { pipeIdx = (pipeIdx + 1) % coreData.pipelinePuzzles.length; renderPipelineBuilder(); }
        });
      } else {
        playFail();
        fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ Check the order:</strong> Start with the array, filter first, then map, then sort/reduce.</div>`;
      }
    });
  }
  draw();
}

function renderBugReel() {
  const list = coreData.bugReels;
  const bug = list[bugIdx % list.length];
  stage.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.75rem;">
      <div>
        <span class="badge-chip gold">CORE BUG REEL (${bugIdx + 1}/${list.length})</span>
        <h2 class="cinema-title" style="margin:0.3rem 0 0;font-size:1.55rem;">${escapeHtml(bug.title)}</h2>
      </div>
      <div style="display:flex;gap:0.45rem;">
        <button type="button" class="btn" id="cb-prev">← Prev</button>
        <button type="button" class="btn" id="cb-next">Next →</button>
      </div>
    </div>
    <textarea id="cb-code" class="code-input" rows="4" style="width:100%;" spellcheck="false">${escapeHtml(bug.broken)}</textarea>
    <div style="display:flex;gap:0.5rem;margin-top:0.65rem;flex-wrap:wrap;">
      <button type="button" class="btn btn-primary clapper-btn" id="cb-check">Action! Test Fix</button>
      <button type="button" class="btn" id="cb-reveal">Reveal Fix</button>
    </div>
    <div id="cb-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
  `;
  document.getElementById('cb-prev').addEventListener('click', () => { bugIdx = (bugIdx - 1 + list.length) % list.length; renderBugReel(); });
  document.getElementById('cb-next').addEventListener('click', () => { bugIdx = (bugIdx + 1) % list.length; renderBugReel(); });
  document.getElementById('cb-reveal').addEventListener('click', () => {
    document.getElementById('cb-fb').innerHTML = `<div class="directors-note"><code>${escapeHtml(bug.fix)}</code> — ${escapeHtml(bug.explanation)}</div>`;
  });
  document.getElementById('cb-check').addEventListener('click', async () => {
    const code = document.getElementById('cb-code').value;
    const res = await runStageInSandbox({ code });
    const fb = document.getElementById('cb-fb');
    if (!res.error && JSON.stringify(res.logs) === JSON.stringify(bug.expectLogs)) {
      playSuccess();
      const { earned } = awardTrackXP('coreXp', { firstTake: true });
      recordJsSolve('jsCore', bug.id);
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
