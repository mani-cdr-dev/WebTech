import jsConcepts from '../data/jsConcepts.json' with { type: 'json' };
import jsTracks from '../data/jsTracks.json' with { type: 'json' };
import scopeData from '../data/scopeChallenges.json' with { type: 'json' };
import functionTemplates from '../data/functionTemplates.json' with { type: 'json' };
import { formatRuntimeResult, matchesExpectedPrediction, runInSandbox } from '../lib/sandbox.js';
import { validateFunctionWorkshop, validateTypeScope } from '../lib/jsCheck.js';
import { awardXP, loadState, recordJsSolve, saveModuleProgress, spendHintXP } from '../lib/state.js';
import { playClap, playFail, playPremiere, playSuccess } from '../lib/sfx.js';
import { announce, escapeHtml, initShell, renderReels, triggerShake, triggerSuccessEffects } from '../lib/ui.js';

initShell('javascript');

const tabScope = document.getElementById('tab-scope');
const tabFunc = document.getElementById('tab-functions');
const panelScope = document.getElementById('panel-scope');
const panelFunc = document.getElementById('panel-functions');
const scopeStage = document.getElementById('scope-stage');
const funcStage = document.getElementById('func-stage');
const funcFormStrip = document.getElementById('func-form-strip');

const initialJsState = loadState();
const savedJsScope = initialJsState.modules.jsScope || {};
const savedJsFunc = initialJsState.modules.jsFunc || {};

let reelsLeft = 3;
let scopeMode = savedJsScope.mode || 'predict';
let predictIdx = savedJsScope.predictIdx || 0;
let predictLevelFilter = 'all';
let mapIdx = savedJsScope.mapIdx || 0;
let typeIdx = savedJsScope.typeIdx || 0;
let courtIdx = savedJsScope.courtIdx || 0;
let funcIdx = savedJsFunc.funcIdx || 0;

function updateReelsUi() {
  const host = document.getElementById('js-reels');
  if (host) host.innerHTML = renderReels(reelsLeft);
}
updateReelsUi();

// Render var/let/const comparison table
(function renderComparisonTable() {
  const tbl = document.getElementById('var-let-const-table');
  tbl.innerHTML = `
    <thead>
      <tr>
        <th>Keyword</th>
        <th>Scope</th>
        <th>Hoisting</th>
        <th>Redeclare</th>
        <th>Reassign</th>
        <th>TDZ</th>
        <th>window property</th>
      </tr>
    </thead>
    <tbody>
      ${jsConcepts.varLetConst.map((row) => `
        <tr>
          <td><code>${escapeHtml(row.keyword)}</code></td>
          <td>${escapeHtml(row.scope)}</td>
          <td>${escapeHtml(row.hoisting)}</td>
          <td>${escapeHtml(row.redeclare)}</td>
          <td>${escapeHtml(row.reassign)}</td>
          <td>${escapeHtml(row.tdz)}</td>
          <td>${escapeHtml(row.windowProp)}</td>
        </tr>
      `).join('')}
    </tbody>
  `;
})();

// Tab switching
function activateTab(tabName) {
  const isFunc = tabName === 'functions';
  tabScope.classList.toggle('active', !isFunc);
  tabFunc.classList.toggle('active', isFunc);
  tabScope.setAttribute('aria-selected', String(!isFunc));
  tabFunc.setAttribute('aria-selected', String(isFunc));
  panelScope.hidden = isFunc;
  panelFunc.hidden = !isFunc;
  saveModuleProgress('jsFunc', { activeTab: tabName });
  if (isFunc) renderFunctionWorkshop();
}

tabScope.addEventListener('click', () => activateTab('scope'));
tabFunc.addEventListener('click', () => activateTab('functions'));

// Scope mode switching
function syncScopeModeTabs() {
  document.querySelectorAll('#scope-mode-strip .scene-tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.mode === scopeMode);
  });
}
syncScopeModeTabs();

document.getElementById('scope-mode-strip').querySelectorAll('.scene-tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    scopeMode = btn.dataset.mode;
    syncScopeModeTabs();
    saveModuleProgress('jsScope', { mode: scopeMode });
    renderScopeMode();
  });
});

function highlightLogLines(code) {
  return String(code)
    .split(/(?<=;|\})\s*/g)
    .filter(Boolean)
    .map((part) => {
      const esc = escapeHtml(part);
      return part.includes('console.log') ? `<span class="code-line-log">${esc}</span>` : `<span>${esc} </span>`;
    })
    .join('');
}

function renderScopeMode() {
  if (scopeMode === 'predict') renderPredictTake();
  else if (scopeMode === 'map') renderScopeMap();
  else if (scopeMode === 'type') renderTypeScope();
  else if (scopeMode === 'race') renderLoopRace();
  else if (scopeMode === 'court') renderConstCourt();
}

// 1. PREDICT THE TAKE
function renderPredictTake() {
  const state = loadState();
  const pool = predictLevelFilter === 'all'
    ? scopeData.predictChallenges
    : scopeData.predictChallenges.filter((c) => String(c.level) === predictLevelFilter);

  if (predictIdx >= pool.length) predictIdx = 0;
  const ch = pool[predictIdx];
  const isSolved = state.modules.jsScope.solvedIds.includes(ch.id);
  let takes = 0;
  let hintsUsed = 0;

  scopeStage.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.75rem;margin-bottom:0.85rem;">
      <div>
        <span class="badge-chip gold">LEVEL ${ch.level} · ${ch.mode.toUpperCase()} MODE</span>
        ${isSolved ? '<span class="badge-chip ok">✓ Solved</span>' : ''}
        <h2 class="cinema-title" style="margin:0.3rem 0 0;font-size:1.55rem;">Predict the Take (${predictIdx + 1} / ${pool.length})</h2>
      </div>
      <div style="display:flex;gap:0.45rem;align-items:center;flex-wrap:wrap;">
        <label for="predict-lvl" class="muted" style="font-size:0.84rem;">Level:</label>
        <select id="predict-lvl">
          <option value="all" ${predictLevelFilter === 'all' ? 'selected' : ''}>All (35)</option>
          <option value="1" ${predictLevelFilter === '1' ? 'selected' : ''}>Level 1 (Beginner)</option>
          <option value="2" ${predictLevelFilter === '2' ? 'selected' : ''}>Level 2 (Intermediate)</option>
          <option value="3" ${predictLevelFilter === '3' ? 'selected' : ''}>Level 3 (Tricky)</option>
        </select>
        <button type="button" class="btn" id="predict-prev">← Prev</button>
        <button type="button" class="btn" id="predict-next">Next →</button>
      </div>
    </div>

    <div class="code-listing" aria-label="JavaScript listing">${highlightLogLines(ch.code)}</div>

    <div style="margin-top:1rem;">
      <label for="predict-input" style="display:block;font-weight:600;margin-bottom:0.35rem;">
        What prints (or what error name is thrown, e.g. <code>ReferenceError</code>)?
      </label>
      <div style="display:flex;flex-wrap:wrap;gap:0.5rem;">
        <input type="text" id="predict-input" class="code-input" style="flex:1;min-width:220px;" placeholder="e.g. 2 1  or  undefined  or  ReferenceError">
        <button type="button" class="btn btn-primary clapper-btn" id="predict-check-btn">Action! Run in Sandbox</button>
        <button type="button" class="btn" id="predict-hint-btn">Director's Note (-5 XP)</button>
        <button type="button" class="btn" id="predict-reveal-btn">Reveal Answer</button>
      </div>
    </div>

    <div id="predict-hint-box" class="directors-note" hidden style="margin-top:0.8rem;"></div>
    <div id="predict-feedback" style="margin-top:0.85rem;" aria-live="polite"></div>
  `;

  document.getElementById('predict-lvl').addEventListener('change', (e) => {
    predictLevelFilter = e.target.value;
    predictIdx = 0;
    renderPredictTake();
  });
  document.getElementById('predict-prev').addEventListener('click', () => {
    predictIdx = (predictIdx - 1 + pool.length) % pool.length;
    saveModuleProgress('jsScope', { predictIdx });
    renderPredictTake();
  });
  document.getElementById('predict-next').addEventListener('click', () => {
    predictIdx = (predictIdx + 1) % pool.length;
    saveModuleProgress('jsScope', { predictIdx });
    renderPredictTake();
  });

  document.getElementById('predict-reveal-btn').addEventListener('click', () => {
    const box = document.getElementById('predict-hint-box');
    const target = [...(ch.expected || []), ...(ch.expectedError ? [ch.expectedError] : [])].join(' ');
    hintsUsed = 3;
    box.hidden = false;
    box.innerHTML = `<strong>Director's Cut (Answer):</strong> <code>${escapeHtml(target)}</code> — ${escapeHtml(ch.explanation)}`;
  });

  document.getElementById('predict-hint-btn').addEventListener('click', () => {
    const box = document.getElementById('predict-hint-box');
    if (hintsUsed >= 3) {
      box.hidden = false;
      box.textContent = "Director's Note: Maximum 3 hints used for this challenge (no extra XP charged).";
      return;
    }
    if (!spendHintXP(5).ok) {
      box.hidden = false;
      box.textContent = "Director's Note: Need 5 XP to unlock a hint.";
      return;
    }
    hintsUsed++;
    box.hidden = false;
    const target = [...(ch.expected || []), ...(ch.expectedError ? [ch.expectedError] : [])].join(' ');
    if (hintsUsed === 1) {
      const errType = ch.expectedError ? ch.expectedError.split(':')[0] : null;
      box.innerHTML = errType
        ? `<strong>Hint 1/3:</strong> This snippet throws a <code>${escapeHtml(errType)}</code> — check scoping, TDZ, or const rules.`
        : `<strong>Hint 1/3:</strong> This runs without throwing and prints ${ch.expected.length} value(s) — trace each <code>console.log</code> step by step.`;
    } else if (hintsUsed === 2) {
      box.innerHTML = `<strong>Hint 2/3:</strong> Starts with <code>${escapeHtml(target.slice(0, Math.min(4, target.length)))}...</code> — ${escapeHtml(ch.explanation.split(',')[0])}.`;
    } else {
      box.innerHTML = `<strong>Hint 3/3 (Reveal):</strong> Output is <code>${escapeHtml(target)}</code>.`;
    }
  });

  document.getElementById('predict-check-btn').addEventListener('click', async () => {
    const guess = document.getElementById('predict-input').value;
    const fb = document.getElementById('predict-feedback');
    if (!guess.trim()) {
      fb.innerHTML = `<div class="feedback-banner warn">Type your prediction first!</div>`;
      return;
    }
    takes++;
    const result = await runInSandbox(ch.code, { mode: ch.mode, asyncWaitMs: ch.asyncWaitMs || 0 });
    const actualFormatted = formatRuntimeResult(result) || '(no output)';
    const dataMatches = matchesExpectedPrediction(guess, ch.expected || [], ch.expectedError || null);
    const runtimeMatches = matchesExpectedPrediction(guess, result.logs || [], result.error || null);

    if (dataMatches && runtimeMatches) {
      playSuccess();
      const { earned } = awardXP({ firstTake: takes === 1, usedHint: hintsUsed > 0 });
      recordJsSolve('scope', ch.id);
      triggerSuccessEffects(scopeStage);
      fb.innerHTML = `
        <div class="feedback-banner ok">
          <strong>✓ Spot on! (+${earned} XP)</strong>
          <div>Sandbox output: <code>${escapeHtml(actualFormatted)}</code></div>
          <p style="margin:0.4rem 0 0;">${escapeHtml(ch.explanation)}</p>
        </div>
      `;
    } else {
      playFail();
      triggerShake(scopeStage);
      reelsLeft = Math.max(0, reelsLeft - 1);
      updateReelsUi();
      fb.innerHTML = `
        <div class="feedback-banner bad">
          <strong>✗ Not quite!</strong> Sandbox actually produced: <code>${escapeHtml(actualFormatted)}</code>
          ${takes >= 2 ? `<p style="margin:0.4rem 0 0;"><strong>Director's Cut:</strong> ${escapeHtml(ch.explanation)}</p>` : `<p class="muted" style="margin:0.35rem 0 0;">Try again or adjust your prediction.</p>`}
        </div>
      `;
      if (reelsLeft === 0) {
        reelsLeft = 3;
        updateReelsUi();
        fb.innerHTML += `<p class="badge-chip warn" style="margin-top:0.5rem;">Reels replenished — reshuffling challenge!</p>`;
      }
    }
  });
}

// 2. SCOPE MAP
function renderScopeMap() {
  const ch = scopeData.scopeMapChallenges[mapIdx % scopeData.scopeMapChallenges.length];
  const placed = {}; // varName -> 'global'|'function'|'block'
  let selectedVar = null;
  let activeLogId = ch.logs[0].id;
  const logAccessGuesses = {}; // logId -> Set(varNames)
  for (const l of ch.logs) logAccessGuesses[l.id] = new Set();

  function draw() {
    const activeLog = ch.logs.find((l) => l.id === activeLogId);
    const scopeOrder = { global: 0, function: 1, block: 2 };
    const activeDepth = scopeOrder[activeLog.scope];
    const lensReachable = ch.variables.filter((v) => {
      const p = placed[v.name];
      return p && scopeOrder[p] <= activeDepth;
    }).map((v) => v.name);

    const renderVarPill = (v) => {
      const isSel = selectedVar === v.name;
      const inLens = lensReachable.includes(v.name);
      return `<button type="button" class="tile-chip ${isSel ? 'selected' : ''}" draggable="true" data-var="${escapeHtml(v.name)}" style="${inLens ? 'box-shadow:0 0 10px rgba(53,194,181,0.5);' : ''}">${escapeHtml(v.kind)} ${escapeHtml(v.name)}</button>`;
    };

    const unplaced = ch.variables.filter((v) => !placed[v.name]);
    const inScope = (s) => ch.variables.filter((v) => placed[v.name] === s);

    scopeStage.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:0.75rem;flex-wrap:wrap;margin-bottom:0.85rem;">
        <div>
          <span class="badge-chip gold">SCOPE MAP</span>
          <h2 class="cinema-title" style="margin:0.3rem 0 0;font-size:1.55rem;">${escapeHtml(ch.title)}</h2>
        </div>
        <button type="button" class="btn" id="switch-map-btn">Switch Map (${mapIdx + 1}/${scopeData.scopeMapChallenges.length})</button>
      </div>
      <p class="muted" style="margin-top:0;">Step 1: Drag (or tap then click box) each variable into the scope where it actually lives. Step 2: Select a <code>console.log</code> line and toggle which variables are accessible there — watch the Scope Lens glow!</p>
      <div class="two-col">
        <div>
          <pre class="code-listing">${ch.code.map((line, i) => `<div ${line.includes('console.log') ? 'class="code-line-log"' : ''}>${i + 1}. ${escapeHtml(line)}</div>`).join('')}</pre>
          <p class="muted" style="font-size:0.84rem;margin:0.65rem 0 0.3rem;">Unplaced variables:</p>
          <div class="chip-rack" id="unplaced-vars">${unplaced.map(renderVarPill).join('') || '<span class="muted">All variables placed!</span>'}</div>
        </div>
        <div>
          <div class="scope-box global ${activeDepth >= 0 ? 'lens-lit' : ''}" data-drop-scope="global">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong style="color:var(--beam-500);">Global Scope</strong>
              <button type="button" class="btn place-btn" data-scope="global" style="min-height:36px;padding:0.2rem 0.6rem;font-size:0.8rem;">Place Here</button>
            </div>
            <div class="chip-rack" style="margin-top:0.4rem;">${inScope('global').map(renderVarPill).join('')}</div>
            <div class="scope-box function ${activeDepth >= 1 ? 'lens-lit' : ''}" data-drop-scope="function">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <strong style="color:var(--gold-500);">Function Scope</strong>
                <button type="button" class="btn place-btn" data-scope="function" style="min-height:36px;padding:0.2rem 0.6rem;font-size:0.8rem;">Place Here</button>
              </div>
              <div class="chip-rack" style="margin-top:0.4rem;">${inScope('function').map(renderVarPill).join('')}</div>
              <div class="scope-box block ${activeDepth >= 2 ? 'lens-lit' : ''}" data-drop-scope="block">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <strong style="color:var(--velvet-500);">Block Scope ({ })</strong>
                  <button type="button" class="btn place-btn" data-scope="block" style="min-height:36px;padding:0.2rem 0.6rem;font-size:0.8rem;">Place Here</button>
                </div>
                <div class="chip-rack" style="margin-top:0.4rem;">${inScope('block').map(renderVarPill).join('')}</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="card" style="margin-top:1rem;background:var(--ink-900);">
        <strong>Step 2 — Scope Lens &amp; Accessibility Check</strong>
        <div class="scene-strip" style="margin:0.6rem 0;">
          ${ch.logs.map((l) => `<button type="button" class="scene-tab ${l.id === activeLogId ? 'active' : ''}" data-log-id="${l.id}">${escapeHtml(l.label)}</button>`).join('')}
        </div>
        <p class="muted" style="font-size:0.86rem;margin:0 0 0.5rem;">Scope Lens highlights reachable boxes above. Mark which variables are accessible at <strong>${escapeHtml(activeLog.label)}</strong>:</p>
        <div style="display:flex;flex-wrap:wrap;gap:0.5rem;">
          ${ch.variables.map((v) => {
            const on = logAccessGuesses[activeLogId].has(v.name);
            return `<button type="button" class="btn ${on ? 'btn-beam' : ''}" data-access-var="${escapeHtml(v.name)}">${on ? '✓ Accessible: ' : 'Not marked: '}<code>${escapeHtml(v.name)}</code></button>`;
          }).join('')}
        </div>
        <div style="margin-top:0.85rem;">
          <button type="button" class="btn btn-primary clapper-btn" id="check-map-btn">Cut! Check Scope Map</button>
        </div>
        <div id="map-feedback" style="margin-top:0.75rem;" aria-live="polite"></div>
      </div>
    `;

    scopeStage.querySelector('#switch-map-btn').addEventListener('click', () => {
      mapIdx = (mapIdx + 1) % scopeData.scopeMapChallenges.length;
      saveModuleProgress('jsScope', { mapIdx });
      renderScopeMap();
    });

    scopeStage.querySelectorAll('[data-var]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedVar = selectedVar === btn.dataset.var ? null : btn.dataset.var;
        draw();
      });
      btn.addEventListener('dragstart', (ev) => {
        ev.dataTransfer.setData('text/plain', btn.dataset.var);
      });
    });

    scopeStage.querySelectorAll('.place-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!selectedVar) return;
        placed[selectedVar] = btn.dataset.scope;
        selectedVar = null;
        playClap();
        draw();
      });
    });

    scopeStage.querySelectorAll('[data-drop-scope]').forEach((box) => {
      box.addEventListener('dragover', (ev) => ev.preventDefault());
      box.addEventListener('drop', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const name = ev.dataTransfer.getData('text/plain');
        if (name) {
          placed[name] = box.dataset.dropScope;
          selectedVar = null;
          playClap();
          draw();
        }
      });
    });

    scopeStage.querySelectorAll('[data-log-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeLogId = btn.dataset.logId;
        draw();
      });
    });

    scopeStage.querySelectorAll('[data-access-var]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const vName = btn.dataset.accessVar;
        const set = logAccessGuesses[activeLogId];
        if (set.has(vName)) set.delete(vName);
        else set.add(vName);
        draw();
      });
    });

    scopeStage.querySelector('#check-map-btn').addEventListener('click', () => {
      const fb = scopeStage.querySelector('#map-feedback');
      const errs = [];
      for (const v of ch.variables) {
        if (placed[v.name] !== v.scope) {
          errs.push(`"${v.kind} ${v.name}" belongs in ${v.scope} scope (var ignores block scope!).`);
        }
      }
      for (const l of ch.logs) {
        const expected = new Set(l.accessible);
        const actual = logAccessGuesses[l.id];
        const same = expected.size === actual.size && [...expected].every((x) => actual.has(x));
        if (!same) errs.push(`Accessibility at ${l.label} should be: ${l.accessible.join(', ')}.`);
      }
      if (errs.length === 0) {
        playSuccess();
        const { earned } = awardXP({ firstTake: true });
        triggerSuccessEffects(scopeStage);
        fb.innerHTML = `<div class="feedback-banner ok"><strong>✓ Scope Map mastered! (+${earned} XP)</strong></div>`;
      } else {
        playFail();
        triggerShake(scopeStage);
        fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ Check these details:</strong><ul style="margin:0.35rem 0 0;padding-left:1.2rem;">${errs.map((e) => `<li>${escapeHtml(e)}</li>`).join('')}</ul></div>`;
      }
    });
  }
  draw();
}

// 3. TYPE THE SCOPE
function renderTypeScope() {
  const task = scopeData.typeScopeTasks[typeIdx % scopeData.typeScopeTasks.length];
  let wrongTries = 0;

  scopeStage.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:0.75rem;flex-wrap:wrap;margin-bottom:0.85rem;">
      <div>
        <span class="badge-chip gold">TYPE THE SCOPE (${typeIdx + 1} / ${scopeData.typeScopeTasks.length})</span>
        <h2 class="cinema-title" style="margin:0.3rem 0 0;font-size:1.55rem;">${escapeHtml(task.title)}</h2>
      </div>
      <div style="display:flex;gap:0.45rem;">
        <button type="button" class="btn" id="ts-prev">← Prev</button>
        <button type="button" class="btn" id="ts-next">Next →</button>
      </div>
    </div>
    <p style="font-weight:600;margin-top:0;">${escapeHtml(task.prompt)}</p>
    <textarea id="ts-editor" class="code-input" rows="6" style="width:100%;" spellcheck="false" placeholder="// Write JavaScript here and test in sandbox..."></textarea>
    <div style="display:flex;flex-wrap:wrap;gap:0.5rem;margin-top:0.65rem;">
      <button type="button" class="btn btn-primary clapper-btn" id="ts-run-btn">Action! Test &amp; Verify</button>
      <button type="button" class="btn" id="ts-hint-btn">Director's Note (-5 XP)</button>
    </div>
    <div id="ts-hint-box" class="directors-note" hidden style="margin-top:0.75rem;"></div>
    <div id="ts-output" class="code-listing" style="margin-top:0.75rem;min-height:48px;">Sandbox output will appear here.</div>
    <div id="ts-feedback" style="margin-top:0.75rem;" aria-live="polite"></div>
  `;

  document.getElementById('ts-prev').addEventListener('click', () => {
    typeIdx = (typeIdx - 1 + scopeData.typeScopeTasks.length) % scopeData.typeScopeTasks.length;
    saveModuleProgress('jsScope', { typeIdx });
    renderTypeScope();
  });
  document.getElementById('ts-next').addEventListener('click', () => {
    typeIdx = (typeIdx + 1) % scopeData.typeScopeTasks.length;
    saveModuleProgress('jsScope', { typeIdx });
    renderTypeScope();
  });

  document.getElementById('ts-hint-btn').addEventListener('click', () => {
    const box = document.getElementById('ts-hint-box');
    if (!spendHintXP(5).ok) {
      box.hidden = false;
      box.textContent = "Need 5 XP for a hint.";
      return;
    }
    box.hidden = false;
    box.textContent = `Director's Note: Pattern to try — ${task.hint}`;
  });

  document.getElementById('ts-run-btn').addEventListener('click', async () => {
    const code = document.getElementById('ts-editor').value;
    const outBox = document.getElementById('ts-output');
    const fb = document.getElementById('ts-feedback');
    const sandboxResult = await runInSandbox(code, { mode: 'function' });
    outBox.textContent = formatRuntimeResult(sandboxResult) || '(no console output)';
    const check = validateTypeScope(code, task, sandboxResult);

    if (check.ok) {
      playSuccess();
      const { earned } = awardXP({ firstTake: wrongTries === 0 });
      triggerSuccessEffects(scopeStage);
      fb.innerHTML = `<div class="feedback-banner ok"><strong>✓ Verified! (+${earned} XP)</strong> ${escapeHtml(check.suggestion)}</div>`;
    } else {
      wrongTries++;
      playFail();
      triggerShake(scopeStage);
      fb.innerHTML = `
        <div class="feedback-banner bad">
          <strong>✗ Not yet:</strong>
          <ul style="margin:0.35rem 0 0;padding-left:1.2rem;">
            ${check.issues.map((i) => `<li>${escapeHtml(i.message)}</li>`).join('')}
          </ul>
          ${wrongTries >= 2 ? `<p style="margin:0.5rem 0 0;"><strong>Director's Cut:</strong> <code>${escapeHtml(task.hint)}</code></p>` : ''}
        </div>
      `;
    }
  });
}

// 4. LOOP RACE
function renderLoopRace() {
  scopeStage.innerHTML = `
    <span class="badge-chip gold">LOOP RACE</span>
    <h2 class="cinema-title" style="margin:0.3rem 0 0.5rem;font-size:1.55rem;">var i vs let i Closure Race</h2>
    <p class="muted" style="margin-top:0;">Predict what each loop logs when three <code>setTimeout</code> callbacks fire, then start the race to watch the closures in action!</p>
    <div class="two-col">
      <div class="card" style="background:var(--ink-900);">
        <strong>Track A: <code>var i</code></strong>
        <pre class="code-listing" style="margin:0.5rem 0;">for (var i = 0; i &lt; 3; i++) {\n  setTimeout(() =&gt; console.log(i), 0);\n}</pre>
        <label for="race-var-guess" class="muted" style="font-size:0.84rem;">Predicted output:</label>
        <input id="race-var-guess" type="text" class="code-input" style="width:100%;margin-top:0.25rem;" placeholder="e.g. 3 3 3">
      </div>
      <div class="card" style="background:var(--ink-900);">
        <strong>Track B: <code>let i</code></strong>
        <pre class="code-listing" style="margin:0.5rem 0;">for (let i = 0; i &lt; 3; i++) {\n  setTimeout(() =&gt; console.log(i), 0);\n}</pre>
        <label for="race-let-guess" class="muted" style="font-size:0.84rem;">Predicted output:</label>
        <input id="race-let-guess" type="text" class="code-input" style="width:100%;margin-top:0.25rem;" placeholder="e.g. 0 1 2">
      </div>
    </div>

    <div style="margin-top:1rem;">
      <button type="button" class="btn btn-primary clapper-btn" id="start-race-btn">Action! Start Loop Race</button>
    </div>

    <div id="race-visual" style="margin-top:1rem;">
      <div class="race-lane"><span>var #0</span><div class="race-track"><div class="race-runner" id="r-var-0">i = ?</div></div><span id="o-var-0" class="mono"></span></div>
      <div class="race-lane"><span>var #1</span><div class="race-track"><div class="race-runner" id="r-var-1">i = ?</div></div><span id="o-var-1" class="mono"></span></div>
      <div class="race-lane"><span>var #2</span><div class="race-track"><div class="race-runner" id="r-var-2">i = ?</div></div><span id="o-var-2" class="mono"></span></div>
      <hr style="border:0;border-top:1px dashed var(--ink-600);margin:0.75rem 0;">
      <div class="race-lane"><span>let #0</span><div class="race-track"><div class="race-runner" id="r-let-0" style="background:var(--beam-500);">i = ?</div></div><span id="o-let-0" class="mono"></span></div>
      <div class="race-lane"><span>let #1</span><div class="race-track"><div class="race-runner" id="r-let-1" style="background:var(--beam-500);">i = ?</div></div><span id="o-let-1" class="mono"></span></div>
      <div class="race-lane"><span>let #2</span><div class="race-track"><div class="race-runner" id="r-let-2" style="background:var(--beam-500);">i = ?</div></div><span id="o-let-2" class="mono"></span></div>
    </div>
    <div id="race-feedback" style="margin-top:0.85rem;" aria-live="polite"></div>
  `;

  document.getElementById('start-race-btn').addEventListener('click', async () => {
    const varGuess = document.getElementById('race-var-guess').value;
    const letGuess = document.getElementById('race-let-guess').value;
    const [varRes, letRes] = await Promise.all([
      runInSandbox('for (var i = 0; i < 3; i++) { setTimeout(() => console.log(i), 0); }', { asyncWaitMs: 60 }),
      runInSandbox('for (let i = 0; i < 3; i++) { setTimeout(() => console.log(i), 0); }', { asyncWaitMs: 60 })
    ]);

    for (let k = 0; k < 3; k++) {
      const rv = document.getElementById(`r-var-${k}`);
      const rl = document.getElementById(`r-let-${k}`);
      rv.style.left = 'calc(100% - 70px)';
      rl.style.left = 'calc(100% - 70px)';
      rv.textContent = `i = ${varRes.logs[k]}`;
      rl.textContent = `i = ${letRes.logs[k]}`;
      document.getElementById(`o-var-${k}`).textContent = varRes.logs[k];
      document.getElementById(`o-let-${k}`).textContent = letRes.logs[k];
    }

    const okVar = matchesExpectedPrediction(varGuess, varRes.logs);
    const okLet = matchesExpectedPrediction(letGuess, letRes.logs);
    const fb = document.getElementById('race-feedback');
    if (okVar && okLet) {
      playSuccess();
      const { earned } = awardXP({ firstTake: true });
      fb.innerHTML = `<div class="feedback-banner ok"><strong>✓ Photo finish! (+${earned} XP)</strong> <code>var</code> shares one binding (3, 3, 3); <code>let</code> creates a fresh per-iteration binding (0, 1, 2).</div>`;
    } else {
      playClap();
      fb.innerHTML = `<div class="feedback-banner warn"><strong>Sandbox results:</strong> Track A (<code>var</code>) logged <code>${varRes.logs.join(', ')}</code>; Track B (<code>let</code>) logged <code>${letRes.logs.join(', ')}</code>. Try predicting both accurately to claim XP!</div>`;
    }
  });
}

// 5. CONST COURT
function renderConstCourt() {
  const c = scopeData.constCourtCases[courtIdx % scopeData.constCourtCases.length];
  scopeStage.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:0.75rem;flex-wrap:wrap;margin-bottom:0.85rem;">
      <div>
        <span class="badge-chip gold">CONST COURT (${courtIdx + 1} / ${scopeData.constCourtCases.length})</span>
        <h2 class="cinema-title" style="margin:0.3rem 0 0;font-size:1.55rem;">Is This Statement Allowed?</h2>
      </div>
      <div style="display:flex;gap:0.45rem;">
        <button type="button" class="btn" id="cc-prev">← Prev</button>
        <button type="button" class="btn" id="cc-next">Next →</button>
      </div>
    </div>
    <pre class="code-listing">${escapeHtml(c.code)}</pre>
    <div style="display:flex;flex-wrap:wrap;gap:0.65rem;margin-top:0.85rem;">
      <button type="button" class="btn btn-beam" id="cc-allow">✓ Allowed (Runs cleanly)</button>
      <button type="button" class="btn btn-primary" id="cc-throw">✗ Throws Error</button>
    </div>
    <div id="cc-feedback" style="margin-top:0.85rem;" aria-live="polite"></div>
  `;

  document.getElementById('cc-prev').addEventListener('click', () => {
    courtIdx = (courtIdx - 1 + scopeData.constCourtCases.length) % scopeData.constCourtCases.length;
    saveModuleProgress('jsScope', { courtIdx });
    renderConstCourt();
  });
  document.getElementById('cc-next').addEventListener('click', () => {
    courtIdx = (courtIdx + 1) % scopeData.constCourtCases.length;
    saveModuleProgress('jsScope', { courtIdx });
    renderConstCourt();
  });

  const ruleVerdict = async (guessAllowed) => {
    const res = await runInSandbox(c.code, { mode: 'function' });
    const actuallyAllowed = !res.error;
    const fb = document.getElementById('cc-feedback');
    if (guessAllowed === actuallyAllowed) {
      playSuccess();
      const { earned } = awardXP({ firstTake: true });
      fb.innerHTML = `<div class="feedback-banner ok"><strong>✓ Court agrees! (+${earned} XP)</strong> ${escapeHtml(c.reason)} ${res.error ? `(Sandbox: <code>${escapeHtml(res.error)}</code>)` : ''}</div>`;
    } else {
      playFail();
      fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ Overruled!</strong> ${escapeHtml(c.reason)} ${res.error ? `(Sandbox: <code>${escapeHtml(res.error)}</code>)` : ''}</div>`;
    }
  };

  document.getElementById('cc-allow').addEventListener('click', () => ruleVerdict(true));
  document.getElementById('cc-throw').addEventListener('click', () => ruleVerdict(false));
}

// FUNCTION WORKSHOP
function renderFuncStrip() {
  const state = loadState();
  const solved = state.modules.jsFunc.solvedIds || [];
  funcFormStrip.innerHTML = functionTemplates.map((tpl, idx) => {
    const done = solved.includes(tpl.id);
    return `<button type="button" class="scene-tab ${idx === funcIdx ? 'active' : ''}" data-fn-idx="${idx}">${done ? '✓ ' : ''}${escapeHtml(tpl.name)}</button>`;
  }).join('');

  funcFormStrip.querySelectorAll('.scene-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      funcIdx = Number(btn.dataset.fnIdx);
      saveModuleProgress('jsFunc', { funcIdx });
      renderFunctionWorkshop();
    });
  });
}

function renderFunctionWorkshop() {
  renderFuncStrip();
  const tpl = functionTemplates[funcIdx];
  let wrongCount = 0;

  funcStage.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.75rem;margin-bottom:0.75rem;">
      <div>
        <span class="badge-chip gold">FUNCTION WORKSHOP · ${funcIdx + 1} / ${functionTemplates.length}</span>
        <h2 class="cinema-title" style="margin:0.3rem 0 0;font-size:1.75rem;">${escapeHtml(tpl.name)}</h2>
      </div>
      <div style="display:flex;gap:0.45rem;">
        <button type="button" class="btn" id="fn-prev">← Prev</button>
        <button type="button" class="btn" id="fn-next">Next →</button>
      </div>
    </div>
    <p style="margin-top:0;">${escapeHtml(tpl.definition)}</p>
    <div class="two-col" style="margin-bottom:1rem;">
      <div>
        <p class="muted" style="margin:0 0 0.3rem;font-size:0.84rem;">Syntax Template</p>
        <pre class="code-listing" style="margin:0;"><code>${escapeHtml(tpl.syntax)}</code></pre>
      </div>
      <div>
        <p class="muted" style="margin:0 0 0.3rem;font-size:0.84rem;">Worked Example</p>
        <pre class="code-listing" style="margin:0;"><code>${escapeHtml(tpl.example)}</code></pre>
      </div>
    </div>

    <div class="feedback-banner warn" style="margin-bottom:0.9rem;">
      <strong>Task:</strong> ${escapeHtml(tpl.task)}
      <div class="muted" style="font-size:0.86rem;margin-top:0.25rem;">🎬 Film idea: ${escapeHtml(tpl.filmTheme)}</div>
    </div>

    <label for="fn-editor" class="muted" style="display:block;font-size:0.85rem;margin-bottom:0.35rem;">Write your unique function + test call with <code>console.log(...)</code></label>
    <textarea id="fn-editor" class="code-input" rows="7" style="width:100%;" spellcheck="false" placeholder="// Write your own cinema-themed function and call it..."></textarea>

    <div style="display:flex;flex-wrap:wrap;gap:0.5rem;margin-top:0.65rem;">
      <button type="button" class="btn btn-primary clapper-btn" id="fn-verify-btn">Action! Verify AST &amp; Output</button>
      <button type="button" class="btn btn-beam" id="fn-test-btn">Test Call (Sandbox Only)</button>
      <button type="button" class="btn" id="fn-hint-btn">Director's Note (-5 XP)</button>
    </div>

    <div id="fn-hint-box" class="directors-note" hidden style="margin-top:0.75rem;"></div>
    <div id="fn-console" class="code-listing" style="margin-top:0.75rem;min-height:48px;">Console output will appear here.</div>
    <div id="fn-feedback" style="margin-top:0.75rem;" aria-live="polite"></div>
    <div id="fn-solution" class="card" style="margin-top:0.85rem;border-color:var(--gold-500);" hidden></div>
  `;

  document.getElementById('fn-prev').addEventListener('click', () => {
    funcIdx = (funcIdx - 1 + functionTemplates.length) % functionTemplates.length;
    saveModuleProgress('jsFunc', { funcIdx });
    renderFunctionWorkshop();
  });
  document.getElementById('fn-next').addEventListener('click', () => {
    funcIdx = (funcIdx + 1) % functionTemplates.length;
    saveModuleProgress('jsFunc', { funcIdx });
    renderFunctionWorkshop();
  });

  document.getElementById('fn-hint-btn').addEventListener('click', () => {
    const box = document.getElementById('fn-hint-box');
    if (!spendHintXP(5).ok) {
      box.hidden = false;
      box.textContent = "Need 5 XP for a hint.";
      return;
    }
    box.hidden = false;
    box.textContent = `Director's Note: ${tpl.filmTheme} Remember to use a brand-new function name and log your output!`;
  });

  document.getElementById('fn-test-btn').addEventListener('click', async () => {
    const code = document.getElementById('fn-editor').value;
    const res = await runInSandbox(code, { mode: 'function', asyncWaitMs: tpl.checks?.asyncWaitMs || 0 });
    document.getElementById('fn-console').textContent = formatRuntimeResult(res) || '(no console output)';
  });

  document.getElementById('fn-verify-btn').addEventListener('click', async () => {
    const code = document.getElementById('fn-editor').value;
    const res = await runInSandbox(code, { mode: 'function', asyncWaitMs: tpl.checks?.asyncWaitMs || 0 });
    document.getElementById('fn-console').textContent = formatRuntimeResult(res) || '(no console output)';
    const check = validateFunctionWorkshop(code, tpl, res);
    const fb = document.getElementById('fn-feedback');

    if (check.ok) {
      playPremiere();
      const { earned } = awardXP({ firstTake: wrongCount === 0, bonus: 5 });
      recordJsSolve('func', tpl.id);
      renderFuncStrip();
      triggerSuccessEffects(funcStage);
      fb.innerHTML = `<div class="feedback-banner ok"><strong>🎬 Premiere passed! (+${earned} XP)</strong> ${escapeHtml(check.suggestion)}</div>`;
    } else {
      wrongCount++;
      playFail();
      triggerShake(funcStage);
      fb.innerHTML = `
        <div class="feedback-banner bad">
          <strong>✗ Needs revision:</strong>
          <ul style="margin:0.35rem 0 0;padding-left:1.2rem;">
            ${check.issues.map((i) => `<li>${escapeHtml(i.message)} <span class="muted">(${escapeHtml(i.tip)})</span></li>`).join('')}
          </ul>
        </div>
      `;
      if (wrongCount >= 2) {
        const sol = document.getElementById('fn-solution');
        sol.hidden = false;
        sol.innerHTML = `
          <strong style="color:var(--gold-500);">🎬 Director's Cut — One Model Solution</strong>
          <pre class="code-listing" style="margin:0.5rem 0 0;"><code>${escapeHtml(tpl.modelSolution)}</code></pre>
        `;
      }
    }
  });
}

const TRACK_MODULE_KEYS = {
  scope: 'jsScope',
  functions: 'jsFunc',
  popups: 'jsPopups',
  events: 'jsEvents',
  dom: 'jsDom',
  core: 'jsCore',
  browser: 'jsBrowser'
};

function renderCurriculumMap() {
  const strip = document.getElementById('js-curriculum-strip');
  if (!strip) return;
  const st = loadState();
  strip.innerHTML = jsTracks.map((track) => {
    const mod = st.modules?.[TRACK_MODULE_KEYS[track.id]];
    const solvedCount = mod?.solvedIds?.length || mod?.completedIds?.length || 0;
    const isCurrent = track.id === 'scope' || track.id === 'functions';
    const tick = solvedCount > 0 ? '✓ ' : '';
    const progressLabel = solvedCount > 0 ? `${solvedCount} done` : 'Start';
    return `<a href="${escapeHtml(track.href)}" class="scene-tab${isCurrent ? ' active' : ''}" data-track-id="${escapeHtml(track.id)}" style="text-decoration:none;display:inline-flex;align-items:center;gap:0.4rem;">
      <span>${tick}${escapeHtml(track.title)}</span>
      <span class="badge-chip" style="font-size:0.7rem;padding:0.1rem 0.4rem;">${escapeHtml(progressLabel)}</span>
    </a>`;
  }).join('');
  strip.querySelectorAll('a[data-track-id="scope"], a[data-track-id="functions"]').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      activateTab(link.dataset.trackId === 'functions' ? 'functions' : 'scope');
      renderCurriculumMap();
    });
  });
}

renderCurriculumMap();
renderScopeMode();
renderFuncStrip();
if (window.location.hash === '#functions' || savedJsFunc.activeTab === 'functions') {
  activateTab('functions');
}
