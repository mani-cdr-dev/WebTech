/**
 * Stage Harness, Scripted Audience Shim, Storage Shim & Fetch Mock.
 * Pure runtime helpers used both inside sandboxed iframes (via inline bootstrap)
 * and headlessly inside jsdom for Vitest and scripts/verify-data.mjs.
 */

export function createAudienceShim(audienceQueue = [], maxDialogs = 40) {
  const queue = Array.isArray(audienceQueue) ? [...audienceQueue] : [];
  const calls = [];
  let dialogCount = 0;

  function checkLimit() {
    dialogCount++;
    if (dialogCount > maxDialogs) {
      const err = new Error('AudienceExhausted: Too many pop-up calls.');
      err.name = 'AudienceExhausted';
      throw err;
    }
  }

  function nextEntry() {
    if (queue.length === 0) {
      const err = new Error('AudienceExhausted: Audience script queue ran dry.');
      err.name = 'AudienceExhausted';
      throw err;
    }
    return queue.shift();
  }

  return {
    calls,
    alert(message = '') {
      checkLimit();
      const entry = queue.length > 0 && queue[0] && ('alert' in queue[0]) ? queue.shift() : null;
      void entry;
      calls.push({ fn: 'alert', message: String(message), defaultValue: undefined, result: undefined });
      return undefined;
    },
    confirm(message = '') {
      checkLimit();
      const entry = nextEntry();
      const res = typeof entry === 'boolean' ? entry : Boolean(entry?.confirm);
      calls.push({ fn: 'confirm', message: String(message), defaultValue: undefined, result: res });
      return res;
    },
    prompt(message = '', defaultValue = '') {
      checkLimit();
      const entry = nextEntry();
      let res = null;
      if (typeof entry === 'string') {
        res = entry;
      } else if (entry && entry.cancel === true) {
        res = null;
      } else if (entry && entry.prompt === null) {
        res = null;
      } else if (entry && 'prompt' in entry) {
        res = entry.prompt === undefined ? String(defaultValue ?? '') : String(entry.prompt);
      } else if (entry && entry.ok === true) {
        res = String(defaultValue ?? '');
      }
      calls.push({
        fn: 'prompt',
        message: String(message),
        defaultValue: defaultValue === undefined ? undefined : String(defaultValue),
        result: res
      });
      return res;
    }
  };
}

export function createStorageShim(initial = {}) {
  const store = new Map();
  for (const [k, v] of Object.entries(initial || {})) {
    store.set(String(k), String(v));
  }
  return {
    get length() {
      return store.size;
    },
    key(index) {
      const keys = [...store.keys()];
      return index >= 0 && index < keys.length ? keys[index] : null;
    },
    getItem(key) {
      const k = String(key);
      return store.has(k) ? store.get(k) : null;
    },
    setItem(key, value) {
      store.set(String(key), String(value));
    },
    removeItem(key) {
      store.delete(String(key));
    },
    clear() {
      store.clear();
    }
  };
}

export function createFetchShim(routes = {}) {
  return async function mockFetch(input) {
    const url = typeof input === 'string' ? input : String(input?.url || '');
    const route = routes[url];
    if (!route) {
      return {
        ok: false,
        status: 404,
        statusText: 'Not Found',
        async json() { return { error: 'Not Found' }; },
        async text() { return 'Not Found'; }
      };
    }
    if (route.networkError) {
      throw new TypeError('NetworkError: Failed to fetch');
    }
    const status = route.status ?? 200;
    const ok = route.ok ?? (status >= 200 && status < 300);
    const body = route.body;
    return {
      ok,
      status,
      statusText: ok ? 'OK' : 'Error',
      async json() {
        return typeof body === 'string' ? JSON.parse(body) : structuredClone(body);
      },
      async text() {
        return typeof body === 'string' ? body : JSON.stringify(body);
      }
    };
  };
}

export function createDomHarness(win, doc, logsArr) {
  const getEl = (sel) => {
    const el = doc.querySelector(sel);
    if (!el) throw new Error(`Harness: Element not found for selector "${sel}"`);
    return el;
  };

  const MouseEv = win.MouseEvent || win.Event;
  const KeyEv = win.KeyboardEvent || win.Event;
  const InputEv = win.InputEvent || win.Event;
  const Ev = win.Event;

  const harness = {
    click(sel) {
      const el = getEl(sel);
      el.click();
    },
    dblclick(sel) {
      const el = getEl(sel);
      el.dispatchEvent(new MouseEv('dblclick', { bubbles: true, cancelable: true }));
    },
    hover(sel) {
      const el = getEl(sel);
      el.dispatchEvent(new MouseEv('pointerover', { bubbles: true, cancelable: true }));
      el.dispatchEvent(new MouseEv('mouseover', { bubbles: true, cancelable: true }));
      el.dispatchEvent(new MouseEv('mouseenter', { bubbles: false, cancelable: false }));
    },
    type(sel, text) {
      const el = getEl(sel);
      for (const ch of String(text ?? '')) {
        el.dispatchEvent(new KeyEv('keydown', { key: ch, bubbles: true, cancelable: true }));
        el.value = (el.value || '') + ch;
        el.dispatchEvent(new InputEv('input', { bubbles: true, data: ch }));
        el.dispatchEvent(new KeyEv('keyup', { key: ch, bubbles: true, cancelable: true }));
      }
    },
    press(sel, key) {
      const el = getEl(sel);
      el.dispatchEvent(new KeyEv('keydown', { key, bubbles: true, cancelable: true }));
      el.dispatchEvent(new KeyEv('keyup', { key, bubbles: true, cancelable: true }));
    },
    focus(sel) {
      const el = getEl(sel);
      el.focus();
      if (typeof win.FocusEvent === 'function') {
        // Ensure focus/focusin fire even in headless jsdom environments where focus() may not bubble focusin
        el.dispatchEvent(new win.FocusEvent('focusin', { bubbles: true }));
      }
    },
    blur(sel) {
      const el = getEl(sel);
      el.blur();
      if (typeof win.FocusEvent === 'function') {
        el.dispatchEvent(new win.FocusEvent('focusout', { bubbles: true }));
      }
    },
    change(sel, value) {
      const el = getEl(sel);
      if (value !== undefined) el.value = value;
      el.dispatchEvent(new Ev('change', { bubbles: true }));
    },
    submit(sel) {
      const el = getEl(sel);
      if (typeof el.requestSubmit === 'function') {
        try {
          el.requestSubmit();
          return;
        } catch {
          // jsdom may throw NotImplemented for requestSubmit
        }
      }
      el.dispatchEvent(new Ev('submit', { bubbles: true, cancelable: true }));
    },
    dispatch(sel, eventObj) {
      const el = getEl(sel);
      el.dispatchEvent(eventObj);
    },
    wait(ms) {
      return new Promise((r) => setTimeout(r, Number(ms) || 0));
    },
    snapshot() {
      const clone = doc.body.cloneNode(true);
      clone.querySelectorAll('script[data-webt-internal]').forEach((s) => s.remove());
      return clone.innerHTML.trim();
    },
    logs() {
      return [...logsArr];
    },
    async runSteps(steps = []) {
      for (const step of steps) {
        const fnName = step.do;
        if (fnName === 'wait') {
          await harness.wait(step.ms ?? step.value ?? 10);
        } else if (fnName === 'type') {
          harness.type(step.target, step.text ?? step.value ?? '');
        } else if (fnName === 'press') {
          harness.press(step.target, step.key ?? step.value ?? 'Enter');
        } else if (fnName === 'change') {
          harness.change(step.target, step.value);
        } else if (typeof harness[fnName] === 'function') {
          harness[fnName](step.target);
        }
      }
    }
  };
  return harness;
}

export function formatConsoleArg(val) {
  if (typeof val === 'string') return val;
  if (val === undefined) return 'undefined';
  if (val === null) return 'null';
  if (typeof val === 'function') return '[Function]';
  if (val instanceof Error) return `${val.name}: ${val.message}`;
  try {
    if (typeof val === 'object') return JSON.stringify(val);
  } catch {}
  return String(val);
}

/**
 * Runs a stage-mode challenge headlessly using a provided JSDOM constructor (for Node verify-data & Vitest).
 */
export async function runStageHeadless({
  JSDOM,
  fixtureHtml = '',
  code = '',
  audience = [],
  steps = [],
  storageSeed = {},
  fetchRoutes = {},
  asyncWaitMs = 0
}) {
  const dom = new JSDOM(`<!doctype html><html><head><meta charset="utf-8"></head><body>${fixtureHtml || ''}</body></html>`, {
    url: 'https://webtcinema.example/',
    runScripts: 'dangerously'
  });

  const { window } = dom;
  const { document } = window;
  const logs = [];
  let error = null;

  const audienceShim = createAudienceShim(audience);
  const localStore = createStorageShim(storageSeed);
  const sessionStore = createStorageShim({});
  const mockFetch = createFetchShim(fetchRoutes);

  window.alert = (m) => audienceShim.alert(m);
  window.confirm = (m) => audienceShim.confirm(m);
  window.prompt = (m, d) => audienceShim.prompt(m, d);
  if (typeof window.structuredClone !== 'function' && typeof globalThis.structuredClone === 'function') {
    window.structuredClone = globalThis.structuredClone;
  }
  Object.defineProperty(window, 'localStorage', { value: localStore, configurable: true });
  Object.defineProperty(window, 'sessionStorage', { value: sessionStore, configurable: true });
  window.fetch = mockFetch;

  const logProxy = (...args) => {
    logs.push(args.map(formatConsoleArg).join(' '));
  };
  window.console.log = logProxy;
  window.console.info = logProxy;
  window.console.warn = logProxy;
  window.console.error = logProxy;

  window.addEventListener('error', (ev) => {
    if (!error) {
      error = ev.error ? `${ev.error.name}: ${ev.error.message}` : String(ev.message || 'Error');
    }
  });
  window.addEventListener('unhandledrejection', (ev) => {
    if (!error) {
      const r = ev.reason;
      error = r && r.name ? `${r.name}: ${r.message}` : String(r);
    }
  });

  const harness = createDomHarness(window, document, logs);

  try {
    const fn = new window.Function(code);
    fn();
  } catch (err) {
    error = `${err.name}: ${err.message}`;
  }

  if (!error && Array.isArray(steps) && steps.length > 0) {
    try {
      await harness.runSteps(steps);
    } catch (err) {
      error = `${err.name}: ${err.message}`;
    }
  }

  if (asyncWaitMs > 0) {
    await new Promise((r) => setTimeout(r, asyncWaitMs));
  } else {
    // Allow microtasks (Promise.then, MutationObserver) to flush
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 15));
  }

  const domSnapshot = harness.snapshot();
  dom.window.close();

  return {
    logs,
    error,
    calls: audienceShim.calls,
    dom: domSnapshot
  };
}

/**
 * Builds the self-contained srcdoc HTML for Stage Mode inside <iframe sandbox="allow-scripts">.
 */
export function buildStageSrcdoc({
  runId,
  fixtureHtml = '',
  code = '',
  audience = [],
  steps = [],
  storageSeed = {},
  fetchRoutes = {},
  asyncWaitMs = 0
}) {
  const waitDelay = Math.max(20, Math.min(1300, Number(asyncWaitMs) || 20));
  const payload = JSON.stringify({
    runId,
    code: String(code || ''),
    audience: Array.isArray(audience) ? audience : [],
    steps: Array.isArray(steps) ? steps : [],
    storageSeed: storageSeed || {},
    fetchRoutes: fetchRoutes || {},
    waitDelay
  }).replace(/<\/script/gi, '<\\/script');

  return `<!doctype html>
<html>
<head><meta charset="utf-8"></head>
<body>${fixtureHtml || ''}
<script data-webt-internal="1">
(function() {
  var cfg = ${payload};
  var logs = [];
  var calls = [];
  var error = null;
  var totalChars = 0;

  function fmt(val) {
    if (typeof val === 'string') return val;
    if (val === undefined) return 'undefined';
    if (val === null) return 'null';
    if (typeof val === 'function') return '[Function]';
    if (val instanceof Error) return val.name + ': ' + val.message;
    try { if (typeof val === 'object') return JSON.stringify(val); } catch (e) {}
    return String(val);
  }

  function send(kind, data) {
    parent.postMessage({ source: 'webt-stage', runId: cfg.runId, kind: kind, payload: data }, '*');
  }

  var logProxy = function() {
    if (logs.length >= 60) return;
    var line = Array.prototype.slice.call(arguments).map(fmt).join(' ');
    if (totalChars + line.length > 5000) line = line.slice(0, Math.max(0, 5000 - totalChars)) + '...[truncated]';
    totalChars += line.length;
    logs.push(line);
    send('log', line);
  };
  console.log = logProxy;
  console.info = logProxy;
  console.warn = logProxy;
  console.error = logProxy;
  console.table = function(data) { logProxy(data); };
  console.group = function(label) { logProxy('[group]', label || ''); };
  console.groupEnd = function() {};
  console.assert = function(cond) {
    if (!cond) logProxy('Assertion failed:', Array.prototype.slice.call(arguments, 1).map(fmt).join(' '));
  };

  window.onerror = function(msg, src, line, col, err) {
    if (!error) error = err ? (err.name + ': ' + err.message) : String(msg);
    return true;
  };
  window.onunhandledrejection = function(ev) {
    if (!error) {
      var r = ev.reason;
      error = r && r.name ? (r.name + ': ' + r.message) : String(r);
    }
  };

  // Scripted Audience Shim
  var q = cfg.audience.slice();
  var dialogCount = 0;
  function nextAud() {
    if (q.length === 0) {
      var e = new Error('AudienceExhausted: Audience script queue ran dry.');
      e.name = 'AudienceExhausted';
      throw e;
    }
    return q.shift();
  }
  window.alert = function(msg) {
    if (++dialogCount > 40) { var e = new Error('AudienceExhausted: Too many pop-up calls.'); e.name = 'AudienceExhausted'; throw e; }
    if (q.length > 0 && q[0] && ('alert' in q[0])) q.shift();
    calls.push({ fn: 'alert', message: String(msg === undefined ? '' : msg), defaultValue: undefined, result: undefined });
    return undefined;
  };
  window.confirm = function(msg) {
    if (++dialogCount > 40) { var e = new Error('AudienceExhausted: Too many pop-up calls.'); e.name = 'AudienceExhausted'; throw e; }
    var entry = nextAud();
    var res = typeof entry === 'boolean' ? entry : Boolean(entry && entry.confirm);
    calls.push({ fn: 'confirm', message: String(msg === undefined ? '' : msg), defaultValue: undefined, result: res });
    return res;
  };
  window.prompt = function(msg, defVal) {
    if (++dialogCount > 40) { var e = new Error('AudienceExhausted: Too many pop-up calls.'); e.name = 'AudienceExhausted'; throw e; }
    var entry = nextAud();
    var res = null;
    if (typeof entry === 'string') res = entry;
    else if (entry && (entry.cancel === true || entry.prompt === null)) res = null;
    else if (entry && ('prompt' in entry)) res = entry.prompt === undefined ? String(defVal === undefined ? '' : defVal) : String(entry.prompt);
    else if (entry && entry.ok === true) res = String(defVal === undefined ? '' : defVal);
    calls.push({ fn: 'prompt', message: String(msg === undefined ? '' : msg), defaultValue: defVal === undefined ? undefined : String(defVal), result: res });
    return res;
  };

  // In-memory Storage Shims (opaque sandbox iframe cannot access real Storage)
  function makeStore(seed) {
    var m = new Map();
    if (seed) Object.keys(seed).forEach(function(k) { m.set(String(k), String(seed[k])); });
    return {
      get length() { return m.size; },
      key: function(i) { var ks = Array.from(m.keys()); return i >= 0 && i < ks.length ? ks[i] : null; },
      getItem: function(k) { var s = String(k); return m.has(s) ? m.get(s) : null; },
      setItem: function(k, v) { m.set(String(k), String(v)); },
      removeItem: function(k) { m.delete(String(k)); },
      clear: function() { m.clear(); }
    };
  }
  try {
    Object.defineProperty(window, 'localStorage', { value: makeStore(cfg.storageSeed), configurable: true });
    Object.defineProperty(window, 'sessionStorage', { value: makeStore({}), configurable: true });
  } catch (e) {}

  // Mock fetch driven by route table
  window.fetch = function(input) {
    var url = typeof input === 'string' ? input : String(input && input.url || '');
    var route = cfg.fetchRoutes[url];
    if (!route) {
      return Promise.resolve({
        ok: false, status: 404, statusText: 'Not Found',
        json: function() { return Promise.resolve({ error: 'Not Found' }); },
        text: function() { return Promise.resolve('Not Found'); }
      });
    }
    if (route.networkError) return Promise.reject(new TypeError('NetworkError: Failed to fetch'));
    var status = route.status !== undefined ? route.status : 200;
    var ok = route.ok !== undefined ? route.ok : (status >= 200 && status < 300);
    var body = route.body;
    return Promise.resolve({
      ok: ok, status: status, statusText: ok ? 'OK' : 'Error',
      json: function() { return Promise.resolve(typeof body === 'string' ? JSON.parse(body) : JSON.parse(JSON.stringify(body))); },
      text: function() { return Promise.resolve(typeof body === 'string' ? body : JSON.stringify(body)); }
    });
  };

  // Hidden Stage Harness
  function getEl(sel) {
    var el = document.querySelector(sel);
    if (!el) throw new Error('Element not found for selector: ' + sel);
    return el;
  }
  async function runSteps(steps) {
    for (var i = 0; i < steps.length; i++) {
      var st = steps[i];
      if (st.do === 'wait') {
        await new Promise(function(r) { setTimeout(r, Number(st.ms || st.value || 10)); });
      } else if (st.do === 'click') {
        getEl(st.target).click();
      } else if (st.do === 'dblclick') {
        getEl(st.target).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
      } else if (st.do === 'hover') {
        var hel = getEl(st.target);
        hel.dispatchEvent(new MouseEvent('pointerover', { bubbles: true, cancelable: true }));
        hel.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true }));
        hel.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false, cancelable: false }));
      } else if (st.do === 'type') {
        var tel = getEl(st.target);
        var txt = String(st.text !== undefined ? st.text : (st.value || ''));
        for (var c = 0; c < txt.length; c++) {
          var ch = txt[c];
          tel.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true }));
          tel.value = (tel.value || '') + ch;
          tel.dispatchEvent(new InputEvent('input', { bubbles: true, data: ch }));
          tel.dispatchEvent(new KeyboardEvent('keyup', { key: ch, bubbles: true, cancelable: true }));
        }
      } else if (st.do === 'press') {
        var pel = getEl(st.target);
        var key = st.key || st.value || 'Enter';
        pel.dispatchEvent(new KeyboardEvent('keydown', { key: key, bubbles: true, cancelable: true }));
        pel.dispatchEvent(new KeyboardEvent('keyup', { key: key, bubbles: true, cancelable: true }));
      } else if (st.do === 'focus') {
        getEl(st.target).focus();
      } else if (st.do === 'blur') {
        getEl(st.target).blur();
      } else if (st.do === 'change') {
        var cel = getEl(st.target);
        if (st.value !== undefined) cel.value = st.value;
        cel.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (st.do === 'submit') {
        var fel = getEl(st.target);
        if (typeof fel.requestSubmit === 'function') fel.requestSubmit();
        else fel.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      }
    }
  }

  function snapshot() {
    var clone = document.body.cloneNode(true);
    clone.querySelectorAll('script[data-webt-internal]').forEach(function(s) { s.remove(); });
    return clone.innerHTML.trim();
  }

  (async function execute() {
    try {
      var fn = new Function(cfg.code);
      fn();
    } catch (err) {
      error = err.name + ': ' + err.message;
    }
    if (!error && cfg.steps.length > 0) {
      try {
        await runSteps(cfg.steps);
      } catch (err) {
        error = err.name + ': ' + err.message;
      }
    }
    setTimeout(function() {
      send('done', { logs: logs, error: error, calls: calls, dom: snapshot() });
    }, cfg.waitDelay);
  })();
})();
</script>
</body>
</html>`;
}
