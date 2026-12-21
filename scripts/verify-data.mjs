import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { runStageHeadless } from '../src/lib/stageHarness.js';

if (typeof globalThis.DOMParser === 'undefined') {
  globalThis.DOMParser = new JSDOM().window.DOMParser;
}
const { domEquals } = await import('../src/lib/htmlCheck.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const dataDir = path.join(rootDir, 'src', 'data');

const readJson = (name) => JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8'));

let failures = 0;
function assert(cond, msg) {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    failures++;
  }
}

// 1. Load all JSON files
const htmlElements = readJson('htmlElements.json');
const formElements = readJson('formElements.json');
const inputTypes = readJson('inputTypes.json');
const formAttributes = readJson('formAttributes.json');
const attributeRules = readJson('attributeRules.json');
const cssProperties = readJson('cssProperties.json');
const cssSelectors = readJson('cssSelectors.json');
const jsConcepts = readJson('jsConcepts.json');
const scopeChallenges = readJson('scopeChallenges.json');
const functionTemplates = readJson('functionTemplates.json');

// 2. Schema checks
assert(Array.isArray(htmlElements.elements) && htmlElements.elements.length >= 90, 'htmlElements.elements populated');
assert(Array.isArray(htmlElements.voidElements) && htmlElements.voidElements.length === 13, '13 HTML void elements');
assert(Array.isArray(htmlElements.obsoleteElements) && htmlElements.obsoleteElements.length >= 20, 'obsoleteElements populated');
assert(!htmlElements.elements.some((e) => e.tag === 'fencedframe'), 'fencedframe excluded from games');

assert(formElements.length === 14, `Expected 14 form elements, got ${formElements.length}`);
assert(inputTypes.length === 22, `Expected 22 input types, got ${inputTypes.length}`);
assert(formAttributes.filter((a) => !a.bonus).length === 29, 'Expected 29 core form attributes');

// 3. Cross-reference form tags against htmlElements.json
const htmlTagSet = new Set(htmlElements.elements.map((e) => e.tag));
for (const fe of formElements) {
  assert(htmlTagSet.has(fe.name), `Form element <${fe.name}> missing in htmlElements.json`);
}
for (const elKey of Object.keys(attributeRules.elementAttrs)) {
  assert(htmlTagSet.has(elKey), `attributeRules.elementAttrs key "${elKey}" missing in htmlElements.json`);
}

// 4. Cross-reference attributeRules against inputTypes and formAttributes
const typeSet = new Set(inputTypes.map((t) => t.type));
const attrSet = new Set(formAttributes.map((a) => a.name));

for (const [t, attrs] of Object.entries(attributeRules.typeAttrs)) {
  assert(typeSet.has(t), `attributeRules.typeAttrs key "${t}" missing in inputTypes.json`);
  for (const a of attrs) {
    assert(attrSet.has(a), `attributeRules.typeAttrs[${t}] references unknown attribute "${a}"`);
  }
}
for (const [el, attrs] of Object.entries(attributeRules.elementAttrs)) {
  for (const a of attrs) {
    assert(attrSet.has(a), `attributeRules.elementAttrs[${el}] references unknown attribute "${a}"`);
  }
}
for (const u of attributeRules.universal) {
  assert(attrSet.has(u), `attributeRules.universal references unknown attribute "${u}"`);
}
assert(Array.isArray(attributeRules.codeTakes) && attributeRules.codeTakes.length >= 20, 'At least 20 Code Take model answers');

// 5. CSS & JS schemas
assert(Array.isArray(cssProperties.properties) && cssProperties.properties.length >= 100, 'cssProperties.properties populated');
assert(Array.isArray(cssSelectors.selectors) && cssSelectors.selectors.length >= 40, 'cssSelectors.selectors populated');
assert(Array.isArray(jsConcepts.varLetConst) && jsConcepts.varLetConst.length === 3, 'varLetConst table present');
assert(Array.isArray(functionTemplates) && functionTemplates.length === 12, '12 function templates present');
assert(Array.isArray(scopeChallenges.predictChallenges) && scopeChallenges.predictChallenges.length === 35, '35 Scope Studio predict challenges');

// 6. Execute every predictChallenge in Node vm and verify output equals stored expected!
function formatArg(val) {
  if (typeof val === 'string') return val;
  if (val === undefined) return 'undefined';
  if (val === null) return 'null';
  if (typeof val === 'object') {
    try { return JSON.stringify(val); } catch { return String(val); }
  }
  return String(val);
}

async function runPredictChallenge(ch) {
  const logs = [];
  let error = null;
  const sandbox = {
    console: {
      log: (...args) => logs.push(args.map(formatArg).join(' '))
    },
    setTimeout,
    clearTimeout,
    Promise,
    Object,
    Array,
    Number,
    String,
    Error
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);

  try {
    if (ch.mode === 'script') {
      vm.runInContext(ch.code, ctx);
    } else {
      const fn = vm.runInContext(`new Function(${JSON.stringify(ch.code)})`, ctx);
      fn();
    }
  } catch (err) {
    error = `${err.name}: ${err.message}`;
  }

  if (ch.asyncWaitMs) {
    await new Promise((r) => setTimeout(r, ch.asyncWaitMs));
  }
  return { logs, error };
}

for (const ch of scopeChallenges.predictChallenges) {
  const res = await runPredictChallenge(ch);
  const expectedLogs = ch.expected || [];
  assert(
    JSON.stringify(res.logs) === JSON.stringify(expectedLogs),
    `Challenge ${ch.id} logs mismatch: expected ${JSON.stringify(expectedLogs)}, got ${JSON.stringify(res.logs)}`
  );
  if (ch.expectedError) {
    assert(
      res.error && res.error.startsWith(ch.expectedError.split(':')[0]),
      `Challenge ${ch.id} error mismatch: expected "${ch.expectedError}", got "${res.error}"`
    );
  } else {
    assert(!res.error, `Challenge ${ch.id} unexpected error: ${res.error}`);
  }
}

// 7. Validate & execute Phase 1-3 extension data files
const jsTracks = readJson('jsTracks.json');
const popupChallenges = readJson('popupChallenges.json');
const eventCatalog = readJson('eventCatalog.json');
const eventChallenges = readJson('eventChallenges.json');
const domApi = readJson('domApi.json');
const domChallenges = readJson('domChallenges.json');
const coreChallenges = readJson('coreChallenges.json');
const browserChallenges = readJson('browserChallenges.json');

assert(Array.isArray(jsTracks) && jsTracks.length >= 7, 'jsTracks.json populated');
assert(Array.isArray(popupChallenges.predictChallenges) && popupChallenges.predictChallenges.length >= 12, 'popupChallenges populated');
assert(Array.isArray(eventCatalog.events) && eventCatalog.events.length >= 60, 'eventCatalog populated');
assert(Array.isArray(eventChallenges.predictChallenges) && eventChallenges.predictChallenges.length >= 20, 'eventChallenges populated');
assert(Array.isArray(domApi.categories) && domApi.categories.length >= 5, 'domApi populated');
assert(Array.isArray(domChallenges.predictChallenges) && domChallenges.predictChallenges.length >= 25, 'domChallenges populated');
assert(Array.isArray(coreChallenges.predictChallenges) && coreChallenges.predictChallenges.length >= 50, 'coreChallenges populated');
assert(Array.isArray(browserChallenges.predictChallenges) && browserChallenges.predictChallenges.length >= 18, 'browserChallenges populated');

// Verify eventCatalog flags
for (const ev of eventCatalog.events) {
  assert(typeof ev.name === 'string' && ev.name.length > 0, `Event name valid`);
  assert(typeof ev.bubbles === 'boolean', `Event ${ev.name} bubbles flag boolean`);
  assert(typeof ev.cancelable === 'boolean', `Event ${ev.name} cancelable flag boolean`);
  assert(eventCatalog.categories.includes(ev.category), `Event ${ev.name} category "${ev.category}" valid`);
}

let stageVerifiedCount = 0;
let skippedBrowserCount = 0;

async function verifyChallengeList(list, label) {
  for (const ch of list) {
    if (ch.needsBrowser) {
      skippedBrowserCount++;
      continue;
    }
    const res = await runStageHeadless({
      JSDOM,
      fixtureHtml: ch.fixtureHtml || '',
      code: ch.starterCode || ch.code || '',
      audience: ch.audience || [],
      steps: ch.steps || [],
      storageSeed: ch.storageSeed || {},
      fetchRoutes: ch.fetchRoutes || {},
      asyncWaitMs: ch.asyncWaitMs || 0
    });
    stageVerifiedCount++;

    const exp = ch.expect || {};
    if (Array.isArray(exp.logs)) {
      assert(
        JSON.stringify(res.logs) === JSON.stringify(exp.logs),
        `${label} ${ch.id} logs mismatch: expected ${JSON.stringify(exp.logs)}, got ${JSON.stringify(res.logs)} (err=${res.error})`
      );
    }
    if (Array.isArray(exp.calls)) {
      assert(
        res.calls.length === exp.calls.length,
        `${label} ${ch.id} calls count mismatch: expected ${exp.calls.length}, got ${res.calls.length}`
      );
      exp.calls.forEach((ec, idx) => {
        const ac = res.calls[idx];
        if (!ac) return;
        if (ec.fn) assert(ac.fn === ec.fn, `${label} ${ch.id} call[${idx}].fn expected ${ec.fn}, got ${ac.fn}`);
        if ('result' in ec) assert(ac.result === ec.result, `${label} ${ch.id} call[${idx}].result expected ${ec.result}, got ${ac.result}`);
        if ('message' in ec) assert(ac.message === ec.message, `${label} ${ch.id} call[${idx}].message expected ${ec.message}, got ${ac.message}`);
      });
    }
    if (exp.error) {
      assert(
        res.error && res.error.startsWith(exp.error.split(':')[0]),
        `${label} ${ch.id} error mismatch: expected ${exp.error}, got ${res.error}`
      );
    } else {
      assert(!res.error, `${label} ${ch.id} unexpected error: ${res.error}`);
    }
  }
}

await verifyChallengeList(popupChallenges.predictChallenges, 'popup');
await verifyChallengeList(eventChallenges.predictChallenges, 'event');
await verifyChallengeList(domChallenges.predictChallenges, 'dom');
await verifyChallengeList(coreChallenges.predictChallenges, 'core');
await verifyChallengeList(browserChallenges.predictChallenges, 'browser');

// Verify DOM buildTasks starter solutions produce expectedDom
for (const bt of domChallenges.buildTasks) {
  const res = await runStageHeadless({
    JSDOM,
    fixtureHtml: bt.fixtureHtml,
    code: bt.starterCode,
    steps: bt.steps || []
  });
  stageVerifiedCount++;
  assert(!res.error, `dom buildTask ${bt.id} error: ${res.error}`);
  if (bt.expectedDom) {
    const eq = domEquals(res.dom, bt.expectedDom);
    assert(eq.ok, `dom buildTask ${bt.id} domEquals failed: ${eq.diffs.join('; ')}`);
  }
  if (bt.checkTotal) {
    const d = new JSDOM(`<body>${res.dom}</body>`).window.document;
    assert(d.getElementById('total')?.textContent === bt.checkTotal, `dom buildTask ${bt.id} total mismatch`);
    assert(d.querySelectorAll('.seat').length === bt.checkSeatsCount, `dom buildTask ${bt.id} seat count mismatch`);
  }
}

// Verify coreChallenges typeTasks starter solutions pass all testCases
for (const tt of coreChallenges.typeTasks) {
  for (const tc of tt.testCases) {
    const callCode = `${tt.starterCode}\nconsole.log(JSON.stringify(${tt.fnName}(...${JSON.stringify(tc.args)})));`;
    const res = await runStageHeadless({ JSDOM, code: callCode });
    stageVerifiedCount++;
    assert(!res.error, `core typeTask ${tt.id} error: ${res.error}`);
    assert(res.logs[0] === JSON.stringify(tc.expected), `core typeTask ${tt.id} expected ${JSON.stringify(tc.expected)}, got ${res.logs[0]}`);
  }
}

if (failures > 0) {
  console.error(`\nverify-data FAILED with ${failures} error(s).`);
  process.exit(1);
}
console.log(`verify-data PASSED: all schemas, ${scopeChallenges.predictChallenges.length} scope challenges, and ${stageVerifiedCount} Phase 1-3 challenges verified (${skippedBrowserCount} needsBrowser skipped in CI).`);
