export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

export const DEFAULT_RUBRIC = {
  taskCompletion: 40,
  accuracy: 30,
  consistency: 20,
  independence: 10
};

export const DEFAULT_AT_RISK_THRESHOLDS = {
  inactiveDays: 3,
  minTaskCompletionRate: 0.5,
  minAccuracy: 0.5,
  maxHintsPerAttempt: 1.5,
  missedConsecutiveTasks: 3
};

export const DEFAULT_INTEGRITY_THRESHOLDS = {
  fastSolveMs: 1500,
  fastSolveCountPerDay: 5,
  uniformStreakCount: 10,
  uniformVarianceMs: 100,
  burstCorrectCount: 60,
  burstWindowMinutes: 5
};

/**
 * Formats an ISO timestamp or Date into YYYY-MM-DD in the configured timezone (default Asia/Kolkata).
 */
export function toDayKey(dateInput = new Date(), timeZone = DEFAULT_TIMEZONE) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  return fmt.format(d);
}

export function addDaysToDayKey(dayKey, deltaDays) {
  const [y, m, d] = String(dayKey).split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function isActiveDay(activityDay) {
  if (!activityDay) return false;
  return Number(activityDay.attemptsCount || 0) >= 1 || Number(activityDay.activeSeconds || 0) >= 60;
}

export function computeAccuracy(attempts = []) {
  if (!attempts.length) return 0;
  const correct = attempts.filter((a) => Boolean(a.correct)).length;
  return correct / attempts.length;
}

export function computeFirstTakeAccuracy(attempts = []) {
  const byChallenge = new Map();
  for (const a of attempts) {
    const key = `${a.module}:${a.challengeId}`;
    const existing = byChallenge.get(key);
    if (!existing) {
      byChallenge.set(key, a);
    } else if ((a.takeNo || 1) < (existing.takeNo || 1)) {
      byChallenge.set(key, a);
    }
  }
  if (byChallenge.size === 0) return 0;
  let firstTakeCorrect = 0;
  for (const a of byChallenge.values()) {
    if (a.correct && (a.takeNo || 1) === 1) firstTakeCorrect++;
  }
  return firstTakeCorrect / byChallenge.size;
}

/**
 * Consecutive active days ending today (or yesterday if today has no activity yet).
 */
export function computeStreak(activityDays = [], todayDayKey = toDayKey(new Date())) {
  const activeSet = new Set(activityDays.filter(isActiveDay).map((d) => d.day));
  let cursor = activeSet.has(todayDayKey)
    ? todayDayKey
    : addDaysToDayKey(todayDayKey, -1);

  if (!activeSet.has(cursor)) return 0;
  let streak = 0;
  while (activeSet.has(cursor)) {
    streak++;
    cursor = addDaysToDayKey(cursor, -1);
  }
  return streak;
}

export function computeTaskCompletionRate(completedCount, activeStudentCount) {
  if (!activeStudentCount || activeStudentCount <= 0) return 0;
  return Math.min(1, Math.max(0, completedCount / activeStudentCount));
}

export function masteryColor(stars = 0) {
  const s = Number(stars || 0);
  if (s >= 3) return 'gold';
  if (s === 2) return 'silver';
  if (s === 1) return 'bronze';
  return 'grey';
}

export function computeDifficultyIndex(attempts = [], medianTimeAllChallenges = 15000) {
  if (attempts.length < 5) return null;
  const successRate = computeAccuracy(attempts);
  const avgHints = attempts.reduce((sum, a) => sum + Number(a.hintsUsed || 0), 0) / attempts.length;
  const avgTime = attempts.reduce((sum, a) => sum + Number(a.durationMs || 0), 0) / attempts.length;
  const median = Math.max(1000, Number(medianTimeAllChallenges || 15000));

  const idx =
    0.5 * (1 - successRate) +
    0.3 * Math.min(avgHints / 3, 1) +
    0.2 * Math.min(avgTime / (2 * median), 1);

  return Math.round(idx * 1000) / 1000;
}

export function detectAtRiskReasons({
  activityDays = [],
  attempts = [],
  recentTaskStatuses = [],
  todayDayKey = toDayKey(new Date()),
  thresholds = DEFAULT_AT_RISK_THRESHOLDS
} = {}) {
  const t = { ...DEFAULT_AT_RISK_THRESHOLDS, ...thresholds };
  const reasons = [];

  // 1. No active day in last N days
  const activeSet = new Set(activityDays.filter(isActiveDay).map((d) => d.day));
  let hadRecentActivity = false;
  for (let i = 0; i < t.inactiveDays; i++) {
    if (activeSet.has(addDaysToDayKey(todayDayKey, -i))) {
      hadRecentActivity = true;
      break;
    }
  }
  if (!hadRecentActivity) {
    reasons.push(`No activity ${t.inactiveDays}+ days`);
  }

  // 2. Completed fewer than 50% of tasks in last 7 days
  const last7From = addDaysToDayKey(todayDayKey, -6);
  const tasksLast7 = recentTaskStatuses.filter((tk) => tk.taskDate >= last7From && tk.taskDate <= todayDayKey);
  if (tasksLast7.length > 0) {
    const doneCount = tasksLast7.filter((tk) => tk.completed).length;
    if (doneCount / tasksLast7.length < t.minTaskCompletionRate) {
      reasons.push('Low task completion (<50% in 7d)');
    }
  }

  // 3. Hints per attempt >= 1.5 and accuracy < 50% over last 20 attempts
  const last20 = [...attempts]
    .sort((a, b) => new Date(b.occurredAt) - new Date(a.occurredAt))
    .slice(0, 20);
  if (last20.length >= 5) {
    const acc = computeAccuracy(last20);
    const avgHints = last20.reduce((s, a) => s + Number(a.hintsUsed || 0), 0) / last20.length;
    if (avgHints >= t.maxHintsPerAttempt && acc < t.minAccuracy) {
      reasons.push('Low accuracy with many hints');
    }
  }

  // 4. Missed last 3 tasks
  const orderedTasks = [...recentTaskStatuses].sort((a, b) => String(b.taskDate).localeCompare(String(a.taskDate)));
  if (orderedTasks.length >= t.missedConsecutiveTasks) {
    const lastN = orderedTasks.slice(0, t.missedConsecutiveTasks);
    if (lastN.every((tk) => !tk.completed)) {
      reasons.push(`Missed last ${t.missedConsecutiveTasks} tasks`);
    }
  }

  // 5. Activity in last 7 days less than half of previous 7 days
  const prev7From = addDaysToDayKey(todayDayKey, -13);
  const prev7To = addDaysToDayKey(todayDayKey, -7);
  const sumSec = (from, to) =>
    activityDays
      .filter((d) => d.day >= from && d.day <= to)
      .reduce((s, d) => s + Number(d.activeSeconds || 0) + Number(d.attemptsCount || 0) * 60, 0);

  const curAct = sumSec(last7From, todayDayKey);
  const prevAct = sumSec(prev7From, prev7To);
  if (prevAct >= 300 && curAct < prevAct * 0.5) {
    reasons.push('Sudden drop in activity');
  }

  return reasons;
}

export function detectIntegrityFlags({
  attempts = [],
  activityDays = [],
  challengeLevels = {},
  timeZone = DEFAULT_TIMEZONE,
  thresholds = DEFAULT_INTEGRITY_THRESHOLDS
} = {}) {
  const t = { ...DEFAULT_INTEGRITY_THRESHOLDS, ...thresholds };
  const flags = [];
  const sorted = [...attempts].sort((a, b) => new Date(a.occurredAt) - new Date(b.occurredAt));

  // 1. Correct faster than 1.5s on level 2-3 challenge, 5+ times in a day
  const fastByDay = new Map();
  for (const a of sorted) {
    const lvl = Number(a.level || challengeLevels[a.challengeId] || 1);
    if (a.correct && lvl >= 2 && Number(a.durationMs || 0) > 0 && Number(a.durationMs) < t.fastSolveMs) {
      const day = toDayKey(a.occurredAt, timeZone);
      if (!fastByDay.has(day)) fastByDay.set(day, []);
      fastByDay.get(day).push(a);
    }
  }
  for (const [day, list] of fastByDay.entries()) {
    if (list.length >= t.fastSolveCountPerDay) {
      flags.push({
        key: `fast-solve:${day}`,
        kind: 'fast_solve',
        day,
        summary: `${list.length} level 2–3 solves under ${t.fastSolveMs}ms on ${day}`,
        attemptIds: list.map((x) => x.id)
      });
    }
  }

  // 2. 10 consecutive attempts whose durations vary by < 100ms
  if (sorted.length >= t.uniformStreakCount) {
    for (let i = 0; i <= sorted.length - t.uniformStreakCount; i++) {
      const slice = sorted.slice(i, i + t.uniformStreakCount);
      const durs = slice.map((x) => Number(x.durationMs || 0));
      const span = Math.max(...durs) - Math.min(...durs);
      if (span < t.uniformVarianceMs && Math.max(...durs) > 0) {
        flags.push({
          key: `uniform-timing:${slice[0].id}`,
          kind: 'uniform_timing',
          day: toDayKey(slice[0].occurredAt, timeZone),
          summary: `${t.uniformStreakCount} consecutive attempts within ${span}ms duration variance`,
          attemptIds: slice.map((x) => x.id)
        });
        break;
      }
    }
  }

  // 3. > 60 correct attempts within 5 minutes
  const correctOnly = sorted.filter((a) => a.correct);
  const winMs = t.burstWindowMinutes * 60 * 1000;
  let left = 0;
  for (let right = 0; right < correctOnly.length; right++) {
    const rTime = new Date(correctOnly[right].occurredAt).getTime();
    while (rTime - new Date(correctOnly[left].occurredAt).getTime() > winMs) {
      left++;
    }
    const count = right - left + 1;
    if (count > t.burstCorrectCount) {
      const slice = correctOnly.slice(left, right + 1);
      flags.push({
        key: `burst:${slice[0].id}`,
        kind: 'burst_correct',
        day: toDayKey(slice[0].occurredAt, timeZone),
        summary: `${count} correct attempts inside ${t.burstWindowMinutes} minutes`,
        attemptIds: slice.map((x) => x.id)
      });
      break;
    }
  }

  // 4. Progress on a day with no recorded active seconds
  const secondsByDay = new Map(activityDays.map((d) => [d.day, Number(d.activeSeconds || 0)]));
  const attemptsByDay = new Map();
  for (const a of sorted) {
    const day = toDayKey(a.occurredAt, timeZone);
    if (!attemptsByDay.has(day)) attemptsByDay.set(day, []);
    attemptsByDay.get(day).push(a);
  }
  for (const [day, list] of attemptsByDay.entries()) {
    if (list.length > 0 && (secondsByDay.get(day) || 0) === 0) {
      flags.push({
        key: `zero-seconds:${day}`,
        kind: 'zero_active_seconds',
        day,
        summary: `${list.length} attempts logged on ${day} with 0 active seconds`,
        attemptIds: list.map((x) => x.id)
      });
    }
  }

  return flags;
}

/**
 * Computes marks per Appendix K rubric (rounded to 1 decimal place).
 */
export function computeStudentMarks({
  taskOutcomes = [], // [{ status: 'on_time' | 'late' | 'missed' }]
  attempts = [],
  activeDaysCount = 0,
  workingDaysCount = 1,
  rubric = DEFAULT_RUBRIC
} = {}) {
  const weights = { ...DEFAULT_RUBRIC, ...rubric };

  const taskRatio = taskOutcomes.length > 0
    ? taskOutcomes.reduce((sum, t) => sum + (t.status === 'on_time' ? 1 : t.status === 'late' ? 0.5 : 0), 0) / taskOutcomes.length
    : 0;
  const taskScore = taskRatio * weights.taskCompletion;

  const firstTakeAcc = computeFirstTakeAccuracy(attempts);
  const accuracyScore = firstTakeAcc * weights.accuracy;

  const consistencyRatio = Math.min(1, activeDaysCount / Math.max(1, workingDaysCount));
  const consistencyScore = consistencyRatio * weights.consistency;

  const solvedAttempts = attempts.filter((a) => a.correct);
  const avgHintsPerSolve = solvedAttempts.length > 0
    ? solvedAttempts.reduce((s, a) => s + Number(a.hintsUsed || 0), 0) / solvedAttempts.length
    : 0;
  const independenceRatio = solvedAttempts.length > 0 ? Math.max(0, 1 - avgHintsPerSolve / 3) : 0;
  const independenceScore = independenceRatio * weights.independence;

  const round1 = (n) => Math.round(n * 10) / 10;
  const total = round1(taskScore + accuracyScore + consistencyScore + independenceScore);

  return {
    taskCompletion: round1(taskScore),
    accuracy: round1(accuracyScore),
    consistency: round1(consistencyScore),
    independence: round1(independenceScore),
    total
  };
}
