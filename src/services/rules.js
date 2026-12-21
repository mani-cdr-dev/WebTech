import { getChallengeById } from './catalog.js';

function toMillis(ts) {
  if (!ts) return null;
  const ms = new Date(ts).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function normalizeSceneKey(val) {
  return String(val ?? '').trim().toLowerCase();
}

function filterWindowAttempts(attempts = [], win = {}) {
  const openMs = toMillis(win.opensAt);
  const dueMs = toMillis(win.dueAt);
  const allowLate = win.allowLate !== false;

  return [...attempts]
    .filter((a) => {
      const ms = toMillis(a.occurredAt);
      if (ms === null) return false;
      if (openMs !== null && ms < openMs) return false;
      if (!allowLate && dueMs !== null && ms > dueMs) return false;
      return true;
    })
    .sort((a, b) => toMillis(a.occurredAt) - toMillis(b.occurredAt));
}

function matchesChallengeScope(attempt, { module = null, scene = null, tag = null } = {}) {
  if (module && attempt.module !== module) return false;
  if (scene && normalizeSceneKey(attempt.scene) !== normalizeSceneKey(scene)) return false;
  if (tag) {
    const meta = getChallengeById(attempt.challengeId);
    const tags = new Set([...(meta?.tags || []), ...(attempt.tags || [])].map((t) => String(t).toLowerCase()));
    if (!tags.has(String(tag).toLowerCase())) return false;
  }
  return true;
}

/**
 * Pure task rule evaluator shared between UI previews, mock/Supabase adapters, and unit tests.
 * @param {object} rule
 * @param {Array<object>} attempts
 * @param {Array<object>} sceneProgress
 * @param {{ opensAt?: string, dueAt?: string, allowLate?: boolean }} win
 * @returns {{ done: boolean, progress: number, completedAt: string | null, late: boolean }}
 */
export function evaluateTask(rule, attempts = [], sceneProgress = [], win = {}) {
  if (!rule || typeof rule !== 'object') {
    return { done: false, progress: 0, completedAt: null, late: false };
  }

  const dueMs = toMillis(win.dueAt);
  const openMs = toMillis(win.opensAt);
  const allowLate = win.allowLate !== false;
  const scopedAttempts = filterWindowAttempts(attempts, win);

  if (rule.type === 'complete_scene') {
    const minStars = Number(rule.minStars ?? 1);
    const matching = sceneProgress.filter((sp) => {
      if (rule.module && sp.module !== rule.module) return false;
      if (rule.scene && normalizeSceneKey(sp.scene) !== normalizeSceneKey(rule.scene)) return false;
      const compMs = toMillis(sp.completedAt);
      if (openMs !== null && compMs !== null && compMs < openMs) return false;
      if (!allowLate && dueMs !== null && compMs !== null && compMs > dueMs) return false;
      return true;
    });
    const best = matching.sort((a, b) => (b.stars || 0) - (a.stars || 0))[0];
    if (!best) return { done: false, progress: 0, completedAt: null, late: false };
    const stars = Number(best.stars || 0);
    const done = stars >= minStars;
    const compMs = toMillis(best.completedAt);
    return {
      done,
      progress: Math.min(1, stars / Math.max(1, minStars)),
      completedAt: done ? best.completedAt || null : null,
      late: Boolean(done && dueMs !== null && compMs !== null && compMs > dueMs)
    };
  }

  if (rule.type === 'solve_n') {
    const targetN = Math.max(1, Number(rule.n || 1));
    const minAcc = Number(rule.minAccuracy || 0);
    const matching = scopedAttempts.filter((a) =>
      matchesChallengeScope(a, { module: rule.module || null, scene: rule.scene || null, tag: rule.tag || null })
    );

    const solvedIds = new Set();
    let total = 0;
    let correct = 0;
    let completedAt = null;

    for (const a of matching) {
      total++;
      if (a.correct) {
        correct++;
        solvedIds.add(a.challengeId);
      }
      const acc = total > 0 ? correct / total : 0;
      if (solvedIds.size >= targetN && acc >= minAcc && !completedAt) {
        completedAt = a.occurredAt;
      }
    }

    const done = completedAt !== null;
    const compMs = toMillis(completedAt);
    return {
      done,
      progress: Math.min(1, solvedIds.size / targetN),
      completedAt,
      late: Boolean(done && dueMs !== null && compMs !== null && compMs > dueMs)
    };
  }

  if (rule.type === 'earn_xp') {
    const targetXp = Math.max(1, Number(rule.xp || 1));
    const matching = scopedAttempts.filter((a) =>
      matchesChallengeScope(a, { module: rule.module || null })
    );
    let xpSum = 0;
    let completedAt = null;
    for (const a of matching) {
      xpSum += Number(a.xpAwarded || 0);
      if (xpSum >= targetXp && !completedAt) {
        completedAt = a.occurredAt;
      }
    }
    const done = completedAt !== null;
    const compMs = toMillis(completedAt);
    return {
      done,
      progress: Math.min(1, xpSum / targetXp),
      completedAt,
      late: Boolean(done && dueMs !== null && compMs !== null && compMs > dueMs)
    };
  }

  if (rule.type === 'challenge_ids') {
    const ids = Array.isArray(rule.ids) ? rule.ids.filter(Boolean) : [];
    if (ids.length === 0) return { done: false, progress: 0, completedAt: null, late: false };
    const needed = new Set(ids);
    const solved = new Set();
    let completedAt = null;
    for (const a of scopedAttempts) {
      if (a.correct && needed.has(a.challengeId)) {
        solved.add(a.challengeId);
        if (solved.size >= needed.size && !completedAt) {
          completedAt = a.occurredAt;
        }
      }
    }
    const done = completedAt !== null;
    const compMs = toMillis(completedAt);
    return {
      done,
      progress: Math.min(1, solved.size / needed.size),
      completedAt,
      late: Boolean(done && dueMs !== null && compMs !== null && compMs > dueMs)
    };
  }

  if (rule.type === 'all_of') {
    const sub = Array.isArray(rule.rules) ? rule.rules : [];
    if (sub.length === 0) return { done: false, progress: 0, completedAt: null, late: false };
    const results = sub.map((r) => evaluateTask(r, attempts, sceneProgress, win));
    const done = results.every((r) => r.done);
    const avgProgress = results.reduce((sum, r) => sum + r.progress, 0) / results.length;
    let completedAt = null;
    if (done) {
      const maxMs = Math.max(...results.map((r) => toMillis(r.completedAt) || 0));
      completedAt = maxMs > 0 ? new Date(maxMs).toISOString() : null;
    }
    const compMs = toMillis(completedAt);
    return {
      done,
      progress: avgProgress,
      completedAt,
      late: Boolean(done && dueMs !== null && compMs !== null && compMs > dueMs)
    };
  }

  if (rule.type === 'any_of') {
    const sub = Array.isArray(rule.rules) ? rule.rules : [];
    if (sub.length === 0) return { done: false, progress: 0, completedAt: null, late: false };
    const results = sub.map((r) => evaluateTask(r, attempts, sceneProgress, win));
    const doneOnes = results.filter((r) => r.done);
    const done = doneOnes.length > 0;
    const maxProgress = Math.max(...results.map((r) => r.progress));
    let completedAt = null;
    if (done) {
      const minMs = Math.min(...doneOnes.map((r) => toMillis(r.completedAt) || Infinity));
      completedAt = Number.isFinite(minMs) ? new Date(minMs).toISOString() : null;
    }
    const compMs = toMillis(completedAt);
    return {
      done,
      progress: maxProgress,
      completedAt,
      late: Boolean(done && dueMs !== null && compMs !== null && compMs > dueMs)
    };
  }

  return { done: false, progress: 0, completedAt: null, late: false };
}

/**
 * Generates plain-language description of a task rule for Today & Task Builder preview.
 */
export function describeTaskRule(rule) {
  if (!rule || typeof rule !== 'object') return 'No rule configured.';
  if (rule.type === 'complete_scene') {
    const stars = Number(rule.minStars ?? 1);
    return `Complete ${rule.module || 'any module'} scene "${rule.scene || 'any'}" with at least ${stars} star${stars === 1 ? '' : 's'}.`;
  }
  if (rule.type === 'solve_n') {
    const parts = [`Solve ${rule.n || 1}`];
    if (rule.module) parts.push(rule.module);
    if (rule.scene) parts.push(`(scene ${rule.scene})`);
    if (rule.tag) parts.push(`[${rule.tag}]`);
    parts.push('challenges');
    if (rule.minAccuracy > 0) parts.push(`with at least ${Math.round(rule.minAccuracy * 100)}% accuracy`);
    return `${parts.join(' ')}.`;
  }
  if (rule.type === 'earn_xp') {
    return `Earn ${rule.xp || 50} XP${rule.module ? ` in ${rule.module}` : ''}.`;
  }
  if (rule.type === 'challenge_ids') {
    const ids = Array.isArray(rule.ids) ? rule.ids : [];
    return `Solve specific challenges: ${ids.join(', ') || '(none)'}.`;
  }
  if (rule.type === 'all_of') {
    const sub = (rule.rules || []).map((r) => describeTaskRule(r).replace(/\.$/, ''));
    return `Complete ALL of: ${sub.join('; ')}.`;
  }
  if (rule.type === 'any_of') {
    const sub = (rule.rules || []).map((r) => describeTaskRule(r).replace(/\.$/, ''));
    return `Complete ANY ONE of: ${sub.join(' OR ')}.`;
  }
  return 'Custom task rule.';
}
