import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ADMIN_EMAIL, clearDevMockSession, requireAdmin, requireFaculty, setDevMockSession } from '../src/auth/session.js';
import { listAudit } from '../src/services/audit.js';
import { createClass } from '../src/services/classes.js';
import { buildCsvString, escapeSpreadsheetCell } from '../src/services/exportUtils.js';
import { setServiceAdapter } from '../src/services/index.js';
import {
  computeAccuracy,
  computeDifficultyIndex,
  computeFirstTakeAccuracy,
  computeStreak,
  computeStudentMarks,
  detectAtRiskReasons,
  detectIntegrityFlags
} from '../src/services/metrics.js';
import { seedDemoData } from '../src/services/mock/seedDemo.js';
import { resetMockStoreSync } from '../src/services/mock/store.js';
import { getClassToday, resetSceneProgress } from '../src/services/progress.js';
import { commitImport, previewImport, undoImport } from '../src/services/roster.js';
import {
  autoMapHeaders,
  evaluateImportRows,
  generateSampleImportCsv,
  parseCsvText
} from '../src/services/rosterParser.js';
import { describeTaskRule, evaluateTask } from '../src/services/rules.js';
import { addFaculty, updateSettings } from '../src/services/settings.js';
import { anonymiseAndDelete } from '../src/services/students.js';
import { createTask, overrideCompletion } from '../src/services/tasks.js';

describe('Roster Header Auto-Mapping & Import Validation (Appendix J)', () => {
  it('auto-maps all Appendix J header aliases case-insensitively', () => {
    const map1 = autoMapHeaders(['ID Number', 'Full Name', 'Google Email', 'Branch Section']);
    expect(map1).toEqual({
      rollNo: 'ID Number',
      name: 'Full Name',
      email: 'Google Email',
      class: 'Branch Section'
    });

    const map2 = autoMapHeaders(['Registration Number', 'Candidate Name', 'Institute Email', 'Batch']);
    expect(map2).toEqual({
      rollNo: 'Registration Number',
      name: 'Candidate Name',
      email: 'Institute Email',
      class: 'Batch'
    });
  });

  it('classifies every import status accurately and ignores empty/repeated headers', () => {
    const existingStudents = [
      { id: 's1', classId: 'c1', rollNo: 'N230001', name: 'Existing One', email: 'n230001@rguktn.ac.in' },
      { id: 's2', classId: 'c2', rollNo: 'N230002', name: 'Other Class', email: 'n230002@rguktn.ac.in' },
      { id: 's3', classId: 'c1', rollNo: 'N230003', name: 'Existing Three', email: 'n230003@rguktn.ac.in' }
    ];
    const mapping = { rollNo: 'roll_no', name: 'name', email: 'email', class: null };
    const rows = [
      { roll_no: 'roll_no', name: 'name', email: 'email' }, // repeated header
      { roll_no: '', name: '', email: '' }, // empty row
      { roll_no: 'N230010', name: 'New  Student', email: ' N230010@RGUKTN.AC.IN ' }, // New + space collapse + lowercase
      { roll_no: 'N230001', name: 'Updated One', email: 'n230001@rguktn.ac.in' }, // Update
      { roll_no: 'N230002', name: 'Moved Student', email: 'n230002@rguktn.ac.in' }, // Move
      { roll_no: 'N230010', name: 'Dup In File', email: 'n230010@rguktn.ac.in' }, // Duplicate in file
      { roll_no: 'N230003', name: 'Conflict User', email: 'other@rguktn.ac.in' }, // Conflict
      { roll_no: 'N230020', name: 'Bad Email', email: 'not-valid' }, // Invalid email
      { roll_no: 'N230021', name: 'Wrong Domain', email: 'user@gmail.com' }, // Wrong domain
      { roll_no: '', name: 'Missing Roll', email: 'missing@rguktn.ac.in' } // Missing field
    ];

    const res = evaluateImportRows(rows, { mapping, targetClassId: 'c1', existingStudents });
    expect(res.map((r) => r.status)).toEqual([
      'New',
      'Update',
      'Move',
      'Duplicate in file',
      'Conflict',
      'Invalid email',
      'Wrong domain',
      'Missing field'
    ]);
    expect(res[0].name).toBe('New Student');
    expect(res[0].email).toBe('n230010@rguktn.ac.in');
  });

  it('generates 60 valid rows plus bad rows in sample CSV', () => {
    const csv = generateSampleImportCsv();
    const parsed = parseCsvText(csv);
    expect(parsed.rows.length).toBe(65);
  });
});

describe('Task Rule Evaluation (Appendix I)', () => {
  const win = {
    opensAt: '2026-12-21T00:00:00+05:30',
    dueAt: '2026-12-21T23:59:59+05:30',
    allowLate: true
  };

  it('evaluates complete_scene, solve_n, earn_xp, challenge_ids, all_of, any_of and late boundary', () => {
    const attempts = [
      { id: '1', module: 'css-play', scene: 'selectors', challengeId: 'c1', correct: true, takeNo: 1, xpAwarded: 20, occurredAt: '2026-12-21T10:00:00+05:30' },
      { id: '2', module: 'css-play', scene: 'selectors', challengeId: 'c2', correct: false, takeNo: 1, xpAwarded: 0, occurredAt: '2026-12-21T10:05:00+05:30' },
      { id: '3', module: 'css-play', scene: 'selectors', challengeId: 'c2', correct: true, takeNo: 2, xpAwarded: 15, occurredAt: '2026-12-21T10:06:00+05:30' },
      { id: '4', module: 'js-popups', scene: '1', challengeId: 'pop-3', correct: true, takeNo: 1, xpAwarded: 20, occurredAt: '2026-12-22T01:00:00+05:30' } // late!
    ];
    const scenes = [
      { module: 'html-play', scene: '1', stars: 2, completedAt: '2026-12-21T12:00:00+05:30' }
    ];

    const rScene = evaluateTask({ type: 'complete_scene', module: 'html-play', scene: '1', minStars: 2 }, attempts, scenes, win);
    expect(rScene.done).toBe(true);
    expect(rScene.late).toBe(false);

    const rSolve = evaluateTask({ type: 'solve_n', n: 2, module: 'css-play', scene: 'selectors', minAccuracy: 0.6 }, attempts, scenes, win);
    expect(rSolve.done).toBe(true);
    expect(rSolve.completedAt).toBe('2026-12-21T10:06:00+05:30');
    expect(rSolve.late).toBe(false);

    const rXp = evaluateTask({ type: 'earn_xp', xp: 50, module: null }, attempts, scenes, win);
    expect(rXp.done).toBe(true);
    expect(rXp.late).toBe(true); // reached 55 XP via the 2026-12-22T01:00 attempt

    const rIds = evaluateTask({ type: 'challenge_ids', ids: ['c1', 'pop-3'] }, attempts, scenes, win);
    expect(rIds.done).toBe(true);
    expect(rIds.late).toBe(true);

    const rAll = evaluateTask({ type: 'all_of', rules: [
      { type: 'complete_scene', module: 'html-play', scene: '1', minStars: 2 },
      { type: 'earn_xp', xp: 30 }
    ] }, attempts, scenes, win);
    expect(rAll.done).toBe(true);

    const rAny = evaluateTask({ type: 'any_of', rules: [
      { type: 'earn_xp', xp: 999 },
      { type: 'challenge_ids', ids: ['c1'] }
    ] }, attempts, scenes, win);
    expect(rAny.done).toBe(true);
    expect(describeTaskRule({ type: 'earn_xp', xp: 40 })).toContain('40 XP');
  });
});

describe('Metric Formulas & Spreadsheet Escaping (Appendix K)', () => {
  it('computes streak, accuracy, difficulty index, integrity flags, and marks accurately', () => {
    const streak = computeStreak([
      { day: '2026-12-19', activeSeconds: 120, attemptsCount: 0 },
      { day: '2026-12-20', activeSeconds: 0, attemptsCount: 2 },
      { day: '2026-12-21', activeSeconds: 10, attemptsCount: 0 } // inactive today, ends yesterday = 2!
    ], '2026-12-21');
    expect(streak).toBe(2);

    const atts = [
      { id: 'a1', module: 'm', challengeId: 'c1', level: 2, correct: true, takeNo: 1, hintsUsed: 0, durationMs: 900, occurredAt: '2026-12-21T10:00:00+05:30' },
      { id: 'a2', module: 'm', challengeId: 'c2', level: 2, correct: true, takeNo: 1, hintsUsed: 0, durationMs: 910, occurredAt: '2026-12-21T10:01:00+05:30' },
      { id: 'a3', module: 'm', challengeId: 'c3', level: 2, correct: true, takeNo: 1, hintsUsed: 0, durationMs: 920, occurredAt: '2026-12-21T10:02:00+05:30' },
      { id: 'a4', module: 'm', challengeId: 'c4', level: 2, correct: true, takeNo: 1, hintsUsed: 0, durationMs: 930, occurredAt: '2026-12-21T10:03:00+05:30' },
      { id: 'a5', module: 'm', challengeId: 'c5', level: 2, correct: true, takeNo: 1, hintsUsed: 0, durationMs: 940, occurredAt: '2026-12-21T10:04:00+05:30' }
    ];
    expect(computeAccuracy(atts)).toBe(1);
    expect(computeFirstTakeAccuracy(atts)).toBe(1);
    expect(computeDifficultyIndex(atts, 10000)).toBeGreaterThanOrEqual(0);

    const flags = detectIntegrityFlags({ attempts: atts, activityDays: [] });
    expect(flags.some((f) => f.kind === 'fast_solve')).toBe(true);
    expect(flags.some((f) => f.kind === 'zero_active_seconds')).toBe(true);

    const risk = detectAtRiskReasons({ activityDays: [], attempts: [], recentTaskStatuses: [], todayDayKey: '2026-12-21' });
    expect(risk).toContain('No activity 3+ days');

    const marks = computeStudentMarks({
      taskOutcomes: [{ status: 'on_time' }, { status: 'late' }],
      attempts: atts,
      activeDaysCount: 15,
      workingDaysCount: 30
    });
    expect(marks.taskCompletion).toBe(30); // (1 + 0.5)/2 * 40
    expect(marks.accuracy).toBe(30);
    expect(marks.consistency).toBe(10);
    expect(marks.independence).toBe(10);
    expect(marks.total).toBe(80);
  });

  it('escapes formula injection characters in CSV exports', () => {
    expect(escapeSpreadsheetCell('=CMD()')).toBe("'=CMD()");
    expect(escapeSpreadsheetCell('+1+1')).toBe("'+1+1");
    expect(escapeSpreadsheetCell('-10')).toBe("'-10");
    expect(escapeSpreadsheetCell('@SUM(A1)')).toBe("'@SUM(A1)");
    const csv = buildCsvString([{ key: 'name', label: 'Name' }], [{ name: '=EVIL()' }]);
    expect(csv).toContain("'=EVIL()");
  });
});

describe('Mock Adapter Flows, Role Guards & Performance', () => {
  beforeEach(() => {
    resetMockStoreSync();
    setServiceAdapter('mock');
    setDevMockSession({ email: ADMIN_EMAIL, name: 'Vasu', role: 'admin', verified: true });
  });

  afterEach(() => {
    clearDevMockSession();
    setServiceAdapter(null);
  });

  it('blocks student and none roles from faculty and admin operations', async () => {
    setDevMockSession({ email: 'n230308@rguktn.ac.in', name: 'Student', role: 'student', verified: true });
    expect(requireFaculty().ok).toBe(false);
    expect((await createClass({ name: 'Hack' })).ok).toBe(false);

    setDevMockSession({ email: 'none@gmail.com', name: 'None', role: 'none', verified: false });
    expect(requireFaculty().ok).toBe(false);

    setDevMockSession({ email: 'faculty2@rguktn.ac.in', name: 'Fac', role: 'faculty', verified: true });
    expect(requireFaculty().ok).toBe(true);
    expect(requireAdmin().ok).toBe(false);
    expect((await updateSettings({ inactivityDays: 5 })).ok).toBe(false);
    expect((await addFaculty({ name: 'X', email: 'x@rguktn.ac.in' })).ok).toBe(false);
    expect((await anonymiseAndDelete('stu-1')).ok).toBe(false);
    expect((await listAudit()).ok).toBe(false);
  });

  it('completes import -> preview -> commit -> undo and audited overrides/resets', async () => {
    const cls = (await createClass({ name: 'N23 Test', year: 'E2', section: 'CSE', term: '2026-27' })).data;
    const prev = await previewImport([
      { roll_no: 'N239001', name: 'Test One', email: 'n239001@rguktn.ac.in' },
      { roll_no: 'N239002', name: 'Test Two', email: 'n239002@rguktn.ac.in' }
    ], {
      mapping: { rollNo: 'roll_no', name: 'name', email: 'email', class: null },
      targetClassId: cls.id,
      filename: 'test.csv'
    });
    expect(prev.ok).toBe(true);
    const comm = await commitImport(prev.data.previewId);
    expect(comm.data.summary.added).toBe(2);

    const taskRes = await createTask({
      title: 'Today Task',
      classIds: [cls.id],
      rule: { type: 'earn_xp', xp: 20 }
    });
    expect(taskRes.ok).toBe(true);
    const todayRes = await getClassToday(cls.id, taskRes.data.taskDate);
    expect(todayRes.ok).toBe(true);
    expect(todayRes.data.task.title).toBe('Today Task');

    const stuId = comm.data.importRecord.affectedStudentIds[0];
    expect((await overrideCompletion(taskRes.data.id, stuId, 'Verified in lab')).ok).toBe(true);
    expect((await resetSceneProgress(stuId, 'html-play', '1', 'Retake requested')).ok).toBe(true);

    const undoRes = await undoImport(comm.data.importRecord.id);
    expect(undoRes.ok).toBe(true);
    expect(undoRes.data.removed).toBe(2);

    const aud = await listAudit();
    expect(aud.ok).toBe(true);
    expect(aud.data.items.some((a) => a.action === 'override_task_completion')).toBe(true);
    expect(aud.data.items.some((a) => a.action === 'reset_scene_progress')).toBe(true);
    expect(aud.data.items.some((a) => a.action === 'undo_import')).toBe(true);
  });

  it('handles 200 students x 30 days demo dataset cleanly under 3 seconds', async () => {
    const store = await seedDemoData({ classesCount: 4, studentsPerClass: 50, days: 30 });
    expect(store.students.length).toBe(200);
    const t0 = performance.now();
    const res = await getClassToday('cls-cse-a');
    const elapsed = performance.now() - t0;
    expect(res.ok).toBe(true);
    expect(elapsed).toBeLessThan(3000);
  });
});
