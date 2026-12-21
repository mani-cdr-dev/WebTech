import cssPropsData from '../data/cssProperties.json' with { type: 'json' };
import { canMatchPropertyValue, compareSpecificity, computeSpecificity, formatSpecificity, pickDistinctValuePairs } from '../lib/cssTools.js';
import { awardXP, loadState, recordSceneCompletion, saveSceneProgress, spendHintXP } from '../lib/state.js';
import { playClap, playFail, playPremiere, playSuccess } from '../lib/sfx.js';
import { escapeHtml, initShell, renderReels, showPersistentSuccess, shuffle, triggerShake, triggerSuccessEffects } from '../lib/ui.js';

initShell('css-play');

const SCENES = [
  { key: 'selectors', title: '1. Selectors' },
  { key: 'box-model', title: '2. Box Model' },
  { key: 'colors-units', title: '3. Colors & Units' },
  { key: 'typography', title: '4. Typography' },
  { key: 'backgrounds-borders', title: '5. Backgrounds & Borders' },
  { key: 'display-positioning', title: '6. Display & Positioning' },
  { key: 'flexbox', title: '7. Flexbox' },
  { key: 'grid', title: '8. Grid' },
  { key: 'motion', title: '9. Transforms & Animation' },
  { key: 'responsive', title: '10. Responsive' },
  { key: 'variables-ui', title: '11. Variables & UI' }
];

const SELECTOR_DOMS = [
  {
    selector: 'ul > li:first-child',
    html: `<ul class='menu'><li>Popcorn</li><li>Tickets</li><li>Drinks</li></ul><ol><li>First</li></ol>`,
    items: [
      { label: '<ul class="menu">', path: 'ul' },
      { label: '  <li>Popcorn</li>', path: 'ul.menu > li:nth-child(1)' },
      { label: '  <li>Tickets</li>', path: 'ul.menu > li:nth-child(2)' },
      { label: '  <li>Drinks</li>', path: 'ul.menu > li:nth-child(3)' },
      { label: '<ol>', path: 'ol' },
      { label: '  <li>First</li>', path: 'ol > li:nth-child(1)' }
    ]
  },
  {
    selector: 'h2 + p',
    html: `<section><h2>Act I</h2><p>Opening</p><p>Follow-up</p><h2>Act II</h2><p>Climax</p></section>`,
    items: [
      { label: '<h2>Act I</h2>', path: 'h2:nth-of-type(1)' },
      { label: '<p>Opening</p>', path: 'p:nth-of-type(1)' },
      { label: '<p>Follow-up</p>', path: 'p:nth-of-type(2)' },
      { label: '<h2>Act II</h2>', path: 'h2:nth-of-type(2)' },
      { label: '<p>Climax</p>', path: 'p:nth-of-type(3)' }
    ]
  },
  {
    selector: "a[href^='https']",
    html: `<nav><a href='https://webt.example'>Official</a><a href='/tickets'>Tickets</a><a href='mailto:hi@webt.example'>Email</a><a href='https://mdn.io'>Docs</a></nav>`,
    items: [
      { label: "<a href='https://webt.example'>Official</a>", path: 'a:nth-child(1)' },
      { label: "<a href='/tickets'>Tickets</a>", path: 'a:nth-child(2)' },
      { label: "<a href='mailto:hi@webt.example'>Email</a>", path: 'a:nth-child(3)' },
      { label: "<a href='https://mdn.io'>Docs</a>", path: 'a:nth-child(4)' }
    ]
  }
];

const SPECIFICITY_POOL = [
  ['nav ul li.active', '#menu a'],
  ['.card > .title:hover', 'article h2.title'],
  ['#hero .btn:not(:disabled)', '.marquee .btn.primary'],
  [':where(ul, ol) li', 'ul li'],
  ['form input[type="email"]:required', '#signup-form input']
];

const LAYOUT_PUZZLES = [
  {
    title: 'Center Stage (Flexbox)',
    description: 'Center the three ticket badges both horizontally and vertically inside the stage with a 1rem gap.',
    targetStyles: { display: 'flex', 'justify-content': 'center', 'align-items': 'center', gap: '16px' },
    defaultCss: 'display: flex;\njustify-content: flex-start;\nalign-items: stretch;\ngap: 0;',
    solutionCss: 'display: flex;\njustify-content: center;\nalign-items: center;\ngap: 1rem;'
  },
  {
    title: '3-Column Poster Grid',
    description: 'Arrange the items into 3 equal columns (repeat(3, 1fr)) with a 1rem gap.',
    targetStyles: { display: 'grid', 'grid-template-columns': 'repeat(3, 1fr)', gap: '16px' },
    defaultCss: 'display: block;\ngap: 0;',
    solutionCss: 'display: grid;\ngrid-template-columns: repeat(3, 1fr);\ngap: 1rem;'
  },
  {
    title: 'Header Split Bar (Flexbox)',
    description: 'Spread the items evenly from edge to edge with space-between and center alignment.',
    targetStyles: { display: 'flex', 'justify-content': 'space-between', 'align-items': 'center' },
    defaultCss: 'display: flex;\nflex-direction: column;',
    solutionCss: 'display: flex;\njustify-content: space-between;\nalign-items: center;'
  }
];

const sceneStrip = document.getElementById('css-scene-strip');
const stage = document.getElementById('css-stage');
const progressFill = document.getElementById('css-scene-progress');

const sessionDecks = {};
let currentSceneIdx = 0;
let sceneItems = [];
let itemIdx = 0;
let reelsLeft = 3;
let takesUsed = 0;
let hintsUsed = 0;

function updateReelsUi() {
  const host = document.getElementById('css-reels');
  if (host) host.innerHTML = renderReels(reelsLeft);
}

function renderSceneStrip() {
  const state = loadState();
  const starsMap = state.modules.css.stars || {};
  sceneStrip.innerHTML = SCENES.map((sc, idx) => {
    const stars = starsMap[idx] || 0;
    return `<button type="button" class="scene-tab ${idx === currentSceneIdx ? 'active' : ''}" data-sc="${idx}">${escapeHtml(sc.title)}${stars ? ` ${'★'.repeat(stars)}` : ''}</button>`;
  }).join('');
  sceneStrip.querySelectorAll('.scene-tab').forEach((btn) => {
    btn.addEventListener('click', () => startScene(Number(btn.dataset.sc)));
  });
}

function buildSceneDeck(sceneKey) {
  let pool = cssPropsData.properties.filter((p) => p.scene === sceneKey && p.name !== '--custom-property');
  if (pool.length === 0) pool = cssPropsData.properties.slice(0, 8);

  const deck = [];
  // 3 Property Scramble items
  for (const p of shuffle(pool).slice(0, 3)) {
    deck.push({ mode: 'prop-scramble', prop: p });
  }
  // 2 Declaration Builders
  for (const p of shuffle(pool).slice(0, 2)) {
    deck.push({ mode: 'decl-builder', prop: p });
  }
  // 1 Value Matcher
  const multiValPool = pool.filter((p) => p.values.length >= 2);
  if (multiValPool.length >= 2) {
    deck.push({ mode: 'value-matcher', props: shuffle(multiValPool).slice(0, 3) });
  }
  // 1 Selector Decoder
  deck.push({ mode: 'selector-decoder', puzzle: SELECTOR_DOMS[currentSceneIdx % SELECTOR_DOMS.length] });
  // 1 Specificity Duel
  deck.push({ mode: 'specificity-duel', pair: SPECIFICITY_POOL[currentSceneIdx % SPECIFICITY_POOL.length] });
  // Boss Layout Puzzle on Flexbox/Grid/Display or last item
  deck.push({ mode: 'layout-puzzle', puzzle: LAYOUT_PUZZLES[currentSceneIdx % LAYOUT_PUZZLES.length] });

  return deck;
}

function advanceItem() {
  itemIdx++;
  hintsUsed = 0;
  if (itemIdx >= sceneItems.length) {
    saveSceneProgress('css', currentSceneIdx, 0);
    delete sessionDecks[currentSceneIdx];
    finishScene();
  } else {
    saveSceneProgress('css', currentSceneIdx, itemIdx);
    renderCurrentItem();
  }
}

function lockStageInputs() {
  stage.querySelectorAll('button:not([data-banner-close])').forEach((b) => { b.disabled = true; });
}

function completeCurrentItem(fbHost, messageHtml) {
  lockStageInputs();
  const isLast = itemIdx + 1 >= sceneItems.length;
  showPersistentSuccess(fbHost, messageHtml, {
    buttonLabel: isLast ? 'Close & Finish Scene →' : 'Close & Next Take →',
    onClose: advanceItem
  });
}

function loseReel(fb, msg) {
  playFail();
  triggerShake(stage);
  reelsLeft = Math.max(0, reelsLeft - 1);
  updateReelsUi();
  if (reelsLeft === 0) {
    lockStageInputs();
    if (fb) {
      fb.innerHTML = `
        <div class="feedback-banner warn" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.75rem;">
          <div><strong>Out of Reels!</strong> ${escapeHtml(msg)}</div>
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
            <button type="button" class="btn btn-beam" id="css-retry-take">Retry This Take (3 Reels)</button>
            <button type="button" class="btn btn-gold" id="css-replay-out">Restart Current Scene</button>
          </div>
        </div>
      `;
      fb.querySelector('#css-retry-take')?.addEventListener('click', () => {
        reelsLeft = 3;
        hintsUsed = 0;
        updateReelsUi();
        renderCurrentItem();
      });
      fb.querySelector('#css-replay-out')?.addEventListener('click', () => startScene(currentSceneIdx, { forceReset: true }));
    }
    return;
  }
  if (fb) fb.innerHTML = `<div class="feedback-banner bad"><strong>✗ ${escapeHtml(msg)}</strong></div>`;
}

function finishScene() {
  progressFill.style.width = '100%';
  playPremiere();
  triggerSuccessEffects(stage);
  const { stars } = recordSceneCompletion('css', currentSceneIdx, Math.max(1, takesUsed - sceneItems.length + 1), reelsLeft);
  renderSceneStrip();
  stage.innerHTML = `
    <div style="text-align:center;padding:1.25rem 0;">
      <p class="badge-chip gold">PREMIERE COMPLETE</p>
      <h2 class="cinema-title" style="font-size:2.4rem;margin:0.4rem 0;">Scene ${escapeHtml(SCENES[currentSceneIdx].title)}</h2>
      <p style="font-size:1.5rem;color:var(--gold-500);margin:0.25rem 0;">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</p>
      <p class="muted">Reels remaining: ${reelsLeft}/3</p>
      <div style="display:flex;justify-content:center;gap:0.75rem;flex-wrap:wrap;margin-top:1rem;">
        <button type="button" class="btn" id="replay-css-scene">Replay Reshuffled</button>
        ${currentSceneIdx < SCENES.length - 1 ? `<button type="button" class="btn btn-gold" id="next-css-scene">Next Scene →</button>` : ''}
      </div>
    </div>
  `;
  document.getElementById('replay-css-scene').addEventListener('click', () => startScene(currentSceneIdx, { forceReset: true }));
  document.getElementById('next-css-scene')?.addEventListener('click', () => startScene(currentSceneIdx + 1));
}

function renderHint(hintBox, fn, revealText = '') {
  document.getElementById('css-hint-btn')?.addEventListener('click', () => {
    if (!hintBox) return;
    if (hintsUsed >= 3) {
      hintBox.hidden = false;
      hintBox.textContent = "Director's Note: Maximum 3 hints used for this take (no extra XP charged).";
      return;
    }
    if (!spendHintXP(5).ok) {
      hintBox.hidden = false;
      hintBox.textContent = "Need 5 XP for a hint (or click Reveal Answer).";
      return;
    }
    hintsUsed++;
    hintBox.hidden = false;
    hintBox.textContent = fn(hintsUsed);
  });
  document.getElementById('css-reveal-btn')?.addEventListener('click', () => {
    if (!hintBox) return;
    hintsUsed = 3;
    hintBox.hidden = false;
    hintBox.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;">
      <span><strong>Director's Cut (Answer):</strong> <code>${escapeHtml(revealText)}</code></span>
      <button type="button" class="btn" id="close-css-hint" style="min-height:34px;">Close</button>
    </div>`;
    hintBox.querySelector('#close-css-hint')?.addEventListener('click', () => { hintBox.hidden = true; });
  });
}

function renderCurrentItem() {
  progressFill.style.width = `${Math.round((itemIdx / sceneItems.length) * 100)}%`;
  const item = sceneItems[itemIdx];
  if (item.mode === 'prop-scramble') renderPropScramble(item.prop);
  else if (item.mode === 'decl-builder') renderDeclBuilder(item.prop);
  else if (item.mode === 'value-matcher') renderValueMatcher(item.props);
  else if (item.mode === 'selector-decoder') renderSelectorDecoder(item.puzzle);
  else if (item.mode === 'specificity-duel') renderSpecificityDuel(item.pair);
  else if (item.mode === 'layout-puzzle') renderLayoutPuzzle(item.puzzle);
}

// 1. PROPERTY SCRAMBLE
function renderPropScramble(prop) {
  const rawChunks = prop.chunks && prop.chunks.length > 1
    ? prop.chunks
    : prop.name.includes('-')
      ? prop.name.split(/(-)/).filter(Boolean)
      : prop.name.split('');
  const tiles = shuffle(rawChunks).map((txt, idx) => ({ idx, txt, used: false }));
  const built = [];

  function draw() {
    stage.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.75rem;">
        <span class="badge-chip gold">MODE 1 · PROPERTY SCRAMBLE (${itemIdx + 1}/${sceneItems.length})</span>
        <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
          <button type="button" class="btn" id="css-hint-btn">Director's Note (-5 XP)</button>
          <button type="button" class="btn" id="css-reveal-btn">Reveal Answer</button>
        </div>
      </div>
      <p style="font-weight:600;margin-top:0;">Clue (${escapeHtml(prop.category)}): ${escapeHtml(prop.description)}</p>
      <div class="chip-rack">${built.map((b, i) => `<button type="button" class="tile-chip" data-rem="${i}">${escapeHtml(b.txt)}</button>`).join('') || '<span class="muted">Tap chunks below to rebuild the property name...</span>'}</div>
      <div class="chip-rack" style="margin-top:0.65rem;">${tiles.filter((t) => !t.used).map((t) => `<button type="button" class="tile-chip" data-add="${t.idx}">${escapeHtml(t.txt)}</button>`).join('')}</div>
      <div style="display:flex;gap:0.5rem;margin-top:0.85rem;">
        <button type="button" class="btn btn-primary clapper-btn" id="ps-check">Cut! Check Property</button>
        <button type="button" class="btn" id="ps-clear">Clear</button>
      </div>
      <div id="css-hint" class="directors-note" hidden style="margin-top:0.75rem;"></div>
      <div id="css-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
    `;
    stage.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => {
      const t = tiles.find((x) => x.idx === Number(b.dataset.add));
      if (t) { t.used = true; built.push(t); playClap(); draw(); }
    }));
    stage.querySelectorAll('[data-rem]').forEach((b) => b.addEventListener('click', () => {
      const [r] = built.splice(Number(b.dataset.rem), 1);
      if (r) r.used = false;
      draw();
    }));
    document.getElementById('ps-clear').addEventListener('click', () => {
      built.splice(0, built.length);
      tiles.forEach((t) => { t.used = false; });
      draw();
    });
    document.getElementById('ps-check').addEventListener('click', () => {
      takesUsed++;
      const guess = built.map((b) => b.txt).join('');
      const fb = document.getElementById('css-fb');
      if (guess === prop.name) {
        playSuccess();
        const { earned } = awardXP({ firstTake: true, usedHint: hintsUsed > 0 });
        triggerSuccessEffects(stage);
        completeCurrentItem(fb, `<strong>✓ ${escapeHtml(prop.name)} (+${earned} XP)</strong> Example: <code>${escapeHtml(prop.example)}</code>`);
      } else {
        loseReel(fb, `Built "${guess}", expected the CSS property in ${prop.category}.`);
      }
    });
    renderHint(document.getElementById('css-hint'), (lvl) => {
      if (lvl === 1) return `Hint 1/3: Category is "${prop.category}".`;
      if (lvl === 2) return `Hint 2/3: Starts with "${prop.name.slice(0, 4)}...".`;
      return `Hint 3/3 (Reveal): ${prop.name}`;
    }, prop.name);
  }
  draw();
}

// 2. DECLARATION BUILDER (checked with CSS.supports)
function renderDeclBuilder(prop) {
  const val = prop.values[0];
  const chips = shuffle([prop.name, ':', val, ';']).map((txt, idx) => ({ idx, txt, used: false }));
  const built = [];

  function draw() {
    stage.innerHTML = `
      <span class="badge-chip gold">MODE 2 · DECLARATION BUILDER (${itemIdx + 1}/${sceneItems.length})</span>
      <p style="font-weight:600;margin:0.65rem 0;">Order the tokens into a legal CSS declaration inside <code>.card { ... }</code> (verified with <code>CSS.supports()</code>):</p>
      <div class="chip-rack">
        <span class="mono muted">.card {</span>
        ${built.map((b, i) => `<button type="button" class="tile-chip" data-rem="${i}">${escapeHtml(b.txt)}</button>`).join('')}
        <span class="mono muted">}</span>
      </div>
      <div class="chip-rack" style="margin-top:0.65rem;">
        ${chips.filter((c) => !c.used).map((c) => `<button type="button" class="tile-chip" data-add="${c.idx}">${escapeHtml(c.txt)}</button>`).join('')}
      </div>
      <div style="display:flex;gap:0.5rem;margin-top:0.85rem;">
        <button type="button" class="btn btn-primary clapper-btn" id="db-check">Cut! Validate Declaration</button>
        <button type="button" class="btn" id="db-clear">Clear</button>
      </div>
      <div id="css-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
    `;
    stage.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => {
      const c = chips.find((x) => x.idx === Number(b.dataset.add));
      if (c) { c.used = true; built.push(c); playClap(); draw(); }
    }));
    stage.querySelectorAll('[data-rem]').forEach((b) => b.addEventListener('click', () => {
      const [r] = built.splice(Number(b.dataset.rem), 1);
      if (r) r.used = false;
      draw();
    }));
    document.getElementById('db-clear').addEventListener('click', () => {
      built.splice(0, built.length);
      chips.forEach((c) => { c.used = false; });
      draw();
    });
    document.getElementById('db-check').addEventListener('click', () => {
      takesUsed++;
      const str = built.map((b) => b.txt).join(' ').replace(/\s*:\s*/, ': ').replace(/\s*;/, ';');
      const m = str.match(/^([a-z-]+)\s*:\s*(.+);$/i);
      const supported = m && (typeof CSS !== 'undefined' && CSS.supports ? CSS.supports(m[1], m[2]) : m[1] === prop.name);
      const fb = document.getElementById('css-fb');
      if (supported && m[1] === prop.name) {
        playSuccess();
        const { earned } = awardXP({ firstTake: true });
        triggerSuccessEffects(stage);
        completeCurrentItem(fb, `<strong>✓ Legal declaration! (+${earned} XP)</strong> <code>${escapeHtml(str)}</code>`);
      } else {
        loseReel(fb, 'Check property: value; order and semicolon.');
      }
    });
  }
  draw();
}

// 3. VALUE MATCHER
function renderValueMatcher(props) {
  let pickedProp = null;
  const matchedProps = new Set();
  const matchedValIds = new Set();
  const basePairs = pickDistinctValuePairs(props);
  const pairs = shuffle(basePairs);

  function draw() {
    const leftCount = props.length - matchedProps.size;
    stage.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.75rem;">
        <div style="display:flex;gap:0.45rem;flex-wrap:wrap;align-items:center;">
          <span class="badge-chip gold">MODE 3 · VALUE MATCHER (${itemIdx + 1}/${sceneItems.length})</span>
          <span class="badge-chip ${leftCount === 0 ? 'ok' : 'gold'}">Still needed: ${leftCount} / ${props.length}</span>
        </div>
        <button type="button" class="btn" id="css-reveal-btn">Reveal Answer</button>
      </div>
      <p style="font-weight:600;margin:0.65rem 0;">Connect each CSS property to its legal value:</p>
      <div class="two-col">
        <div style="display:grid;gap:0.5rem;">
          ${props.map((p) => `<button type="button" class="btn ${pickedProp === p.name ? 'btn-beam' : ''} ${matchedProps.has(p.name) ? 'btn-gold' : ''}" data-vp="${escapeHtml(p.name)}" ${matchedProps.has(p.name) ? 'disabled' : ''}><code>${escapeHtml(p.name)}</code></button>`).join('')}
        </div>
        <div style="display:grid;gap:0.5rem;">
          ${pairs.map((pr) => `<button type="button" class="btn ${matchedValIds.has(pr.id) ? 'btn-gold' : ''}" data-vid="${pr.id}" ${matchedValIds.has(pr.id) ? 'disabled' : ''}><code>${escapeHtml(pr.val)}</code></button>`).join('')}
        </div>
      </div>
      <div id="css-hint" class="directors-note" hidden style="margin-top:0.75rem;"></div>
      <div id="css-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
    `;
    renderHint(document.getElementById('css-hint'), () => '', basePairs.map((pr) => `${pr.prop}: ${pr.val}`).join(' | '));
    stage.querySelectorAll('[data-vp]').forEach((b) => b.addEventListener('click', () => { pickedProp = b.dataset.vp; draw(); }));
    stage.querySelectorAll('[data-vid]').forEach((b) => b.addEventListener('click', () => {
      if (!pickedProp) return;
      const clickedPair = pairs.find((pr) => pr.id === Number(b.dataset.vid));
      if (!clickedPair) return;
      takesUsed++;
      const remainingProps = props.filter((p) => !matchedProps.has(p.name));
      const remainingPairs = pairs.filter((pr) => !matchedValIds.has(pr.id));
      if (canMatchPropertyValue(pickedProp, clickedPair, remainingProps, remainingPairs)) {
        matchedProps.add(pickedProp);
        matchedValIds.add(clickedPair.id);
        pickedProp = null;
        playSuccess();
        if (matchedProps.size === props.length) {
          const { earned } = awardXP({ firstTake: true });
          triggerSuccessEffects(stage);
          completeCurrentItem(document.getElementById('css-fb'), `<strong>✓ Values matched! (+${earned} XP)</strong>`);
        } else {
          draw();
        }
      } else {
        pickedProp = null;
        loseReel(document.getElementById('css-fb'), 'That value belongs to a different property.');
      }
    }));
  }
  draw();
}

// 4. SELECTOR DECODER (answer computed dynamically via querySelectorAll)
function renderSelectorDecoder(puzzle) {
  const parser = new DOMParser();
  const miniDoc = parser.parseFromString(puzzle.html, 'text/html');
  const matchedSet = new Set([...miniDoc.body.querySelectorAll(puzzle.selector)]);
  const expectedIndices = new Set();
  puzzle.items.forEach((it, idx) => {
    const el = miniDoc.body.querySelector(it.path);
    if (el && matchedSet.has(el)) expectedIndices.add(idx);
  });

  const picked = new Set();

  function draw() {
    stage.innerHTML = `
      <span class="badge-chip gold">MODE 4 · SELECTOR DECODER (${itemIdx + 1}/${sceneItems.length})</span>
      <p style="font-weight:600;margin:0.65rem 0;">Which DOM nodes match <code>${escapeHtml(puzzle.selector)}</code>? (Verified live with <code>querySelectorAll</code>)</p>
      <div>
        ${puzzle.items.map((it, idx) => `<button type="button" class="mini-dom-node ${picked.has(idx) ? 'picked' : ''}" data-dom="${idx}">${picked.has(idx) ? '✓ ' : ''}${escapeHtml(it.label)}</button>`).join('')}
      </div>
      <div style="margin-top:0.85rem;">
        <button type="button" class="btn btn-primary clapper-btn" id="sd-check">Cut! Check Selection</button>
      </div>
      <div id="css-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
    `;
    stage.querySelectorAll('[data-dom]').forEach((b) => b.addEventListener('click', () => {
      const idx = Number(b.dataset.dom);
      if (picked.has(idx)) picked.delete(idx); else picked.add(idx);
      draw();
    }));
    document.getElementById('sd-check').addEventListener('click', () => {
      takesUsed++;
      const exact = picked.size === expectedIndices.size && [...expectedIndices].every((i) => picked.has(i));
      const fb = document.getElementById('css-fb');
      if (exact) {
        playSuccess();
        const { earned } = awardXP({ firstTake: true });
        triggerSuccessEffects(stage);
        completeCurrentItem(fb, `<strong>✓ Exact DOM match! (+${earned} XP)</strong>`);
      } else {
        loseReel(fb, `Expected ${expectedIndices.size} matching node(s) for ${puzzle.selector}.`);
      }
    });
  }
  draw();
}

// 5. SPECIFICITY DUEL (computed in code)
function renderSpecificityDuel(pair) {
  const [s1, s2] = pair;
  const sp1 = computeSpecificity(s1);
  const sp2 = computeSpecificity(s2);
  const cmp = compareSpecificity(sp1, sp2);
  const winnerIdx = cmp >= 0 ? 0 : 1;

  stage.innerHTML = `
    <span class="badge-chip gold">MODE 5 · SPECIFICITY DUEL (${itemIdx + 1}/${sceneItems.length})</span>
    <p style="font-weight:600;margin:0.65rem 0;">Compare <code>(inline, ids, classes, elements)</code> and pick the winning selector:</p>
    <div class="two-col">
      <button type="button" class="card" style="text-align:left;cursor:pointer;" data-duel="0">
        <span class="muted" style="font-size:0.82rem;">Rule A</span>
        <div class="mono" style="font-size:1.05rem;margin-top:0.3rem;color:var(--gold-300);">${escapeHtml(s1)}</div>
      </button>
      <button type="button" class="card" style="text-align:left;cursor:pointer;" data-duel="1">
        <span class="muted" style="font-size:0.82rem;">Rule B</span>
        <div class="mono" style="font-size:1.05rem;margin-top:0.3rem;color:var(--beam-500);">${escapeHtml(s2)}</div>
      </button>
    </div>
    <div id="css-fb" style="margin-top:0.85rem;" aria-live="polite"></div>
  `;
  stage.querySelectorAll('[data-duel]').forEach((b) => {
    b.addEventListener('click', () => {
      takesUsed++;
      const choice = Number(b.dataset.duel);
      const fb = document.getElementById('css-fb');
      if (choice === winnerIdx) {
        playSuccess();
        const { earned } = awardXP({ firstTake: true });
        triggerSuccessEffects(stage);
        completeCurrentItem(fb, `<strong>✓ Winner! (+${earned} XP)</strong> <code>${escapeHtml(s1)}</code> = ${formatSpecificity(sp1)} vs <code>${escapeHtml(s2)}</code> = ${formatSpecificity(sp2)}.`);
      } else {
        loseReel(fb, `Specificity check: ${s1} is ${formatSpecificity(sp1)}, while ${s2} is ${formatSpecificity(sp2)}.`);
      }
    });
  });
}

// 6. LAYOUT PUZZLE (boss — compares getComputedStyle against target)
function renderLayoutPuzzle(puzzle) {
  const targetInline = Object.entries(puzzle.targetStyles).map(([k, v]) => `${k}:${v}`).join(';');
  stage.innerHTML = `
    <span class="badge-chip gold">MODE 6 · LAYOUT PUZZLE BOSS (${itemIdx + 1}/${sceneItems.length})</span>
    <h2 class="cinema-title" style="margin:0.35rem 0 0.25rem;font-size:1.55rem;">${escapeHtml(puzzle.title)}</h2>
    <p class="muted" style="margin-top:0;">${escapeHtml(puzzle.description)}</p>
    <div class="two-col">
      <div>
        <p class="muted" style="margin:0 0 0.3rem;font-size:0.84rem;">Target Layout</p>
        <div class="layout-target-box" id="lp-target" style="${targetInline}">
          <div class="layout-child">Reel 1</div>
          <div class="layout-child">Reel 2</div>
          <div class="layout-child">Reel 3</div>
        </div>
      </div>
      <div>
        <p class="muted" style="margin:0 0 0.3rem;font-size:0.84rem;">Your Live Stage</p>
        <div class="layout-target-box" id="lp-live" style="${puzzle.defaultCss}">
          <div class="layout-child">Reel 1</div>
          <div class="layout-child">Reel 2</div>
          <div class="layout-child">Reel 3</div>
        </div>
      </div>
    </div>
    <label for="lp-editor" class="muted" style="display:block;font-size:0.85rem;margin:0.85rem 0 0.3rem;">Edit CSS declarations for <code>.stage</code>:</label>
    <textarea id="lp-editor" class="code-input" rows="4" style="width:100%;" spellcheck="false">${escapeHtml(puzzle.defaultCss)}</textarea>
    <div style="display:flex;gap:0.5rem;margin-top:0.65rem;flex-wrap:wrap;">
      <button type="button" class="btn btn-primary clapper-btn" id="lp-check">Action! Compare Computed Styles</button>
      <button type="button" class="btn" id="lp-hint-btn">Director's Cut Solution</button>
    </div>
    <div id="css-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
  `;

  const editor = document.getElementById('lp-editor');
  const liveBox = document.getElementById('lp-live');
  const targetBox = document.getElementById('lp-target');

  editor.addEventListener('input', () => {
    liveBox.setAttribute('style', editor.value);
  });

  document.getElementById('lp-hint-btn').addEventListener('click', () => {
    document.getElementById('css-fb').innerHTML = `<div class="directors-note">Director's Cut: <code>${escapeHtml(puzzle.solutionCss.replace(/\n/g, ' '))}</code></div>`;
  });

  document.getElementById('lp-check').addEventListener('click', () => {
    takesUsed++;
    liveBox.setAttribute('style', editor.value);
    const liveCs = getComputedStyle(liveBox);
    const targetCs = getComputedStyle(targetBox);
    const mismatches = [];
    for (const prop of Object.keys(puzzle.targetStyles)) {
      if (liveCs.getPropertyValue(prop) !== targetCs.getPropertyValue(prop)) {
        mismatches.push(`${prop} (expected ${targetCs.getPropertyValue(prop)}, got ${liveCs.getPropertyValue(prop)})`);
      }
    }
    const fb = document.getElementById('css-fb');
    if (mismatches.length === 0) {
      playPremiere();
      const { earned } = awardXP({ firstTake: true, bonus: 15 });
      triggerSuccessEffects(stage);
      completeCurrentItem(fb, `<strong>🎬 Computed styles match! (+${earned} XP)</strong>`);
    } else {
      loseReel(fb, `Mismatch on: ${mismatches.join('; ')}`);
    }
  });
}

function startScene(idx, { forceReset = false } = {}) {
  currentSceneIdx = Math.max(0, Math.min(idx, SCENES.length - 1));
  if (forceReset || !sessionDecks[currentSceneIdx]) {
    sessionDecks[currentSceneIdx] = buildSceneDeck(SCENES[currentSceneIdx].key);
  }
  sceneItems = sessionDecks[currentSceneIdx];
  const savedProgress = loadState().modules.css?.sceneProgress?.[currentSceneIdx] ?? 0;
  itemIdx = forceReset ? 0 : Math.max(0, Math.min(savedProgress, sceneItems.length - 1));
  reelsLeft = 3;
  takesUsed = 0;
  hintsUsed = 0;
  saveSceneProgress('css', currentSceneIdx, itemIdx);
  updateReelsUi();
  renderSceneStrip();
  renderCurrentItem();
}

const savedCss = loadState().modules.css || {};
startScene(savedCss.currentScene || 0);
