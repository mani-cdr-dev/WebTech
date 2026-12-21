import { escapeHtml } from './ui.js';

/**
 * Renders any HTML string as a collapsible DOM tree visualiser with node-type icons,
 * explicit whitespace text nodes, and optional selector highlighting.
 */
export function renderDomTreeVisualiser(hostEl, html, { highlightSelector = '', showWhitespace = true } = {}) {
  if (!hostEl) return;
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<body>${String(html || '')}</body>`, 'text/html');
  let matchedSet = new Set();
  if (highlightSelector) {
    try {
      matchedSet = new Set([...doc.body.querySelectorAll(highlightSelector)]);
    } catch {
      matchedSet = new Set();
    }
  }

  function renderNode(node, depth = 0) {
    if (node.nodeType === 8) {
      return `<div style="margin-left:${depth * 1.1}rem;padding:0.18rem 0.4rem;color:var(--ivory-400);font-family:var(--font-mono);font-size:0.84rem;">💬 &lt;!-- ${escapeHtml(node.nodeValue || '')} --&gt;</div>`;
    }
    if (node.nodeType === 3) {
      const raw = node.nodeValue || '';
      const isWs = /^\s+$/.test(raw);
      if (isWs && !showWhitespace) return '';
      const label = isWs
        ? `␠ whitespace (${raw.replace(/\n/g, '\\n').replace(/ /g, '·')})`
        : `"${raw.trim()}"`;
      return `<div style="margin-left:${depth * 1.1}rem;padding:0.18rem 0.4rem;color:${isWs ? 'var(--ivory-400)' : 'var(--gold-300)'};font-family:var(--font-mono);font-size:0.84rem;">📝 ${escapeHtml(label)}</div>`;
    }
    if (node.nodeType === 1) {
      const tag = node.tagName.toLowerCase();
      const attrs = [...node.attributes]
        .map((a) => `${a.name}="${a.value}"`)
        .join(' ');
      const isMatch = matchedSet.has(node);
      const childrenHtml = [...node.childNodes].map((ch) => renderNode(ch, depth + 1)).join('');
      const badge = isMatch ? ` <span class="badge-chip ok" style="padding:0.08rem 0.4rem;font-size:0.72rem;">matched</span>` : '';
      const openBorder = isMatch ? 'border-left:3px solid var(--ok);background:rgba(63,207,142,0.09);' : '';

      if (!childrenHtml) {
        return `<div style="margin-left:${depth * 1.1}rem;padding:0.2rem 0.45rem;border-radius:4px;font-family:var(--font-mono);font-size:0.86rem;${openBorder}">🏷 &lt;${escapeHtml(tag)}${attrs ? ' ' + escapeHtml(attrs) : ''}&gt;&lt;/${escapeHtml(tag)}&gt;${badge}</div>`;
      }
      return `
        <details open style="margin-left:${depth * 1.1}rem;padding:0.15rem 0.35rem;border-radius:4px;${openBorder}">
          <summary style="cursor:pointer;font-family:var(--font-mono);font-size:0.86rem;">🏷 &lt;${escapeHtml(tag)}${attrs ? ' ' + escapeHtml(attrs) : ''}&gt;${badge}</summary>
          <div>${childrenHtml}</div>
          <div style="font-family:var(--font-mono);font-size:0.82rem;color:var(--ivory-400);">&lt;/${escapeHtml(tag)}&gt;</div>
        </details>
      `;
    }
    return '';
  }

  const inner = [...doc.body.childNodes].map((n) => renderNode(n, 0)).join('');
  hostEl.innerHTML = `
    <div style="background:var(--ink-950);border:1px solid var(--ink-600);border-radius:var(--radius-sm);padding:0.75rem;overflow-x:auto;">
      <div class="muted" style="font-size:0.78rem;margin-bottom:0.45rem;">DOM Tree (🏷 Element · 📝 Text / ␠ Whitespace · 💬 Comment)</div>
      ${inner || '<div class="muted mono" style="font-size:0.84rem;">(empty body)</div>'}
    </div>
  `;
}

/**
 * Replays recorded Scripted Audience pop-up calls as cinema-styled mock dialogs
 * clearly labelled "replica — real pop-ups block the whole page".
 */
export function replayAudienceDialogs(hostEl, calls = []) {
  if (!hostEl) return;
  if (!calls || calls.length === 0) {
    hostEl.innerHTML = '<p class="muted" style="margin:0;font-size:0.86rem;">No pop-up dialogs were called.</p>';
    return;
  }

  hostEl.innerHTML = `
    <div style="display:grid;gap:0.65rem;">
      <div class="badge-chip warn" style="width:fit-content;">Replica — real alert/confirm/prompt dialogs block the whole page</div>
      ${calls.map((c, idx) => {
        const resText = c.fn === 'alert'
          ? 'returns undefined'
          : c.fn === 'confirm'
            ? (c.result ? 'Pressed OK → returns true' : 'Pressed Cancel → returns false')
            : (c.result === null ? 'Pressed Cancel → returns null' : `Pressed OK → returns "${c.result}"`);
        return `
          <div class="card" style="background:var(--ink-900);border-color:var(--gold-500);padding:0.85rem;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;margin-bottom:0.35rem;">
              <span class="badge-chip gold">#${idx + 1} window.${escapeHtml(c.fn)}()</span>
              <span class="muted" style="font-size:0.78rem;">replica dialog</span>
            </div>
            <p style="margin:0 0 0.5rem;font-weight:600;">${escapeHtml(c.message || '(empty message)')}</p>
            ${c.fn === 'prompt' ? `<div class="mono" style="background:var(--ink-950);border:1px solid var(--ink-600);border-radius:4px;padding:0.35rem 0.55rem;margin-bottom:0.5rem;font-size:0.84rem;">${c.result === null ? '<span class="muted">(Cancelled)</span>' : escapeHtml(c.result)}</div>` : ''}
            <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;">
              <span class="mono" style="font-size:0.82rem;color:var(--beam-500);">${escapeHtml(resText)}</span>
              <div style="display:flex;gap:0.4rem;">
                ${c.fn !== 'alert' ? `<span class="badge-chip ${c.result === false || c.result === null ? 'bad' : ''}">Cancel</span>` : ''}
                <span class="badge-chip ${c.result !== false && c.result !== null ? 'ok' : ''}">OK</span>
              </div>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}
