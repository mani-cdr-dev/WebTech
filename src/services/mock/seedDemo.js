import { CATALOG_CHALLENGES, MODULE_SCENES } from '../catalog.js';
import { addDaysToDayKey, toDayKey } from '../metrics.js';
import { evaluateTask } from '../rules.js';
import { createEmptyStore, saveMockStore } from './store.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST_NAMES = [
  'Aarav', 'Bhavya', 'Charan', 'Divya', 'Eswar', 'Farhana', 'Ganesh', 'Harika',
  'Indra', 'Jaswitha', 'Karthik', 'Likhita', 'Manikanta', 'Niharika', 'Pranathi',
  'Rishitha', 'Shahid', 'Tejaswini', 'Usha', 'Vaishnavi'
];
const LAST_NAMES = [
  'Reddy', 'Sharma', 'Rao', 'Naik', 'Begum', 'Devi', 'Prasad', 'Kumar', 'Chowdary', 'Sree'
];

/**
 * Generates realistic demo data: default 3 classes x 60 students (180) over 30 days,
 * or 200 students x 30 days for performance checks.
 */
export async function seedDemoData({ classesCount = 3, studentsPerClass = 60, days = 30, seed = 2026 } = {}) {
  const rand = mulberry32(seed);
  const store = createEmptyStore();
  const today = toDayKey(new Date(), 'Asia/Kolkata');

  const baseSpecs = [
    { id: 'cls-cse-a', name: 'N23 CSE-A', year: 'E2', section: 'CSE-A', term: '2026-27', archived: false },
    { id: 'cls-cse-b', name: 'N23 CSE-B', year: 'E2', section: 'CSE-B', term: '2026-27', archived: false },
    { id: 'cls-cse-c', name: 'N23 CSE-C', year: 'E2', section: 'CSE-C', term: '2026-27', archived: false },
    { id: 'cls-cse-d', name: 'N23 CSE-D', year: 'E2', section: 'CSE-D', term: '2026-27', archived: false }
  ];
  const classSpecs = baseSpecs.slice(0, classesCount);

  store.classes = classSpecs;

  const catalogSample = CATALOG_CHALLENGES.slice(0, 80);
  let stuCounter = 1;
  let attCounter = 1;

  for (const cls of classSpecs) {
    for (let i = 0; i < studentsPerClass; i++) {
      const idx = stuCounter++;
      const rollNo = `N23${String(idx).padStart(4, '0')}`;
      const fname = FIRST_NAMES[idx % FIRST_NAMES.length];
      const lname = LAST_NAMES[Math.floor(idx / FIRST_NAMES.length) % LAST_NAMES.length];
      const name = `${fname} ${lname}`;
      const email = `${rollNo.toLowerCase()}@rguktn.ac.in`;

      // Profile archetypes: 8% never signed in, 10% at-risk, 5% integrity-suspicious, rest normal/high
      const isNeverSigned = i % 15 === 14;
      const isAtRisk = !isNeverSigned && i % 10 === 8;
      const isSuspicious = !isNeverSigned && !isAtRisk && i === 3 && cls.id === 'cls-cse-a';

      const studentId = `stu-${rollNo}`;
      const firstLoginDay = addDaysToDayKey(today, -(days - 1));
      let lastLoginAt = null;

      store.students.push({
        id: studentId,
        classId: cls.id,
        rollNo,
        name,
        email,
        status: 'active',
        firstLoginAt: isNeverSigned ? null : `${firstLoginDay}T09:15:00+05:30`,
        lastLoginAt: null,
        consentAt: isNeverSigned ? null : `${firstLoginDay}T09:15:00+05:30`
      });

      if (isNeverSigned) continue;

      for (let d = days - 1; d >= 0; d--) {
        const day = addDaysToDayKey(today, -d);

        // At-risk students go silent for last 5 days or have dropping activity
        if (isAtRisk && d < 5) continue;
        // Normal students active ~70% of days (and high probability today)
        const activeProb = d === 0 ? 0.65 : (isAtRisk ? 0.35 : 0.72);
        if (rand() > activeProb) continue;

        const attemptsToday = isSuspicious && d === 1 ? 12 : Math.max(2, Math.floor(rand() * 7) + 1);
        const activeSeconds = isSuspicious && d === 2 ? 0 : Math.floor(180 + rand() * 1400);

        store.activityDays.push({
          studentId,
          day,
          activeSeconds,
          attemptsCount: attemptsToday
        });

        for (let a = 0; a < attemptsToday; a++) {
          const ch = catalogSample[Math.floor(rand() * catalogSample.length)];
          const isFastBot = isSuspicious && d === 1;
          const correct = isAtRisk ? rand() < 0.38 : isFastBot ? true : rand() < 0.78;
          const takeNo = correct ? (rand() < 0.72 ? 1 : 2) : 1;
          const hintsUsed = isAtRisk ? 2 : (correct && rand() < 0.2 ? 1 : 0);
          const durationMs = isFastBot ? 900 : Math.floor(4500 + rand() * 28000);
          const hour = 9 + Math.floor(rand() * 12);
          const minute = Math.floor(rand() * 60);
          const occurredAt = `${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}+05:30`;

          if (!lastLoginAt || occurredAt > lastLoginAt) lastLoginAt = occurredAt;

          store.attempts.push({
            id: `att-${attCounter++}`,
            studentId,
            classId: cls.id,
            clientEventId: `demo-evt-${attCounter}`,
            module: ch.module,
            scene: ch.scene,
            challengeId: ch.id,
            mode: ch.mode,
            correct,
            takeNo,
            hintsUsed,
            xpAwarded: correct ? (takeNo === 1 && hintsUsed === 0 ? 20 : 15) : 0,
            durationMs,
            occurredAt
          });
        }
      }

      const studentRecord = store.students[store.students.length - 1];
      studentRecord.lastLoginAt = lastLoginAt || studentRecord.firstLoginAt;

      // Seed scene progress for modules
      const modulesList = ['html-play', 'css-play', 'forms', 'js-popups', 'js-events'];
      for (const mod of modulesList) {
        const scenes = (MODULE_SCENES[mod] || []).slice(0, isAtRisk ? 2 : 4);
        for (const sc of scenes) {
          if (rand() < 0.75) {
            const stars = isAtRisk ? 1 : (rand() < 0.55 ? 3 : 2);
            const compDay = addDaysToDayKey(today, -Math.floor(rand() * 14));
            store.sceneProgress.push({
              studentId,
              module: mod,
              scene: sc.id,
              stars,
              bestXp: 120 + stars * 40,
              completedAt: `${compDay}T18:00:00+05:30`
            });
          }
        }
      }
    }
  }

  // Seed 7 days of daily tasks including Today's Task of the Day
  const allClassIds = classSpecs.map((c) => c.id);
  const taskTemplates = [
    {
      offset: -6,
      title: 'HTML Scramble: Basics & Semantics',
      instructions: 'Complete Scene 1 in HTML Scramble with at least 2 stars.',
      rule: { type: 'complete_scene', module: 'html-play', scene: '1', minStars: 2 }
    },
    {
      offset: -4,
      title: 'CSS Selectors Sprint',
      instructions: 'Solve 5 CSS Selector challenges with at least 60% accuracy.',
      rule: { type: 'solve_n', n: 5, module: 'css-play', scene: 'selectors', tag: null, minAccuracy: 0.6 }
    },
    {
      offset: -2,
      title: 'JS Scope & Hoisting Warmup',
      instructions: 'Earn at least 40 XP in JS Scope Studio.',
      rule: { type: 'earn_xp', xp: 40, module: 'javascript' }
    },
    {
      offset: -1,
      title: 'Pop-ups & Events Practice',
      instructions: 'Solve 4 challenges across Pop-ups or Events.',
      rule: { type: 'any_of', rules: [
        { type: 'solve_n', n: 4, module: 'js-popups', scene: null, tag: null, minAccuracy: 0.5 },
        { type: 'solve_n', n: 4, module: 'js-events', scene: null, tag: null, minAccuracy: 0.5 }
      ] }
    },
    {
      offset: 0,
      title: 'Daily Cut: Core JS & CSS Practice',
      instructions: 'Earn 30 XP today across any module before 11:59 PM IST.',
      rule: { type: 'earn_xp', xp: 30, module: null }
    }
  ];

  const attemptsByStu = new Map();
  for (const a of store.attempts) {
    if (!attemptsByStu.has(a.studentId)) attemptsByStu.set(a.studentId, []);
    attemptsByStu.get(a.studentId).push(a);
  }
  const scenesByStu = new Map();
  for (const sp of store.sceneProgress) {
    if (!scenesByStu.has(sp.studentId)) scenesByStu.set(sp.studentId, []);
    scenesByStu.get(sp.studentId).push(sp);
  }

  for (let i = 0; i < taskTemplates.length; i++) {
    const tpl = taskTemplates[i];
    const taskDate = addDaysToDayKey(today, tpl.offset);
    const task = {
      id: `task-demo-${i + 1}`,
      title: tpl.title,
      instructions: tpl.instructions,
      taskDate,
      opensAt: `${taskDate}T00:00:00+05:30`,
      dueAt: `${taskDate}T23:59:59+05:30`,
      allowLate: true,
      published: true,
      closedEarly: false,
      classIds: allClassIds,
      rule: tpl.rule,
      createdBy: 'vasuch9959@rguktn.ac.in'
    };
    store.tasks.push(task);

    for (const stu of store.students) {
      const res = evaluateTask(
        task.rule,
        attemptsByStu.get(stu.id) || [],
        scenesByStu.get(stu.id) || [],
        { opensAt: task.opensAt, dueAt: task.dueAt, allowLate: task.allowLate }
      );
      if (res.done) {
        store.taskCompletions.push({
          taskId: task.id,
          studentId: stu.id,
          completedAt: res.completedAt,
          late: res.late,
          snapshot: { progress: res.progress },
          overrideBy: null,
          overrideReason: null
        });
      }
    }
  }

  store.audit.push({
    id: 'aud-seed-1',
    at: new Date().toISOString(),
    by: 'vasuch9959@rguktn.ac.in',
    action: 'seed_demo_data',
    target: `${store.classes.length} classes`,
    details: { students: store.students.length, days }
  });

  await saveMockStore(store);
  return store;
}
