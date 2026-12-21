import { getSupabaseClient } from './supabase.js';
import { registerTelemetryHandler } from './state.js';
import { MODULE_SCENES } from '../services/catalog.js';
import { evaluateTask } from '../services/rules.js';

let activePageId = 'index';
let activeRosterStudentId = null;
let activeUserId = null;
let challengeStartedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
let lastUserActivityAt = Date.now();
let heartbeatTimer = null;
let unregisterTelemetry = null;
let activityListenersBound = false;

const PAGE_TO_MODULE = {
  'html-play': 'html-play',
  'css-play': 'css-play',
  forms: 'forms',
  javascript: 'javascript',
  'js-popups': 'js-popups',
  'js-events': 'js-events',
  'js-dom': 'js-dom',
  'js-core': 'js-core',
  'js-browser': 'js-browser'
};

const STATE_KEY_TO_MODULE = {
  html: 'html-play',
  css: 'css-play',
  forms: 'forms',
  scope: 'javascript',
  func: 'javascript',
  jsScope: 'javascript',
  jsFunc: 'javascript',
  jsPopups: 'js-popups',
  jsEvents: 'js-events',
  jsDom: 'js-dom',
  jsCore: 'js-core',
  jsBrowser: 'js-browser'
};

function makeClientEventId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `evt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function noteActivity() {
  lastUserActivityAt = Date.now();
}

function bindActivityListeners() {
  if (activityListenersBound || typeof window === 'undefined') return;
  activityListenersBound = true;
  for (const ev of ['pointerdown', 'keydown', 'input', 'click']) {
    window.addEventListener(ev, noteActivity, { passive: true });
  }
}

async function evaluatePublishedTasksForStudent(supabase, rosterStudentId) {
  if (!supabase || !rosterStudentId) return;
  try {
    const { data: studentRow } = await supabase
      .from('allowed_students')
      .select('id, class_id')
      .eq('id', rosterStudentId)
      .maybeSingle();

    const { data: tasks } = await supabase
      .from('tasks')
      .select('*')
      .eq('published', true)
      .eq('closed_early', false);

    if (!tasks || !tasks.length) return;

    const myTasks = tasks.filter(
      (t) => !studentRow?.class_id || !Array.isArray(t.class_ids) || t.class_ids.length === 0 || t.class_ids.includes(studentRow.class_id)
    );
    if (!myTasks.length) return;

    const [{ data: attempts }, { data: scenes }, { data: existingCompletions }] = await Promise.all([
      supabase
        .from('student_attempts')
        .select('*')
        .eq('student_id', rosterStudentId)
        .order('occurred_at', { ascending: true }),
      supabase
        .from('student_scene_progress')
        .select('*')
        .eq('student_id', rosterStudentId),
      supabase
        .from('task_completions')
        .select('task_id')
        .eq('student_id', rosterStudentId)
    ]);

    const alreadyDone = new Set((existingCompletions || []).map((c) => c.task_id));
    const normAttempts = (attempts || []).map((a) => ({
      id: a.id,
      studentId: a.student_id,
      module: a.module,
      scene: a.scene,
      challengeId: a.challenge_id,
      mode: a.mode,
      correct: a.correct,
      takeNo: a.take_no,
      hintsUsed: a.hints_used,
      xpAwarded: a.xp_awarded,
      durationMs: a.duration_ms,
      occurredAt: a.occurred_at
    }));
    const normScenes = (scenes || []).map((s) => ({
      studentId: s.student_id,
      module: s.module,
      scene: s.scene,
      stars: s.stars,
      bestXp: s.best_xp,
      completedAt: s.completed_at
    }));

    for (const task of myTasks) {
      if (alreadyDone.has(task.id)) continue;
      const res = evaluateTask(task.rule, normAttempts, normScenes, {
        opensAt: task.opens_at,
        dueAt: task.due_at,
        allowLate: task.allow_late
      });
      if (res.done) {
        await supabase.from('task_completions').upsert(
          {
            task_id: task.id,
            student_id: rosterStudentId,
            completed_at: res.completedAt || new Date().toISOString(),
            late: res.late,
            snapshot: { progress: res.progress }
          },
          { onConflict: 'task_id,student_id' }
        );
      }
    }
  } catch {
    // Non-blocking telemetry
  }
}

async function handleTelemetryEvent(evt) {
  const supabase = getSupabaseClient();
  if (!supabase || !activeRosterStudentId) return;

  const now = new Date();
  const durationMs = Math.max(
    500,
    Math.min(600000, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - challengeStartedAt))
  );
  challengeStartedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();

  try {
    if (evt.kind === 'scene') {
      const mod = STATE_KEY_TO_MODULE[evt.moduleKey] || PAGE_TO_MODULE[activePageId] || evt.moduleKey;
      const idx = evt.sceneIndex ?? 0;
      const scene = String(MODULE_SCENES[mod]?.[idx]?.id || (idx + 1));
      await supabase.from('student_scene_progress').upsert(
        {
          student_id: activeRosterStudentId,
          module: mod,
          scene,
          stars: Number(evt.stars || 1),
          best_xp: Number(evt.xp || 0),
          completed_at: now.toISOString()
        },
        { onConflict: 'student_id,module,scene' }
      );
      await evaluatePublishedTasksForStudent(supabase, activeRosterStudentId);
      return;
    }

    if (evt.kind === 'xp' || evt.kind === 'solve') {
      const mod = STATE_KEY_TO_MODULE[evt.moduleKey] || PAGE_TO_MODULE[activePageId] || 'general';
      const { data: studentRow } = await supabase
        .from('allowed_students')
        .select('class_id')
        .eq('id', activeRosterStudentId)
        .maybeSingle();

      await supabase.from('student_attempts').insert({
        student_id: activeRosterStudentId,
        user_id: activeUserId,
        class_id: studentRow?.class_id || null,
        client_event_id: makeClientEventId(),
        module: mod,
        scene: String(evt.scene || '1'),
        challenge_id: String(evt.itemId || `${mod}-${Date.now()}`),
        mode: String(evt.mode || 'practice'),
        correct: evt.correct !== false,
        take_no: evt.firstTake ? 1 : 2,
        hints_used: evt.usedHint ? 1 : 0,
        xp_awarded: Number(evt.earned || 0),
        duration_ms: durationMs,
        occurred_at: now.toISOString()
      });

      const istDay = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(now);

      const { data: existingDay } = await supabase
        .from('student_activity_days')
        .select('*')
        .eq('student_id', activeRosterStudentId)
        .eq('day', istDay)
        .maybeSingle();

      await supabase.from('student_activity_days').upsert(
        {
          student_id: activeRosterStudentId,
          day: istDay,
          active_seconds: Number(existingDay?.active_seconds || 0),
          attempts_count: Number(existingDay?.attempts_count || 0) + 1
        },
        { onConflict: 'student_id,day' }
      );

      await evaluatePublishedTasksForStudent(supabase, activeRosterStudentId);
    }
  } catch {
    // Never interrupt student practice if telemetry fails
  }
}

export function startStudentTelemetry({ pageId = 'index', userId = null, rosterStudentId = null } = {}) {
  stopStudentTelemetry();
  activePageId = pageId;
  activeUserId = userId;
  activeRosterStudentId = rosterStudentId;
  if (!rosterStudentId) return;

  challengeStartedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  bindActivityListeners();
  unregisterTelemetry = registerTelemetryHandler((evt) => {
    void handleTelemetryEvent(evt);
  });

  if (typeof window !== 'undefined' && PAGE_TO_MODULE[pageId]) {
    heartbeatTimer = setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastUserActivityAt > 60000) return;
      const supabase = getSupabaseClient();
      if (!supabase) return;
      try {
        await supabase.rpc('record_student_heartbeat', { p_seconds: 30 });
      } catch {
        // Ignore heartbeat errors
      }
    }, 30000);
  }
}

export function stopStudentTelemetry() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (unregisterTelemetry) {
    unregisterTelemetry();
    unregisterTelemetry = null;
  }
  activeRosterStudentId = null;
  activeUserId = null;
}
