import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { domEquals } from '../src/lib/htmlCheck.js';
import {
  usesCall,
  usesMember,
  forbids,
  hasDelegation,
  callsPreventDefault,
  declaresFunctionNamed,
  checkAstRules
} from '../src/lib/jsCheck.js';
import {
  createAudienceShim,
  createStorageShim,
  createFetchShim,
  runStageHeadless
} from '../src/lib/stageHarness.js';

describe('domEquals', () => {
  it('ignores whitespace, attribute order, and class order', () => {
    const a = `
      <article class="ticket vip">
        <h2>Dune</h2>
        <p data-seat="A1" id="p1">Seat A1</p>
      </article>
    `;
    const b = `<article class="vip ticket"><h2>Dune</h2><p id="p1" data-seat="A1">Seat   A1</p></article>`;
    const res = domEquals(a, b);
    expect(res.ok).toBe(true);
    expect(res.diffs).toHaveLength(0);
  });

  it('reports human-readable differences when tags, text, or attributes differ', () => {
    const res = domEquals(`<ul class="a"><li>One</li></ul>`, `<ul class="b"><li>Two</li><li>Three</li></ul>`);
    expect(res.ok).toBe(false);
    expect(res.diffs.some((d) => d.includes('class'))).toBe(true);
    expect(res.diffs.some((d) => d.includes('child node'))).toBe(true);
  });
});

describe('Acorn AST Helpers', () => {
  it('detects calls, members, forbidden APIs, delegation, preventDefault, and named functions', () => {
    const code = `
      function handleSeat(e) {
        e.preventDefault();
        const seat = e.target.closest('.seat');
        if (seat) seat.classList.toggle('selected');
      }
      grid.addEventListener('click', handleSeat);
    `;
    expect(usesCall(code, 'addEventListener')).toBe(true);
    expect(usesMember(code, 'addEventListener')).toBe(true);
    expect(hasDelegation(code)).toBe(true);
    expect(callsPreventDefault(code)).toBe(true);
    expect(declaresFunctionNamed(code, 'handleSeat')).toBe(true);
    expect(forbids(code, ['innerHTML'])).toEqual([]);

    const unsafe = `root.innerHTML = userInput;`;
    expect(forbids(unsafe, ['innerHTML'])).toEqual(['innerHTML']);
    expect(checkAstRules(unsafe, { forbid: ['innerHTML'] }).ok).toBe(false);
  });
});

describe('Scripted Audience Shim, Storage Shim & Fetch Mock', () => {
  it('records alert/confirm/prompt calls and throws AudienceExhausted when queue runs dry', () => {
    const shim = createAudienceShim([
      { confirm: true },
      { ok: true },
      { prompt: 'Vasu' },
      { prompt: '' },
      { prompt: null }
    ]);
    expect(shim.confirm('Buy?')).toBe(true);
    expect(shim.prompt('Name?', 'Guest')).toBe('Guest');
    expect(shim.prompt('Name?', 'Guest')).toBe('Vasu');
    expect(shim.prompt('Empty?')).toBe('');
    expect(shim.prompt('Cancel?')).toBeNull();
    expect(shim.alert('Done')).toBeUndefined();
    expect(shim.calls).toHaveLength(6);
    expect(() => shim.confirm('Extra?')).toThrow(/AudienceExhausted/);
  });

  it('coerces Storage values to strings and mocks fetch routes accurately', async () => {
    const ls = createStorageShim();
    ls.setItem('n', 5);
    expect(typeof ls.getItem('n')).toBe('string');
    expect(ls.getItem('n')).toBe('5');
    expect(ls.getItem('missing')).toBeNull();
    expect(ls.length).toBe(1);
    ls.clear();
    expect(ls.length).toBe(0);

    const mockFetch = createFetchShim({
      '/api/shows': { status: 200, ok: true, body: [{ id: 1 }, { id: 2 }, { id: 3 }] },
      '/down': { networkError: true }
    });
    const okRes = await mockFetch('/api/shows');
    expect(okRes.ok).toBe(true);
    expect((await okRes.json())).toHaveLength(3);

    const notFound = await mockFetch('/missing');
    expect(notFound.ok).toBe(false);
    expect(notFound.status).toBe(404);

    await expect(mockFetch('/down')).rejects.toThrow(/NetworkError/);
  });
});

describe('Headless Stage Harness', () => {
  it('executes DOM events, synthetic isTrusted: false, and snapshots DOM', async () => {
    const res = await runStageHeadless({
      JSDOM,
      fixtureHtml: `<div id="outer"><button id="btn">Go</button></div><input id="box"><form id="f"><input name="a" value="1"></form>`,
      code: `
        const btn = document.getElementById('btn');
        const outer = document.getElementById('outer');
        const box = document.getElementById('box');
        const f = document.getElementById('f');
        btn.addEventListener('click', (e) => console.log('btn', e.isTrusted));
        outer.addEventListener('click', () => console.log('outer'));
        box.addEventListener('input', (e) => console.log('in:' + e.target.value));
        f.addEventListener('submit', (e) => { e.preventDefault(); console.log('submitted'); });
      `,
      steps: [
        { do: 'click', target: '#btn' },
        { do: 'type', target: '#box', text: 'hi' },
        { do: 'submit', target: '#f' }
      ]
    });

    expect(res.error).toBeNull();
    expect(res.logs).toEqual(['btn false', 'outer', 'in:h', 'in:hi', 'submitted']);
    expect(res.dom).toContain('id="btn"');
  });
});
