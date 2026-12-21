import { describe, it, expect, beforeEach } from 'vitest';
import { validateFormCode, evaluateFormMatches } from '../src/lib/htmlCheck.js';
import { validateFunctionWorkshop, validateTypeScope } from '../src/lib/jsCheck.js';
import { canMatchPropertyValue, compareSpecificity, computeSpecificity, pickDistinctValuePairs } from '../src/lib/cssTools.js';
import { matchesExpectedPrediction, normalisePrediction } from '../src/lib/sandbox.js';
import { awardXP, defaultState, loadState, resetAllProgress, saveModuleProgress, saveSceneProgress, spendHintXP, toggleTheme } from '../src/lib/state.js';
import functionTemplates from '../src/data/functionTemplates.json' with { type: 'json' };
import scopeChallenges from '../src/data/scopeChallenges.json' with { type: 'json' };

describe('HTML & Forms Validator (htmlCheck)', () => {
  it('accepts valid date input regardless of attribute order or quote style', () => {
    const res = validateFormCode(`<input max="2030-12-31" name='dob' type="date" min="2000-01-01">`, {
      element: 'input',
      type: 'date',
      attrs: { min: '*', max: '*' }
    });
    expect(res.ok).toBe(true);
    expect(res.issues.filter((i) => i.severity === 'error')).toHaveLength(0);
  });

  it('catches placeholder on date input and explains why', () => {
    const res = validateFormCode(`<input type="date" placeholder="YYYY-MM-DD" min="2025-01-01" max="2025-12-31">`, {
      element: 'input',
      type: 'date',
      attrs: { min: '*', max: '*' }
    });
    expect(res.ok).toBe(false);
    expect(res.issues.some((i) => i.message.includes('placeholder'))).toBe(true);
  });

  it('catches typos like requried or scr via Levenshtein tip', () => {
    const res = validateFormCode(`<input type="email" requried placeholder="a@b.com">`, {
      element: 'input',
      type: 'email',
      attrs: { required: true, placeholder: '*' }
    });
    expect(res.ok).toBe(false);
    expect(res.issues.some((i) => i.tip.includes('required'))).toBe(true);
  });

  it('validates min/max date format and integer maxlength', () => {
    const badDate = validateFormCode(`<input type="date" min="Jan 1 2025" max="2025-12-31">`);
    expect(badDate.ok).toBe(false);
    expect(badDate.issues[0].message).toContain('YYYY-MM-DD');

    const badLen = validateFormCode(`<input type="text" maxlength="abc">`);
    expect(badLen.ok).toBe(false);
    expect(badLen.issues[0].message).toContain('integer');
  });

  it('verifies datalist id matching for list attribute', () => {
    const missing = validateFormCode(`<input type="text" list="cities">`, {
      element: 'input',
      type: 'text',
      attrs: { list: '*' },
      needsDatalist: true
    });
    expect(missing.ok).toBe(false);

    const good = validateFormCode(`<input type="text" list="cities"><datalist id="cities"><option value="Vja"></option></datalist>`, {
      element: 'input',
      type: 'text',
      attrs: { list: '*' },
      needsDatalist: true
    });
    expect(good.ok).toBe(true);
  });
});

describe('Forms Match-the-Following Engine', () => {
  it('passes when all required pairs are linked and marks wrong pairs with whyNot notes', () => {
    const displayed = {
      elements: ['input'],
      types: ['date'],
      attributes: ['min', 'placeholder']
    };
    const badEval = evaluateFormMatches([
      { fromCol: 'A', fromId: 'input', toCol: 'B', toId: 'date' },
      { fromCol: 'B', fromId: 'date', toCol: 'C', toId: 'placeholder' }
    ], displayed);
    expect(badEval.pass).toBe(false);
    expect(badEval.results[0].valid).toBe(true);
    expect(badEval.results[1].valid).toBe(false);
    expect(badEval.results[1].reason).toContain('picker');
    expect(badEval.missing).toContain('date ↔ min');

    const goodEval = evaluateFormMatches([
      { fromCol: 'A', fromId: 'input', toCol: 'B', toId: 'date' },
      { fromCol: 'B', fromId: 'date', toCol: 'C', toId: 'min' }
    ], displayed);
    expect(goodEval.pass).toBe(true);
  });
});

describe('JavaScript Validators (jsCheck)', () => {
  it('rejects worked-example copy in Function Workshop', () => {
    const tpl = functionTemplates[0]; // Function Declaration
    const res = validateFunctionWorkshop(tpl.example, tpl, { logs: ['5'], error: null });
    expect(res.ok).toBe(false);
    expect(res.issues[0].message).toContain('copy');
  });

  it('accepts an original Function Declaration with return and console output', () => {
    const tpl = functionTemplates[0];
    const code = `function ticketTotal(seats, price) { return seats * price; }\nconsole.log(ticketTotal(3, 12));`;
    const res = validateFunctionWorkshop(code, tpl, { logs: ['36'], error: null });
    expect(res.ok).toBe(true);
  });

  it('checks Type the Scope tasks cleanly', () => {
    const task = scopeChallenges.typeScopeTasks[0]; // block-scoped-x
    const res = validateTypeScope(
      `if (true) { const x = 'Reel'; console.log(x); } console.log(typeof x);`,
      task,
      { logs: ['Reel', 'undefined'], error: null }
    );
    expect(res.ok).toBe(true);
  });
});

describe('Prediction Normalisation & State', () => {
  beforeEach(() => {
    localStorage.clear();
    resetAllProgress();
  });

  it('normalises quotes, whitespace, trailing periods, and short error names', () => {
    expect(normalisePrediction(`  'undefined'. `)).toBe('undefined');
    expect(matchesExpectedPrediction('ReferenceError', [], "ReferenceError: Cannot access 'h' before initialization")).toBe(true);
    expect(matchesExpectedPrediction('2   1.', ['2', '1'])).toBe(true);
    expect(matchesExpectedPrediction('3, 3, 3', ['3', '3', '3'])).toBe(true);
  });

  it('awards XP and enforces hint XP deductions', () => {
    expect(loadState().xp).toBe(defaultState().xp);
    expect(awardXP({ firstTake: true, usedHint: false }).earned).toBe(20);
    expect(loadState().xp).toBe(20);
    expect(spendHintXP(5).ok).toBe(true);
    expect(loadState().xp).toBe(15);
  });

  it('persists current Scene and item index across reloads', () => {
    saveModuleProgress('html', { currentScene: 3, currentItem: 4 });
    saveModuleProgress('css', { currentScene: 6, currentItem: 2 });
    const reloaded = loadState();
    expect(reloaded.modules.html.currentScene).toBe(3);
    expect(reloaded.modules.html.currentItem).toBe(4);
    expect(reloaded.modules.css.currentScene).toBe(6);
    expect(reloaded.modules.css.currentItem).toBe(2);

    saveSceneProgress('css', 0, 5);
    saveSceneProgress('css', 1, 2);
    const multiScene = loadState();
    expect(multiScene.modules.css.sceneProgress[0]).toBe(5);
    expect(multiScene.modules.css.sceneProgress[1]).toBe(2);
  });

  it('toggles and persists light/dark theme', () => {
    expect(loadState().theme).toBe('dark');
    expect(toggleTheme()).toBe('light');
    expect(loadState().theme).toBe('light');
    expect(toggleTheme()).toBe('dark');
  });

  it('migrates legacy webtcinema.v1 payloads additively and tracks Phase 1-3 XP/solves', async () => {
    const { awardTrackXP, recordJsSolve } = await import('../src/lib/state.js');
    localStorage.setItem('webtcinema.v1', JSON.stringify({
      version: 1,
      xp: 250,
      modules: {
        html: { currentScene: 2, currentItem: 3, completedScenes: [0], sceneProgress: { 0: 3 } }
      },
      stats: { totalCorrect: 12 }
    }));

    const migrated = loadState();
    expect(migrated.xp).toBe(250);
    expect(migrated.modules.html.currentScene).toBe(2);
    expect(migrated.modules.jsPopups.solvedIds).toEqual([]);
    expect(migrated.modules.jsEvents.solvedIds).toEqual([]);
    expect(migrated.modules.jsDom.solvedIds).toEqual([]);
    expect(migrated.modules.jsCore.solvedIds).toEqual([]);
    expect(migrated.modules.jsBrowser.solvedIds).toEqual([]);
    expect(migrated.stats.popupsXp).toBe(0);

    const xpRes = awardTrackXP('popupsXp', { firstTake: true, usedHint: false });
    expect(xpRes.earned).toBe(20);
    expect(loadState().xp).toBe(270);
    expect(loadState().stats.popupsXp).toBe(20);

    recordJsSolve('jsPopups', 'pop-01a');
    recordJsSolve('jsEvents', 'ev-01');
    recordJsSolve('jsDom', 'dom-01');
    recordJsSolve('jsCore', 'core-01');
    recordJsSolve('jsBrowser', 'br-01');
    const after = loadState();
    expect(after.modules.jsPopups.solvedIds).toContain('pop-01a');
    expect(after.modules.jsEvents.solvedIds).toContain('ev-01');
    expect(after.modules.jsDom.solvedIds).toContain('dom-01');
    expect(after.modules.jsCore.solvedIds).toContain('core-01');
    expect(after.modules.jsBrowser.solvedIds).toContain('br-01');
  });
});

describe('CSS Specificity Calculator & Value Matcher', () => {
  it('allows matching any duplicate legal value (e.g. 0 for min-width and min-height)', () => {
    const props = [
      { name: 'min-width', values: ['0', '200px'] },
      { name: 'min-height', values: ['0', '100vh'] },
      { name: 'width', values: ['auto', '100%'] }
    ];
    const dupPairs = [
      { id: 0, prop: 'min-width', val: '0' },
      { id: 1, prop: 'min-height', val: '0' },
      { id: 2, prop: 'width', val: 'auto' }
    ];
    expect(canMatchPropertyValue('min-width', dupPairs[1], props, dupPairs)).toBe(true);
    const distinct = pickDistinctValuePairs(props);
    expect(new Set(distinct.map((d) => d.val)).size).toBe(3);
  });
  it('computes specificity and treats :where() as zero', () => {
    const a = computeSpecificity('nav ul li.active');
    const b = computeSpecificity('#menu a');
    expect(a).toEqual([0, 0, 1, 3]);
    expect(b).toEqual([0, 1, 0, 1]);
    expect(compareSpecificity(a, b)).toBeLessThan(0);

    expect(computeSpecificity(':where(ul, ol) li')).toEqual([0, 0, 0, 1]);
    expect(computeSpecificity('form input[type="email"]:required')).toEqual([0, 0, 2, 2]);
  });
});
