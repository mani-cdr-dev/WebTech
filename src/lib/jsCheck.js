import * as acorn from 'acorn';

function walkAst(node, visitor, parent = null) {
  if (!node || typeof node !== 'object') return;
  visitor(node, parent);
  for (const key of Object.keys(node)) {
    const val = node[key];
    if (Array.isArray(val)) {
      for (const item of val) {
        if (item && typeof item.type === 'string') walkAst(item, visitor, node);
      }
    } else if (val && typeof val.type === 'string') {
      walkAst(val, visitor, node);
    }
  }
}

export function parseJsAst(code) {
  return acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script' });
}

function collectIdentifiers(ast) {
  const ids = new Set();
  walkAst(ast, (node) => {
    if (node.type === 'Identifier') ids.add(node.name);
  });
  return ids;
}

/**
 * Validates student code for Function Workshop tasks using Acorn AST + sandbox output.
 * Never throws. Returns { ok, issues: [{ severity, message, tip }], suggestion }.
 */
export function validateFunctionWorkshop(code, template, sandboxResult) {
  const issues = [];
  const raw = String(code || '').trim();
  if (!raw) {
    return {
      ok: false,
      issues: [{ severity: 'error', message: 'Write your JavaScript function first.', tip: template.syntax }],
      suggestion: 'Use the syntax template as a guide and write a cinema-themed example.'
    };
  }

  let ast;
  try {
    ast = parseJsAst(raw);
  } catch (err) {
    return {
      ok: false,
      issues: [{ severity: 'error', message: `SyntaxError: ${err.message}`, tip: 'Fix the syntax error so Acorn can parse your code.' }],
      suggestion: 'Check parentheses, braces, and semicolons.'
    };
  }

  if (sandboxResult?.error) {
    issues.push({
      severity: 'error',
      message: `Runtime error: ${sandboxResult.error}`,
      tip: 'Test your call and ensure all variables are declared before use.'
    });
  }

  const nodes = [];
  walkAst(ast, (node, parent) => nodes.push({ node, parent }));

  const checks = template.checks || {};
  const calls = nodes.filter((n) => n.node.type === 'CallExpression').map((n) => n.node);
  const nonLogCalls = calls.filter(
    (c) => !(c.callee.type === 'MemberExpression' && c.callee.object.name === 'console' && c.callee.property.name === 'log')
  );

  // Check uniqueness vs worked example
  const norm = (s) => s.replace(/\s+/g, '');
  if (norm(raw) === norm(template.example)) {
    issues.push({
      severity: 'error',
      message: 'This is an exact copy of the worked example.',
      tip: 'Write your own unique function name, variables, and cinema-themed logic!'
    });
  } else {
    const ids = collectIdentifiers(ast);
    const sampleIds = template.sampleIdentifiers || [];
    if (sampleIds.length > 0 && sampleIds.every((id) => ids.has(id)) && ids.size <= sampleIds.length + 3) {
      issues.push({
        severity: 'error',
        message: 'Rename your function/variables instead of reusing the worked example identifiers.',
        tip: `Try a film-themed name like ${template.filmTheme}`
      });
    }
  }

  const hasReturnInFn = (fnNode) => {
    let found = false;
    walkAst(fnNode.body, (n) => {
      if (n.type === 'ReturnStatement' && n.argument) found = true;
    });
    return found || (fnNode.type === 'ArrowFunctionExpression' && fnNode.expression);
  };

  const fnNodes = nodes
    .map((n) => n.node)
    .filter((n) => ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(n.type));

  if (checks.kind === 'FunctionDeclaration') {
    const decl = fnNodes.find((n) => n.type === 'FunctionDeclaration');
    if (!decl) {
      issues.push({ severity: 'error', message: 'Use a function declaration: function myName(...) { ... }', tip: template.syntax });
    } else {
      if ((decl.params?.length || 0) < (checks.minParams || 1)) {
        issues.push({ severity: 'error', message: `Declare at least ${checks.minParams} parameter.`, tip: 'Add parameter(s) inside ().' });
      }
      if (checks.requireReturn && !hasReturnInFn(decl)) {
        issues.push({ severity: 'error', message: 'Your function must return a value.', tip: 'Add a return statement.' });
      }
    }
  }

  if (checks.kind === 'FunctionExpressionVar') {
    const varFn = nodes.find(
      (n) => n.node.type === 'VariableDeclarator' && n.node.init?.type === 'FunctionExpression'
    );
    if (!varFn) {
      issues.push({ severity: 'error', message: 'Assign a function expression to a variable (const name = function(...) { ... }).', tip: template.syntax });
    } else if (checks.requireReturn && !hasReturnInFn(varFn.node.init)) {
      issues.push({ severity: 'error', message: 'Return a value from your function expression.', tip: 'Add a return statement.' });
    }
  }

  if (checks.kind === 'ArrowFunctionExpression') {
    const arrow = fnNodes.find((n) => n.type === 'ArrowFunctionExpression');
    if (!arrow) {
      issues.push({ severity: 'error', message: 'Write an arrow function using =>.', tip: template.syntax });
    } else if ((arrow.params?.length || 0) < (checks.minParams || 1)) {
      issues.push({ severity: 'error', message: `Use at least ${checks.minParams} parameters in your arrow function.`, tip: 'Example: (film, seat) => ...' });
    }
  }

  if (checks.kind === 'DefaultParam') {
    const hasDefault = fnNodes.some((fn) => fn.params.some((p) => p.type === 'AssignmentPattern'));
    if (!hasDefault) {
      issues.push({ severity: 'error', message: 'Include at least one default parameter (param = defaultValue).', tip: template.syntax });
    }
    if (nonLogCalls.length < (checks.minCalls || 2)) {
      issues.push({ severity: 'error', message: 'Call your function at least twice (with and without the defaulted argument).', tip: 'Call it once omitting the argument, and once passing a custom value.' });
    }
  }

  if (checks.kind === 'RestParam') {
    const hasRest = fnNodes.some((fn) => fn.params.some((p) => p.type === 'RestElement'));
    if (!hasRest) {
      issues.push({ severity: 'error', message: 'Use a rest parameter (...args) in your function signature.', tip: template.syntax });
    }
    const hasThreeArgCall = nonLogCalls.some((c) => (c.arguments?.length || 0) >= (checks.minCallArgs || 3));
    if (!hasThreeArgCall) {
      issues.push({ severity: 'error', message: 'Call your variadic function with at least 3 arguments.', tip: 'Example: myFn(1, 2, 3)' });
    }
  }

  if (checks.kind === 'CallbackArg') {
    const hasCallbackCall = calls.some((c) =>
      c.arguments.some((a) => ['ArrowFunctionExpression', 'FunctionExpression'].includes(a.type))
    );
    if (!hasCallbackCall) {
      issues.push({ severity: 'error', message: 'Pass a callback function as an argument (e.g. to map, filter, or forEach).', tip: template.syntax });
    }
  }

  if (checks.kind === 'HigherOrder') {
    const hof = fnNodes.find((fn) => {
      const paramNames = fn.params.filter((p) => p.type === 'Identifier').map((p) => p.name);
      if (paramNames.length === 0) return false;
      let invokesParam = false;
      walkAst(fn.body, (inner) => {
        if (inner.type === 'CallExpression' && inner.callee.type === 'Identifier' && paramNames.includes(inner.callee.name)) {
          invokesParam = true;
        }
      });
      return invokesParam;
    });
    const passedFn = nonLogCalls.some((c) =>
      c.arguments.some((a) => ['ArrowFunctionExpression', 'FunctionExpression'].includes(a.type))
    );
    if (!hof || !passedFn) {
      issues.push({ severity: 'error', message: 'Define a function that invokes a parameter callback, and call it with an arrow/function argument.', tip: template.syntax });
    }
  }

  if (checks.kind === 'IIFE') {
    const iife = calls.find((c) => ['FunctionExpression', 'ArrowFunctionExpression'].includes(c.callee.type));
    if (!iife) {
      issues.push({ severity: 'error', message: 'Wrap and immediately invoke a function expression: (() => { ... })();', tip: template.syntax });
    }
  }

  if (checks.kind === 'ClosureFactory') {
    const factory = fnNodes.find((outer) => {
      let hasLet = false;
      let returnsFn = false;
      walkAst(outer.body, (n) => {
        if (n.type === 'VariableDeclaration' && n.kind === 'let') hasLet = true;
        if (n.type === 'ReturnStatement' && n.argument && ['ArrowFunctionExpression', 'FunctionExpression'].includes(n.argument.type)) {
          returnsFn = true;
        }
      });
      return hasLet && returnsFn;
    });
    if (!factory) {
      issues.push({ severity: 'error', message: 'Create a factory function with an outer let variable that returns an inner function.', tip: template.syntax });
    }
    if (nonLogCalls.length < (checks.minCalls || 3)) {
      issues.push({ severity: 'error', message: 'Create instance(s) and invoke the generated closure at least 3 times.', tip: 'Call your counter 3 times and log the outputs.' });
    }
  }

  if (checks.kind === 'MethodShorthand') {
    const methods = nodes.filter((n) => n.node.type === 'Property' && n.node.method === true);
    if (methods.length < (checks.minMethods || 2)) {
      issues.push({ severity: 'error', message: `Include at least ${checks.minMethods || 2} shorthand methods (name() { ... }) on your object.`, tip: template.syntax });
    }
  }

  if (checks.kind === 'AsyncAwait') {
    const asyncFn = fnNodes.find((fn) => fn.async === true);
    const hasAwait = nodes.some((n) => n.node.type === 'AwaitExpression');
    if (!asyncFn || !hasAwait) {
      issues.push({ severity: 'error', message: 'Write an async function that uses await on a Promise.', tip: template.syntax });
    }
  }

  if (checks.kind === 'Generator') {
    const genFn = fnNodes.find((fn) => fn.generator === true);
    const yields = nodes.filter((n) => n.node.type === 'YieldExpression');
    if (!genFn) {
      issues.push({ severity: 'error', message: 'Declare a generator using function*.', tip: template.syntax });
    } else if (yields.length < (checks.minYields || 3)) {
      issues.push({ severity: 'error', message: `Yield at least ${checks.minYields || 3} values inside your generator.`, tip: 'Add 3 or more yield statements.' });
    }
  }

  if (checks.requireCall && nonLogCalls.length === 0) {
    issues.push({ severity: 'error', message: 'Call your function so it runs.', tip: 'Invoke your function and pass the result to console.log(...).' });
  }

  if (checks.requireOutput && (!sandboxResult || (sandboxResult.logs || []).length === 0)) {
    issues.push({ severity: 'error', message: 'Log at least one output with console.log(...).', tip: 'Print the function result with console.log().' });
  }

  const hasErrors = issues.some((i) => i.severity === 'error');
  return {
    ok: !hasErrors,
    issues,
    suggestion: hasErrors ? issues[0].tip : 'Great work — AST structure and sandbox execution both passed!'
  };
}

/**
 * Validates Type the Scope tasks using AST structure + sandbox output.
 */
export function validateTypeScope(code, task, sandboxResult) {
  const issues = [];
  const raw = String(code || '').trim();
  if (!raw) {
    return { ok: false, issues: [{ severity: 'error', message: 'Write JavaScript code first.', tip: task.prompt }], suggestion: task.prompt };
  }

  let ast;
  try {
    ast = parseJsAst(raw);
  } catch (err) {
    return { ok: false, issues: [{ severity: 'error', message: `SyntaxError: ${err.message}`, tip: 'Fix syntax errors first.' }], suggestion: 'Check braces and statements.' };
  }

  const nodes = [];
  walkAst(ast, (node, parent) => nodes.push({ node, parent }));
  const logs = sandboxResult?.logs || [];
  const err = sandboxResult?.error || null;

  switch (task.checkType) {
    case 'block-scoped-x': {
      const hasBlockLetConst = nodes.some(
        ({ node, parent }) =>
          node.type === 'VariableDeclaration' &&
          (node.kind === 'let' || node.kind === 'const') &&
          parent?.type === 'BlockStatement' &&
          node.declarations.some((d) => d.id.name === 'x')
      );
      if (!hasBlockLetConst) {
        issues.push({ severity: 'error', message: 'Declare x using let or const inside a { ... } block.', tip: 'if (true) { const x = ...; }' });
      }
      if (logs.length < 2 && !(logs.length >= 1 && err?.includes('ReferenceError'))) {
        issues.push({ severity: 'error', message: 'Log x inside the block and prove it is unreachable outside (log typeof x or catch ReferenceError).', tip: task.hint });
      }
      break;
    }
    case 'var-if-leak': {
      const hasVarInIf = nodes.some(
        ({ node, parent }) =>
          node.type === 'VariableDeclaration' &&
          node.kind === 'var' &&
          (parent?.type === 'BlockStatement' || parent?.type === 'IfStatement')
      );
      const hasIf = nodes.some(({ node }) => node.type === 'IfStatement');
      if (!hasIf || !hasVarInIf) {
        issues.push({ severity: 'error', message: 'Use var inside an if (...) { ... } block.', tip: task.hint });
      }
      if (err || logs.length === 0) {
        issues.push({ severity: 'error', message: 'Print the leaked var value outside the if block without errors.', tip: task.hint });
      }
      break;
    }
    case 'const-mutate-reassign': {
      const hasConst = nodes.some(({ node }) => node.type === 'VariableDeclaration' && node.kind === 'const');
      const hasTry = nodes.some(({ node }) => node.type === 'TryStatement');
      if (!hasConst || !hasTry) {
        issues.push({ severity: 'error', message: 'Declare a const object, mutate a property, and wrap the reassignment in try / catch.', tip: task.hint });
      }
      if (!logs.some((l) => /TypeError/i.test(l))) {
        issues.push({ severity: 'error', message: 'Log err.name (TypeError) when reassigning the const.', tip: task.hint });
      }
      break;
    }
    case 'function-private': {
      const hasFn = nodes.some(({ node }) => ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(node.type));
      if (!hasFn) {
        issues.push({ severity: 'error', message: 'Declare a variable inside a function.', tip: task.hint });
      }
      if (!logs.some((l) => l === 'undefined' || /ReferenceError/i.test(l)) && !err?.includes('ReferenceError')) {
        issues.push({ severity: 'error', message: 'Prove the variable is inaccessible outside (e.g. console.log(typeof secret) -> undefined).', tip: task.hint });
      }
      break;
    }
    case 'tdz-catch': {
      const hasTry = nodes.some(({ node }) => node.type === 'TryStatement');
      const hasLetConst = nodes.some(({ node }) => node.type === 'VariableDeclaration' && (node.kind === 'let' || node.kind === 'const'));
      if (!hasTry || !hasLetConst) {
        issues.push({ severity: 'error', message: 'Access a let or const before its declaration inside try / catch.', tip: task.hint });
      }
      if (!logs.some((l) => /ReferenceError/i.test(l))) {
        issues.push({ severity: 'error', message: 'Print err.name (ReferenceError) from the catch block.', tip: task.hint });
      }
      break;
    }
    case 'shadowing': {
      const lets = nodes.filter(({ node }) => node.type === 'VariableDeclaration' && (node.kind === 'let' || node.kind === 'const'));
      const names = lets.flatMap(({ node }) => node.declarations.map((d) => d.id.name));
      const hasDuplicateName = new Set(names).size < names.length;
      if (!hasDuplicateName) {
        issues.push({ severity: 'error', message: 'Declare an inner let/const with the same name as an outer let/const.', tip: task.hint });
      }
      if (logs.length < 2 || err) {
        issues.push({ severity: 'error', message: 'Log both the inner shadowed value and the outer value.', tip: task.hint });
      }
      break;
    }
    case 'closure-counter': {
      const hasClosure = nodes.some(({ node }) =>
        ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(node.type)
      );
      if (!hasClosure || logs.length === 0 || err) {
        issues.push({ severity: 'error', message: 'Write a closure counter, call it 3 times, and print the values.', tip: task.hint });
      }
      break;
    }
    case 'loop-closure': {
      const hasForLet = nodes.some(
        ({ node }) => node.type === 'ForStatement' && node.init?.type === 'VariableDeclaration' && node.init.kind === 'let'
      );
      if (!hasForLet) {
        issues.push({ severity: 'error', message: 'Use for (let i = 0; ...) so each iteration binds a fresh i.', tip: task.hint });
      }
      const joined = logs.join(' ');
      if (!(/0/.test(joined) && /1/.test(joined) && /2/.test(joined)) || err) {
        issues.push({ severity: 'error', message: 'Call the three stored functions and log 0, 1, 2.', tip: task.hint });
      }
      break;
    }
  }

  const hasErrors = issues.some((i) => i.severity === 'error');
  return {
    ok: !hasErrors,
    issues,
    suggestion: hasErrors ? issues[0].tip : 'Verified in sandbox!'
  };
}

function tryParse(code) {
  try {
    return parseJsAst(String(code || ''));
  } catch {
    return null;
  }
}

function getMemberName(node) {
  if (!node) return null;
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'MemberExpression' && !node.computed && node.property?.type === 'Identifier') {
    return node.property.name;
  }
  return null;
}

export function usesCall(code, fnName) {
  const ast = tryParse(code);
  if (!ast) return false;
  let found = false;
  walkAst(ast, (node) => {
    if (found) return;
    if (node.type === 'CallExpression') {
      const calleeName = getMemberName(node.callee);
      if (calleeName === fnName) found = true;
    }
  });
  return found;
}

export function usesMember(code, propName) {
  const ast = tryParse(code);
  if (!ast) return false;
  let found = false;
  walkAst(ast, (node) => {
    if (found) return;
    if (node.type === 'MemberExpression' && !node.computed && node.property?.type === 'Identifier' && node.property.name === propName) {
      found = true;
    }
    if (node.type === 'MemberExpression' && node.computed && node.property?.type === 'Literal' && node.property.value === propName) {
      found = true;
    }
  });
  return found;
}

export function forbids(code, names = []) {
  const ast = tryParse(code);
  if (!ast) return [];
  const forbiddenSet = new Set(names);
  const hits = new Set();
  walkAst(ast, (node) => {
    if (node.type === 'Identifier' && forbiddenSet.has(node.name)) {
      hits.add(node.name);
    }
    if (node.type === 'MemberExpression' && !node.computed && node.property?.type === 'Identifier' && forbiddenSet.has(node.property.name)) {
      hits.add(node.property.name);
    }
  });
  return [...hits];
}

export function hasDelegation(code) {
  const ast = tryParse(code);
  if (!ast) return false;
  let found = false;
  walkAst(ast, (node) => {
    if (found) return;
    if (node.type === 'CallExpression' && node.callee?.type === 'MemberExpression') {
      const method = node.callee.property?.name;
      if (method === 'closest' || method === 'matches') {
        let hasTarget = false;
        walkAst(node.callee.object, (inner) => {
          if (inner.type === 'MemberExpression' && inner.property?.name === 'target') hasTarget = true;
        });
        if (hasTarget) found = true;
      }
    }
  });
  return found;
}

export function callsPreventDefault(code) {
  return usesCall(code, 'preventDefault');
}

export function declaresFunctionNamed(code, name) {
  const ast = tryParse(code);
  if (!ast) return false;
  let found = false;
  walkAst(ast, (node) => {
    if (found) return;
    if (node.type === 'FunctionDeclaration' && node.id?.name === name) found = true;
    if (
      node.type === 'VariableDeclarator' &&
      node.id?.name === name &&
      node.init &&
      ['FunctionExpression', 'ArrowFunctionExpression'].includes(node.init.type)
    ) {
      found = true;
    }
  });
  return found;
}

/**
 * Evaluates declarative challenge `ast` rules: { require, forbid, delegation, preventDefault, fnName }.
 */
export function checkAstRules(code, astConfig = null) {
  if (!astConfig) return { ok: true, issues: [] };
  const issues = [];
  const parsed = tryParse(code);
  if (!parsed) {
    return {
      ok: false,
      issues: [{ severity: 'error', message: 'SyntaxError: Code could not be parsed.', tip: 'Fix syntax errors first.' }]
    };
  }

  for (const req of astConfig.require || []) {
    if (!usesCall(code, req) && !usesMember(code, req)) {
      issues.push({
        severity: 'error',
        message: `Expected your code to use "${req}".`,
        tip: `Include ${req} in your solution.`
      });
    }
  }

  const forbiddenHits = forbids(code, astConfig.forbid || []);
  for (const hit of forbiddenHits) {
    issues.push({
      severity: 'error',
      message: `"${hit}" is forbidden in this challenge.`,
      tip: hit === 'innerHTML' ? 'Use textContent or document.createElement instead of innerHTML for safety.' : `Avoid using ${hit}.`
    });
  }

  if (astConfig.delegation && !hasDelegation(code)) {
    issues.push({
      severity: 'error',
      message: 'Use event delegation on the container (e.g. e.target.closest(...) or .matches(...)).',
      tip: 'Attach one listener to the parent and check e.target.closest(...).'
    });
  }

  if (astConfig.preventDefault && !callsPreventDefault(code)) {
    issues.push({
      severity: 'error',
      message: 'Call event.preventDefault() inside your handler.',
      tip: 'Use e.preventDefault() to cancel the default browser action.'
    });
  }

  if (astConfig.fnName && !declaresFunctionNamed(code, astConfig.fnName)) {
    issues.push({
      severity: 'error',
      message: `Declare a function named "${astConfig.fnName}".`,
      tip: `Write function ${astConfig.fnName}(...) { ... }`
    });
  }

  return { ok: issues.length === 0, issues };
}
