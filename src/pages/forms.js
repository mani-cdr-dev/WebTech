import formElementsData from '../data/formElements.json' with { type: 'json' };
import inputTypesData from '../data/inputTypes.json' with { type: 'json' };
import formAttributesData from '../data/formAttributes.json' with { type: 'json' };
import attributeRules from '../data/attributeRules.json' with { type: 'json' };
import { evaluateFormMatches, validateFormCode } from '../lib/htmlCheck.js';
import { mountSandboxedHtmlPreview } from '../lib/sandbox.js';
import { awardXP, loadState, recordSceneCompletion, saveModuleProgress, spendHintXP } from '../lib/state.js';
import { playClap, playFail, playPremiere, playSuccess } from '../lib/sfx.js';
import { announce, escapeHtml, initShell, renderReels, shuffle, triggerShake, triggerSuccessEffects } from '../lib/ui.js';

initShell('forms');

const roundStrip = document.getElementById('forms-round-strip');
const deskBoard = document.getElementById('desk-board');
const deskSvg = document.getElementById('desk-svg');
const colA = document.getElementById('col-A');
const colB = document.getElementById('col-B');
const colC = document.getElementById('col-C');
const wireChipList = document.getElementById('wire-chip-list');
const evalPanel = document.getElementById('forms-eval-panel');
const hintBox = document.getElementById('forms-hint-box');
const connectingChip = document.getElementById('connecting-chip');
const codeTakeSection = document.getElementById('code-take-section');
const roundSummaryPanel = document.getElementById('round-summary-panel');
const timerPill = document.getElementById('forms-timer-pill');
const timerSpan = document.getElementById('forms-timer');

let currentRoundIdx = 0;
let displayed = { elements: [], types: [], attributes: [] };
let links = []; // { fromCol, fromId, toCol, toId, status?: 'ok'|'bad'|null, reason?: string }
let selectedNode = null; // { col, id }
let dragStart = null;
let dragPos = null;
let takesUsed = 0;
let reelsLeft = 3;
let hintsUsed = 0;
let checkFailedCount = 0;
let codeTakesWrong = 0;
let activeCodeTake = null;
let timerHandle = null;
let timerRemaining = 0;
let lastEval = null;

function stopTimer() {
  if (timerHandle) {
    clearInterval(timerHandle);
    timerHandle = null;
  }
}

function getTitleForNode(col, id) {
  if (col === 'A') {
    const found = formElementsData.find((e) => e.id === id);
    return found ? `<${id}>` : id;
  }
  return id;
}

function getDescForNode(col, id) {
  if (col === 'A') return formElementsData.find((e) => e.id === id)?.description || '';
  if (col === 'B') return inputTypesData.find((t) => t.type === id)?.description || '';
  return formAttributesData.find((a) => a.name === id)?.description || '';
}

function pickSubset(round) {
  if (round.randomMix) {
    const els = shuffle(round.elements).slice(0, 3);
    const types = shuffle(round.types).slice(0, 5);
    const attrs = shuffle(round.attributes).slice(0, 7);
    // Ensure at least one valid path exists if input is missing while types exist
    if (types.length > 0 && !els.includes('input') && Math.random() < 0.85) {
      els[0] = 'input';
    }
    return {
      elements: shuffle(els),
      types: shuffle(types),
      attributes: shuffle(attrs)
    };
  }
  const maxA = round.elements.length > 4 ? 4 : round.elements.length;
  const maxB = round.types.length > 6 ? 6 : round.types.length;
  const maxC = round.attributes.length > 8 ? 8 : round.attributes.length;
  return {
    elements: shuffle(round.elements).slice(0, maxA),
    types: shuffle(round.types).slice(0, maxB),
    attributes: shuffle(round.attributes).slice(0, maxC)
  };
}

function renderRoundStrip() {
  const state = loadState();
  const starsMap = state.modules.forms.stars || {};
  roundStrip.innerHTML = attributeRules.rounds.map((r, idx) => {
    const stars = starsMap[idx] || 0;
    const starText = stars ? ` ${'★'.repeat(stars)}` : '';
    return `<button type="button" class="scene-tab ${idx === currentRoundIdx ? 'active' : ''}" data-round="${idx}">${escapeHtml(r.title.replace(/^Scene \d+:\s*/, ''))}${starText}</button>`;
  }).join('');

  roundStrip.querySelectorAll('.scene-tab').forEach((btn) => {
    btn.addEventListener('click', () => startRound(Number(btn.dataset.round)));
  });
}

function renderColumns() {
  const makeNodes = (col, ids, host) => {
    if (ids.length === 0) {
      host.innerHTML = `<p class="muted" style="font-size:0.84rem;font-style:italic;">Not used in this round.</p>`;
      return;
    }
    host.innerHTML = ids.map((id, i) => {
      const tilt = ((i % 3) - 1) * 0.9;
      const isSelected = selectedNode && selectedNode.col === col && selectedNode.id === id;
      return `
        <button type="button"
          class="exam-node ${isSelected ? 'is-selected' : ''}"
          data-col="${col}"
          data-id="${escapeHtml(id)}"
          style="transform: rotate(${tilt}deg);"
          title="${escapeHtml(getDescForNode(col, id))}"
          aria-pressed="${isSelected ? 'true' : 'false'}">
          <span>${escapeHtml(getTitleForNode(col, id))}</span>
          <span class="port-dot" aria-hidden="true"></span>
        </button>
      `;
    }).join('');
  };

  makeNodes('A', displayed.elements, colA);
  makeNodes('B', displayed.types, colB);
  makeNodes('C', displayed.attributes, colC);

  deskBoard.querySelectorAll('.exam-node').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (dragStart?.moved) return;
      handleNodeSelect(btn.dataset.col, btn.dataset.id);
    });
    btn.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 && ev.pointerType === 'mouse') return;
      dragStart = { col: btn.dataset.col, id: btn.dataset.id, startX: ev.clientX, startY: ev.clientY, moved: false };
    });
  });

  if (selectedNode) {
    connectingChip.hidden = false;
    connectingChip.textContent = `Connecting from ${selectedNode.col}: ${getTitleForNode(selectedNode.col, selectedNode.id)} — tap another column`;
  } else {
    connectingChip.hidden = true;
  }

  const ev = evaluateFormMatches(links, displayed);
  const matchedReq = ev.requiredCount - ev.missing.length;
  const counterEl = document.getElementById('forms-match-counter');
  if (counterEl) {
    counterEl.textContent = `Required: ${ev.requiredCount} · Matched: ${matchedReq} · Still needed: ${ev.missing.length}`;
    counterEl.className = `badge-chip ${ev.missing.length === 0 ? 'ok' : 'gold'}`;
  }

  const hasBad = links.some((l) => l.status === 'bad');
  const clearLastWrongBtn = document.getElementById('forms-clear-last-wrong-btn');
  const clearWrongBtn = document.getElementById('forms-clear-wrong-btn');
  const clearAllBtn = document.getElementById('forms-clear-btn');
  if (clearLastWrongBtn) clearLastWrongBtn.disabled = !hasBad;
  if (clearWrongBtn) clearWrongBtn.disabled = !hasBad;
  if (clearAllBtn) clearAllBtn.disabled = links.length === 0;

  requestAnimationFrame(drawSvgLines);
  renderWireChips();
}

function linkKey(aCol, aId, bCol, bId) {
  const p1 = `${aCol}:${aId}`;
  const p2 = `${bCol}:${bId}`;
  return p1 < p2 ? `${p1}|${p2}` : `${p2}|${p1}`;
}

function addConnection(col1, id1, col2, id2) {
  if (col1 === col2) {
    announce('Connect items across two different columns.');
    return;
  }
  const key = linkKey(col1, id1, col2, id2);
  if (links.some((l) => linkKey(l.fromCol, l.fromId, l.toCol, l.toId) === key)) {
    return;
  }
  links.push({ fromCol: col1, fromId: id1, toCol: col2, toId: id2, status: null, reason: '' });
  playClap();
  announce(`Connected ${id1} to ${id2}.`);
  renderColumns();
}

function handleNodeSelect(col, id) {
  if (!selectedNode) {
    selectedNode = { col, id };
    renderColumns();
    return;
  }
  if (selectedNode.col === col && selectedNode.id === id) {
    selectedNode = null;
    renderColumns();
    return;
  }
  if (selectedNode.col === col) {
    selectedNode = { col, id };
    renderColumns();
    return;
  }
  const from = selectedNode;
  selectedNode = null;
  addConnection(from.col, from.id, col, id);
}

function removeLinkAt(idx) {
  links.splice(idx, 1);
  renderColumns();
}

function renderWireChips() {
  if (links.length === 0) {
    wireChipList.innerHTML = '<span class="muted" style="font-size:0.84rem;">No lines drawn yet. Connect ports across A, B, and C.</span>';
    return;
  }
  wireChipList.innerHTML = links.map((l, idx) => {
    const cls = l.status === 'ok' ? 'ok' : l.status === 'bad' ? 'bad' : '';
    const icon = l.status === 'ok' ? '✓ ' : l.status === 'bad' ? '✗ ' : '';
    return `
      <button type="button" class="wire-chip ${cls}" data-wire-idx="${idx}" title="Click or press Delete to remove connection">
        <span>${icon}${escapeHtml(getTitleForNode(l.fromCol, l.fromId))} ↔ ${escapeHtml(getTitleForNode(l.toCol, l.toId))}</span>
        <span aria-hidden="true">✕</span>
      </button>
    `;
  }).join('');

  wireChipList.querySelectorAll('.wire-chip').forEach((chip) => {
    const idx = Number(chip.dataset.wireIdx);
    chip.addEventListener('click', () => removeLinkAt(idx));
    chip.addEventListener('keydown', (e) => {
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        removeLinkAt(idx);
      }
    });
  });
}

function getPortPoint(col, id) {
  const boardRect = deskBoard.getBoundingClientRect();
  const btn = deskBoard.querySelector(`.exam-node[data-col="${col}"][data-id="${CSS.escape(id)}"]`);
  if (!btn) return null;
  const dot = btn.querySelector('.port-dot') || btn;
  const r = dot.getBoundingClientRect();
  return {
    x: r.left - boardRect.left + r.width / 2,
    y: r.top - boardRect.top + r.height / 2
  };
}

function makeWobblePath(x1, y1, x2, y2, seed = 1) {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const wobble = ((seed % 5) - 2) * 5;
  const cx1 = x1 + dx * 0.35;
  const cy1 = y1 + dy * 0.25 + wobble;
  const cx2 = mx + dx * 0.15;
  const cy2 = my - wobble;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${cx1.toFixed(1)} ${cy1.toFixed(1)}, ${cx2.toFixed(1)} ${cy2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

function drawSvgLines() {
  if (!deskSvg) return;
  const paths = [];
  links.forEach((l, idx) => {
    const p1 = getPortPoint(l.fromCol, l.fromId);
    const p2 = getPortPoint(l.toCol, l.toId);
    if (!p1 || !p2) return;
    const d = makeWobblePath(p1.x, p1.y, p2.x, p2.y, idx + l.fromId.length);
    const color = l.status === 'ok' ? 'var(--ok)' : l.status === 'bad' ? 'var(--bad)' : 'var(--gold-500)';
    const dash = l.status === 'bad' ? 'stroke-dasharray="7 5"' : '';
    paths.push(`
      <path d="${d}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" ${dash} />
      <path class="wire-hit" data-wire-idx="${idx}" d="${d}" fill="none" stroke="transparent" stroke-width="14" />
    `);
  });

  if (dragStart && dragStart.moved && dragPos) {
    const p1 = getPortPoint(dragStart.col, dragStart.id);
    if (p1) {
      const boardRect = deskBoard.getBoundingClientRect();
      const x2 = dragPos.x - boardRect.left;
      const y2 = dragPos.y - boardRect.top;
      const d = makeWobblePath(p1.x, p1.y, x2, y2, 3);
      paths.push(`<path d="${d}" fill="none" stroke="var(--beam-500)" stroke-width="3" stroke-linecap="round" stroke-dasharray="5 4" />`);
    }
  }

  deskSvg.innerHTML = paths.join('');
  deskSvg.querySelectorAll('.wire-hit').forEach((p) => {
    p.addEventListener('click', () => removeLinkAt(Number(p.dataset.wireIdx)));
  });
}

window.addEventListener('pointermove', (ev) => {
  if (!dragStart) return;
  const dist = Math.hypot(ev.clientX - dragStart.startX, ev.clientY - dragStart.startY);
  if (dist > 8) {
    dragStart.moved = true;
    dragPos = { x: ev.clientX, y: ev.clientY };
    drawSvgLines();
  }
});

window.addEventListener('pointerup', (ev) => {
  if (!dragStart) return;
  if (dragStart.moved) {
    const target = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('.exam-node');
    if (target && target.dataset.col && target.dataset.id) {
      addConnection(dragStart.col, dragStart.id, target.dataset.col, target.dataset.id);
    } else {
      drawSvgLines();
    }
  }
  setTimeout(() => {
    dragStart = null;
    dragPos = null;
  }, 0);
});

window.addEventListener('resize', drawSvgLines);

function updateReelsUi() {
  const host = document.getElementById('forms-reels');
  if (host) host.innerHTML = renderReels(reelsLeft);
}

function checkMatches() {
  takesUsed++;
  const evaluation = evaluateFormMatches(links, displayed);
  lastEval = evaluation;

  // Map status onto existing links
  for (const res of evaluation.results) {
    const target = links.find((l) => l === res.link);
    if (target) {
      target.status = res.valid ? 'ok' : 'bad';
      target.reason = res.reason;
    }
  }
  renderColumns();

  const okList = evaluation.results.filter((r) => r.valid);
  const badList = evaluation.results.filter((r) => !r.valid);

  let html = '';
  if (evaluation.pass) {
    playSuccess();
    triggerSuccessEffects(document.getElementById('forms-desk'));
    const { earned } = awardXP({ firstTake: takesUsed === 1, usedHint: hintsUsed > 0 });
    html += `<div class="feedback-banner ok"><strong>✓ Cut! Clean match! (+${earned} XP)</strong> All ${evaluation.requiredCount} required connections verified. Now complete the Code Take below!</div>`;
    openCodeTake();
  } else {
    playFail();
    triggerShake(document.getElementById('forms-desk'));
    reelsLeft = Math.max(0, reelsLeft - 1);
    checkFailedCount++;
    updateReelsUi();

    html += `<div class="feedback-banner bad"><strong>✗ Not quite a clean cut.</strong> ${okList.length} correct, ${badList.length} wrong, ${evaluation.missing.length} missing.</div>`;

    if (badList.length > 0) {
      html += `<ul style="margin:0.65rem 0;padding-left:1.25rem;">` +
        badList.map((r) => `<li style="margin-bottom:0.35rem;"><span style="color:var(--bad);">✗ ${escapeHtml(r.link.fromId)} ↔ ${escapeHtml(r.link.toId)}:</span> <span class="directors-note" style="display:inline-block;padding:0.2rem 0.5rem;font-size:0.85rem;">${escapeHtml(r.reason)}</span></li>`).join('') +
        `</ul>`;
    }
    if (evaluation.missing.length > 0) {
      html += `<p class="muted" style="margin:0.4rem 0;">Missing required links (${evaluation.missing.length}): <code>${escapeHtml(evaluation.missing.slice(0, 6).join(', '))}${evaluation.missing.length > 6 ? ' ...' : ''}</code></p>`;
    }

    if (badList.length > 0) {
      html += `<button type="button" class="btn btn-beam" id="keep-correct-retry-btn" style="margin-top:0.5rem;">Retry (keep correct lines, clear wrong ones)</button>`;
    }

    if (checkFailedCount >= 2) {
      html += `<p class="badge-chip gold" style="margin-top:0.65rem;">Code Take unlocked after 2 failed checks — practice writing the element below!</p>`;
      openCodeTake();
    }

    if (reelsLeft === 0) {
      const checkBtn = document.getElementById('forms-check-btn');
      if (checkBtn) checkBtn.disabled = true;
      html += `<div class="feedback-banner warn" style="margin-top:0.75rem;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.75rem;">
        <span><strong>Out of Reels!</strong> Keep your correct matches or restart this round.</span>
        <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
          <button type="button" class="btn btn-beam" id="forms-keep-retry-out">Keep Correct &amp; Restore 3 Reels</button>
          <button type="button" class="btn btn-gold" id="forms-replay-out">Replay Current Round</button>
        </div>
      </div>`;
    }
  }

  if (okList.length > 0) {
    html += `<div style="margin-top:0.65rem;font-size:0.88rem;">${okList.map((r) => `<div style="color:var(--ok);">✓ ${escapeHtml(r.link.fromId)} ↔ ${escapeHtml(r.link.toId)} — ${escapeHtml(r.reason)}</div>`).join('')}</div>`;
  }

  evalPanel.innerHTML = html;
  document.getElementById('forms-keep-retry-out')?.addEventListener('click', () => {
    reelsLeft = 3;
    updateReelsUi();
    const checkBtn = document.getElementById('forms-check-btn');
    if (checkBtn) checkBtn.disabled = false;
    links = links.filter((l) => l.status === 'ok');
    evalPanel.innerHTML = '';
    renderColumns();
  });
  document.getElementById('forms-replay-out')?.addEventListener('click', () => startRound(currentRoundIdx));
  document.getElementById('keep-correct-retry-btn')?.addEventListener('click', () => {
    links = links.filter((l) => l.status === 'ok');
    evalPanel.innerHTML = '';
    renderColumns();
  });
}

function openCodeTake() {
  const round = attributeRules.rounds[currentRoundIdx];
  const fallbackCt = attributeRules.codeTakes[Math.floor(Math.random() * attributeRules.codeTakes.length)];
  activeCodeTake = round.codeTake || fallbackCt;
  codeTakeSection.hidden = false;
  renderCodeTakePrompt();
}

function renderCodeTakePrompt() {
  if (!activeCodeTake) return;
  codeTakesWrong = 0;
  document.getElementById('code-take-heading').textContent = activeCodeTake.title || 'Code Take: Write the Live Element';
  document.getElementById('code-take-prompt').textContent = activeCodeTake.prompt;
  document.getElementById('code-take-editor').value = '';
  document.getElementById('code-take-feedback').innerHTML = '';
  document.getElementById('directors-cut-panel').hidden = true;
  mountSandboxedHtmlPreview(document.getElementById('code-take-preview'), '<p style="color:#B8B3A4;">Live preview updates here.</p>');
}

function populateBonusSelect() {
  const sel = document.getElementById('bonus-take-select');
  sel.innerHTML = attributeRules.codeTakes.map((ct, i) => `<option value="${i}">${escapeHtml(ct.title)}</option>`).join('');
  sel.addEventListener('change', () => {
    activeCodeTake = attributeRules.codeTakes[Number(sel.value)];
    renderCodeTakePrompt();
  });
}

function showDirectorsCut() {
  if (!activeCodeTake) return;
  const panel = document.getElementById('directors-cut-panel');
  panel.hidden = false;
  panel.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;margin-bottom:0.5rem;">
      <strong style="color:var(--gold-500);">🎬 Director's Cut — Model Solution</strong>
      <button type="button" class="btn" id="copy-cut-btn">Copy Code</button>
    </div>
    <pre class="mono" style="background:var(--ink-950);padding:0.75rem;border-radius:6px;overflow-x:auto;margin:0 0 0.65rem;"><code>${escapeHtml(activeCodeTake.modelAnswer)}</code></pre>
    <p style="margin:0 0 0.75rem;">${escapeHtml(activeCodeTake.explanation)}</p>
    <div id="cut-preview"></div>
  `;
  mountSandboxedHtmlPreview(panel.querySelector('#cut-preview'), activeCodeTake.modelAnswer);
  panel.querySelector('#copy-cut-btn').addEventListener('click', () => {
    navigator.clipboard?.writeText(activeCodeTake.modelAnswer).catch(() => {});
    announce('Model code copied.');
  });
  showRoundEndSummary();
}

function showRoundEndSummary() {
  const stateResult = recordSceneCompletion('forms', currentRoundIdx, Math.max(1, takesUsed), reelsLeft);
  renderRoundStrip();
  roundSummaryPanel.hidden = false;

  const attemptedExamples = [];
  for (const bId of displayed.types) {
    const tMeta = inputTypesData.find((t) => t.type === bId);
    if (tMeta) attemptedExamples.push({ label: `<input type='${bId}'>`, code: tMeta.example });
  }
  for (const aId of displayed.elements) {
    if (aId === 'input') continue;
    const eMeta = formElementsData.find((e) => e.id === aId);
    if (eMeta) attemptedExamples.push({ label: eMeta.tag, code: eMeta.example });
  }

  roundSummaryPanel.innerHTML = `
    <h2 class="cinema-title" style="margin:0 0 0.4rem;font-size:1.6rem;">Round Wrap · ${'★'.repeat(stateResult.stars || 1)}</h2>
    <p class="muted" style="margin:0 0 0.9rem;">Working reference code for the controls in this round:</p>
    <div style="display:grid;gap:0.6rem;">
      ${attemptedExamples.map((ex) => `
        <div style="background:var(--ink-900);padding:0.65rem;border-radius:6px;border:1px solid var(--ink-600);">
          <strong style="color:var(--gold-300);font-size:0.86rem;">${escapeHtml(ex.label)}</strong>
          <pre class="mono" style="margin:0.35rem 0 0;font-size:0.84rem;overflow-x:auto;"><code>${escapeHtml(ex.code)}</code></pre>
        </div>
      `).join('')}
    </div>
    ${currentRoundIdx < attributeRules.rounds.length - 1 ? `<button type="button" class="btn btn-gold" id="next-forms-round-btn" style="margin-top:1rem;">Next Scene →</button>` : ''}
  `;

  document.getElementById('next-forms-round-btn')?.addEventListener('click', () => startRound(currentRoundIdx + 1));
}

function startRound(idx) {
  stopTimer();
  currentRoundIdx = Math.max(0, Math.min(idx, attributeRules.rounds.length - 1));
  saveModuleProgress('forms', { currentScene: currentRoundIdx });
  const round = attributeRules.rounds[currentRoundIdx];
  displayed = pickSubset(round);
  links = [];
  selectedNode = null;
  takesUsed = 0;
  reelsLeft = 3;
  hintsUsed = 0;
  checkFailedCount = 0;
  codeTakesWrong = 0;
  lastEval = null;

  document.getElementById('round-title').textContent = round.title;
  document.getElementById('round-subtitle').textContent = round.subtitle;
  const checkBtn = document.getElementById('forms-check-btn');
  if (checkBtn) checkBtn.disabled = false;
  evalPanel.innerHTML = '';
  hintBox.hidden = true;
  codeTakeSection.hidden = true;
  roundSummaryPanel.hidden = true;
  updateReelsUi();
  renderRoundStrip();
  renderColumns();

  if (round.timedSeconds) {
    timerRemaining = round.timedSeconds;
    timerPill.hidden = false;
    timerSpan.textContent = String(timerRemaining);
    timerHandle = setInterval(() => {
      timerRemaining--;
      timerSpan.textContent = String(Math.max(0, timerRemaining));
      if (timerRemaining <= 0) {
        stopTimer();
        checkMatches();
      }
    }, 1000);
  } else {
    timerPill.hidden = true;
  }
}

document.getElementById('forms-clear-last-wrong-btn').addEventListener('click', () => {
  const idx = links.findLastIndex ? links.findLastIndex((l) => l.status === 'bad') : -1;
  let lastBadIdx = idx;
  if (lastBadIdx === -1) {
    for (let i = links.length - 1; i >= 0; i--) {
      if (links[i].status === 'bad') { lastBadIdx = i; break; }
    }
  }
  if (lastBadIdx === -1) return;
  const [removed] = links.splice(lastBadIdx, 1);
  selectedNode = null;
  if (!links.some((l) => l.status === 'bad')) evalPanel.innerHTML = '';
  announce(`Removed last wrong line: ${removed.fromId} to ${removed.toId}.`);
  renderColumns();
});

document.getElementById('forms-clear-wrong-btn').addEventListener('click', () => {
  const before = links.length;
  links = links.filter((l) => l.status !== 'bad');
  selectedNode = null;
  evalPanel.innerHTML = '';
  announce(`Cleared ${before - links.length} wrong line(s); kept correct lines.`);
  renderColumns();
});

document.getElementById('forms-clear-btn').addEventListener('click', () => {
  links = [];
  selectedNode = null;
  evalPanel.innerHTML = '';
  announce('Cleared all lines.');
  renderColumns();
});

document.getElementById('forms-check-btn').addEventListener('click', checkMatches);

document.getElementById('forms-reveal-btn').addEventListener('click', () => {
  const ev = evaluateFormMatches(links, displayed);
  hintBox.hidden = false;
  if (ev.missing.length === 0) {
    hintBox.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;">
      <span><strong>Director's Cut (Answer):</strong> All ${ev.requiredCount} required connections are already drawn! Click <strong>Cut! Check my matches</strong>.</span>
      <button type="button" class="btn" id="close-forms-hint" style="min-height:36px;">Close</button>
    </div>`;
  } else {
    const allReq = evaluateFormMatches([], displayed).missing;
    hintBox.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:0.75rem;">
        <div>
          <strong>Director's Cut — Required Matches (${ev.missing.length} still needed):</strong>
          <ul style="margin:0.45rem 0 0;padding-left:1.2rem;">
            ${allReq.map((pair) => {
              const isMissing = ev.missing.includes(pair);
              return `<li><code>${escapeHtml(pair)}</code> ${isMissing ? '<span class="badge-chip warn">Still needed</span>' : '<span class="badge-chip ok">✓ Connected</span>'}</li>`;
            }).join('')}
          </ul>
        </div>
        <button type="button" class="btn" id="close-forms-hint" style="min-height:36px;">Close</button>
      </div>
    `;
  }
  document.getElementById('close-forms-hint')?.addEventListener('click', () => {
    hintBox.hidden = true;
  });
});

document.getElementById('forms-hint-btn').addEventListener('click', () => {
  if (hintsUsed >= 3) {
    hintBox.hidden = false;
    hintBox.textContent = "Director's Note: Maximum 3 hints used for this round.";
    return;
  }
  const spend = spendHintXP(5);
  if (!spend.ok) {
    hintBox.hidden = false;
    hintBox.textContent = "Director's Note: You need at least 5 XP for a hint. Solve a line or another Scene first!";
    return;
  }
  hintsUsed++;
  const ev = evaluateFormMatches(links, displayed);
  hintBox.hidden = false;
  const nextMissing = ev.missing[0];

  if (!nextMissing) {
    hintBox.innerHTML = `<strong>Director's Note (Hint ${hintsUsed}/3):</strong> All required connections are already drawn! Check any red dashed lines and remove ones that don't belong.`;
    return;
  }

  const [leftId, rightId] = nextMissing.split('↔').map((s) => s.trim());
  const rightDesc = getDescForNode(
    displayed.attributes.includes(rightId) ? 'C' : displayed.types.includes(rightId) ? 'B' : 'A',
    rightId
  );

  if (hintsUsed === 1) {
    hintBox.innerHTML = `<strong>Director's Note (Hint 1/3):</strong> Look at <code>${escapeHtml(leftId)}</code> — it still needs a connection to an item meaning: <em>"${escapeHtml(rightDesc)}"</em>.`;
  } else if (hintsUsed === 2) {
    hintBox.innerHTML = `<strong>Director's Note (Hint 2/3):</strong> Connect <code>${escapeHtml(leftId)}</code> to a target starting with <code>${escapeHtml(rightId.slice(0, Math.min(3, rightId.length)))}...</code> (${escapeHtml(rightDesc)}).`;
  } else {
    const col1 = displayed.elements.includes(leftId) ? 'A' : displayed.types.includes(leftId) ? 'B' : 'C';
    const col2 = displayed.attributes.includes(rightId) ? 'C' : displayed.types.includes(rightId) ? 'B' : 'A';
    addConnection(col1, leftId, col2, rightId);
    hintBox.innerHTML = `<strong>Director's Note (Hint 3/3 — Reveal):</strong> Connected <code>${escapeHtml(leftId)}</code> ↔ <code>${escapeHtml(rightId)}</code> (${escapeHtml(rightDesc)}).`;
  }
});

document.getElementById('code-take-preview-btn').addEventListener('click', () => {
  const code = document.getElementById('code-take-editor').value;
  mountSandboxedHtmlPreview(document.getElementById('code-take-preview'), code);
});

document.getElementById('code-take-submit').addEventListener('click', () => {
  const code = document.getElementById('code-take-editor').value;
  mountSandboxedHtmlPreview(document.getElementById('code-take-preview'), code);
  const res = validateFormCode(code, activeCodeTake?.required);
  const fb = document.getElementById('code-take-feedback');

  if (res.ok) {
    playPremiere();
    const { earned } = awardXP({ firstTake: codeTakesWrong === 0, bonus: 10 });
    fb.innerHTML = `<div class="feedback-banner ok"><strong>🎬 That's a wrap! (+${earned} XP)</strong> ${escapeHtml(res.suggestion)}</div>`;
    triggerSuccessEffects(codeTakeSection);
    showRoundEndSummary();
  } else {
    codeTakesWrong++;
    playFail();
    triggerShake(codeTakeSection);
    fb.innerHTML = `
      <div class="feedback-banner bad">
        <strong>✗ Code Take needs a fix:</strong>
        <ul style="margin:0.4rem 0 0;padding-left:1.2rem;">
          ${res.issues.map((i) => `<li>${escapeHtml(i.message)} <span class="muted">(${escapeHtml(i.tip)})</span></li>`).join('')}
        </ul>
      </div>
    `;
    if (codeTakesWrong >= 2) {
      showDirectorsCut();
    }
  }
});

populateBonusSelect();
const savedForms = loadState().modules.forms || {};
startRound(savedForms.currentScene || 0);
