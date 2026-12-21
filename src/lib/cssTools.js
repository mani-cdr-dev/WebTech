/**
 * Computes CSS specificity triplet [ids, classesAttrsPseudos, elementsPseudoElements]
 * (or 4-tuple [0, ids, classes, elements] for non-inline selectors).
 * Handles *, combinators, and :where() = 0; :is()/:not()/:has() take max inner argument.
 */
export function computeSpecificity(selector) {
  const clean = String(selector || '').trim();
  if (!clean) return [0, 0, 0, 0];

  // Handle selector list: take highest specificity
  if (clean.includes(',') && !clean.includes('(')) {
    return clean
      .split(',')
      .map((s) => computeSpecificity(s))
      .sort(compareSpecificity)
      .pop();
  }

  let s = clean;
  let ids = 0;
  let classes = 0;
  let elements = 0;

  // Handle :where(...) -> 0 specificity
  s = s.replace(/:where\([^)]*\)/g, '');

  // Handle :is(...), :not(...), :has(...) -> max specificity of arguments
  const fnRegex = /:(?:is|not|has)\(([^)]*)\)/g;
  let m;
  while ((m = fnRegex.exec(s)) !== null) {
    const args = m[1].split(',').map((a) => computeSpecificity(a));
    const best = args.sort(compareSpecificity).pop() || [0, 0, 0, 0];
    ids += best[1];
    classes += best[2];
    elements += best[3];
  }
  s = s.replace(fnRegex, '');

  // Pseudo-elements (::before, ::after, etc.)
  const pseudoEls = s.match(/::[a-zA-Z-]+/g) || [];
  elements += pseudoEls.length;
  s = s.replace(/::[a-zA-Z-]+/g, '');

  // Attribute selectors [...]
  const attrs = s.match(/\[[^\]]+\]/g) || [];
  classes += attrs.length;
  s = s.replace(/\[[^\]]+\]/g, '');

  // ID selectors #id
  const idMatches = s.match(/#[a-zA-Z_-][\w-]*/g) || [];
  ids += idMatches.length;
  s = s.replace(/#[a-zA-Z_-][\w-]*/g, '');

  // Class selectors .class
  const clsMatches = s.match(/\.[a-zA-Z_-][\w-]*/g) || [];
  classes += clsMatches.length;
  s = s.replace(/\.[a-zA-Z_-][\w-]*/g, '');

  // Pseudo-classes :hover, :nth-child(...)
  const pseudoCls = s.match(/:[a-zA-Z-]+(?:\([^)]*\))?/g) || [];
  classes += pseudoCls.length;
  s = s.replace(/:[a-zA-Z-]+(?:\([^)]*\))?/g, '');

  // Remaining type selectors (ignore * and combinators > + ~)
  const typeMatches = s.replace(/[*>+~]/g, ' ').trim().split(/\s+/).filter(Boolean);
  elements += typeMatches.length;

  return [0, ids, classes, elements];
}

export function compareSpecificity(a, b) {
  for (let i = 0; i < 4; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

export function formatSpecificity(spec) {
  return `(${spec.join(', ')})`;
}

/**
 * Picks representative values for Value Matcher, preferring distinct values across the set.
 */
export function pickDistinctValuePairs(props) {
  const used = new Set();
  return props.map((p, idx) => {
    const distinct = p.values.find((v) => !used.has(v));
    const chosen = distinct !== undefined ? distinct : p.values[0];
    used.add(chosen);
    return { id: idx, prop: p.name, val: chosen };
  });
}

/**
 * Checks whether clickedVal is a legal value for propObj (handles duplicate values like '0' and '0').
 */
export function isLegalPropertyValue(propObj, clickedVal) {
  if (!propObj) return false;
  if (propObj.values.includes(clickedVal)) return true;
  if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') {
    return CSS.supports(propObj.name, clickedVal);
  }
  return false;
}

/**
 * Verifies that choosing `clickedVal` for `pickedProp` is legal AND leaves a valid completion for remaining props/values.
 */
export function canMatchPropertyValue(pickedPropName, clickedPair, remainingProps, remainingPairs) {
  const pickedProp = remainingProps.find((p) => p.name === pickedPropName);
  if (!isLegalPropertyValue(pickedProp, clickedPair.val)) return false;

  const nextProps = remainingProps.filter((p) => p.name !== pickedPropName);
  const nextPairs = remainingPairs.filter((pr) => pr.id !== clickedPair.id);

  function canComplete(propsLeft, pairsLeft) {
    if (propsLeft.length === 0) return true;
    const [head, ...tail] = propsLeft;
    for (let i = 0; i < pairsLeft.length; i++) {
      const candidate = pairsLeft[i];
      if (candidate.prop === head.name || isLegalPropertyValue(head, candidate.val)) {
        const restPairs = pairsLeft.filter((_, j) => j !== i);
        if (canComplete(tail, restPairs)) return true;
      }
    }
    return false;
  }

  return canComplete(nextProps, nextPairs);
}
