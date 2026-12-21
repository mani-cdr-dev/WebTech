import eventCatalog from '../data/eventCatalog.json' with { type: 'json' };
import eventData from '../data/eventChallenges.json' with { type: 'json' };
import jsTracks from '../data/jsTracks.json' with { type: 'json' };
import { renderEventFlowVisualiser } from '../lib/eventVisualiser.js';
import { domEquals } from '../lib/htmlCheck.js';
import { checkAstRules } from '../lib/jsCheck.js';
import { formatRuntimeResult, matchesExpectedPrediction, runStageInSandbox } from '../lib/sandbox.js';
import { awardTrackXP, grantBadge, loadState, recordJsSolve, saveModuleProgress, spendHintXP } from '../lib/state.js';
import { playClap, playFail, playPremiere, playSuccess } from '../lib/sfx.js';
import { escapeHtml, initShell, renderReels, showPersistentSuccess, shuffle, triggerShake, triggerSuccessEffects } from '../lib/ui.js';

initShell('js-events');

const stage = document.getElementById('ev-stage');
const sceneStrip = document.getElementById('ev-scene-strip');
const modeStrip = document.getElementById('ev-mode-strip');

const saved = loadState().modules.jsEvents || {};
let currentScene = saved.scene || 1;
let currentMode = saved.mode || 'predict';
let predictIdx = saved.idx || 0;
let labIdx = 0;
let bugIdx = 0;
let reelsLeft = 3;

function renderCurriculumStrip() {
  const host = document.getElementById('js-curriculum-strip');
  if (!host) return;
  const s = loadState();
  host.innerHTML = jsTracks.map((t) => {
    const isCurrent = t.id === 'events';
    const done = t.id === 'scope' ? s.modules.jsScope.solvedIds.length : t.id === 'functions' ? s.modules.jsFunc.solvedIds.length : (s.modules[`js${t.id[0].toUpperCase()}${t.id.slice(1)}`]?.solvedIds?.length || 0);
    return `<a href="${escapeHtml(t.href)}" class="scene-tab ${isCurrent ? 'active' : ''}" style="text-decoration:none;">${escapeHtml(t.title)} ${done ? `✓ ${done}` : ''}</a>`;
  }).join('');
}

function updateReelsUi() {
  const host = document.getElementById('ev-reels');
  if (host) host.innerHTML = renderReels(reelsLeft);
}

function renderSceneStrip() {
  sceneStrip.innerHTML = eventData.scenes.map((sc) =>
    `<button type="button" class="scene-tab ${sc.id === currentScene ? 'active' : ''}" data-scene="${sc.id}">${escapeHtml(sc.title)}</button>`
  ).join('');
  sceneStrip.querySelectorAll('.scene-tab').forEach((b) => {
    b.addEventListener('click', () => {
      currentScene = Number(b.dataset.scene);
      saveModuleProgress('jsEvents', { scene: currentScene });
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
    saveModuleProgress('jsEvents', { mode: currentMode });
    syncModeTabs();
    renderMode();
  });
});

function renderMode() {
  syncModeTabs();
  renderCurriculumStrip();
  if (currentMode === 'predict') renderPredictMode();
  else if (currentMode === 'flow') renderEventFlowTheatre();
  else if (currentMode === 'scramble') renderEventScramble();
  else if (currentMode === 'sorter') renderEventSorter();
  else if (currentMode === 'match') renderTriggerMatch();
  else if (currentMode === 'lab') renderStageLab();
  else if (currentMode === 'bug') renderBugReel();
}

function renderPredictMode() {
  const pool = eventData.predictChallenges;
  if (predictIdx >= pool.length) predictIdx = 0;
  const ch = pool[predictIdx];
  const isSolved = loadState().modules.jsEvents.solvedIds.includes(ch.id);
  let hintsUsed = 0;
  let takes = 0;

  stage.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.75rem;margin-bottom:0.85rem;">
      <div>
        <span class="badge-chip gold">PREDICT EVENTS (${predictIdx + 1}/${pool.length}) · SCENE ${ch.scene}</span>
        ${ch.needsBrowser ? '<span class="badge-chip warn">Live Browser Behaviour</span>' : ''}
        ${isSolved ? '<span class="badge-chip ok">✓ Solved</span>' : ''}
        <h2 class="cinema-title" style="margin:0.35rem 0 0;font-size:1.65rem;">${escapeHtml(ch.title)}</h2>
      </div>
      <div style="display:flex;gap:0.45rem;">
        <button type="button" class="btn" id="ev-prev">← Prev</button>
        <button type="button" class="btn" id="ev-next">Next →</button>
      </div>
    </div>

    <p style="margin-top:0;font-weight:600;">${escapeHtml(ch.prompt)}</p>
    ${ch.fixtureHtml ? `<div class="muted mono" style="font-size:0.82rem;margin-bottom:0.4rem;">Fixture: <code>${escapeHtml(ch.fixtureHtml)}</code></div>` : ''}
    <pre class="mono" style="background:var(--ink-950);border:1px solid var(--ink-600);border-radius:6px;padding:0.85rem;overflow-x:auto;"><code>${escapeHtml(ch.starterCode)}</code></pre>
    ${ch.steps?.length ? `<p class="muted" style="font-size:0.84rem;">Stage harness steps: <code>${escapeHtml(ch.steps.map((s) => `${s.do}(${s.target})`).join(' → '))}</code> (synthetic events have <code>isTrusted: false</code>)</p>` : ''}

    <div style="display:flex;flex-wrap:wrap;gap:0.5rem;margin-top:0.75rem;">
      <input type="text" id="ev-guess" class="code-input" style="flex:1;min-width:220px;" placeholder="Type expected logs in order (e.g. btn inner outer)...">
      <button type="button" class="btn btn-primary clapper-btn" id="ev-run">Action! Run in Stage</button>
      <button type="button" class="btn" id="ev-hint">Director's Note (-5 XP)</button>
      <button type="button" class="btn" id="ev-reveal">Reveal Answer</button>
    </div>

    <div id="ev-hint-box" class="directors-note" hidden style="margin-top:0.75rem;"></div>
    <div id="ev-fb" style="margin-top:0.85rem;" aria-live="polite"></div>
  `;

  const goNext = () => {
    predictIdx = (predictIdx + 1) % pool.length;
    saveModuleProgress('jsEvents', { idx: predictIdx });
    renderPredictMode();
  };

  document.getElementById('ev-prev').addEventListener('click', () => {
    predictIdx = (predictIdx - 1 + pool.length) % pool.length;
    saveModuleProgress('jsEvents', { idx: predictIdx });
    renderPredictMode();
  });
  document.getElementById('ev-next').addEventListener('click', goNext);

  const hintBox = document.getElementById('ev-hint-box');
  document.getElementById('ev-hint').addEventListener('click', () => {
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

  document.getElementById('ev-reveal').addEventListener('click', () => {
    hintsUsed = 3;
    hintBox.hidden = false;
    hintBox.innerHTML = `<strong>Director's Cut (Answer):</strong> <code>${escapeHtml((ch.expect.logs || []).join(' ') || '(no output)')}</code> — ${escapeHtml(ch.explanation)}`;
  });

  document.getElementById('ev-run').addEventListener('click', async () => {
    const guess = document.getElementById('ev-guess').value;
    const fb = document.getElementById('ev-fb');
    if (!guess.trim()) {
      fb.innerHTML = `<div class="feedback-banner warn">Type your prediction first!</div>`;
      return;
    }
    takes++;
    const res = await runStageInSandbox({
      fixtureHtml: ch.fixtureHtml || '',
      code: ch.starterCode,
      steps: ch.steps || [],
      asyncWaitMs: ch.asyncWaitMs || 30
    });

    const ok = matchesExpectedPrediction(guess, ch.expect.logs || [], ch.expect.error) &&
      matchesExpectedPrediction(guess, res.logs || [], res.error);

    if (ok) {
      playSuccess();
      const { earned } = awardTrackXP('eventsXp', { firstTake: takes === 1, usedHint: hintsUsed > 0 });
      recordJsSolve('jsEvents', ch.id);
      renderCurriculumStrip();
      triggerSuccessEffects(stage);
      showPersistentSuccess(fb, `<strong>✓ Exact sequence! (+${earned} XP)</strong> ${escapeHtml(ch.explanation)}`, {
        buttonLabel: 'Close & Next Take →',
        onClose: goNext
      });
    } else {
      playFail();
      triggerShake(stage);
      reelsLeft = Math.max(0, reelsLeft - 1);
      updateReelsUi();
      fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ Not quite!</strong> Stage logged: <code>${escapeHtml(formatRuntimeResult(res) || '(nothing)')}</code></div>`;
      if (reelsLeft === 0) { reelsLeft = 3; updateReelsUi(); }
    }
  });
}

function renderEventFlowTheatre() {
  const opts = {
    stageCapture: false,
    screenCapture: false,
    seatCapture: false,
    stopAt: 'none',
    onceBtn: false
  };

  function draw() {
    stage.innerHTML = `
      <span class="badge-chip gold">EVENT FLOW THEATRE · CAPTURE ▸ TARGET ▸ BUBBLE</span>
      <h2 class="cinema-title" style="margin:0.35rem 0 0.25rem;font-size:1.65rem;">Stage ▸ Screen ▸ Seat ▸ Button</h2>
      <p class="muted" style="margin-top:0;">Toggle capture per layer, optionally stopPropagation, predict the log order, then click <strong>Roll Film!</strong> to run it in the sandbox and watch the ripple.</p>

      <div class="two-col">
        <div>
          <div class="card" style="background:var(--ink-900);display:grid;gap:0.55rem;">
            <label style="display:flex;align-items:center;gap:0.5rem;"><input type="checkbox" id="ft-stage-cap" ${opts.stageCapture ? 'checked' : ''}> <code>#stage</code> uses <code>{ capture: true }</code></label>
            <label style="display:flex;align-items:center;gap:0.5rem;"><input type="checkbox" id="ft-screen-cap" ${opts.screenCapture ? 'checked' : ''}> <code>#screen</code> uses <code>{ capture: true }</code></label>
            <label style="display:flex;align-items:center;gap:0.5rem;"><input type="checkbox" id="ft-seat-cap" ${opts.seatCapture ? 'checked' : ''}> <code>#seat</code> uses <code>{ capture: true }</code></label>
            <label style="display:flex;align-items:center;gap:0.5rem;"><input type="checkbox" id="ft-once" ${opts.onceBtn ? 'checked' : ''}> <code>#btn</code> uses <code>{ once: true }</code> (clicks twice!)</label>
            <div>
              <label for="ft-stop" class="muted" style="font-size:0.85rem;">Call <code>e.stopPropagation()</code> at:</label>
              <select id="ft-stop" style="width:100%;margin-top:0.25rem;">
                <option value="none" ${opts.stopAt === 'none' ? 'selected' : ''}>None</option>
                <option value="stage" ${opts.stopAt === 'stage' ? 'selected' : ''}>#stage</option>
                <option value="screen" ${opts.stopAt === 'screen' ? 'selected' : ''}>#screen</option>
                <option value="seat" ${opts.stopAt === 'seat' ? 'selected' : ''}>#seat</option>
                <option value="btn" ${opts.stopAt === 'btn' ? 'selected' : ''}>#btn</option>
              </select>
            </div>
            <div>
              <label for="ft-guess" class="muted" style="font-size:0.85rem;">Predict the exact log order (space-separated):</label>
              <input id="ft-guess" type="text" class="code-input" style="width:100%;margin-top:0.25rem;" placeholder="e.g. btn seat screen stage">
            </div>
            <button type="button" class="btn btn-primary clapper-btn" id="ft-roll">🎬 Roll Film! Run &amp; Animate</button>
          </div>
        </div>
        <div>
          <div id="ft-visual"></div>
        </div>
      </div>
      <div id="ft-fb" style="margin-top:0.85rem;" aria-live="polite"></div>
    `;

    renderEventFlowVisualiser(document.getElementById('ft-visual'));

    document.getElementById('ft-stage-cap').addEventListener('change', (e) => { opts.stageCapture = e.target.checked; });
    document.getElementById('ft-screen-cap').addEventListener('change', (e) => { opts.screenCapture = e.target.checked; });
    document.getElementById('ft-seat-cap').addEventListener('change', (e) => { opts.seatCapture = e.target.checked; });
    document.getElementById('ft-once').addEventListener('change', (e) => { opts.onceBtn = e.target.checked; });
    document.getElementById('ft-stop').addEventListener('change', (e) => { opts.stopAt = e.target.value; });

    document.getElementById('ft-roll').addEventListener('click', async () => {
      const fixtureHtml = `<div id='stage'><div id='screen'><div id='seat'><button id='btn'>Book</button></div></div></div>`;
      const stopLine = (id) => opts.stopAt === id ? 'e.stopPropagation(); ' : '';
      const code = `
        const logPhase = (id, e) => console.log(id + ':' + e.eventPhase);
        document.getElementById('stage').addEventListener('click', (e) => { ${stopLine('stage')}logPhase('stage', e); }, { capture: ${opts.stageCapture} });
        document.getElementById('screen').addEventListener('click', (e) => { ${stopLine('screen')}logPhase('screen', e); }, { capture: ${opts.screenCapture} });
        document.getElementById('seat').addEventListener('click', (e) => { ${stopLine('seat')}logPhase('seat', e); }, { capture: ${opts.seatCapture} });
        document.getElementById('btn').addEventListener('click', (e) => { ${stopLine('btn')}logPhase('btn', e); }, { once: ${opts.onceBtn} });
      `;
      const steps = opts.onceBtn
        ? [{ do: 'click', target: '#btn' }, { do: 'click', target: '#btn' }]
        : [{ do: 'click', target: '#btn' }];

      const res = await runStageInSandbox({ fixtureHtml, code, steps, asyncWaitMs: 30 });
      const trace = res.logs.map((line) => {
        const [node, phaseStr] = line.split(':');
        const phase = Number(phaseStr) || 2;
        const label = phase === 1 ? 'Capture' : phase === 2 ? 'Target' : 'Bubble';
        return { node, phase, label, log: node };
      });
      const pureNames = trace.map((t) => t.log);

      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const visHost = document.getElementById('ft-visual');
      if (reduced || trace.length === 0) {
        renderEventFlowVisualiser(visHost, { trace, activeIndex: trace.length - 1 });
      } else {
        for (let i = 0; i < trace.length; i++) {
          renderEventFlowVisualiser(visHost, { trace, activeIndex: i });
          await new Promise((r) => setTimeout(r, 340));
        }
      }

      const guess = document.getElementById('ft-guess').value;
      const fb = document.getElementById('ft-fb');
      if (guess.trim() && matchesExpectedPrediction(guess, pureNames)) {
        playPremiere();
        const { earned } = awardTrackXP('eventsXp', { firstTake: true });
        grantBadge('bubble-master');
        fb.innerHTML = `<div class="feedback-banner ok"><strong>✓ Bubble Master! (+${earned} XP)</strong> Real sandbox order: <code>${escapeHtml(pureNames.join(' → '))}</code></div>`;
      } else {
        fb.innerHTML = `<div class="feedback-banner warn"><strong>Sandbox rolled:</strong> <code>${escapeHtml(pureNames.join(' → ') || '(none)')}</code>. Predict this exact order and click Roll Film! to earn XP + the Bubble Master badge.</div>`;
      }
    });
  }
  draw();
}

function renderEventScramble() {
  const pool = shuffle(eventCatalog.events);
  let idx = 0;

  function loadItem() {
    const ev = pool[idx % pool.length];
    const tiles = shuffle(ev.name.split('')).map((ch, i) => ({ id: i, ch, used: false }));
    const built = [];

    function draw() {
      stage.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.75rem;">
          <span class="badge-chip gold">EVENT SCRAMBLE (${idx + 1}/${pool.length}) · ${escapeHtml(ev.category)}</span>
          <button type="button" class="btn" id="es-reveal">Reveal Answer</button>
        </div>
        <p style="font-weight:600;margin-top:0;">Trigger clue: ${escapeHtml(ev.trigger)}. <span class="muted">(${escapeHtml(ev.use)})</span></p>
        <div class="chip-rack">${built.map((b, i) => `<button type="button" class="tile-chip" data-rem="${i}">${escapeHtml(b.ch)}</button>`).join('') || '<span class="muted">Tap letters below to rebuild the event name...</span>'}</div>
        <div class="chip-rack" style="margin-top:0.65rem;">${tiles.filter((t) => !t.used).map((t) => `<button type="button" class="tile-chip" data-add="${t.id}">${escapeHtml(t.ch)}</button>`).join('')}</div>
        <div style="display:flex;gap:0.5rem;margin-top:0.85rem;">
          <button type="button" class="btn btn-primary clapper-btn" id="es-check">Cut! Check Event</button>
          <button type="button" class="btn" id="es-clear">Clear</button>
        </div>
        <div id="es-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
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
      document.getElementById('es-clear').addEventListener('click', () => {
        built.splice(0, built.length);
        tiles.forEach((t) => { t.used = false; });
        draw();
      });
      document.getElementById('es-reveal').addEventListener('click', () => {
        document.getElementById('es-fb').innerHTML = `<div class="directors-note">Answer: <code>${escapeHtml(ev.name)}</code> (bubbles: ${ev.bubbles ? 'Yes' : 'No'}, cancelable: ${ev.cancelable ? 'Yes' : 'No'})</div>`;
      });
      document.getElementById('es-check').addEventListener('click', () => {
        const guess = built.map((b) => b.ch).join('');
        const fb = document.getElementById('es-fb');
        if (guess === ev.name) {
          playSuccess();
          const { earned } = awardTrackXP('eventsXp', { firstTake: true });
          triggerSuccessEffects(stage);
          showPersistentSuccess(fb, `<strong>✓ ${escapeHtml(ev.name)} (+${earned} XP)</strong> Bubbles: ${ev.bubbles ? 'Yes' : 'No'} · Cancelable: ${ev.cancelable ? 'Yes' : 'No'}.`, {
            buttonLabel: 'Close & Next Event →',
            onClose: () => { idx++; loadItem(); }
          });
        } else {
          playFail();
          fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ Built "${escapeHtml(guess)}".</strong> Check the trigger clue and try again.</div>`;
        }
      });
    }
    draw();
  }
  loadItem();
}

function renderEventSorter() {
  const buckets = ['Mouse', 'Pointer', 'Touch', 'Keyboard', 'Form', 'Focus', 'Window/Document', 'Clipboard', 'Drag and Drop', 'Media', 'Animation'];
  const sample = shuffle(eventCatalog.events.filter((e) => buckets.includes(e.category))).slice(0, 8);
  const placed = {}; // eventName -> category
  let pickedEv = null;

  function draw() {
    const unplaced = sample.filter((e) => !placed[e.name]);
    stage.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.75rem;">
        <span class="badge-chip gold">EVENT SORTER · ${unplaced.length} LEFT TO PLACE</span>
        <button type="button" class="btn" id="sort-reset">New Round</button>
      </div>
      <p class="muted" style="margin-top:0;">Drag (or click an event chip then click its category bucket) to sort all 8 events:</p>
      <div class="chip-rack" id="sort-pool">
        ${unplaced.map((e) => `<button type="button" class="tile-chip ${pickedEv === e.name ? 'selected' : ''}" draggable="true" data-sev="${escapeHtml(e.name)}">${escapeHtml(e.name)}</button>`).join('') || '<span class="muted">All sorted! Click Cut! Check Sorter below.</span>'}
      </div>
      <div class="grid-posters" style="margin-top:0.85rem;grid-template-columns:repeat(auto-fit, minmax(175px, 1fr));">
        ${buckets.map((cat) => {
          const itemsIn = sample.filter((e) => placed[e.name] === cat);
          return `
            <div class="card" data-bucket="${escapeHtml(cat)}" style="padding:0.75rem;background:var(--ink-900);">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:0.35rem;margin-bottom:0.4rem;">
                <strong style="font-size:0.84rem;color:var(--gold-300);">${escapeHtml(cat)}</strong>
                <button type="button" class="btn place-bucket" data-cat="${escapeHtml(cat)}" style="min-height:32px;padding:0.15rem 0.45rem;font-size:0.76rem;">Drop</button>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:0.35rem;">
                ${itemsIn.map((e) => `<button type="button" class="wire-chip" data-unplace="${escapeHtml(e.name)}">${escapeHtml(e.name)} ✕</button>`).join('')}
              </div>
            </div>
          `;
        }).join('')}
      </div>
      <div style="margin-top:0.9rem;">
        <button type="button" class="btn btn-primary clapper-btn" id="sort-check">Cut! Check Sorter</button>
      </div>
      <div id="sort-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
    `;

    document.getElementById('sort-reset').addEventListener('click', renderEventSorter);
    stage.querySelectorAll('[data-sev]').forEach((b) => {
      b.addEventListener('click', () => { pickedEv = b.dataset.sev; draw(); });
      b.addEventListener('dragstart', (ev) => ev.dataTransfer.setData('text/plain', b.dataset.sev));
    });
    stage.querySelectorAll('[data-unplace]').forEach((b) => b.addEventListener('click', () => { delete placed[b.dataset.unplace]; draw(); }));
    stage.querySelectorAll('.place-bucket').forEach((b) => b.addEventListener('click', () => {
      if (!pickedEv) return;
      placed[pickedEv] = b.dataset.cat;
      pickedEv = null;
      playClap();
      draw();
    }));
    stage.querySelectorAll('[data-bucket]').forEach((box) => {
      box.addEventListener('dragover', (ev) => ev.preventDefault());
      box.addEventListener('drop', (ev) => {
        ev.preventDefault();
        const name = ev.dataTransfer.getData('text/plain');
        if (name) { placed[name] = box.dataset.bucket; pickedEv = null; playClap(); draw(); }
      });
    });

    document.getElementById('sort-check').addEventListener('click', () => {
      const wrong = sample.filter((e) => placed[e.name] !== e.category);
      const fb = document.getElementById('sort-fb');
      if (wrong.length === 0) {
        playSuccess();
        const { earned } = awardTrackXP('eventsXp', { firstTake: true });
        triggerSuccessEffects(stage);
        showPersistentSuccess(fb, `<strong>✓ All 8 events sorted accurately! (+${earned} XP)</strong>`, {
          buttonLabel: 'Close & New Round',
          onClose: renderEventSorter
        });
      } else {
        playFail();
        fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ ${wrong.length} event(s) misplaced or unplaced:</strong> ${wrong.map((w) => `<code>${escapeHtml(w.name)}</code> belongs in <strong>${escapeHtml(w.category)}</strong>`).join(', ')}</div>`;
      }
    });
  }
  draw();
}

function renderTriggerMatch() {
  const items = shuffle(eventCatalog.events).slice(0, 4);
  const triggers = shuffle(items);
  const uses = shuffle(items);
  const bubbleGuesses = {};
  let pickedEv = null;
  const matchedTrig = new Set();
  const matchedUse = new Set();

  function draw() {
    const doneCount = items.filter((e) => matchedTrig.has(e.name) && matchedUse.has(e.name) && bubbleGuesses[e.name] === e.bubbles).length;
    stage.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.75rem;">
        <span class="badge-chip gold">TRIGGER MATCH · Event ↔ Trigger ↔ Typical Use + Bubbles?</span>
        <span class="badge-chip ${doneCount === items.length ? 'ok' : 'gold'}">Completed: ${doneCount} / ${items.length}</span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(220px, 1fr));gap:0.75rem;">
        <div style="display:grid;gap:0.5rem;">
          <strong class="muted" style="font-size:0.82rem;">1. Event &amp; Bubbles?</strong>
          ${items.map((e) => `
            <div style="display:flex;gap:0.35rem;align-items:center;">
              <button type="button" class="btn ${pickedEv === e.name ? 'btn-beam' : ''}" style="flex:1;" data-tmev="${escapeHtml(e.name)}"><code>${escapeHtml(e.name)}</code></button>
              <button type="button" class="btn ${bubbleGuesses[e.name] === true ? 'btn-gold' : ''}" data-bub="${escapeHtml(e.name)}" data-val="true" style="min-height:40px;padding:0.2rem 0.5rem;font-size:0.78rem;">Bub:Y</button>
              <button type="button" class="btn ${bubbleGuesses[e.name] === false ? 'btn-gold' : ''}" data-bub="${escapeHtml(e.name)}" data-val="false" style="min-height:40px;padding:0.2rem 0.5rem;font-size:0.78rem;">Bub:N</button>
            </div>
          `).join('')}
        </div>
        <div style="display:grid;gap:0.5rem;">
          <strong class="muted" style="font-size:0.82rem;">2. What Triggers It</strong>
          ${triggers.map((e) => `<button type="button" class="btn ${matchedTrig.has(e.name) ? 'btn-gold' : ''}" style="text-align:left;justify-content:flex-start;" data-tmtrig="${escapeHtml(e.name)}" ${matchedTrig.has(e.name) ? 'disabled' : ''}>${escapeHtml(e.trigger)}</button>`).join('')}
        </div>
        <div style="display:grid;gap:0.5rem;">
          <strong class="muted" style="font-size:0.82rem;">3. Typical Use</strong>
          ${uses.map((e) => `<button type="button" class="btn ${matchedUse.has(e.name) ? 'btn-gold' : ''}" style="text-align:left;justify-content:flex-start;" data-tmuse="${escapeHtml(e.name)}" ${matchedUse.has(e.name) ? 'disabled' : ''}>${escapeHtml(e.use)}</button>`).join('')}
        </div>
      </div>
      <div id="tm-fb" style="margin-top:0.85rem;" aria-live="polite"></div>
    `;

    stage.querySelectorAll('[data-tmev]').forEach((b) => b.addEventListener('click', () => { pickedEv = b.dataset.tmev; draw(); }));
    stage.querySelectorAll('[data-bub]').forEach((b) => b.addEventListener('click', () => {
      const name = b.dataset.bub;
      const val = b.dataset.val === 'true';
      const ev = items.find((x) => x.name === name);
      if (ev && ev.bubbles === val) {
        bubbleGuesses[name] = val;
        playClap();
        checkComplete();
      } else {
        playFail();
        document.getElementById('tm-fb').innerHTML = `<div class="feedback-banner bad"><strong>✗ Check bubbles flag for <code>${escapeHtml(name)}</code>!</strong></div>`;
      }
    }));
    stage.querySelectorAll('[data-tmtrig]').forEach((b) => b.addEventListener('click', () => {
      if (!pickedEv) return;
      if (b.dataset.tmtrig === pickedEv) { matchedTrig.add(pickedEv); playClap(); checkComplete(); }
      else { playFail(); document.getElementById('tm-fb').innerHTML = `<div class="feedback-banner bad"><strong>✗ Mismatch on trigger for <code>${escapeHtml(pickedEv)}</code>.</strong></div>`; }
    }));
    stage.querySelectorAll('[data-tmuse]').forEach((b) => b.addEventListener('click', () => {
      if (!pickedEv) return;
      if (b.dataset.tmuse === pickedEv) { matchedUse.add(pickedEv); playClap(); checkComplete(); }
      else { playFail(); document.getElementById('tm-fb').innerHTML = `<div class="feedback-banner bad"><strong>✗ Mismatch on typical use for <code>${escapeHtml(pickedEv)}</code>.</strong></div>`; }
    }));

    function checkComplete() {
      const nowDone = items.filter((e) => matchedTrig.has(e.name) && matchedUse.has(e.name) && bubbleGuesses[e.name] === e.bubbles).length;
      if (nowDone === items.length) {
        draw();
        playSuccess();
        const { earned } = awardTrackXP('eventsXp', { firstTake: true });
        triggerSuccessEffects(stage);
        showPersistentSuccess(document.getElementById('tm-fb'), `<strong>✓ Trigger Match mastered! (+${earned} XP)</strong>`, {
          buttonLabel: 'Close & Next Set →',
          onClose: renderTriggerMatch
        });
      } else {
        draw();
      }
    }
  }
  draw();
}

function renderStageLab() {
  const list = eventData.stageLabs;
  const lab = list[labIdx % list.length];
  stage.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.75rem;">
      <div>
        <span class="badge-chip gold">${lab.id === 'lab-ev-boss' ? 'BOSS · PREMIERE NIGHT' : `STAGE LAB (${labIdx + 1}/${list.length})`}</span>
        <h2 class="cinema-title" style="margin:0.3rem 0 0;font-size:1.65rem;">${escapeHtml(lab.title)}</h2>
      </div>
      <div style="display:flex;gap:0.45rem;">
        <button type="button" class="btn" id="lab-ev-prev">← Prev</button>
        <button type="button" class="btn" id="lab-ev-next">Next →</button>
      </div>
    </div>
    <p style="margin-top:0;">${escapeHtml(lab.prompt)}</p>
    <div class="muted mono" style="font-size:0.82rem;margin-bottom:0.45rem;">Fixture: <code>${escapeHtml(lab.fixtureHtml)}</code></div>
    <textarea id="lab-ev-code" class="code-input" rows="8" style="width:100%;" spellcheck="false">${escapeHtml(lab.starterCode)}</textarea>
    <div style="display:flex;gap:0.5rem;margin-top:0.65rem;flex-wrap:wrap;">
      <button type="button" class="btn btn-primary clapper-btn" id="lab-ev-run">Action! Verify in Stage</button>
      <button type="button" class="btn" id="lab-ev-hint">Director's Note</button>
    </div>
    <div id="lab-ev-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
  `;

  document.getElementById('lab-ev-prev').addEventListener('click', () => { labIdx = (labIdx - 1 + list.length) % list.length; renderStageLab(); });
  document.getElementById('lab-ev-next').addEventListener('click', () => { labIdx = (labIdx + 1) % list.length; renderStageLab(); });
  document.getElementById('lab-ev-hint').addEventListener('click', () => {
    document.getElementById('lab-ev-fb').innerHTML = `<div class="directors-note">${escapeHtml(lab.hints.join(' · '))}</div>`;
  });

  document.getElementById('lab-ev-run').addEventListener('click', async () => {
    const code = document.getElementById('lab-ev-code').value;
    const astCheck = checkAstRules(code, lab.ast);
    const res = await runStageInSandbox({ fixtureHtml: lab.fixtureHtml, code, steps: lab.steps || [], asyncWaitMs: 40 });
    const fb = document.getElementById('lab-ev-fb');

    let ok = astCheck.ok && !res.error;
    let errMsg = !astCheck.ok ? astCheck.issues[0].message : res.error;
    if (ok && lab.expectDom) {
      const dCheck = domEquals(res.dom, lab.expectDom);
      if (!dCheck.ok) { ok = false; errMsg = dCheck.diffs[0]; }
    }
    if (ok && lab.expectLogs) {
      if (JSON.stringify(res.logs) !== JSON.stringify(lab.expectLogs)) {
        ok = false;
        errMsg = `Expected logs ${JSON.stringify(lab.expectLogs)}, got ${JSON.stringify(res.logs)}`;
      }
    }

    if (ok) {
      playPremiere();
      const { earned } = awardTrackXP('eventsXp', { firstTake: true, bonus: 10 });
      recordJsSolve('jsEvents', lab.id);
      renderCurriculumStrip();
      triggerSuccessEffects(stage);
      showPersistentSuccess(fb, `<strong>🎬 Stage Lab verified! (+${earned} XP)</strong>`, {
        buttonLabel: 'Close & Next Lab →',
        onClose: () => { labIdx = (labIdx + 1) % list.length; renderStageLab(); }
      });
    } else {
      playFail();
      fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ ${escapeHtml(errMsg || 'Check your event handler.')}</strong></div>`;
    }
  });
}

function renderBugReel() {
  const list = eventData.bugReels;
  const bug = list[bugIdx % list.length];
  stage.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.75rem;">
      <div>
        <span class="badge-chip gold">BUG REEL (${bugIdx + 1}/${list.length})</span>
        <h2 class="cinema-title" style="margin:0.3rem 0 0;font-size:1.55rem;">${escapeHtml(bug.title)}</h2>
      </div>
      <div style="display:flex;gap:0.45rem;">
        <button type="button" class="btn" id="eb-prev">← Prev</button>
        <button type="button" class="btn" id="eb-next">Next →</button>
      </div>
    </div>
    <textarea id="eb-code" class="code-input" rows="5" style="width:100%;" spellcheck="false">${escapeHtml(bug.broken)}</textarea>
    <div style="display:flex;gap:0.5rem;margin-top:0.65rem;flex-wrap:wrap;">
      <button type="button" class="btn btn-primary clapper-btn" id="eb-check">Action! Test Fix</button>
      <button type="button" class="btn" id="eb-reveal">Reveal Fix</button>
    </div>
    <div id="eb-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
  `;
  document.getElementById('eb-prev').addEventListener('click', () => { bugIdx = (bugIdx - 1 + list.length) % list.length; renderBugReel(); });
  document.getElementById('eb-next').addEventListener('click', () => { bugIdx = (bugIdx + 1) % list.length; renderBugReel(); });
  document.getElementById('eb-reveal').addEventListener('click', () => {
    document.getElementById('eb-fb').innerHTML = `<div class="directors-note"><code>${escapeHtml(bug.fix)}</code> — ${escapeHtml(bug.explanation)}</div>`;
  });
  document.getElementById('eb-check').addEventListener('click', async () => {
    const code = document.getElementById('eb-code').value;
    const res = await runStageInSandbox({ fixtureHtml: bug.fixtureHtml || '', code, steps: bug.steps || [], asyncWaitMs: 30 });
    const fb = document.getElementById('eb-fb');
    if (!res.error && JSON.stringify(res.logs) === JSON.stringify(bug.expectLogs)) {
      playSuccess();
      const { earned } = awardTrackXP('eventsXp', { firstTake: true });
      recordJsSolve('jsEvents', bug.id);
      renderCurriculumStrip();
      triggerSuccessEffects(stage);
      showPersistentSuccess(fb, `<strong>✓ Bug patched! (+${earned} XP)</strong> ${escapeHtml(bug.explanation)}`, {
        buttonLabel: 'Close & Next Bug →',
        onClose: () => { bugIdx = (bugIdx + 1) % list.length; renderBugReel(); }
      });
    } else {
      playFail();
      fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ Still buggy:</strong> ${escapeHtml(res.error || `Expected logs ${JSON.stringify(bug.expectLogs)}, got ${JSON.stringify(res.logs)}`)}</div>`;
    }
  });
}

updateReelsUi();
renderSceneStrip();
renderMode();
