import htmlData from '../data/htmlElements.json' with { type: 'json' };
import formElementsData from '../data/formElements.json' with { type: 'json' };
import inputTypesData from '../data/inputTypes.json' with { type: 'json' };
import formAttributesData from '../data/formAttributes.json' with { type: 'json' };
import cssPropsData from '../data/cssProperties.json' with { type: 'json' };
import cssSelectorsData from '../data/cssSelectors.json' with { type: 'json' };
import jsConcepts from '../data/jsConcepts.json' with { type: 'json' };
import functionTemplates from '../data/functionTemplates.json' with { type: 'json' };
import popupData from '../data/popupChallenges.json' with { type: 'json' };
import eventCatalog from '../data/eventCatalog.json' with { type: 'json' };
import domApi from '../data/domApi.json' with { type: 'json' };
import coreData from '../data/coreChallenges.json' with { type: 'json' };
import browserData from '../data/browserChallenges.json' with { type: 'json' };
import { formatRuntimeResult, mountSandboxedHtmlPreview, runInSandbox, runStageInSandbox } from '../lib/sandbox.js';
import { escapeHtml, initShell } from '../lib/ui.js';

initShell('reference');

const entries = [];

// HTML elements
for (const el of htmlData.elements) {
  entries.push({
    id: `html-${el.tag}`,
    topic: 'html',
    category: `HTML · ${el.category}`,
    title: `<${el.tag}>`,
    description: `${el.description}${el.void ? ' (Void element — no closing tag.)' : ''}`,
    syntax: el.attributes?.length ? `Attributes: ${el.attributes.join(', ')}` : 'Uses global HTML attributes.',
    example: el.example,
    mode: 'html'
  });
}

entries.push({
  id: 'html-global-attributes',
  topic: 'html',
  category: 'HTML · Global Attributes',
  title: 'Global Attributes (valid on every element)',
  description: 'Attributes accepted by all standard HTML elements.',
  syntax: htmlData.globalAttributes.join(', '),
  example: "<div id='hero' class='card' data-scene='1' aria-label='Spotlight'>Content</div>",
  mode: 'html'
});

entries.push({
  id: 'html-obsolete',
  topic: 'html',
  category: 'HTML · Obsolete (Do Not Use)',
  title: 'Obsolete Elements & Modern Replacements',
  description: 'Never use these in new code — use the modern semantic HTML or CSS equivalents.',
  syntax: htmlData.obsoleteElements.map((o) => `<${o.tag}> -> ${o.replacement}`).join(' | '),
  example: "<p style='text-align: center'>Modern replacement for &lt;center&gt;</p>",
  mode: 'html'
});

// Forms
for (const fe of formElementsData) {
  entries.push({
    id: `form-el-${fe.id}`,
    topic: 'forms',
    category: 'Forms · Elements (14)',
    title: fe.tag,
    description: fe.description,
    syntax: fe.attributes.length ? `Attributes: ${fe.attributes.join(', ')}` : 'No element-specific attributes.',
    example: fe.example,
    mode: 'html'
  });
}

for (const it of inputTypesData) {
  entries.push({
    id: `form-type-${it.type}`,
    topic: 'forms',
    category: `Forms · Input Types (${it.category})`,
    title: `type='${it.type}'`,
    description: it.description,
    syntax: it.formatHint ? `Format: ${it.formatHint}` : 'Standard <input> type.',
    example: it.example,
    mode: 'html'
  });
}

for (const fa of formAttributesData) {
  entries.push({
    id: `form-attr-${fa.name}`,
    topic: 'forms',
    category: fa.bonus ? 'Forms · Bonus Attributes' : 'Forms · Core Attributes (29)',
    title: fa.name,
    description: fa.description,
    syntax: `Applies to: ${fa.appliesTo}`,
    example: `<input ${fa.example}>`,
    mode: 'html'
  });
}

// CSS
for (const p of cssPropsData.properties) {
  entries.push({
    id: `css-prop-${p.name}`,
    topic: 'css',
    category: `CSS · ${p.category}`,
    title: p.name,
    description: p.description,
    syntax: `Values: ${p.values.join(' | ')}`,
    example: p.example,
    mode: 'css'
  });
}

for (const s of cssSelectorsData.selectors) {
  entries.push({
    id: `css-sel-${s.selector.replace(/[^a-z0-9]/gi, '-')}`,
    topic: 'css',
    category: `CSS · Selectors (${s.group})`,
    title: s.selector,
    description: s.description,
    syntax: s.selector,
    example: s.example,
    mode: 'css'
  });
}

for (const ar of cssPropsData.atRules) {
  entries.push({
    id: `css-at-${ar.name.replace('@', '')}`,
    topic: 'css',
    category: 'CSS · At-Rules',
    title: ar.name,
    description: ar.description,
    syntax: ar.syntax,
    example: ar.syntax,
    mode: 'css'
  });
}

for (const u of cssPropsData.units) {
  entries.push({
    id: `css-unit-${u.group.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    topic: 'css',
    category: 'CSS · Units & Functions',
    title: u.group,
    description: u.note,
    syntax: u.items.join(', '),
    example: 'font-size: clamp(1rem, 3vw, 2rem);',
    mode: 'css'
  });
}

// JS
for (const v of jsConcepts.varLetConst) {
  entries.push({
    id: `js-var-${v.keyword}`,
    topic: 'js',
    category: 'JS · Declarations',
    title: v.keyword,
    description: `${v.scope}. ${v.hoisting}. TDZ: ${v.tdz}.`,
    syntax: `Redeclare: ${v.redeclare} | Reassign: ${v.reassign} | window prop: ${v.windowProp}`,
    example: `${v.keyword} scene = 1;\nconsole.log(scene);`,
    mode: 'js'
  });
}

for (const sc of jsConcepts.scopeConcepts) {
  entries.push({
    id: `js-scope-${sc.term.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    topic: 'js',
    category: 'JS · Scope & Errors',
    title: sc.term,
    description: sc.definition,
    syntax: sc.term,
    example: `let title = 'Lobby';\n{ let title = 'Stage'; console.log(title); }\nconsole.log(title);`,
    mode: 'js'
  });
}

for (const f of functionTemplates) {
  entries.push({
    id: `js-fn-${f.id}`,
    topic: 'js',
    category: 'JS · Function Forms',
    title: f.name,
    description: f.definition,
    syntax: f.syntax,
    example: f.example,
    mode: 'js'
  });
}

for (const t of jsConcepts.typesAndOperators) {
  entries.push({
    id: `js-type-${t.category.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    topic: 'js',
    category: 'JS · Types & Operators',
    title: t.category,
    description: t.note,
    syntax: t.items.join(', '),
    example: `console.log(typeof 42, typeof null, Boolean(''));`,
    mode: 'js'
  });
}

for (const b of jsConcepts.builtins) {
  entries.push({
    id: `js-builtin-${b.group.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    topic: 'js',
    category: `JS · Built-in Methods (${b.group})`,
    title: `${b.group} Methods`,
    description: `Core ${b.group} built-ins students should master.`,
    syntax: b.items.join(', '),
    example: `console.log(${b.example});`,
    mode: 'js'
  });
}

// Pop-ups & Dialogs
for (const def of popupData.definitions) {
  const slug = def.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  let example = `console.log('Use non-blocking UI where possible.');`;
  let fixtureHtml = '';
  if (def.name.startsWith('alert(')) example = `const res = alert('Tickets reserved!');\nconsole.log('alert returned:', res);`;
  else if (def.name.startsWith('confirm(')) example = `const ok = confirm('Proceed to checkout?');\nconsole.log('confirm returned:', ok);`;
  else if (def.name.startsWith('prompt(')) example = `const guest = prompt('Guest name?', 'Vasu');\nconsole.log('prompt returned:', guest);`;
  else if (def.name === '<dialog>') {
    fixtureHtml = `<dialog id='demo-d'><p>Screening at 7:00 PM</p><form method='dialog'><button value='ok'>Book</button></form></dialog>`;
    example = `const d = document.getElementById('demo-d');\nd.close('ok');\nconsole.log('returnValue:', d.returnValue);`;
  } else if (def.name === 'Popover API') {
    fixtureHtml = `<button popovertarget='tip'>Info</button><div id='tip' popover>Matinee discount active.</div>`;
    example = `console.log('Popover target:', document.querySelector('[popover]').id);`;
  } else if (def.name === 'Toasts & Status') {
    fixtureHtml = `<div role='status' aria-live='polite' id='toast'>Seat A1 held.</div>`;
    example = `console.log(document.getElementById('toast').textContent);`;
  } else if (def.name === 'console methods') {
    example = `console.log('Show', 1, true);\nconsole.warn('Low seats left');`;
  }
  entries.push({
    id: `popup-${slug}`,
    topic: 'popups',
    category: 'Pop-ups & Dialogs',
    title: def.name,
    description: `${def.purpose} ${def.note}`,
    syntax: `Returns: ${def.returns}`,
    example,
    fixtureHtml,
    mode: 'stage'
  });
}

// Event Catalog, Registration & Event Object Properties
for (const reg of eventCatalog.registrationWays) {
  const slug = reg.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  entries.push({
    id: `event-reg-${slug}`,
    topic: 'events',
    eventCategory: 'Registration',
    category: 'Events · Handler Registration',
    title: reg.name,
    description: reg.notes,
    syntax: reg.syntax,
    fixtureHtml: `<button id='btn'>Book</button>`,
    example: `const btn = document.getElementById('btn');\nbtn.addEventListener('click', (e) => console.log(e.type, this === window));\nbtn.click();`,
    mode: 'stage'
  });
}

for (const ev of eventCatalog.events) {
  const slug = ev.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  entries.push({
    id: `event-cat-${slug}`,
    topic: 'events',
    eventCategory: ev.category,
    bubbles: ev.bubbles,
    cancelable: ev.cancelable,
    category: `Events · ${ev.category}`,
    title: ev.name,
    description: `Trigger: ${ev.trigger}. Typical use: ${ev.use}.`,
    syntax: `bubbles: ${ev.bubbles ? 'Yes' : 'No'} | cancelable: ${ev.cancelable ? 'Yes' : 'No'}`,
    fixtureHtml: `<div id='wrap'><button id='target'>Test Target</button></div>`,
    example: `const el = document.getElementById('target');\nel.addEventListener('${ev.name}', (e) => console.log(e.type, 'bubbles:', e.bubbles));\nel.dispatchEvent(new Event('${ev.name}', { bubbles: ${ev.bubbles}, cancelable: ${ev.cancelable} }));`,
    mode: 'stage'
  });
}

for (const prop of eventCatalog.eventObjectProps) {
  const slug = prop.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  entries.push({
    id: `event-prop-${slug}`,
    topic: 'events',
    eventCategory: 'Event Object',
    category: `Event Object · ${prop.group}`,
    title: `event.${prop.name}`,
    description: prop.description,
    syntax: `${prop.group} member`,
    fixtureHtml: `<div id='outer'><button id='btn'>Action</button></div>`,
    example: `document.getElementById('outer').addEventListener('click', (e) => {\n  console.log('type:', e.type, 'target:', e.target.id, 'currentTarget:', e.currentTarget.id, 'phase:', e.eventPhase);\n});\ndocument.getElementById('btn').click();`,
    mode: 'stage'
  });
}

// DOM API by task
for (const group of domApi.categories) {
  for (const item of group.items) {
    const slug = item.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    entries.push({
      id: `dom-${slug}`,
      topic: 'dom',
      category: `DOM API · ${group.group}`,
      title: item.name,
      description: item.does,
      syntax: `Returns: ${item.returns}`,
      fixtureHtml: `<ul id='shows' class='shows'><li class='show' data-seat-no='A1'>Dune</li><li class='show'>Arrival</li></ul><form id='f'><input name='email' value='hi@example.com'></form>`,
      example: `${item.example};\nconsole.log('Ready:', document.querySelectorAll('#shows li').length);`,
      mode: 'stage'
    });
  }
}

// Core Built-ins
for (const mm of coreData.methodMatches) {
  const slug = mm.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  entries.push({
    id: `core-${slug}`,
    topic: 'core',
    category: 'Core JS · Built-ins',
    title: mm.name,
    description: mm.does,
    syntax: `Returns: ${mm.returns}`,
    example: `console.log(${mm.name.includes('JSON') ? `JSON.stringify({ screen: 1, ok: true })` : mm.name.includes('Object.entries') ? `JSON.stringify(Object.entries({ a: 1, b: 2 }))` : mm.name.includes('padStart') ? `'7'.padStart(3, '0')` : `[1, 2, 3].map(n => n * 2).join(', ')`});`,
    mode: 'js'
  });
}

for (const ch of coreData.predictChallenges) {
  if (ch.level >= 2 || ch.scene === 1 || ch.scene === 5 || ch.scene === 6) {
    entries.push({
      id: `core-ref-${ch.id}`,
      topic: 'core',
      category: `Core JS · ${coreData.scenes.find((s) => s.id === ch.scene)?.title || 'Core'}`,
      title: ch.title,
      description: ch.explanation,
      syntax: ch.prompt,
      example: ch.starterCode,
      mode: 'js'
    });
  }
}

// Browser APIs
for (const bom of browserData.bomQuickCards) {
  entries.push({
    id: `browser-bom-${bom.api}`,
    topic: 'browser',
    category: 'Browser · BOM',
    title: bom.api,
    description: bom.summary,
    syntax: `window.${bom.api}`,
    example: bom.api === 'location'
      ? `const u = new URL('https://webtcinema.example/shows?genre=sci-fi#imax');\nconsole.log(u.pathname, u.searchParams.get('genre'), u.hash);`
      : `console.log('${bom.api} type:', typeof ${bom.api === 'window' ? 'window' : bom.api});`,
    mode: 'stage'
  });
}

for (const br of browserData.predictChallenges) {
  entries.push({
    id: `browser-ref-${br.id}`,
    topic: 'browser',
    category: `Browser & Async · ${browserData.scenes.find((s) => s.id === br.scene)?.title || 'Browser'}`,
    title: br.title,
    description: br.explanation,
    syntax: br.prompt,
    example: br.starterCode,
    storageSeed: br.storageSeed || null,
    fetchRoutes: br.fetchRoutes || null,
    asyncWaitMs: br.asyncWaitMs || 80,
    mode: 'stage'
  });
}

const grid = document.getElementById('ref-grid');
const countEl = document.getElementById('ref-count');
const searchInput = document.getElementById('ref-search');
const dialog = document.getElementById('try-it-dialog');
const tryEditor = document.getElementById('try-it-editor');
const tryOut = document.getElementById('try-it-output');

let activeTopic = 'all';
let activeTryMode = 'html';
let activeTryEntry = null;
const evFiltersBar = document.getElementById('event-catalog-filters');
const evCatFilter = document.getElementById('ev-cat-filter');
const evBubbleFilter = document.getElementById('ev-bubble-filter');
const evCancelFilter = document.getElementById('ev-cancel-filter');

if (evCatFilter) {
  for (const cat of ['Registration', 'Event Object', ...eventCatalog.categories]) {
    const opt = document.createElement('option');
    opt.value = cat;
    opt.textContent = cat;
    evCatFilter.appendChild(opt);
  }
}

function renderList() {
  if (evFiltersBar) {
    evFiltersBar.hidden = activeTopic !== 'events';
  }
  const q = searchInput.value.trim().toLowerCase();
  const catVal = evCatFilter ? evCatFilter.value : 'all';
  const bubbleVal = evBubbleFilter ? evBubbleFilter.value : 'all';
  const cancelVal = evCancelFilter ? evCancelFilter.value : 'all';

  const filtered = entries.filter((e) => {
    if (activeTopic !== 'all' && e.topic !== activeTopic) return false;
    if (activeTopic === 'events') {
      if (catVal !== 'all' && e.eventCategory !== catVal) return false;
      if (bubbleVal === 'yes' && e.bubbles !== true) return false;
      if (bubbleVal === 'no' && e.bubbles !== false) return false;
      if (cancelVal === 'yes' && e.cancelable !== true) return false;
      if (cancelVal === 'no' && e.cancelable !== false) return false;
    }
    if (!q) return true;
    return (
      e.title.toLowerCase().includes(q) ||
      e.category.toLowerCase().includes(q) ||
      e.description.toLowerCase().includes(q) ||
      e.syntax.toLowerCase().includes(q)
    );
  });

  countEl.textContent = `Showing ${filtered.length} of ${entries.length} reference entries`;
  grid.innerHTML = filtered.slice(0, 120).map((e) => {
    const evFlags = typeof e.bubbles === 'boolean'
      ? ` <span class="badge-chip">${e.bubbles ? 'Bubbles' : 'No Bubble'}</span> <span class="badge-chip">${e.cancelable ? 'Cancelable' : 'Not Cancelable'}</span>`
      : '';
    return `
    <article class="card" id="${escapeHtml(e.id)}">
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.5rem;">
        <div>
          <span class="badge-chip gold">${escapeHtml(e.category)}</span>${evFlags}
          <h2 class="mono" style="margin:0.35rem 0 0;font-size:1.2rem;color:var(--ivory-100);">${escapeHtml(e.title)}</h2>
        </div>
        <div style="display:flex;gap:0.45rem;" class="no-print">
          <a href="#${escapeHtml(e.id)}" class="btn" style="min-height:38px;padding:0.25rem 0.65rem;font-size:0.82rem;"># Link</a>
          <button type="button" class="btn btn-beam try-it-btn" data-entry-id="${escapeHtml(e.id)}" style="min-height:38px;padding:0.25rem 0.75rem;font-size:0.82rem;">Try it</button>
        </div>
      </div>
      <p style="margin:0.5rem 0;">${escapeHtml(e.description)}</p>
      <p class="muted" style="margin:0 0 0.5rem;font-size:0.86rem;"><code>${escapeHtml(e.syntax)}</code></p>
      <pre class="mono" style="background:var(--ink-950);padding:0.65rem;border-radius:6px;margin:0;overflow-x:auto;font-size:0.85rem;"><code>${escapeHtml(e.example)}</code></pre>
    </article>
  `;
  }).join('') + (filtered.length > 120 ? `<p class="muted">Showing first 120 matches — narrow your search to inspect more.</p>` : '');

  grid.querySelectorAll('.try-it-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const entry = entries.find((x) => x.id === btn.dataset.entryId);
      if (!entry) return;
      activeTryMode = entry.mode;
      activeTryEntry = entry;
      document.getElementById('try-it-title').textContent = `Try It — ${entry.title}`;
      document.getElementById('try-it-subtitle').textContent = `${entry.category} · Runs inside a sandboxed iframe.`;
      tryEditor.value = entry.mode === 'css'
        ? `<div class="box demo card btn">\n  <h2>Preview Box</h2>\n  <p>Edit CSS below!</p>\n</div>\n<style>\n.box {\n  ${entry.example}\n}\n</style>`
        : entry.example;
      runTryIt();
      dialog.showModal();
    });
  });
}

async function runTryIt() {
  const code = tryEditor.value;
  if (activeTryMode === 'js') {
    const res = await runInSandbox(code, { mode: 'function', asyncWaitMs: 120 });
    tryOut.innerHTML = `<pre class="mono" style="margin:0;white-space:pre-wrap;">${escapeHtml(formatRuntimeResult(res) || '(no console output)')}</pre>`;
  } else if (activeTryMode === 'stage') {
    const res = await runStageInSandbox({
      fixtureHtml: activeTryEntry?.fixtureHtml || '',
      code,
      audience: [{ prompt: 'Vasu' }, { confirm: true }, { ok: true }],
      storageSeed: activeTryEntry?.storageSeed || undefined,
      fetchRoutes: activeTryEntry?.fetchRoutes || undefined,
      asyncWaitMs: activeTryEntry?.asyncWaitMs || 80
    });
    const parts = [];
    const logOut = formatRuntimeResult({ logs: res.logs, error: res.error });
    if (logOut) parts.push(logOut);
    if (res.calls?.length) {
      parts.push(`Mock Pop-up Calls:\n${res.calls.map((c) => `• ${c.fn}('${c.message || ''}') → ${JSON.stringify(c.result)}`).join('\n')}`);
    }
    tryOut.innerHTML = `<pre class="mono" style="margin:0;white-space:pre-wrap;">${escapeHtml(parts.join('\n\n') || '(no console output)')}</pre>`;
  } else {
    mountSandboxedHtmlPreview(tryOut, code);
  }
}

document.getElementById('try-it-run').addEventListener('click', runTryIt);
document.getElementById('close-try-it').addEventListener('click', () => dialog.close());
document.getElementById('print-sheet-btn').addEventListener('click', () => window.print());

searchInput.addEventListener('input', renderList);
evCatFilter?.addEventListener('change', renderList);
evBubbleFilter?.addEventListener('change', renderList);
evCancelFilter?.addEventListener('change', renderList);
document.getElementById('ref-filter-strip').querySelectorAll('.scene-tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#ref-filter-strip .scene-tab').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    activeTopic = btn.dataset.topic;
    renderList();
  });
});

renderList();

if (window.location.hash) {
  const target = document.getElementById(window.location.hash.slice(1));
  if (target) {
    target.style.borderColor = 'var(--gold-500)';
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}
