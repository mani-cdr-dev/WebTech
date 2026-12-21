import { buildStageSrcdoc } from './stageHarness.js';

const MAX_LOGS = 50;
const MAX_CHARS = 4000;
const WATCHDOG_MS = 2000;

/**
 * Runs student JS inside a sandboxed <iframe sandbox="allow-scripts"> (never allow-same-origin).
 * Modes:
 * - "function": wraps code in new Function(...) so SyntaxErrors are caught and reported.
 * - "script": injects as a classic <script> so top-level var attaches to window.
 */
export function runInSandbox(code, { mode = 'function', asyncWaitMs = 0 } = {}) {
  if (typeof document === 'undefined') {
    return Promise.resolve({ logs: [], error: 'No DOM available for iframe sandbox.' });
  }

  return new Promise((resolve) => {
    const runId = `wt-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.display = 'none';

    const serializedCode = JSON.stringify(String(code || ''));
    const waitDelay = Math.max(0, Math.min(1200, Number(asyncWaitMs) || 0));

    const runnerScript = mode === 'script'
      ? `
        window.addEventListener('error', function(ev) {
          var errObj = ev.error;
          var msg = errObj ? (errObj.name + ': ' + errObj.message) : (ev.message || 'Error');
          send('error', msg);
        });
        try {
          var s = document.createElement('script');
          s.textContent = ${serializedCode};
          document.body.appendChild(s);
        } catch (err) {
          send('error', err.name + ': ' + err.message);
        }
        setTimeout(function() { send('done', null); }, ${waitDelay});
      `
      : `
        try {
          var fn = new Function(${serializedCode});
          fn();
        } catch (err) {
          send('error', err.name + ': ' + err.message);
        }
        setTimeout(function() { send('done', null); }, ${waitDelay});
      `;

    const srcdoc = `<!doctype html><html><head><meta charset="utf-8"></head><body><script>
      (function() {
        var runId = ${JSON.stringify(runId)};
        var totalChars = 0;
        var logCount = 0;
        function fmt(val) {
          if (typeof val === 'string') return val;
          if (val === undefined) return 'undefined';
          if (val === null) return 'null';
          if (typeof val === 'function') return '[Function]';
          try {
            if (typeof val === 'object') return JSON.stringify(val);
          } catch (e) {}
          return String(val);
        }
        function send(kind, payload) {
          parent.postMessage({ source: 'webt-sandbox', runId: runId, kind: kind, payload: payload }, '*');
        }
        window.onerror = function(message, source, lineno, colno, err) {
          var msg = err ? (err.name + ': ' + err.message) : String(message);
          send('error', msg);
          return true;
        };
        window.onunhandledrejection = function(ev) {
          var r = ev.reason;
          var msg = r && r.name ? (r.name + ': ' + r.message) : String(r);
          send('error', msg);
        };
        var proxy = function() {
          if (logCount >= ${MAX_LOGS}) return;
          logCount++;
          var line = Array.prototype.slice.call(arguments).map(fmt).join(' ');
          if (totalChars + line.length > ${MAX_CHARS}) {
            line = line.slice(0, Math.max(0, ${MAX_CHARS} - totalChars)) + '...[truncated]';
          }
          totalChars += line.length;
          send('log', line);
        };
        console.log = proxy;
        console.info = proxy;
        console.warn = proxy;
        console.error = proxy;
        ${runnerScript}
      })();
    </script></body></html>`;

    const logs = [];
    let error = null;
    let settled = false;

    const cleanup = () => {
      if (settled) return;
      settled = true;
      clearTimeout(watchdog);
      window.removeEventListener('message', onMessage);
      iframe.remove();
      resolve({ logs, error });
    };

    const onMessage = (ev) => {
      if (ev.source !== iframe.contentWindow) return;
      const data = ev.data;
      if (!data || data.source !== 'webt-sandbox' || data.runId !== runId) return;
      if (data.kind === 'log') logs.push(String(data.payload));
      if (data.kind === 'error' && !error) error = String(data.payload);
      if (data.kind === 'done') cleanup();
    };

    const watchdog = setTimeout(() => {
      if (!error) error = 'TimeoutError: Execution exceeded 2-second sandbox limit.';
      cleanup();
    }, WATCHDOG_MS);

    window.addEventListener('message', onMessage);
    iframe.srcdoc = srcdoc;
    document.body.appendChild(iframe);
  });
}

/**
 * Renders HTML/CSS safely inside a sandboxed preview iframe (no allow-same-origin).
 */
export function mountSandboxedHtmlPreview(hostEl, html, css = '') {
  if (!hostEl) return;
  hostEl.innerHTML = '';
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  const bg = isLight ? '#FAF6EE' : '#12151E';
  const fg = isLight ? '#181B24' : '#F5EEDC';
  const ctrlBg = isLight ? '#FFFFFF' : '#08090D';
  const borderCol = isLight ? '#C8BFA9' : '#2A2F3D';
  const linkCol = isLight ? '#0F7B72' : '#35C2B5';
  const legendCol = isLight ? '#8A5900' : '#E6B450';

  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', 'allow-scripts');
  iframe.setAttribute('title', 'Sandboxed live preview');
  iframe.style.width = '100%';
  iframe.style.minHeight = '140px';
  iframe.style.border = `1px solid ${borderCol}`;
  iframe.style.borderRadius = '6px';
  iframe.style.background = bg;
  iframe.srcdoc = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 0.9rem;
    font-family: Inter, system-ui, sans-serif;
    color: ${fg};
    background: ${bg};
    font-size: 14px;
    line-height: 1.5;
  }
  input, select, textarea, button {
    font: inherit;
    color: ${fg};
    background: ${ctrlBg};
    border: 1px solid ${borderCol};
    border-radius: 6px;
    padding: 0.35rem 0.55rem;
  }
  button, input[type='submit'], input[type='button'], input[type='reset'] {
    background: #8A182B;
    border-color: #A62338;
    color: #FFFFFF;
    cursor: pointer;
  }
  label { display: inline-flex; align-items: center; gap: 0.4rem; margin-right: 0.6rem; }
  fieldset { border: 1px solid ${borderCol}; border-radius: 6px; padding: 0.6rem; }
  legend { color: ${legendCol}; padding: 0 0.4rem; }
  a { color: ${linkCol}; }
  ${css}
</style>
</head>
<body>${html || ''}</body>
</html>`;
  hostEl.appendChild(iframe);
}

/**
 * Normalises student prediction string for Predict the Take comparisons.
 */
export function normalisePrediction(str) {
  return String(str || '')
    .trim()
    .replace(/['"`]/g, '')
    .replace(/\.+$/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function formatRuntimeResult(result) {
  const parts = [...(result.logs || [])];
  if (result.error) parts.push(result.error);
  return parts.join(' ').trim();
}

export function matchesExpectedPrediction(studentInput, expectedLogs = [], expectedError = null) {
  const normInput = normalisePrediction(studentInput);
  if (!normInput) return false;

  const fullParts = [...(expectedLogs || [])];
  if (expectedError) fullParts.push(expectedError);
  const fullTarget = normalisePrediction(fullParts.join(' '));
  if (normInput === fullTarget) return true;

  // Also allow comma-separated log entries like "3, 3, 3"
  if (expectedLogs.length > 1 && !expectedError) {
    const commaTarget = normalisePrediction(expectedLogs.join(', '));
    if (normInput === commaTarget) return true;
  }

  // For errors: accept either the error type alone (e.g. "ReferenceError") or full message
  if (expectedError) {
    const errName = expectedError.split(':')[0].trim();
    const shortParts = [...(expectedLogs || []), errName];
    if (normInput === normalisePrediction(shortParts.join(' '))) return true;
    if (expectedLogs.length === 0 && normInput === normalisePrediction(errName)) return true;
  }
  return false;
}

/**
 * Runs student code in Stage Mode inside <iframe sandbox="allow-scripts"> (no allow-modals,
 * no allow-same-origin, no allow-popups, no allow-forms).
 * Returns { logs, error, calls, dom }.
 */
export function runStageInSandbox({
  fixtureHtml = '',
  code = '',
  audience = [],
  steps = [],
  storageSeed = {},
  fetchRoutes = {},
  asyncWaitMs = 0
} = {}) {
  if (typeof document === 'undefined') {
    return Promise.resolve({ logs: [], error: 'No DOM available for iframe sandbox.', calls: [], dom: '' });
  }

  return new Promise((resolve) => {
    const runId = `wt-stage-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.display = 'none';

    let settled = false;
    const cleanup = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(watchdog);
      window.removeEventListener('message', onMessage);
      iframe.remove();
      resolve(result);
    };

    const onMessage = (ev) => {
      if (ev.source !== iframe.contentWindow) return;
      const data = ev.data;
      if (!data || data.source !== 'webt-stage' || data.runId !== runId) return;
      if (data.kind === 'done') {
        cleanup(data.payload || { logs: [], error: null, calls: [], dom: '' });
      }
    };

    const watchdog = setTimeout(() => {
      cleanup({
        logs: [],
        error: 'TimeoutError: Stage execution exceeded 2-second sandbox limit.',
        calls: [],
        dom: ''
      });
    }, WATCHDOG_MS);

    window.addEventListener('message', onMessage);
    iframe.srcdoc = buildStageSrcdoc({
      runId,
      fixtureHtml,
      code,
      audience,
      steps,
      storageSeed,
      fetchRoutes,
      asyncWaitMs
    });
    document.body.appendChild(iframe);
  });
}
