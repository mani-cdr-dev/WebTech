import popupsData from '../data/popupChallenges.json' with { type: 'json' };
import jsTracks from '../data/jsTracks.json' with { type: 'json' };
import { replayAudienceDialogs } from '../lib/domVisualiser.js';
import { checkAstRules } from '../lib/jsCheck.js';
import { formatRuntimeResult, matchesExpectedPrediction, runStageInSandbox } from '../lib/sandbox.js';
import { awardTrackXP, loadState, recordJsSolve, saveModuleProgress, spendHintXP } from '../lib/state.js';
import { playFail, playPremiere, playSuccess } from '../lib/sfx.js';
import { escapeHtml, initShell, renderReels, showPersistentSuccess, shuffle, triggerShake, triggerSuccessEffects } from '../lib/ui.js';

initShell('js-popups');

const stage = document.getElementById('pop-stage');
const sceneStrip = document.getElementById('pop-scene-strip');
const modeStrip = document.getElementById('pop-mode-strip');

const saved = loadState().modules.jsPopups || {};
let currentScene = saved.scene || 1;
let currentMode = saved.mode || 'predict';
let predictIdx = saved.idx || 0;
let bugIdx = 0;
let reelsLeft = 3;

function renderCurriculumStrip() {
  const host = document.getElementById('js-curriculum-strip');
  if (!host) return;
  const s = loadState();
  host.innerHTML = jsTracks.map((t) => {
    const isCurrent = t.id === 'popups';
    const done = t.id === 'scope' ? s.modules.jsScope.solvedIds.length : t.id === 'functions' ? s.modules.jsFunc.solvedIds.length : (s.modules[`js${t.id[0].toUpperCase()}${t.id.slice(1)}`]?.solvedIds?.length || 0);
    return `<a href="${escapeHtml(t.href)}" class="scene-tab ${isCurrent ? 'active' : ''}" style="text-decoration:none;">${escapeHtml(t.title)} ${done ? `✓ ${done}` : ''}</a>`;
  }).join('');
}

function updateReelsUi() {
  const host = document.getElementById('pop-reels');
  if (host) host.innerHTML = renderReels(reelsLeft);
}

function renderSceneStrip() {
  sceneStrip.innerHTML = popupsData.scenes.map((sc) =>
    `<button type="button" class="scene-tab ${sc.id === currentScene ? 'active' : ''}" data-scene="${sc.id}">${escapeHtml(sc.title)}</button>`
  ).join('');
  sceneStrip.querySelectorAll('.scene-tab').forEach((b) => {
    b.addEventListener('click', () => {
      currentScene = Number(b.dataset.scene);
      predictIdx = 0;
      saveModuleProgress('jsPopups', { scene: currentScene, idx: 0 });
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
    saveModuleProgress('jsPopups', { mode: currentMode });
    syncModeTabs();
    renderMode();
  });
});

function formatAudienceBadge(entry) {
  if (typeof entry === 'boolean') return entry ? 'Confirm: OK' : 'Confirm: Cancel';
  if ('confirm' in entry) return entry.confirm ? 'Confirm: OK' : 'Confirm: Cancel';
  if (entry.cancel === true || entry.prompt === null) return 'Prompt: Cancel (null)';
  if (entry.ok === true) return 'Prompt: OK (keep default)';
  if ('prompt' in entry) return entry.prompt === '' ? 'Prompt: OK (empty "")' : `Prompt: "${entry.prompt}"`;
  return JSON.stringify(entry);
}

function renderMode() {
  syncModeTabs();
  renderCurriculumStrip();
  if (currentMode === 'predict') renderPredictMode();
  else if (currentMode === 'lab') renderAudienceLab(popupsData.audienceLabs[0]);
  else if (currentMode === 'dialog') renderDialogBuilder();
  else if (currentMode === 'match') renderMatchMode();
  else if (currentMode === 'bug') renderBugReel();
  else if (currentMode === 'boss') renderAudienceLab(popupsData.audienceLabs[1]);
}

function renderPredictMode() {
  const scenePool = popupsData.predictChallenges.filter((c) => c.mode === 'predict' && c.scene === currentScene);
  const pool = scenePool.length > 0 ? scenePool : popupsData.predictChallenges.filter((c) => c.mode === 'predict');
  if (predictIdx >= pool.length) predictIdx = 0;
  const ch = pool[predictIdx];
  const isSolved = loadState().modules.jsPopups.solvedIds.includes(ch.id);
  let hintsUsed = 0;
  let takes = 0;

  stage.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.75rem;margin-bottom:0.85rem;">
      <div>
        <span class="badge-chip gold">PREDICT THE AUDIENCE · SCENE ${ch.scene} (${predictIdx + 1}/${pool.length})</span>
        ${isSolved ? '<span class="badge-chip ok">✓ Solved</span>' : ''}
        <h2 class="cinema-title" style="margin:0.35rem 0 0;font-size:1.65rem;">${escapeHtml(ch.title)}</h2>
      </div>
      <div style="display:flex;gap:0.45rem;">
        <button type="button" class="btn" id="pop-prev">← Prev</button>
        <button type="button" class="btn" id="pop-next">Next →</button>
      </div>
    </div>

    <p style="margin-top:0;font-weight:600;">${escapeHtml(ch.prompt)}</p>
    <pre class="mono" style="background:var(--ink-950);border:1px solid var(--ink-600);border-radius:6px;padding:0.85rem;overflow-x:auto;"><code>${escapeHtml(ch.starterCode)}</code></pre>

    <div style="display:flex;flex-wrap:wrap;gap:0.45rem;align-items:center;margin:0.75rem 0;">
      <span class="muted" style="font-size:0.85rem;">Audience Script:</span>
      ${ch.audience.length ? ch.audience.map((a, i) => `<span class="badge-chip gold">#${i + 1} ${escapeHtml(formatAudienceBadge(a))}</span>`).join('') : '<span class="badge-chip">No user input needed</span>'}
    </div>

    <div style="display:flex;flex-wrap:wrap;gap:0.5rem;margin-top:0.75rem;">
      <input type="text" id="pop-guess" class="code-input" style="flex:1;min-width:220px;" placeholder="Type console output or alert message...">
      <button type="button" class="btn btn-primary clapper-btn" id="pop-run">Action! Run in Sandbox</button>
      <button type="button" class="btn" id="pop-hint">Director's Note (-5 XP)</button>
      <button type="button" class="btn" id="pop-reveal">Reveal Answer</button>
    </div>

    <div id="pop-hint-box" class="directors-note" hidden style="margin-top:0.75rem;"></div>
    <div id="pop-fb" style="margin-top:0.85rem;" aria-live="polite"></div>
    <div id="pop-replay-host" style="margin-top:0.85rem;"></div>
  `;

  const goNext = () => {
    predictIdx = (predictIdx + 1) % pool.length;
    saveModuleProgress('jsPopups', { idx: predictIdx });
    renderPredictMode();
  };

  document.getElementById('pop-prev').addEventListener('click', () => {
    predictIdx = (predictIdx - 1 + pool.length) % pool.length;
    saveModuleProgress('jsPopups', { idx: predictIdx });
    renderPredictMode();
  });
  document.getElementById('pop-next').addEventListener('click', goNext);

  const hintBox = document.getElementById('pop-hint-box');
  document.getElementById('pop-hint').addEventListener('click', () => {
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

  document.getElementById('pop-reveal').addEventListener('click', () => {
    hintsUsed = 3;
    hintBox.hidden = false;
    const expectedText = ch.expect.logs?.length ? ch.expect.logs.join(' ') : (ch.expect.calls?.map((c) => c.message).filter(Boolean).join(' ') || ch.hints[2]);
    hintBox.innerHTML = `<strong>Director's Cut (Answer):</strong> <code>${escapeHtml(expectedText)}</code> — ${escapeHtml(ch.explanation)}`;
  });

  document.getElementById('pop-run').addEventListener('click', async () => {
    const guess = document.getElementById('pop-guess').value;
    const fb = document.getElementById('pop-fb');
    if (!guess.trim()) {
      fb.innerHTML = `<div class="feedback-banner warn">Type your prediction first!</div>`;
      return;
    }
    takes++;
    const res = await runStageInSandbox({
      fixtureHtml: ch.fixtureHtml || '',
      code: ch.starterCode,
      audience: ch.audience || []
    });

    replayAudienceDialogs(document.getElementById('pop-replay-host'), res.calls);

    const expectedLogs = ch.expect.logs || [];
    const alertMessages = (res.calls || []).filter((c) => c.fn === 'alert' && c.message).map((c) => c.message);
    const effectiveOutput = expectedLogs.length > 0 ? res.logs : alertMessages;
    const expTarget = expectedLogs.length > 0 ? expectedLogs : (ch.expect.calls || []).map((c) => c.message).filter(Boolean);

    const ok = matchesExpectedPrediction(guess, expTarget, ch.expect.error) &&
      matchesExpectedPrediction(guess, effectiveOutput, res.error);

    if (ok) {
      playSuccess();
      const { earned } = awardTrackXP('popupsXp', { firstTake: takes === 1, usedHint: hintsUsed > 0 });
      recordJsSolve('jsPopups', ch.id);
      renderCurriculumStrip();
      triggerSuccessEffects(stage);
      showPersistentSuccess(fb, `<strong>✓ Spot on! (+${earned} XP)</strong> ${escapeHtml(ch.explanation)}`, {
        buttonLabel: 'Close & Next Take →',
        onClose: goNext
      });
    } else {
      playFail();
      triggerShake(stage);
      reelsLeft = Math.max(0, reelsLeft - 1);
      updateReelsUi();
      fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ Not quite!</strong> Sandbox output: <code>${escapeHtml(formatRuntimeResult({ logs: effectiveOutput, error: res.error }) || '(none)')}</code></div>`;
      if (reelsLeft === 0) {
        reelsLeft = 3;
        updateReelsUi();
      }
    }
  });
}

function renderAudienceLab(lab) {
  let queue = [...lab.defaultAudience];
  let wrongCount = 0;

  function draw() {
    stage.innerHTML = `
      <span class="badge-chip gold">${lab.id === 'lab-boss' ? 'BOSS · TICKET COUNTER' : 'SCRIPTED AUDIENCE LAB'}</span>
      <h2 class="cinema-title" style="margin:0.35rem 0 0.25rem;font-size:1.65rem;">${escapeHtml(lab.title)}</h2>
      <p style="margin-top:0;">${escapeHtml(lab.prompt)}</p>

      <div class="card" style="background:var(--ink-900);margin-bottom:0.85rem;">
        <strong style="font-size:0.9rem;">Configure Scripted Audience Queue:</strong>
        <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin:0.5rem 0;">
          <input type="text" id="aud-prompt-val" placeholder="Prompt text (e.g. 3 or Vasu)" style="min-width:190px;">
          <button type="button" class="btn" id="aud-add-prompt">+ Prompt OK</button>
          <button type="button" class="btn" id="aud-add-cancel">+ Prompt Cancel (null)</button>
          <button type="button" class="btn" id="aud-add-ok">+ Confirm OK</button>
          <button type="button" class="btn" id="aud-add-no">+ Confirm Cancel</button>
          <button type="button" class="btn" id="aud-clear-q">Clear Queue</button>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:0.4rem;">
          ${queue.map((item, i) => `<span class="badge-chip gold">#${i + 1} ${escapeHtml(formatAudienceBadge(item))}</span>`).join('') || '<span class="muted">Queue is empty (will throw AudienceExhausted if confirm/prompt called).</span>'}
        </div>
      </div>

      <label for="lab-pop-code" class="muted" style="display:block;font-size:0.85rem;margin-bottom:0.3rem;">Your JavaScript:</label>
      <textarea id="lab-pop-code" class="code-input" rows="8" style="width:100%;" spellcheck="false">${escapeHtml(lab.starterCode)}</textarea>
      <div style="display:flex;flex-wrap:wrap;gap:0.5rem;margin-top:0.65rem;">
        <button type="button" class="btn btn-primary clapper-btn" id="lab-pop-run">Action! Run With Audience</button>
        <button type="button" class="btn" id="lab-pop-reset">Reset Starter</button>
      </div>
      <div id="lab-pop-console" class="mono" style="margin-top:0.75rem;background:var(--ink-950);border:1px solid var(--ink-600);padding:0.7rem;border-radius:6px;">Console output appears here.</div>
      <div id="lab-pop-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
      <div id="lab-pop-dialogs" style="margin-top:0.75rem;"></div>
    `;

    document.getElementById('aud-add-prompt').addEventListener('click', () => {
      const val = document.getElementById('aud-prompt-val').value;
      queue.push({ prompt: val });
      draw();
    });
    document.getElementById('aud-add-cancel').addEventListener('click', () => { queue.push({ prompt: null }); draw(); });
    document.getElementById('aud-add-ok').addEventListener('click', () => { queue.push({ confirm: true }); draw(); });
    document.getElementById('aud-add-no').addEventListener('click', () => { queue.push({ confirm: false }); draw(); });
    document.getElementById('aud-clear-q').addEventListener('click', () => { queue = []; draw(); });
    document.getElementById('lab-pop-reset').addEventListener('click', () => { queue = [...lab.defaultAudience]; draw(); });

    document.getElementById('lab-pop-run').addEventListener('click', async () => {
      const code = document.getElementById('lab-pop-code').value;
      const res = await runStageInSandbox({
        fixtureHtml: lab.fixtureHtml || '',
        code,
        audience: queue
      });
      document.getElementById('lab-pop-console').textContent = formatRuntimeResult(res) || '(no console output)';
      replayAudienceDialogs(document.getElementById('lab-pop-dialogs'), res.calls);

      const callTypes = res.calls.map((c) => c.fn);
      const hasFlow = lab.expectedFlow.every((fn) => callTypes.includes(fn));
      const fb = document.getElementById('lab-pop-fb');

      if (!res.error && hasFlow) {
        playPremiere();
        const { earned } = awardTrackXP('popupsXp', { firstTake: wrongCount === 0, bonus: 10 });
        recordJsSolve('jsPopups', lab.id);
        renderCurriculumStrip();
        triggerSuccessEffects(stage);
        showPersistentSuccess(fb, `<strong>🎬 Audience flow verified! (+${earned} XP)</strong> Recorded calls: <code>${escapeHtml(callTypes.join(' → '))}</code>.`, {
          buttonLabel: 'Close',
          onClose: () => { fb.innerHTML = ''; }
        });
      } else {
        wrongCount++;
        playFail();
        triggerShake(stage);
        fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ Check your flow:</strong> ${res.error ? escapeHtml(res.error) : `Expected calls including ${lab.expectedFlow.join(' → ')} (got ${callTypes.join(' → ') || 'none'}).`}</div>`;
      }
    });
  }
  draw();
}

function renderDialogBuilder() {
  const ch = popupsData.predictChallenges.find((c) => c.id === 'pop-12');
  stage.innerHTML = `
    <span class="badge-chip gold">DIALOG BUILDER · STAGE MODE</span>
    <h2 class="cinema-title" style="margin:0.35rem 0 0.25rem;font-size:1.65rem;">${escapeHtml(ch.title)}</h2>
    <p style="margin-top:0;">${escapeHtml(ch.prompt)}</p>
    <pre class="mono" style="background:var(--ink-950);border:1px solid var(--ink-600);border-radius:6px;padding:0.75rem;overflow-x:auto;"><code>${escapeHtml(ch.fixtureHtml)}</code></pre>
    <textarea id="dlg-code" class="code-input" rows="6" style="width:100%;" spellcheck="false">const d = document.getElementById('d');
document.getElementById('open').addEventListener('click', () => d.showModal());
d.addEventListener('close', () => console.log(d.returnValue));</textarea>
    <div style="display:flex;gap:0.5rem;margin-top:0.65rem;flex-wrap:wrap;">
      <button type="button" class="btn btn-primary clapper-btn" id="dlg-run">Action! Test &lt;dialog&gt; in Stage</button>
      <button type="button" class="btn" id="dlg-reveal">Reveal Model Code</button>
    </div>
    <div id="dlg-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
  `;

  document.getElementById('dlg-reveal').addEventListener('click', () => {
    document.getElementById('dlg-fb').innerHTML = `<div class="directors-note"><code>${escapeHtml(ch.hints[2])}</code> — ${escapeHtml(ch.explanation)}</div>`;
  });

  document.getElementById('dlg-run').addEventListener('click', async () => {
    const code = document.getElementById('dlg-code').value;
    const astCheck = checkAstRules(code, ch.ast);
    const res = await runStageInSandbox({
      fixtureHtml: ch.fixtureHtml,
      code,
      steps: ch.steps,
      asyncWaitMs: 60
    });
    const fb = document.getElementById('dlg-fb');
    if (astCheck.ok && !res.error && res.logs.includes('yes')) {
      playSuccess();
      const { earned } = awardTrackXP('popupsXp', { firstTake: true });
      recordJsSolve('jsPopups', ch.id);
      renderCurriculumStrip();
      triggerSuccessEffects(stage);
      showPersistentSuccess(fb, `<strong>✓ &lt;dialog&gt; returnValue logged ("yes")! (+${earned} XP)</strong> ${escapeHtml(ch.explanation)}`, {
        buttonLabel: 'Close',
        onClose: () => { fb.innerHTML = ''; }
      });
    } else {
      playFail();
      const issueMsg = !astCheck.ok ? astCheck.issues[0].message : (res.error || `Expected log "yes", got "${res.logs.join(', ')}"`);
      fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ ${escapeHtml(issueMsg)}</strong></div>`;
    }
  });
}

function renderMatchMode() {
  const items = popupsData.definitions.slice(0, 6);
  const shuffledDefs = shuffle(items);
  let pickedName = null;
  const matched = new Set();

  function draw() {
    const leftCount = items.length - matched.size;
    stage.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.75rem;">
        <span class="badge-chip gold">MATCH · POP-UP ↔ RETURN VALUE</span>
        <span class="badge-chip ${leftCount === 0 ? 'ok' : 'gold'}">Still needed: ${leftCount} / ${items.length}</span>
      </div>
      <p style="margin-top:0;font-weight:600;">Select a pop-up / API on the left, then select its return value &amp; purpose on the right:</p>
      <div class="two-col">
        <div style="display:grid;gap:0.5rem;">
          ${items.map((it) => `<button type="button" class="btn ${pickedName === it.name ? 'btn-beam' : ''} ${matched.has(it.name) ? 'btn-gold' : ''}" data-mname="${escapeHtml(it.name)}" ${matched.has(it.name) ? 'disabled' : ''}><code>${escapeHtml(it.name)}</code></button>`).join('')}
        </div>
        <div style="display:grid;gap:0.5rem;">
          ${shuffledDefs.map((it) => `<button type="button" class="btn" style="text-align:left;justify-content:flex-start;" data-mval="${escapeHtml(it.name)}" ${matched.has(it.name) ? 'disabled' : ''}><span><strong>${escapeHtml(it.returns)}</strong> — ${escapeHtml(it.purpose)}</span></button>`).join('')}
        </div>
      </div>
      <div id="pop-match-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
    `;
    stage.querySelectorAll('[data-mname]').forEach((b) => b.addEventListener('click', () => { pickedName = b.dataset.mname; draw(); }));
    stage.querySelectorAll('[data-mval]').forEach((b) => b.addEventListener('click', () => {
      if (!pickedName) return;
      if (b.dataset.mval === pickedName) {
        matched.add(pickedName);
        pickedName = null;
        playSuccess();
        if (matched.size === items.length) {
          const { earned } = awardTrackXP('popupsXp', { firstTake: true });
          triggerSuccessEffects(stage);
          showPersistentSuccess(document.getElementById('pop-match-fb'), `<strong>✓ All Pop-ups matched! (+${earned} XP)</strong>`, {
            buttonLabel: 'Close & Shuffle Again',
            onClose: renderMatchMode
          });
        } else {
          draw();
        }
      } else {
        pickedName = null;
        playFail();
        document.getElementById('pop-match-fb').innerHTML = `<div class="feedback-banner bad"><strong>✗ Mismatch!</strong> Check what that pop-up returns.</div>`;
      }
    }));
  }
  draw();
}

function renderBugReel() {
  const list = popupsData.bugReels;
  const bug = list[bugIdx % list.length];
  stage.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.75rem;">
      <div>
        <span class="badge-chip gold">BUG REEL (${bugIdx + 1}/${list.length})</span>
        <h2 class="cinema-title" style="margin:0.3rem 0 0;font-size:1.55rem;">${escapeHtml(bug.title)}</h2>
      </div>
      <div style="display:flex;gap:0.45rem;">
        <button type="button" class="btn" id="bug-prev">← Prev</button>
        <button type="button" class="btn" id="bug-next">Next →</button>
      </div>
    </div>
    <p class="muted" style="margin-top:0;">Fix the bug below so it runs cleanly in the sandbox with the audience script:</p>
    <textarea id="bug-pop-code" class="code-input" rows="4" style="width:100%;" spellcheck="false">${escapeHtml(bug.broken)}</textarea>
    <div style="display:flex;gap:0.5rem;margin-top:0.65rem;flex-wrap:wrap;">
      <button type="button" class="btn btn-primary clapper-btn" id="bug-pop-check">Action! Test Fix</button>
      <button type="button" class="btn" id="bug-pop-reveal">Reveal Fix</button>
    </div>
    <div id="bug-pop-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
  `;

  document.getElementById('bug-prev').addEventListener('click', () => { bugIdx = (bugIdx - 1 + list.length) % list.length; renderBugReel(); });
  document.getElementById('bug-next').addEventListener('click', () => { bugIdx = (bugIdx + 1) % list.length; renderBugReel(); });
  document.getElementById('bug-pop-reveal').addEventListener('click', () => {
    document.getElementById('bug-pop-fb').innerHTML = `<div class="directors-note"><code>${escapeHtml(bug.fix)}</code> — ${escapeHtml(bug.explanation)}</div>`;
  });

  document.getElementById('bug-pop-check').addEventListener('click', async () => {
    const code = document.getElementById('bug-pop-code').value;
    const res = await runStageInSandbox({ code, audience: bug.check.audience });
    const fb = document.getElementById('bug-pop-fb');
    if (!res.error && JSON.stringify(res.logs) === JSON.stringify(bug.check.expectedLogs)) {
      playSuccess();
      const { earned } = awardTrackXP('popupsXp', { firstTake: true });
      recordJsSolve('jsPopups', bug.id);
      renderCurriculumStrip();
      triggerSuccessEffects(stage);
      showPersistentSuccess(fb, `<strong>✓ Bug fixed! (+${earned} XP)</strong> ${escapeHtml(bug.explanation)}`, {
        buttonLabel: 'Close & Next Bug →',
        onClose: () => { bugIdx = (bugIdx + 1) % list.length; renderBugReel(); }
      });
    } else {
      playFail();
      fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ Still buggy:</strong> ${escapeHtml(res.error || `Expected ${JSON.stringify(bug.check.expectedLogs)}, got ${JSON.stringify(res.logs)}`)}</div>`;
    }
  });
}

updateReelsUi();
renderSceneStrip();
renderMode();
