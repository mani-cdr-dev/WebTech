import htmlElementsData from '../data/htmlElements.json' with { type: 'json' };
import attributeRules from '../data/attributeRules.json' with { type: 'json' };
import inputTypesData from '../data/inputTypes.json' with { type: 'json' };

const KNOWN_TAGS = new Set(htmlElementsData.elements.map((e) => e.tag));
const VALID_INPUT_TYPES = new Set(inputTypesData.map((t) => t.type));
const GLOBAL_ATTRS = new Set(
  htmlElementsData.globalAttributes.filter((a) => !a.endsWith('*'))
);

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

export function isGlobalAttribute(attr) {
  const lower = attr.toLowerCase();
  if (GLOBAL_ATTRS.has(lower)) return true;
  if (lower.startsWith('data-') || lower.startsWith('aria-') || lower.startsWith('on')) return true;
  return false;
}

export function getLegalAttributesForElement(tag, inputType = 'text') {
  const t = tag.toLowerCase();
  if (t === 'input') {
    const base = new Set();
    for (const u of attributeRules.universal) {
      const exceptions = attributeRules.universalExceptions?.[inputType] || [];
      if (!exceptions.includes(u)) base.add(u);
    }
    const specific = attributeRules.typeAttrs[inputType] || [];
    for (const a of specific) base.add(a);
    return base;
  }
  const base = new Set(attributeRules.elementAttrs[t] || []);
  const elMeta = htmlElementsData.elements.find((e) => e.tag === t);
  if (elMeta && Array.isArray(elMeta.attributes)) {
    for (const a of elMeta.attributes) base.add(a);
  }
  return base;
}

function findTypoSuggestion(attr, legalSet) {
  const candidates = [...legalSet, ...GLOBAL_ATTRS];
  let best = null;
  let bestDist = 3;
  for (const c of candidates) {
    const d = levenshtein(attr.toLowerCase(), c.toLowerCase());
    if (d > 0 && d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best;
}

function validateAttributeValue(tag, inputType, attrName, value, doc) {
  const issues = [];
  const name = attrName.toLowerCase();
  const val = String(value ?? '').trim();

  if (tag === 'input' && name === 'type') {
    if (!VALID_INPUT_TYPES.has(val)) {
      issues.push({
        severity: 'error',
        message: `Unknown input type="${val}".`,
        tip: `Use one of the 22 standard input types (e.g. text, email, number, date, file).`
      });
    }
  }

  if (tag === 'button' && name === 'type') {
    if (!['submit', 'reset', 'button'].includes(val)) {
      issues.push({
        severity: 'error',
        message: `<button type="${val}"> is invalid.`,
        tip: `<button> type must be submit, reset, or button.`
      });
    }
  }

  if (name === 'method' && !['get', 'post', 'dialog'].includes(val.toLowerCase())) {
    issues.push({
      severity: 'error',
      message: `Invalid form method="${val}".`,
      tip: `method must be get, post, or dialog.`
    });
  }

  if (name === 'enctype') {
    const valid = ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'];
    if (!valid.includes(val.toLowerCase())) {
      issues.push({
        severity: 'error',
        message: `Invalid enctype="${val}".`,
        tip: `Use multipart/form-data (for file uploads), application/x-www-form-urlencoded, or text/plain.`
      });
    }
  }

  if (name === 'capture' && !['user', 'environment'].includes(val)) {
    issues.push({
      severity: 'error',
      message: `capture="${val}" is not valid.`,
      tip: `capture must be user (front camera) or environment (rear camera).`
    });
  }

  if (['maxlength', 'minlength'].includes(name)) {
    if (!/^\d+$/.test(val)) {
      issues.push({
        severity: 'error',
        message: `${name}="${val}" must be a non-negative integer.`,
        tip: `Example: ${name}="8".`
      });
    }
  }

  if (['size', 'rows', 'cols'].includes(name)) {
    if (!/^\d+$/.test(val) || Number(val) < 1) {
      issues.push({
        severity: 'error',
        message: `${name}="${val}" must be an integer >= 1.`,
        tip: `Example: ${name}="4".`
      });
    }
  }

  if (name === 'step') {
    if (val !== 'any' && (!(Number(val) > 0) || Number.isNaN(Number(val)))) {
      issues.push({
        severity: 'error',
        message: `step="${val}" must be a positive number or "any".`,
        tip: `Example: step="1" or step="0.5".`
      });
    }
  }

  if (['min', 'max'].includes(name) && tag === 'input') {
    if (inputType === 'number' || inputType === 'range') {
      if (val === '' || Number.isNaN(Number(val))) {
        issues.push({
          severity: 'error',
          message: `${name}="${val}" must be a valid number for type="${inputType}".`,
          tip: `Example: ${name}="10".`
        });
      }
    } else if (inputType === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(val)) {
      issues.push({
        severity: 'error',
        message: `Date ${name}="${val}" must use YYYY-MM-DD format.`,
        tip: `Example: ${name}="2025-01-01".`
      });
    } else if (inputType === 'time' && !/^\d{2}:\d{2}(:\d{2})?$/.test(val)) {
      issues.push({
        severity: 'error',
        message: `Time ${name}="${val}" must use HH:MM format.`,
        tip: `Example: ${name}="09:00".`
      });
    } else if (inputType === 'datetime-local' && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(val)) {
      issues.push({
        severity: 'error',
        message: `datetime-local ${name}="${val}" must use YYYY-MM-DDTHH:MM format.`,
        tip: `Example: ${name}="2025-06-01T14:30".`
      });
    } else if (inputType === 'month' && !/^\d{4}-\d{2}$/.test(val)) {
      issues.push({
        severity: 'error',
        message: `Month ${name}="${val}" must use YYYY-MM format.`,
        tip: `Example: ${name}="2025-06".`
      });
    } else if (inputType === 'week' && !/^\d{4}-W\d{2}$/.test(val)) {
      issues.push({
        severity: 'error',
        message: `Week ${name}="${val}" must use YYYY-Www format.`,
        tip: `Example: ${name}="2025-W23".`
      });
    }
  }

  if (name === 'list') {
    if (!val) {
      issues.push({ severity: 'error', message: `list attribute cannot be empty.`, tip: `Point list to a <datalist id="...">.` });
    } else if (doc) {
      const dl = doc.querySelector(`datalist#${CSS?.escape ? CSS.escape(val) : val}`);
      if (!dl) {
        issues.push({
          severity: 'error',
          message: `list="${val}" does not match any <datalist id="${val}"> in your snippet.`,
          tip: `Add <datalist id="${val}"><option value="..."></option></datalist>.`
        });
      }
    }
  }

  if (name === 'for' && val && doc) {
    const ids = val.split(/\s+/).filter(Boolean);
    const anyExist = ids.some((id) => doc.getElementById(id));
    if (doc.querySelectorAll('[id]').length > 0 && !anyExist) {
      issues.push({
        severity: 'warn',
        message: `for="${val}" does not match any element id in this snippet.`,
        tip: `Make sure the target control has a matching id="${ids[0]}".`
      });
    }
  }

  return issues;
}

export function findWhyNotNote(attrName, targetKey) {
  const found = attributeRules.whyNot.find(
    (entry) => entry.attrs.includes(attrName) && entry.targets.includes(targetKey)
  );
  if (found) return found.note;
  return null;
}

/**
 * Validates student HTML markup for Forms Code Take and HTML checks.
 * Never throws. Returns { ok, issues: [{ severity, message, tip }], suggestion }.
 */
export function validateFormCode(markup, requirement = null) {
  const issues = [];
  const raw = String(markup || '').trim();
  if (!raw) {
    return {
      ok: false,
      issues: [{ severity: 'error', message: 'Enter your HTML code first.', tip: 'Write the full HTML element with its attributes.' }],
      suggestion: 'Start with the required tag, e.g. <input ...>.'
    };
  }

  let doc;
  try {
    const parser = new DOMParser();
    doc = parser.parseFromString(raw, 'text/html');
  } catch {
    return {
      ok: false,
      issues: [{ severity: 'error', message: 'Could not parse HTML markup.', tip: 'Check your angle brackets and quotes.' }],
      suggestion: 'Make sure tags open with < and close with >.'
    };
  }

  const allElements = [...doc.body.querySelectorAll('*')];
  if (allElements.length === 0) {
    return {
      ok: false,
      issues: [{ severity: 'error', message: 'No valid HTML element found.', tip: 'Wrap your tag in <...>.' }],
      suggestion: 'Check for missing < or > around the tag.'
    };
  }

  // Check every element in the snippet for unknown tags, illegal attributes, typos, and invalid values
  for (const el of allElements) {
    const tag = el.tagName.toLowerCase();
    if (!KNOWN_TAGS.has(tag)) {
      issues.push({
        severity: 'error',
        message: `<${tag}> is not a standard HTML element.`,
        tip: 'Check the tag spelling against the HTML Reference.'
      });
      continue;
    }

    const inputType = tag === 'input' ? (el.getAttribute('type') || 'text').toLowerCase() : null;
    const legal = getLegalAttributesForElement(tag, inputType || 'text');

    for (const attr of [...el.attributes]) {
      const aName = attr.name.toLowerCase();
      if (!legal.has(aName) && !isGlobalAttribute(aName)) {
        const typo = findTypoSuggestion(aName, legal);
        const why = findWhyNotNote(aName, inputType || tag);
        issues.push({
          severity: 'error',
          message: `Attribute "${aName}" is not legal on <${tag}${inputType ? ` type="${inputType}"` : ''}>.`,
          tip: typo
            ? `Did you mean "${typo}"?`
            : why || `Legal attributes include: ${[...legal].slice(0, 6).join(', ')}.`
        });
      } else {
        issues.push(...validateAttributeValue(tag, inputType, aName, attr.value, doc));
      }
    }
  }

  // Check specific requirement if provided
  if (requirement) {
    const targetTag = requirement.element;
    const matchingEls = allElements.filter((el) => el.tagName.toLowerCase() === targetTag);
    if (matchingEls.length === 0) {
      issues.push({
        severity: 'error',
        message: `Missing required <${targetTag}> element.`,
        tip: `Include a <${targetTag}> element in your answer.`
      });
    } else {
      let targetEl = matchingEls[0];
      if (requirement.type) {
        const typed = matchingEls.find((el) => (el.getAttribute('type') || 'text').toLowerCase() === requirement.type);
        if (!typed) {
          issues.push({
            severity: 'error',
            message: `Missing <${targetTag}> with type="${requirement.type}".`,
            tip: `Set type='${requirement.type}' on your <${targetTag}>.`
          });
        } else {
          targetEl = typed;
        }
      }

      if (requirement.attrs) {
        for (const [reqAttr, reqVal] of Object.entries(requirement.attrs)) {
          if (!targetEl.hasAttribute(reqAttr)) {
            issues.push({
              severity: 'error',
              message: `Missing required attribute "${reqAttr}" on <${targetTag}>.`,
              tip: `Add ${reqAttr}${reqVal === true ? '' : "='...'"} to <${targetTag}>.`
            });
          } else if (reqVal !== true && reqVal !== '*') {
            const actual = targetEl.getAttribute(reqAttr)?.trim().toLowerCase();
            if (actual !== String(reqVal).toLowerCase()) {
              issues.push({
                severity: 'error',
                message: `Expected ${reqAttr}="${reqVal}" on <${targetTag}> (got "${targetEl.getAttribute(reqAttr)}").`,
                tip: `Update ${reqAttr} to '${reqVal}'.`
              });
            }
          } else if (reqVal === '*' && !targetEl.getAttribute(reqAttr)?.trim()) {
            issues.push({
              severity: 'error',
              message: `Attribute "${reqAttr}" needs a non-empty value.`,
              tip: `Provide a valid value for ${reqAttr}.`
            });
          }
        }
      }

      if (requirement.children) {
        for (const childTag of requirement.children) {
          if (!targetEl.querySelector(childTag)) {
            issues.push({
              severity: 'error',
              message: `<${targetTag}> must contain a <${childTag}> child element.`,
              tip: `Nest <${childTag}> inside <${targetTag}>.`
            });
          }
        }
      }

      if (requirement.parent) {
        if (!targetEl.parentElement || targetEl.parentElement.tagName.toLowerCase() !== requirement.parent) {
          issues.push({
            severity: 'error',
            message: `<${targetTag}> should be wrapped inside <${requirement.parent}>.`,
            tip: `Wrap your <${targetTag}> with <${requirement.parent}>...</${requirement.parent}>.`
          });
        }
      }

      if (requirement.hasText && !targetEl.textContent.trim()) {
        issues.push({
          severity: 'error',
          message: `<${targetTag}> needs visible label text inside it.`,
          tip: `Put text inside <${targetTag}>Send</${targetTag}>.`
        });
      }

      if (requirement.needsDatalist) {
        const dl = doc.querySelector('datalist[id]');
        if (!dl || !dl.querySelector('option')) {
          issues.push({
            severity: 'error',
            message: `Include a <datalist id="..."> with at least one <option>.`,
            tip: `Pair input list="id" with <datalist id="id"><option value="..."></option></datalist>.`
          });
        }
      }
    }
  }

  const hasErrors = issues.some((i) => i.severity === 'error');
  return {
    ok: !hasErrors,
    issues,
    suggestion: hasErrors ? (issues.find((i) => i.severity === 'error')?.tip || 'Fix the highlighted issues.') : 'Looks clean and spec-compliant!'
  };
}

/**
 * Evaluates drawn links in Forms Match-the-Following.
 * Each link: { fromCol: 'A'|'B'|'C', fromId: string, toCol: 'A'|'B'|'C', toId: string }
 * Allowed pairs: A<->B (input <-> type), B<->C (type <-> attr), A<->C (element <-> attr).
 */
export function evaluateFormMatches(links, displayed) {
  const { elements = [], types = [], attributes = [] } = displayed;
  const requiredPairs = new Set();

  // Compute all required pairs among displayed nodes using attributeRules
  if (elements.includes('input')) {
    for (const t of types) requiredPairs.add(`A:input|B:${t}`);
  }
  for (const t of types) {
    const allowed = attributeRules.typeAttrs[t] || [];
    for (const a of attributes) {
      if (allowed.includes(a)) requiredPairs.add(`B:${t}|C:${a}`);
    }
  }
  for (const el of elements) {
    if (el === 'input') continue; // input <-> universal attributes are accepted, not required
    const allowed = attributeRules.elementAttrs[el] || [];
    for (const a of attributes) {
      if (allowed.includes(a)) requiredPairs.add(`A:${el}|C:${a}`);
    }
  }

  const normalisePair = (link) => {
    const p1 = `${link.fromCol}:${link.fromId}`;
    const p2 = `${link.toCol}:${link.toId}`;
    return p1 < p2 ? `${p1}|${p2}` : `${p2}|${p1}`;
  };

  const results = [];
  const drawnKeys = new Set();

  for (const link of links) {
    const key = normalisePair(link);
    drawnKeys.add(key);

    const ordered = [
      { col: link.fromCol, id: link.fromId },
      { col: link.toCol, id: link.toId }
    ].sort((x, y) => x.col.localeCompare(y.col));

    const [left, right] = ordered;
    let valid = false;
    let reason = '';

    if (left.col === 'A' && right.col === 'B') {
      if (left.id === 'input') {
        valid = true;
        reason = `<input> supports type="${right.id}".`;
      } else {
        reason = `type="${right.id}" belongs on <input>, not <${left.id}>.`;
      }
    } else if (left.col === 'B' && right.col === 'C') {
      const typeAllowed = attributeRules.typeAttrs[left.id] || [];
      const universal = attributeRules.universal.filter(
        (u) => !(attributeRules.universalExceptions?.[left.id] || []).includes(u)
      );
      if (typeAllowed.includes(right.id) || universal.includes(right.id)) {
        valid = true;
        reason = `${right.id} is valid on <input type="${left.id}">.`;
      } else {
        const why = findWhyNotNote(right.id, left.id);
        const suggestions = typeAllowed.slice(0, 3).join(', ');
        reason = why || `${right.id} does not apply to type="${left.id}". Try: ${suggestions || 'universal attributes (name, id, disabled)'}.`;
      }
    } else if (left.col === 'A' && right.col === 'C') {
      const elAllowed = attributeRules.elementAttrs[left.id] || [];
      if (elAllowed.includes(right.id) || (left.id === 'input' && attributeRules.universal.includes(right.id))) {
        valid = true;
        reason = `${right.id} is a valid attribute on <${left.id}>.`;
      } else {
        const why = findWhyNotNote(right.id, left.id);
        const suggestions = elAllowed.slice(0, 3).join(', ');
        reason = why || `${right.id} does not apply to <${left.id}>. Try: ${suggestions || 'global attributes (id, class)'}.`;
      }
    } else {
      reason = 'Connections must link two different columns (A↔B, B↔C, or A↔C).';
    }

    results.push({ link, key, valid, reason });
  }

  const missing = [];
  for (const reqKey of requiredPairs) {
    if (!drawnKeys.has(reqKey)) {
      const [p1, p2] = reqKey.split('|');
      const [, id1] = p1.split(':');
      const [, id2] = p2.split(':');
      missing.push(`${id1} ↔ ${id2}`);
    }
  }

  const wrongCount = results.filter((r) => !r.valid).length;
  const pass = wrongCount === 0 && missing.length === 0;
  return { pass, results, missing, requiredCount: requiredPairs.size };
}

function normaliseNodeList(parentNode) {
  const out = [];
  for (const child of [...parentNode.childNodes]) {
    if (child.nodeType === 3) {
      const text = child.textContent.replace(/\s+/g, ' ').trim();
      if (text) out.push({ kind: 'text', text });
    } else if (child.nodeType === 1) {
      out.push({ kind: 'element', el: child });
    }
  }
  return out;
}

function normaliseAttrValue(name, value) {
  if (name === 'class') {
    return String(value || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .sort()
      .join(' ');
  }
  return String(value ?? '').trim();
}

function compareDomNodes(actualNode, expectedNode, path, diffs) {
  const aList = normaliseNodeList(actualNode);
  const eList = normaliseNodeList(expectedNode);

  if (aList.length !== eList.length) {
    diffs.push(`${path}: expected ${eList.length} child node(s), found ${aList.length}.`);
  }

  const len = Math.min(aList.length, eList.length);
  for (let i = 0; i < len; i++) {
    const a = aList[i];
    const e = eList[i];
    const childPath = `${path} > [${i}]`;

    if (a.kind !== e.kind) {
      diffs.push(`${childPath}: expected ${e.kind}, found ${a.kind}.`);
      continue;
    }

    if (a.kind === 'text') {
      if (a.text !== e.text) {
        diffs.push(`${childPath}: expected text "${e.text}", found "${a.text}".`);
      }
      continue;
    }

    const aTag = a.el.tagName.toLowerCase();
    const eTag = e.el.tagName.toLowerCase();
    if (aTag !== eTag) {
      diffs.push(`${childPath}: expected <${eTag}>, found <${aTag}>.`);
      continue;
    }

    const aAttrs = new Map();
    for (const attr of [...a.el.attributes]) {
      const n = attr.name.toLowerCase();
      aAttrs.set(n, normaliseAttrValue(n, attr.value));
    }
    const eAttrs = new Map();
    for (const attr of [...e.el.attributes]) {
      const n = attr.name.toLowerCase();
      eAttrs.set(n, normaliseAttrValue(n, attr.value));
    }

    for (const [k, v] of eAttrs) {
      if (!aAttrs.has(k)) {
        diffs.push(`${childPath} (<${eTag}>): missing attribute ${k}="${v}".`);
      } else if (aAttrs.get(k) !== v) {
        diffs.push(`${childPath} (<${eTag}>): expected ${k}="${v}", found ${k}="${aAttrs.get(k)}".`);
      }
    }
    for (const k of aAttrs.keys()) {
      if (!eAttrs.has(k)) {
        diffs.push(`${childPath} (<${eTag}>): unexpected attribute ${k}="${aAttrs.get(k)}".`);
      }
    }

    compareDomNodes(a.el, e.el, `${path} > ${eTag}`, diffs);
  }
}

/**
 * Compares actual and expected HTML fragments ignoring insignificant whitespace,
 * attribute order, and class token order. Never throws.
 */
export function domEquals(actualHtml, expectedHtml) {
  const diffs = [];
  try {
    const parser = new DOMParser();
    const actualDoc = parser.parseFromString(`<body>${String(actualHtml || '')}</body>`, 'text/html');
    const expectedDoc = parser.parseFromString(`<body>${String(expectedHtml || '')}</body>`, 'text/html');
    compareDomNodes(actualDoc.body, expectedDoc.body, 'root', diffs);
  } catch (err) {
    diffs.push(`Could not parse HTML for comparison: ${err.message}`);
  }
  return { ok: diffs.length === 0, diffs };
}
