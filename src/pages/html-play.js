import htmlData from '../data/htmlElements.json' with { type: 'json' };
import { mountSandboxedHtmlPreview } from '../lib/sandbox.js';
import { awardXP, loadState, recordSceneCompletion, saveSceneProgress, spendHintXP } from '../lib/state.js';
import { playClap, playFail, playPremiere, playSuccess } from '../lib/sfx.js';
import { announce, escapeHtml, initShell, renderReels, showPersistentSuccess, shuffle, triggerShake, triggerSuccessEffects } from '../lib/ui.js';

initShell('html-play');

const SCENES = [
  { id: 1, title: 'Scene 1: Basics', desc: 'Headings, text, links, images, and lists' },
  { id: 2, title: 'Scene 2: Structure & Semantics', desc: 'Landmarks, quotes, dl, figure, edits' },
  { id: 3, title: 'Scene 3: Tables & Media', desc: 'Tables, picture, audio, video, track, image maps' },
  { id: 4, title: 'Scene 4: Forms Overview', desc: 'Form container, inputs, labels, meter, progress' },
  { id: 5, title: 'Scene 5: Metadata & Embedding', desc: 'Head, meta, link, script, iframe, svg, canvas' },
  { id: 6, title: 'Scene 6: Rare Elements & Final Cut', desc: 'ruby, bdi, wbr, details, dialog, obsolete warnings & Skeleton Boss' }
];

const SYNTAX_POOL = [
  { scene: 1, chips: ['<a', "href='https://example.com'", '>', 'Visit', '</a>'], answer: "<a href='https://example.com'>Visit</a>", preview: "<a href='https://example.com' target='_blank' rel='noopener noreferrer'>Visit Cinema Site</a>" },
  { scene: 1, chips: ['<img', "src='poster.jpg'", "alt='Movie poster'", '>'], answer: "<img src='poster.jpg' alt='Movie poster'>", preview: "<figure style='margin:0;'><div style='padding:0.75rem;border:1px solid #2A2F3D;border-radius:6px;'>🖼 Image rendered with alt='Movie poster'</div></figure>" },
  { scene: 1, chips: ['<ul>', '<li>', 'Popcorn', '</li>', '</ul>'], answer: '<ul><li>Popcorn</li></ul>', preview: '<ul><li>Popcorn</li></ul>' },
  { scene: 2, chips: ['<figure>', '<figcaption>', 'Opening scene', '</figcaption>', '</figure>'], answer: '<figure><figcaption>Opening scene</figcaption></figure>', preview: '<figure><figcaption>Opening scene</figcaption></figure>' },
  { scene: 2, chips: ['<time', "datetime='2025-07-18'", '>', 'July 18', '</time>'], answer: "<time datetime='2025-07-18'>July 18</time>", preview: "<p>Premiere: <time datetime='2025-07-18'>July 18</time></p>" },
  { scene: 3, chips: ['<table>', '<tr>', '<td>', 'Dune', '</td>', '</tr>', '</table>'], answer: '<table><tr><td>Dune</td></tr></table>', preview: '<table border="1" cellpadding="6"><tr><td>Dune</td></tr></table>' },
  { scene: 4, chips: ['<label', "for='seat'", '>', 'Seat', '</label>'], answer: "<label for='seat'>Seat</label>", preview: "<label for='seat'>Seat</label> <input id='seat' placeholder='A1'>" },
  { scene: 5, chips: ['<script', "type='module'", "src='app.js'", '>', '</script>'], answer: "<script type='module' src='app.js'></script>", preview: "<p>Module script tag valid: <code>&lt;script type='module' src='app.js'&gt;&lt;/script&gt;</code></p>" },
  { scene: 6, chips: ['<details>', '<summary>', 'Plot', '</summary>', '<p>Spoilers</p>', '</details>'], answer: '<details><summary>Plot</summary><p>Spoilers</p></details>', preview: '<details open><summary>Plot</summary><p>Spoilers</p></details>' }
];

const BUG_REELS = [
  {
    scene: 1,
    prompt: 'Click the faulty token and fix the misspelt image attribute:',
    tokens: ['<img', "scr='poster.jpg'", "alt='Dune poster'", '>'],
    bugIdx: 1,
    fix: "src='poster.jpg'",
    explanation: 'The attribute is src (source), not scr.'
  },
  {
    scene: 1,
    prompt: 'Click the faulty token and fix the closing tag:',
    tokens: ['<p>', 'Showtime at 7 PM', '</div >'],
    bugIdx: 2,
    fix: '</p>',
    explanation: 'A <p> element must be closed with </p>, not </div>.'
  },
  {
    scene: 2,
    prompt: 'Click the faulty token and add the missing required attribute on <abbr> or fix the tag:',
    tokens: ['<blockquote', "href='https://example.com'", '>', 'Quote', '</blockquote>'],
    bugIdx: 1,
    fix: "cite='https://example.com'",
    explanation: '<blockquote> uses cite for the source URL, not href.'
  },
  {
    scene: 3,
    prompt: 'Click the faulty token and fix the table header cell tag:',
    tokens: ['<thead>', '<tr>', '<tdscope="col">', 'Movie', '</th>', '</tr>', '</thead>'],
    bugIdx: 2,
    fix: "<th scope='col'>",
    explanation: 'Column headers in <thead> use <th> (matching </th>) with scope="col".'
  },
  {
    scene: 4,
    prompt: 'Click the faulty token and fix the attribute that connects <label> to <input id="mail">:',
    tokens: ['<label', "id='mail'", '>', 'Email', '</label>'],
    bugIdx: 1,
    fix: "for='mail'",
    explanation: '<label> points to a control id using the for attribute, not a duplicate id.'
  },
  {
    scene: 5,
    prompt: 'Click the faulty token and fix the viewport meta attribute:',
    tokens: ['<meta', "name='viewport'", "value='width=device-width, initial-scale=1'", '>'],
    bugIdx: 2,
    fix: "content='width=device-width, initial-scale=1'",
    explanation: '<meta name="..."> pairs with content="...", not value="...".'
  },
  {
    scene: 6,
    prompt: 'Click the faulty token — replace the obsolete <center> tag with modern semantic markup:',
    tokens: ['<center>', 'Now Showing', '</center>'],
    bugIdx: 0,
    fix: "<p style='text-align: center'>",
    explanation: '<center> is obsolete; use CSS text-align: center instead.'
  }
];

const sceneStrip = document.getElementById('html-scene-strip');
const stage = document.getElementById('html-stage');
const progressFill = document.getElementById('html-scene-progress');

const sessionDecks = {};
let currentSceneIdx = 0;
let sceneItems = [];
let itemIdx = 0;
let reelsLeft = 3;
let takesUsed = 0;
let hintsUsed = 0;
let activeHintHtml = '';

function updateReelsUi() {
  const host = document.getElementById('html-reels');
  if (host) host.innerHTML = renderReels(reelsLeft);
}

function renderSceneStrip() {
  const state = loadState();
  const starsMap = state.modules.html.stars || {};
  sceneStrip.innerHTML = SCENES.map((sc, idx) => {
    const stars = starsMap[idx] || 0;
    return `<button type="button" class="scene-tab ${idx === currentSceneIdx ? 'active' : ''}" data-sc="${idx}">${escapeHtml(sc.title.replace(/^Scene \d+:\s*/, ''))}${stars ? ` ${'★'.repeat(stars)}` : ''}</button>`;
  }).join('');

  sceneStrip.querySelectorAll('.scene-tab').forEach((btn) => {
    btn.addEventListener('click', () => startScene(Number(btn.dataset.sc)));
  });
}

function buildSceneDeck(sceneNum) {
  const sceneEls = htmlData.elements.filter((e) => e.scene === sceneNum);
  const deck = [];

  // 4 Tag Scramble items
  for (const el of shuffle(sceneEls).slice(0, 4)) {
    deck.push({ mode: 'tag-scramble', el });
  }

  // 1-2 Syntax Assembler items
  const synPool = SYNTAX_POOL.filter((s) => s.scene === sceneNum);
  for (const s of shuffle(synPool).slice(0, 2)) {
    deck.push({ mode: 'syntax-assembler', item: s });
  }

  // 1 Pair-Up (memory / matching)
  const pairEls = shuffle(sceneEls).slice(0, 4);
  if (pairEls.length >= 3) {
    deck.push({ mode: 'pair-up', items: pairEls });
  }

  // 1 Nest Check
  const nestSample = shuffle(htmlData.nestingRules).slice(0, 3);
  deck.push({ mode: 'nest-check', rules: nestSample });

  // 1 Bug Reel
  const bugs = BUG_REELS.filter((b) => b.scene === sceneNum);
  if (bugs.length > 0) {
    deck.push({ mode: 'bug-reel', bug: bugs[0] });
  }

  // Scene 6 adds Obsolete "Do not use" replacement + Final Cut skeleton boss
  if (sceneNum === 6) {
    deck.push({ mode: 'obsolete-check', items: shuffle(htmlData.obsoleteElements).slice(0, 4) });
    deck.push({ mode: 'final-cut', lines: htmlData.skeleton });
  }

  return shuffle(deck.slice(0, 10)).sort((a, b) => (a.mode === 'final-cut' ? 1 : b.mode === 'final-cut' ? -1 : 0));
}

function advanceItem() {
  itemIdx++;
  hintsUsed = 0;
  activeHintHtml = '';
  if (itemIdx >= sceneItems.length) {
    saveSceneProgress('html', currentSceneIdx, 0);
    delete sessionDecks[currentSceneIdx];
    finishScene();
  } else {
    saveSceneProgress('html', currentSceneIdx, itemIdx);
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

function loseReel(feedbackHost, message) {
  playFail();
  triggerShake(stage);
  reelsLeft = Math.max(0, reelsLeft - 1);
  updateReelsUi();
  if (reelsLeft === 0) {
    lockStageInputs();
    if (feedbackHost) {
      feedbackHost.innerHTML = `
        <div class="feedback-banner warn" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.75rem;">
          <div><strong>Out of Reels!</strong> ${escapeHtml(message)}</div>
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
            <button type="button" class="btn btn-beam" id="html-retry-take">Retry This Take (3 Reels)</button>
            <button type="button" class="btn btn-gold" id="html-replay-out">Restart Current Scene</button>
          </div>
        </div>
      `;
      feedbackHost.querySelector('#html-retry-take')?.addEventListener('click', () => {
        reelsLeft = 3;
        hintsUsed = 0;
        activeHintHtml = '';
        updateReelsUi();
        renderCurrentItem();
      });
      feedbackHost.querySelector('#html-replay-out')?.addEventListener('click', () => startScene(currentSceneIdx, { forceReset: true }));
    }
    return;
  }
  if (feedbackHost) {
    feedbackHost.innerHTML = `<div class="feedback-banner bad"><strong>✗ ${escapeHtml(message)}</strong></div>`;
  }
}

function finishScene() {
  progressFill.style.width = '100%';
  playPremiere();
  triggerSuccessEffects(stage);
  const { stars } = recordSceneCompletion('html', currentSceneIdx, Math.max(1, takesUsed - sceneItems.length + 1), reelsLeft);
  renderSceneStrip();
  stage.innerHTML = `
    <div style="text-align:center;padding:1.25rem 0;">
      <p class="badge-chip gold">PREMIERE COMPLETE</p>
      <h2 class="cinema-title" style="font-size:2.4rem;margin:0.4rem 0;">${escapeHtml(SCENES[currentSceneIdx].title)}</h2>
      <p style="font-size:1.5rem;color:var(--gold-500);margin:0.25rem 0;">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</p>
      <p class="muted">Reels remaining: ${reelsLeft}/3 · All ${sceneItems.length} takes cleared.</p>
      <div style="display:flex;justify-content:center;gap:0.75rem;flex-wrap:wrap;margin-top:1rem;">
        <button type="button" class="btn" id="replay-html-scene">Replay Reshuffled</button>
        ${currentSceneIdx < SCENES.length - 1 ? `<button type="button" class="btn btn-gold" id="next-html-scene">Next Scene →</button>` : ''}
      </div>
    </div>
  `;
  document.getElementById('replay-html-scene').addEventListener('click', () => startScene(currentSceneIdx, { forceReset: true }));
  document.getElementById('next-html-scene')?.addEventListener('click', () => startScene(currentSceneIdx + 1));
}

function renderHintControls(hintHost, getHintText, revealText = '') {
  if (hintHost && activeHintHtml) {
    hintHost.hidden = false;
    hintHost.innerHTML = activeHintHtml;
    hintHost.querySelector('#close-item-hint')?.addEventListener('click', () => {
      activeHintHtml = '';
      hintHost.hidden = true;
    });
  }
  const btn = document.getElementById('item-hint-btn');
  btn?.addEventListener('click', () => {
    if (!hintHost) return;
    if (hintsUsed >= 3) {
      hintHost.hidden = false;
      activeHintHtml = `<span>${escapeHtml("Director's Note: Maximum 3 hints used for this take (no extra XP charged).")}</span>`;
      hintHost.innerHTML = activeHintHtml;
      return;
    }
    if (!spendHintXP(5).ok) {
      hintHost.hidden = false;
      activeHintHtml = `<span>${escapeHtml("Director's Note: Need 5 XP for a hint (or click Reveal Answer).")}</span>`;
      hintHost.innerHTML = activeHintHtml;
      return;
    }
    hintsUsed++;
    hintHost.hidden = false;
    activeHintHtml = `<span><strong>Director's Note (-5 XP):</strong> ${escapeHtml(getHintText(hintsUsed))}</span>`;
    hintHost.innerHTML = activeHintHtml;
  });
  document.getElementById('item-reveal-btn')?.addEventListener('click', () => {
    if (!hintHost) return;
    hintsUsed = 3;
    hintHost.hidden = false;
    activeHintHtml = `<div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;">
      <span><strong>Director's Cut (Answer):</strong> <code>${escapeHtml(revealText)}</code></span>
      <button type="button" class="btn" id="close-item-hint" style="min-height:34px;">Close</button>
    </div>`;
    hintHost.innerHTML = activeHintHtml;
    hintHost.querySelector('#close-item-hint')?.addEventListener('click', () => {
      activeHintHtml = '';
      hintHost.hidden = true;
    });
  });
}

function renderCurrentItem() {
  const pct = Math.round((itemIdx / sceneItems.length) * 100);
  progressFill.style.width = `${pct}%`;
  const item = sceneItems[itemIdx];

  if (item.mode === 'tag-scramble') renderTagScramble(item.el);
  else if (item.mode === 'syntax-assembler') renderSyntaxAssembler(item.item);
  else if (item.mode === 'pair-up') renderPairUp(item.items);
  else if (item.mode === 'nest-check') renderNestCheck(item.rules);
  else if (item.mode === 'bug-reel') renderBugReel(item.bug);
  else if (item.mode === 'obsolete-check') renderObsoleteCheck(item.items);
  else if (item.mode === 'final-cut') renderFinalCut(item.lines);
}

// MODE 1: TAG SCRAMBLE
function renderTagScramble(el) {
  const decoys = currentSceneIdx >= 2 ? shuffle(['x', 'z', 'q', 'k']).slice(0, Math.min(2, currentSceneIdx)) : [];
  const letters = shuffle([...el.tag.split(''), ...decoys]).map((ch, idx) => ({ id: idx, ch, used: false }));
  const built = [];

  function draw() {
    stage.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.75rem;">
        <span class="badge-chip gold">MODE 1 · TAG SCRAMBLE (${itemIdx + 1}/${sceneItems.length})</span>
        <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
          <button type="button" class="btn" id="item-hint-btn">Director's Note (-5 XP)</button>
          <button type="button" class="btn" id="item-reveal-btn">Reveal Answer</button>
        </div>
      </div>
      <p style="font-size:1.05rem;font-weight:600;margin-top:0;">Clue (${escapeHtml(el.category)}): ${escapeHtml(el.description)}</p>
      <p class="muted" style="font-size:0.85rem;">Tap tiles to build the HTML tag name${decoys.length ? ' (watch out for decoy letters!)' : ''}:</p>
      <div class="chip-rack" aria-label="Built tag" style="font-size:1.25rem;align-items:center;">
        <span class="mono muted">&lt;</span>
        ${built.map((b, i) => `<button type="button" class="tile-chip" data-remove="${i}">${escapeHtml(b.ch)}</button>`).join('')}
        <span class="mono muted">&gt;</span>
      </div>
      <div class="chip-rack" style="margin-top:0.65rem;" aria-label="Available letter tiles">
        ${letters.filter((l) => !l.used).map((l) => `<button type="button" class="tile-chip" data-pick="${l.id}">${escapeHtml(l.ch)}</button>`).join('')}
      </div>
      <div style="display:flex;gap:0.5rem;margin-top:0.85rem;flex-wrap:wrap;">
        <button type="button" class="btn btn-primary clapper-btn" id="ts-check">Cut! Check Tag</button>
        <button type="button" class="btn" id="ts-clear">Clear</button>
      </div>
      <div id="item-hint" class="directors-note" hidden style="margin-top:0.75rem;"></div>
      <div id="item-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
    `;

    stage.querySelectorAll('[data-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tile = letters.find((l) => l.id === Number(btn.dataset.pick));
        if (tile) {
          tile.used = true;
          built.push(tile);
          playClap();
          draw();
        }
      });
    });
    stage.querySelectorAll('[data-remove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.remove);
        const [removed] = built.splice(idx, 1);
        if (removed) removed.used = false;
        draw();
      });
    });
    document.getElementById('ts-clear').addEventListener('click', () => {
      built.splice(0, built.length);
      letters.forEach((l) => { l.used = false; });
      draw();
    });
    document.getElementById('ts-check').addEventListener('click', () => {
      takesUsed++;
      const guess = built.map((b) => b.ch).join('');
      const fb = document.getElementById('item-fb');
      if (guess === el.tag) {
        playSuccess();
        const { earned } = awardXP({ firstTake: true, usedHint: hintsUsed > 0 });
        triggerSuccessEffects(stage);
        completeCurrentItem(fb, `<strong>✓ &lt;${escapeHtml(el.tag)}&gt; (+${earned} XP)</strong> Example: <code>${escapeHtml(el.example)}</code>`);
      } else {
        loseReel(fb, `Built "<${guess}>", expected a ${el.tag.length}-letter tag in ${el.category}.`);
      }
    });
    renderHintControls(document.getElementById('item-hint'), (lvl) => {
      if (lvl === 1) return `Hint 1/3: Category is "${el.category}" (${el.void ? 'void element' : 'paired tag'}).`;
      if (lvl === 2) return `Hint 2/3: Starts with "<${el.tag.slice(0, Math.min(2, el.tag.length))}" and has ${el.tag.length} letters.`;
      return `Hint 3/3 (Reveal): <${el.tag}>`;
    }, `<${el.tag}>`);
  }
  draw();
}

// MODE 2: SYNTAX ASSEMBLER
function renderSyntaxAssembler(item) {
  const pool = shuffle(item.chips.map((txt, idx) => ({ id: idx, txt, used: false })));
  const built = [];

  function draw() {
    stage.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.75rem;">
        <span class="badge-chip gold">MODE 2 · SYNTAX ASSEMBLER (${itemIdx + 1}/${sceneItems.length})</span>
        <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
          <button type="button" class="btn" id="item-hint-btn">Director's Note (-5 XP)</button>
          <button type="button" class="btn" id="item-reveal-btn">Reveal Answer</button>
        </div>
      </div>
      <p style="font-weight:600;margin-top:0;">Assemble the scrambled chips into a valid HTML element:</p>
      <div class="chip-rack">${built.map((b, i) => `<button type="button" class="tile-chip" data-rem="${i}">${escapeHtml(b.txt)}</button>`).join('') || '<span class="muted">Click chips below in order...</span>'}</div>
      <div class="chip-rack" style="margin-top:0.65rem;">${pool.filter((p) => !p.used).map((p) => `<button type="button" class="tile-chip" data-add="${p.id}">${escapeHtml(p.txt)}</button>`).join('')}</div>
      <div style="display:flex;gap:0.5rem;margin-top:0.85rem;">
        <button type="button" class="btn btn-primary clapper-btn" id="sa-check">Cut! Assemble</button>
        <button type="button" class="btn" id="sa-clear">Clear</button>
      </div>
      <div id="item-hint" class="directors-note" hidden style="margin-top:0.75rem;"></div>
      <div id="item-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
      <div id="sa-preview" class="preview-frame" hidden style="margin-top:0.75rem;"></div>
    `;
    stage.querySelectorAll('[data-add]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const c = pool.find((x) => x.id === Number(btn.dataset.add));
        if (c) { c.used = true; built.push(c); playClap(); draw(); }
      });
    });
    stage.querySelectorAll('[data-rem]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [r] = built.splice(Number(btn.dataset.rem), 1);
        if (r) r.used = false;
        draw();
      });
    });
    document.getElementById('sa-clear').addEventListener('click', () => {
      built.splice(0, built.length);
      pool.forEach((p) => { p.used = false; });
      draw();
    });
    document.getElementById('sa-check').addEventListener('click', () => {
      takesUsed++;
      const joined = built.map((b) => b.txt).join(' ').replace(/\s+>/g, '>').replace(/<\s+/g, '<').replace(/>\s+</g, '><').replace(/>\s+([^<\s])/g, '>$1').replace(/([^>\s])\s+<\//g, '$1</');
      const norm = (s) => s.replace(/\s+/g, '');
      const fb = document.getElementById('item-fb');
      if (norm(joined) === norm(item.answer)) {
        playSuccess();
        const { earned } = awardXP({ firstTake: true, usedHint: hintsUsed > 0 });
        triggerSuccessEffects(stage);
        const prev = document.getElementById('sa-preview');
        prev.hidden = false;
        mountSandboxedHtmlPreview(prev, item.preview);
        completeCurrentItem(fb, `<strong>✓ Valid element! (+${earned} XP)</strong> <code>${escapeHtml(item.answer)}</code>`);
      } else {
        loseReel(fb, 'Token order is not valid HTML yet. Check opening tag, attributes, content, and closing tag.');
      }
    });
    renderHintControls(document.getElementById('item-hint'), (lvl) => {
      if (lvl === 1) return 'Hint 1/3: Opening tag + attributes go first, then >, then text/children, then closing tag.';
      if (lvl === 2) return `Hint 2/3: Starts with "${item.chips[0]} ${item.chips[1]}"`;
      return `Hint 3/3 (Reveal): ${item.answer}`;
    }, item.answer);
  }
  draw();
}

// MODE 3: PAIR-UP (Flip-card memory mode & Match mode)
function renderPairUp(items) {
  let subMode = 'match';
  let selectedTag = null;
  const matchedTags = new Set();

  // Memory cards
  const cards = shuffle(
    items.flatMap((el) => [
      { key: el.tag, kind: 'tag', text: `<${el.tag}>`, flipped: false, matched: false },
      { key: el.tag, kind: 'desc', text: el.description, flipped: false, matched: false }
    ])
  );
  let openCards = [];

  function draw() {
    if (subMode === 'match') {
      const rightList = shuffle(items);
      const leftCount = items.length - matchedTags.size;
      stage.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.75rem;">
          <div style="display:flex;gap:0.45rem;flex-wrap:wrap;align-items:center;">
            <span class="badge-chip gold">MODE 3 · PAIR-UP (${itemIdx + 1}/${sceneItems.length})</span>
            <span class="badge-chip ${leftCount === 0 ? 'ok' : 'gold'}">Still needed: ${leftCount} / ${items.length}</span>
          </div>
          <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
            <button type="button" class="btn" id="item-reveal-btn">Reveal Answer</button>
            <button type="button" class="btn" id="toggle-pair-mode">Switch to Flip-Card Memory</button>
          </div>
        </div>
        <p style="font-weight:600;margin-top:0;">Tap a tag, then tap its matching purpose:</p>
        <div class="two-col">
          <div style="display:grid;gap:0.5rem;">
            ${items.map((el) => `<button type="button" class="btn ${selectedTag === el.tag ? 'btn-beam' : ''} ${matchedTags.has(el.tag) ? 'btn-gold' : ''}" data-ptag="${el.tag}" ${matchedTags.has(el.tag) ? 'disabled' : ''}>&lt;${el.tag}&gt;</button>`).join('')}
          </div>
          <div style="display:grid;gap:0.5rem;">
            ${rightList.map((el) => `<button type="button" class="btn" style="text-align:left;justify-content:flex-start;" data-pdesc="${el.tag}" ${matchedTags.has(el.tag) ? 'disabled' : ''}>${escapeHtml(el.description)}</button>`).join('')}
          </div>
        </div>
        <div id="item-hint" class="directors-note" hidden style="margin-top:0.75rem;"></div>
        <div id="item-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
      `;
      renderHintControls(document.getElementById('item-hint'), () => '', items.map((e) => `<${e.tag}> = ${e.description}`).join(' | '));
      document.getElementById('toggle-pair-mode').addEventListener('click', () => { subMode = 'memory'; draw(); });
      stage.querySelectorAll('[data-ptag]').forEach((b) => b.addEventListener('click', () => { selectedTag = b.dataset.ptag; draw(); }));
      stage.querySelectorAll('[data-pdesc]').forEach((b) => b.addEventListener('click', () => {
        if (!selectedTag) return;
        takesUsed++;
        if (b.dataset.pdesc === selectedTag) {
          matchedTags.add(selectedTag);
          selectedTag = null;
          playSuccess();
          if (matchedTags.size === items.length) {
            const { earned } = awardXP({ firstTake: true });
            triggerSuccessEffects(stage);
            completeCurrentItem(document.getElementById('item-fb'), `<strong>✓ All paired! (+${earned} XP)</strong>`);
          } else {
            draw();
          }
        } else {
          selectedTag = null;
          loseReel(document.getElementById('item-fb'), 'Mismatch! Try pairing the tag with its exact purpose.');
        }
      }));
    } else {
      const matchedPairsCount = cards.filter((c) => c.matched).length / 2;
      const leftPairs = items.length - matchedPairsCount;
      stage.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.75rem;">
          <div style="display:flex;gap:0.45rem;flex-wrap:wrap;align-items:center;">
            <span class="badge-chip gold">MODE 3 · FLIP-CARD MEMORY (${itemIdx + 1}/${sceneItems.length})</span>
            <span class="badge-chip ${leftPairs === 0 ? 'ok' : 'gold'}">Pairs still needed: ${leftPairs} / ${items.length}</span>
          </div>
          <button type="button" class="btn" id="toggle-pair-mode">Switch to Tap Match</button>
        </div>
        <div class="memory-grid">
          ${cards.map((c, idx) => `<button type="button" class="memory-card ${c.flipped ? 'flipped' : ''} ${c.matched ? 'matched' : ''}" data-card="${idx}" ${c.matched ? 'disabled' : ''}>${c.flipped || c.matched ? escapeHtml(c.text) : '🎬 Flip'}</button>`).join('')}
        </div>
        <div id="item-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
      `;
      document.getElementById('toggle-pair-mode').addEventListener('click', () => { subMode = 'match'; draw(); });
      stage.querySelectorAll('[data-card]').forEach((b) => {
        b.addEventListener('click', () => {
          const idx = Number(b.dataset.card);
          const card = cards[idx];
          if (card.flipped || card.matched || openCards.length >= 2) return;
          card.flipped = true;
          openCards.push(card);
          draw();
          if (openCards.length === 2) {
            const [c1, c2] = openCards;
            if (c1.key === c2.key && c1.kind !== c2.kind) {
              c1.matched = true;
              c2.matched = true;
              openCards = [];
              playSuccess();
              if (cards.every((c) => c.matched)) {
                const { earned } = awardXP({ firstTake: true });
                triggerSuccessEffects(stage);
                announce(`All memory pairs matched! +${earned} XP.`);
                completeCurrentItem(document.getElementById('item-fb'), `<strong>✓ All memory pairs matched! (+${earned} XP)</strong>`);
              } else {
                draw();
              }
            } else {
              setTimeout(() => {
                c1.flipped = false;
                c2.flipped = false;
                openCards = [];
                draw();
              }, 700);
            }
          }
        });
      });
    }
  }
  draw();
}

// MODE 4: NEST CHECK
function renderNestCheck(rules) {
  const targetRules = rules.filter((r) => r.allowedParents);
  const activeRule = targetRules[0] || htmlData.nestingRules[0];
  const candidateParents = shuffle([...new Set([...activeRule.allowedParents, 'p', 'div', 'span'])]);
  const placements = {};
  let selectedChild = activeRule.child;

  stage.innerHTML = `
    <span class="badge-chip gold">MODE 4 · NEST CHECK (${itemIdx + 1}/${sceneItems.length})</span>
    <p style="font-weight:600;margin:0.65rem 0;">Drag or click to place <code>&lt;${escapeHtml(activeRule.child)}&gt;</code> into a valid parent element:</p>
    <div style="margin-bottom:0.85rem;">
      <button type="button" class="tile-chip selected" draggable="true" id="nest-child-chip">&lt;${escapeHtml(activeRule.child)}&gt;</button>
    </div>
    <div class="grid-posters">
      ${candidateParents.map((p) => `
        <div class="nest-zone" data-parent="${escapeHtml(p)}">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <code>&lt;${escapeHtml(p)}&gt;...&lt;/${escapeHtml(p)}&gt;</code>
            <button type="button" class="btn nest-place-btn" data-parent="${escapeHtml(p)}" style="min-height:36px;font-size:0.8rem;">Place Inside</button>
          </div>
        </div>
      `).join('')}
    </div>
    <div id="item-fb" style="margin-top:0.85rem;" aria-live="polite"></div>
  `;

  const tryPlace = (parentTag) => {
    takesUsed++;
    const fb = document.getElementById('item-fb');
    if (activeRule.allowedParents.includes(parentTag)) {
      playSuccess();
      const { earned } = awardXP({ firstTake: true });
      triggerSuccessEffects(stage);
      completeCurrentItem(fb, `<strong>✓ Valid nesting! (+${earned} XP)</strong> ${escapeHtml(activeRule.reason)}`);
    } else {
      const forbiddenMatch = htmlData.nestingRules.find((r) => r.child === selectedChild && r.forbiddenParents?.includes(parentTag));
      loseReel(fb, forbiddenMatch ? forbiddenMatch.reason : activeRule.reason);
    }
  };

  stage.querySelector('#nest-child-chip').addEventListener('dragstart', (ev) => ev.dataTransfer.setData('text/plain', selectedChild));
  stage.querySelectorAll('.nest-zone').forEach((z) => {
    z.addEventListener('dragover', (ev) => ev.preventDefault());
    z.addEventListener('drop', (ev) => {
      ev.preventDefault();
      tryPlace(z.dataset.parent);
    });
  });
  stage.querySelectorAll('.nest-place-btn').forEach((b) => {
    b.addEventListener('click', () => tryPlace(b.dataset.parent));
  });
}

// MODE 5: BUG REEL
function renderBugReel(bug) {
  let pickedToken = null;

  function draw() {
    stage.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.75rem;">
        <span class="badge-chip gold">MODE 5 · BUG REEL (${itemIdx + 1}/${sceneItems.length})</span>
        <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
          <button type="button" class="btn" id="item-hint-btn">Director's Note (-5 XP)</button>
          <button type="button" class="btn" id="item-reveal-btn">Reveal Answer</button>
        </div>
      </div>
      <p style="font-weight:600;margin-top:0;">${escapeHtml(bug.prompt)}</p>
      <div class="chip-rack">
        ${bug.tokens.map((t, idx) => `<button type="button" class="tile-chip ${pickedToken === idx ? 'selected' : ''}" data-tok="${idx}">${escapeHtml(t)}</button>`).join('')}
      </div>
      ${pickedToken !== null ? `
        <div style="margin-top:0.85rem;display:flex;gap:0.5rem;flex-wrap:wrap;align-items:center;">
          <label for="bug-fix-input" class="muted">Replace <code>${escapeHtml(bug.tokens[pickedToken])}</code> with:</label>
          <input type="text" id="bug-fix-input" class="code-input" style="flex:1;min-width:180px;" placeholder="Type corrected token...">
          <button type="button" class="btn btn-primary clapper-btn" id="bug-submit">Patch Bug</button>
        </div>
      ` : '<p class="muted" style="font-size:0.85rem;margin-top:0.5rem;">Step 1: Click the faulty token above.</p>'}
      <div id="item-hint" class="directors-note" hidden style="margin-top:0.75rem;"></div>
      <div id="item-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
    `;
    stage.querySelectorAll('[data-tok]').forEach((b) => {
      b.addEventListener('click', () => { pickedToken = Number(b.dataset.tok); draw(); });
    });
    document.getElementById('bug-submit')?.addEventListener('click', () => {
      takesUsed++;
      const val = document.getElementById('bug-fix-input').value.trim().replace(/"/g, "'");
      const target = bug.fix.replace(/"/g, "'");
      const fb = document.getElementById('item-fb');
      if (pickedToken === bug.bugIdx && val.replace(/\s+/g, '') === target.replace(/\s+/g, '')) {
        playSuccess();
        const { earned } = awardXP({ firstTake: true, usedHint: hintsUsed > 0 });
        triggerSuccessEffects(stage);
        completeCurrentItem(fb, `<strong>✓ Bug patched! (+${earned} XP)</strong> ${escapeHtml(bug.explanation)}`);
      } else {
        loseReel(fb, pickedToken !== bug.bugIdx ? 'That token is fine — pick the broken token!' : 'Replacement syntax is not quite right yet.');
      }
    });
    renderHintControls(document.getElementById('item-hint'), (lvl) => {
      if (lvl === 1) return `Hint 1/3: ${bug.explanation}`;
      if (lvl === 2) return `Hint 2/3: Token #${bug.bugIdx + 1} is the bug.`;
      return `Hint 3/3 (Reveal): Replace with ${bug.fix}`;
    }, `Fix token #${bug.bugIdx + 1} (${bug.tokens[bug.bugIdx]}) -> ${bug.fix}`);
  }
  draw();
}

// OBSOLETE "DO NOT USE" CHECK
function renderObsoleteCheck(items) {
  const target = items[0];
  const choices = shuffle(items).map((x) => x.replacement);
  stage.innerHTML = `
    <span class="badge-chip warn">OBSOLETE TAG ALERT · DO NOT USE</span>
    <p style="font-weight:600;margin:0.65rem 0;">You spot legacy <code>&lt;${escapeHtml(target.tag)}&gt;</code> in old code. Choose the modern HTML/CSS replacement:</p>
    <div style="display:grid;gap:0.5rem;">
      ${choices.map((c) => `<button type="button" class="btn" data-rep="${escapeHtml(c)}">${escapeHtml(c)}</button>`).join('')}
    </div>
    <div id="item-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
  `;
  stage.querySelectorAll('[data-rep]').forEach((b) => {
    b.addEventListener('click', () => {
      takesUsed++;
      const fb = document.getElementById('item-fb');
      if (b.dataset.rep === target.replacement) {
        playSuccess();
        const { earned } = awardXP({ firstTake: true });
        completeCurrentItem(fb, `<strong>✓ Modernised! (+${earned} XP)</strong> ${escapeHtml(target.note)}`);
      } else {
        loseReel(fb, `<${target.tag}> is replaced by ${target.replacement}.`);
      }
    });
  });
}

// MODE 6: FINAL CUT (SKELETON BOSS)
function renderFinalCut(lines) {
  const pool = shuffle(lines.map((txt, idx) => ({ idx, txt: txt.trim(), used: false })));
  const ordered = [];

  function draw() {
    stage.innerHTML = `
      <span class="badge-chip gold">MODE 6 · FINAL CUT BOSS (${itemIdx + 1}/${sceneItems.length})</span>
      <h2 class="cinema-title" style="margin:0.4rem 0 0.25rem;font-size:1.6rem;">Rebuild the Full HTML5 Document Skeleton</h2>
      <p class="muted" style="margin-top:0;">Tap lines in exact top-to-bottom order:</p>
      <div class="chip-rack" style="flex-direction:column;align-items:stretch;">
        ${ordered.map((o, i) => `<button type="button" class="skeleton-line" data-rem="${i}"><span>${escapeHtml(o.txt)}</span><span>✕</span></button>`).join('') || '<span class="muted">Tap lines below to stack the document...</span>'}
      </div>
      <div class="chip-rack" style="flex-direction:column;align-items:stretch;margin-top:0.65rem;">
        ${pool.filter((p) => !p.used).map((p) => `<button type="button" class="skeleton-line" data-add="${p.idx}"><span>${escapeHtml(p.txt)}</span><span>+</span></button>`).join('')}
      </div>
      <div style="display:flex;gap:0.5rem;margin-top:0.85rem;">
        <button type="button" class="btn btn-primary clapper-btn" id="fc-check">Action! Verify Skeleton</button>
        <button type="button" class="btn" id="fc-clear">Reset Order</button>
      </div>
      <div id="item-fb" style="margin-top:0.75rem;" aria-live="polite"></div>
    `;
    stage.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => {
      const p = pool.find((x) => x.idx === Number(b.dataset.add));
      if (p) { p.used = true; ordered.push(p); playClap(); draw(); }
    }));
    stage.querySelectorAll('[data-rem]').forEach((b) => b.addEventListener('click', () => {
      const [r] = ordered.splice(Number(b.dataset.rem), 1);
      if (r) r.used = false;
      draw();
    }));
    document.getElementById('fc-clear').addEventListener('click', () => {
      ordered.splice(0, ordered.length);
      pool.forEach((p) => { p.used = false; });
      draw();
    });
    document.getElementById('fc-check').addEventListener('click', () => {
      takesUsed++;
      const expected = lines.map((l) => l.trim());
      const actual = ordered.map((o) => o.txt);
      const fb = document.getElementById('item-fb');
      if (actual.length === expected.length && actual.every((v, i) => v === expected[i])) {
        playPremiere();
        const { earned } = awardXP({ firstTake: true, bonus: 15 });
        triggerSuccessEffects(stage);
        completeCurrentItem(fb, `<strong>🎬 Final Cut Locked! (+${earned} XP)</strong>`);
      } else {
        loseReel(fb, 'Document structure order is off. Start with <!doctype html>, then <html lang=\'en\'>, <head>...</head>, <body>...</body>, </html>.');
      }
    });
  }
  draw();
}

function startScene(idx, { forceReset = false } = {}) {
  currentSceneIdx = Math.max(0, Math.min(idx, SCENES.length - 1));
  if (forceReset || !sessionDecks[currentSceneIdx]) {
    sessionDecks[currentSceneIdx] = buildSceneDeck(SCENES[currentSceneIdx].id);
  }
  sceneItems = sessionDecks[currentSceneIdx];
  const savedProgress = loadState().modules.html?.sceneProgress?.[currentSceneIdx] ?? 0;
  itemIdx = forceReset ? 0 : Math.max(0, Math.min(savedProgress, sceneItems.length - 1));
  reelsLeft = 3;
  takesUsed = 0;
  hintsUsed = 0;
  activeHintHtml = '';
  saveSceneProgress('html', currentSceneIdx, itemIdx);
  updateReelsUi();
  renderSceneStrip();
  renderCurrentItem();
}

const savedHtml = loadState().modules.html || {};
startScene(savedHtml.currentScene || 0);
