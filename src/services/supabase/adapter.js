import { requireAdmin, requireFaculty } from '../../auth/session.js';
import { getSupabaseClient } from '../../lib/supabase.js';
import { CATALOG_CHALLENGES, MODULE_SCENES } from '../catalog.js';
import {
  addDaysToDayKey,
  computeAccuracy,
  computeDifficultyIndex,
  computeFirstTakeAccuracy,
  computeStreak,
  computeStudentMarks,
  DEFAULT_AT_RISK_THRESHOLDS,
  DEFAULT_INTEGRITY_THRESHOLDS,
  DEFAULT_RUBRIC,
  DEFAULT_TIMEZONE,
  detectAtRiskReasons,
  detectIntegrityFlags,
  isActiveDay,
  toDayKey
} from '../metrics.js';
import { evaluateImportRows } from '../rosterParser.js';
import { evaluateTask } from '../rules.js';

function ok(data) {
  return { ok: true, data, error: null };
}

function fail(err) {
  const msg = typeof err === 'string' ? err : (err?.message || 'Supabase request failed.');
  return { ok: false, data: null, error: msg };
}

const previewCache = new Map();

function mapClassRow(r) {
  return {
    id: r.id,
    name: r.name,
    year: r.year,
    section: r.section,
    term: r.term,
    archived: Boolean(r.archived)
  };
}

function mapStudentRow(r) {
  return {
    id: r.id,
    classId: r.class_id,
    rollNo: r.student_id,
    rollNumberOrder: r.roll_no,
    name: r.full_name,
    email: r.email || '',
    status: r.status || (r.is_active === false ? 'inactive' : 'active'),
    firstLoginAt: r.first_login_at,
    lastLoginAt: r.last_login_at,
    consentAt: r.consent_at,
    claimedBy: r.claimed_by
  };
}

function mapAttemptRow(r) {
  return {
    id: r.id,
    studentId: r.student_id,
    classId: r.class_id,
    clientEventId: r.client_event_id,
    module: r.module,
    scene: r.scene,
    challengeId: r.challenge_id,
    mode: r.mode,
    correct: Boolean(r.correct),
    takeNo: Number(r.take_no || 1),
    hintsUsed: Number(r.hints_used || 0),
    xpAwarded: Number(r.xp_awarded || 0),
    durationMs: Number(r.duration_ms || 0),
    occurredAt: r.occurred_at
  };
}

function mapSceneRow(r) {
  return {
    studentId: r.student_id,
    module: r.module,
    scene: r.scene,
    stars: Number(r.stars || 0),
    bestXp: Number(r.best_xp || 0),
    completedAt: r.completed_at
  };
}

function mapActivityRow(r) {
  return {
    studentId: r.student_id,
    day: r.day,
    activeSeconds: Number(r.active_seconds || 0),
    attemptsCount: Number(r.attempts_count || 0)
  };
}

function mapTaskRow(r) {
  return {
    id: r.id,
    title: r.title,
    instructions: r.instructions || '',
    taskDate: r.task_date,
    opensAt: r.opens_at,
    dueAt: r.due_at,
    allowLate: r.allow_late !== false,
    published: r.published !== false,
    closedEarly: Boolean(r.closed_early),
    classIds: Array.isArray(r.class_ids) ? r.class_ids : [],
    rule: r.rule,
    createdBy: r.created_by_email || r.created_by
  };
}

function mapCompletionRow(r) {
  return {
    taskId: r.task_id,
    studentId: r.student_id,
    completedAt: r.completed_at,
    late: Boolean(r.late),
    snapshot: r.snapshot || {},
    overrideBy: r.override_by || null,
    overrideReason: r.override_reason || null
  };
}

function mapSettingsRow(r) {
  if (!r) {
    return {
      allowedDomain: 'rguktn.ac.in',
      domainExceptions: [],
      timezone: DEFAULT_TIMEZONE,
      inactivityDays: 3,
      atRiskThresholds: { ...DEFAULT_AT_RISK_THRESHOLDS },
      integrityThresholds: { ...DEFAULT_INTEGRITY_THRESHOLDS },
      leaderboardVisible: false,
      idleSignoutMinutes: 0,
      marksRubric: { ...DEFAULT_RUBRIC },
      autoRefreshSeconds: 30,
      googleSheetsConfig: {}
    };
  }
  return {
    allowedDomain: r.allowed_domain || 'rguktn.ac.in',
    domainExceptions: Array.isArray(r.domain_exceptions) ? r.domain_exceptions : [],
    timezone: r.timezone || DEFAULT_TIMEZONE,
    inactivityDays: Number(r.inactivity_days ?? 3),
    atRiskThresholds: r.at_risk_thresholds || { ...DEFAULT_AT_RISK_THRESHOLDS },
    integrityThresholds: r.integrity_thresholds || { ...DEFAULT_INTEGRITY_THRESHOLDS },
    leaderboardVisible: Boolean(r.leaderboard_visible),
    idleSignoutMinutes: Number(r.idle_signout_minutes ?? 0),
    marksRubric: r.marks_rubric || { ...DEFAULT_RUBRIC },
    autoRefreshSeconds: Number(r.auto_refresh_seconds ?? 30),
    googleSheetsConfig: r.google_sheets_config || {}
  };
}

async function writeAudit(supabase, session, action, target, details = {}) {
  try {
    await supabase.from('audit_logs').insert({
      by_user: session.userId || null,
      by_email: session.email || 'system',
      action,
      target: String(target || ''),
      details
    });
  } catch {
    // Non-blocking audit
  }
}

function indexBy(arr, keyFn) {
  const m = new Map();
  for (const item of arr) {
    const k = keyFn(item);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(item);
  }
  return m;
}

async function loadCoreSnapshot(supabase, classId = 'all', rangeDays = 60) {
  const tz = DEFAULT_TIMEZONE;
  const fromDay = addDaysToDayKey(toDayKey(new Date(), tz), -(Number(rangeDays) - 1));

  let stuQuery = supabase.from('allowed_students').select('*').order('roll_no', { ascending: true, nullsFirst: false });
  if (classId && classId !== 'all') stuQuery = stuQuery.eq('class_id', classId);

  let attQuery = supabase.from('student_attempts').select('*').gte('occurred_at', `${fromDay}T00:00:00+05:30`);
  if (classId && classId !== 'all') attQuery = attQuery.eq('class_id', classId);

  const [
    { data: clsRows, error: clsErr },
    { data: stuRows, error: stuErr },
    { data: attRows },
    { data: sceneRows },
    { data: actRows },
    { data: taskRows },
    { data: compRows },
    { data: progRows },
    { data: settingsRow }
  ] = await Promise.all([
    supabase.from('classes').select('*').order('name'),
    stuQuery,
    attQuery,
    supabase.from('student_scene_progress').select('*'),
    supabase.from('student_activity_days').select('*').gte('day', fromDay),
    supabase.from('tasks').select('*').order('task_date', { ascending: false }),
    supabase.from('task_completions').select('*'),
    supabase.from('student_progress').select('user_id, xp, streak, last_active_date, stats'),
    supabase.from('app_settings').select('*').eq('id', 1).maybeSingle()
  ]);

  if (clsErr) throw clsErr;
  if (stuErr) throw stuErr;

  return {
    classes: (clsRows || []).map(mapClassRow),
    students: (stuRows || []).map(mapStudentRow),
    attempts: (attRows || []).map(mapAttemptRow),
    sceneProgress: (sceneRows || []).map(mapSceneRow),
    activityDays: (actRows || []).map(mapActivityRow),
    tasks: (taskRows || []).map(mapTaskRow),
    taskCompletions: (compRows || []).map(mapCompletionRow),
    cloudProgressByUser: new Map((progRows || []).map((p) => [p.user_id, p])),
    settings: mapSettingsRow(settingsRow)
  };
}

export const supabaseAdapter = {
  classes: {
    async listClasses({ term = null, includeArchived = false } = {}) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const [{ data: cls, error }, { data: stus }] = await Promise.all([
          supabase.from('classes').select('*').order('name'),
          supabase.from('allowed_students').select('id, class_id, status')
        ]);
        if (error) return fail(error);
        const rows = (cls || []).map(mapClassRow).filter((c) => {
          if (!includeArchived && c.archived) return false;
          if (term && term !== 'all' && c.term !== term) return false;
          return true;
        });
        return ok(rows.map((c) => ({
          ...c,
          studentCount: (stus || []).filter((s) => s.class_id === c.id && (s.status || 'active') === 'active').length
        })));
      } catch (e) {
        return fail(e);
      }
    },

    async createClass(data) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const { data: row, error } = await supabase
          .from('classes')
          .insert({
            name: String(data?.name || 'New Class').trim(),
            year: String(data?.year || 'E2').trim(),
            section: String(data?.section || 'CSE').trim(),
            term: String(data?.term || '2026-27').trim(),
            archived: false
          })
          .select()
          .single();
        if (error) return fail(error);
        await writeAudit(supabase, auth.session, 'create_class', row.name, row);
        return ok(mapClassRow(row));
      } catch (e) {
        return fail(e);
      }
    },

    async updateClass(id, patch) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const { data: row, error } = await supabase
          .from('classes')
          .update({
            ...(patch.name !== undefined ? { name: patch.name } : {}),
            ...(patch.year !== undefined ? { year: patch.year } : {}),
            ...(patch.section !== undefined ? { section: patch.section } : {}),
            ...(patch.term !== undefined ? { term: patch.term } : {})
          })
          .eq('id', id)
          .select()
          .single();
        if (error) return fail(error);
        await writeAudit(supabase, auth.session, 'update_class', row.name, patch);
        return ok(mapClassRow(row));
      } catch (e) {
        return fail(e);
      }
    },

    async archiveClass(id, archived = true) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const { data: row, error } = await supabase
          .from('classes')
          .update({ archived: Boolean(archived) })
          .eq('id', id)
          .select()
          .single();
        if (error) return fail(error);
        await writeAudit(supabase, auth.session, archived ? 'archive_class' : 'unarchive_class', row.name);
        return ok(mapClassRow(row));
      } catch (e) {
        return fail(e);
      }
    },

    async duplicateClassForTerm(id, term) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const { data: src, error: srcErr } = await supabase.from('classes').select('*').eq('id', id).single();
        if (srcErr) return fail(srcErr);
        const { data: copy, error: copyErr } = await supabase
          .from('classes')
          .insert({
            name: `${src.name} (${term})`,
            year: src.year,
            section: src.section,
            term: String(term || src.term),
            archived: false
          })
          .select()
          .single();
        if (copyErr) return fail(copyErr);
        await writeAudit(supabase, auth.session, 'duplicate_class', copy.name, { sourceId: id, term });
        return ok(mapClassRow(copy));
      } catch (e) {
        return fail(e);
      }
    }
  },

  students: {
    async listStudents({ classId = 'all', search = '', status = 'all', flag = 'all', page = 1, pageSize = 250 } = {}) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const snap = await loadCoreSnapshot(supabase, classId, 30);
        const tz = snap.settings.timezone || DEFAULT_TIMEZONE;
        const today = toDayKey(new Date(), tz);
        const q = String(search || '').trim().toLowerCase();

        const attemptsByStu = indexBy(snap.attempts, (a) => a.studentId);
        const actByStu = indexBy(snap.activityDays, (d) => d.studentId);
        const compByStu = indexBy(snap.taskCompletions, (c) => c.studentId);
        const publishedTasks = snap.tasks.filter((t) => t.published);

        let rows = snap.students.map((s) => {
          const atts = attemptsByStu.get(s.id) || [];
          const acts = actByStu.get(s.id) || [];
          const comps = compByStu.get(s.id) || [];
          const cloudProg = s.claimedBy ? snap.cloudProgressByUser.get(s.claimedBy) : null;
          const todayAct = acts.find((d) => d.day === today);
          const activeToday = isActiveDay(todayAct);

          const hasSignedIn = Boolean(s.firstLoginAt || s.claimedBy);
          const signStatus = !hasSignedIn
            ? 'Never signed in'
            : activeToday
              ? 'Active today'
              : 'Signed in';

          const attemptXp = atts.reduce((sum, a) => sum + Number(a.xpAwarded || 0), 0);
          const totalXp = cloudProg && (Number(cloudProg.xp || 0) > 0 || Number(cloudProg.stats?.hintXpSpent || 0) > 0)
            ? Number(cloudProg.xp || 0)
            : attemptXp;
          const accuracy = computeAccuracy(atts);
          const streak = Math.max(computeStreak(acts, today), Number(cloudProg?.streak || 0));

          const assignedTasks = publishedTasks.filter((t) => !t.classIds?.length || t.classIds.includes(s.classId));
          const compIds = new Set(comps.map((c) => c.taskId));
          const tasksDone = assignedTasks.filter((t) => compIds.has(t.id)).length;

          const recentTaskStatuses = assignedTasks.map((t) => ({
            taskDate: t.taskDate,
            completed: compIds.has(t.id)
          }));
          const atRiskReasons = detectAtRiskReasons({
            activityDays: acts,
            attempts: atts,
            recentTaskStatuses,
            todayDayKey: today,
            thresholds: snap.settings.atRiskThresholds
          });
          const integrityFlags = detectIntegrityFlags({
            attempts: atts,
            activityDays: acts,
            timeZone: tz,
            thresholds: snap.settings.integrityThresholds
          });

          return {
            ...s,
            signStatus,
            activeToday,
            totalXp,
            accuracy,
            streak,
            tasksDone,
            tasksTotal: assignedTasks.length,
            atRiskReasons,
            integrityCount: integrityFlags.length,
            flagsCount: atRiskReasons.length + integrityFlags.length
          };
        });

        if (q) {
          rows = rows.filter((r) =>
            r.name.toLowerCase().includes(q) ||
            r.rollNo.toLowerCase().includes(q) ||
            r.email.toLowerCase().includes(q)
          );
        }
        if (status !== 'all') {
          rows = rows.filter((r) => r.signStatus === status || r.status === status);
        }
        if (flag === 'at-risk') rows = rows.filter((r) => r.atRiskReasons.length > 0);
        if (flag === 'integrity') rows = rows.filter((r) => r.integrityCount > 0);

        const total = rows.length;
        const start = Math.max(0, (page - 1) * pageSize);
        return ok({ items: rows.slice(start, start + pageSize), total, page, pageSize });
      } catch (e) {
        return fail(e);
      }
    },

    async getStudent(id) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const [{ data: stu, error }, { data: notes }] = await Promise.all([
          supabase.from('allowed_students').select('*, classes(name)').eq('id', id).single(),
          supabase.from('student_notes').select('*').eq('student_id', id).order('created_at', { ascending: false })
        ]);
        if (error) return fail(error);
        return ok({
          ...mapStudentRow(stu),
          className: stu.classes?.name || '',
          notes: (notes || []).map((n) => ({
            id: n.id,
            studentId: n.student_id,
            authorEmail: n.author_email,
            note: n.note,
            createdAt: n.created_at
          }))
        });
      } catch (e) {
        return fail(e);
      }
    },

    async addStudent(data) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const rollNo = String(data?.rollNo || '').trim().toUpperCase();
        const name = String(data?.name || '').trim();
        const email = String(data?.email || '').trim().toLowerCase();
        if (!rollNo || !name || !email) return fail('Roll number, name, and email are required.');
        const { data: row, error } = await supabase
          .from('allowed_students')
          .insert({
            student_id: rollNo,
            full_name: name,
            email,
            class_id: data.classId || null,
            status: 'active',
            is_active: true
          })
          .select()
          .single();
        if (error) return fail(error);
        await writeAudit(supabase, auth.session, 'add_student', `${rollNo} (${email})`);
        return ok(mapStudentRow(row));
      } catch (e) {
        return fail(e);
      }
    },

    async updateStudent(id, patch) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const payload = {};
        if (patch.rollNo !== undefined) payload.student_id = String(patch.rollNo).trim().toUpperCase();
        if (patch.name !== undefined) payload.full_name = String(patch.name).trim();
        if (patch.email !== undefined) payload.email = String(patch.email).trim().toLowerCase();
        if (patch.classId !== undefined) payload.class_id = patch.classId;
        if (patch.status !== undefined) {
          payload.status = patch.status;
          payload.is_active = patch.status !== 'inactive';
        }
        const { data: row, error } = await supabase
          .from('allowed_students')
          .update(payload)
          .eq('id', id)
          .select()
          .single();
        if (error) return fail(error);
        await writeAudit(supabase, auth.session, 'update_student', row.student_id, payload);
        return ok(mapStudentRow(row));
      } catch (e) {
        return fail(e);
      }
    },

    async moveStudent(id, classId) {
      return supabaseAdapter.students.updateStudent(id, { classId });
    },

    async setStudentStatus(id, status) {
      return supabaseAdapter.students.updateStudent(id, { status: status === 'inactive' ? 'inactive' : 'active' });
    },

    async addNote(studentId, noteText) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const note = String(noteText || '').trim();
        if (!note) return fail('Note cannot be empty.');
        const { data: row, error } = await supabase
          .from('student_notes')
          .insert({ student_id: studentId, author_email: auth.session.email, note })
          .select()
          .single();
        if (error) return fail(error);
        return ok({
          id: row.id,
          studentId: row.student_id,
          authorEmail: row.author_email,
          note: row.note,
          createdAt: row.created_at
        });
      } catch (e) {
        return fail(e);
      }
    },

    async anonymiseAndDelete(id) {
      const auth = requireAdmin();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const [{ data: stu }, { count }] = await Promise.all([
          supabase.from('allowed_students').select('*').eq('id', id).single(),
          supabase.from('student_attempts').select('id', { count: 'exact', head: true }).eq('student_id', id)
        ]);
        const hasAttempts = (count || 0) > 0;
        if (hasAttempts) {
          const { error } = await supabase
            .from('allowed_students')
            .update({
              student_id: `ANON-${id.slice(-6).toUpperCase()}`,
              full_name: 'Anonymised Student',
              email: `anonymised-${id.slice(-6)}@deleted.local`,
              status: 'inactive',
              is_active: false
            })
            .eq('id', id);
          if (error) return fail(error);
        } else {
          const { error } = await supabase.from('allowed_students').delete().eq('id', id);
          if (error) return fail(error);
        }
        await writeAudit(supabase, auth.session, 'anonymise_delete_student', stu?.student_id || id, { hasAttempts });
        return ok({ id, anonymised: hasAttempts });
      } catch (e) {
        return fail(e);
      }
    }
  },

  roster: {
    async previewImport(rows, options = {}) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const [{ data: clsRows }, { data: stuRows }, { data: settingsRow }] = await Promise.all([
          supabase.from('classes').select('*'),
          supabase.from('allowed_students').select('*'),
          supabase.from('app_settings').select('*').eq('id', 1).maybeSingle()
        ]);
        const classesByName = {};
        for (const c of clsRows || []) {
          classesByName[c.name.toLowerCase()] = c.id;
          classesByName[c.section.toLowerCase()] = c.id;
        }
        const settings = mapSettingsRow(settingsRow);
        const evaluated = evaluateImportRows(rows, {
          mapping: options.mapping,
          targetClassId: options.targetClassId,
          existingStudents: (stuRows || []).map(mapStudentRow),
          classesByName,
          allowedDomain: settings.allowedDomain,
          domainExceptions: settings.domainExceptions
        });
        const previewId = `prv-${Date.now()}`;
        previewCache.set(previewId, {
          id: previewId,
          filename: options.filename || 'import.csv',
          targetClassId: options.targetClassId || null,
          rows: evaluated
        });
        return ok({ previewId, rows: evaluated });
      } catch (e) {
        return fail(e);
      }
    },

    async commitImport(previewId, updatedRows = null) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const preview = previewCache.get(previewId);
        if (!preview) return fail('Preview expired. Please upload the file again.');
        const rows = updatedRows || preview.rows;
        const summary = { added: 0, updated: 0, moved: 0, skipped: 0 };
        const affectedStudentIds = [];
        const undoSnapshot = [];
        const skippedRows = [];

        const { data: impRow, error: impErr } = await supabase
          .from('roster_imports')
          .insert({
            class_id: preview.targetClassId || null,
            filename: preview.filename,
            by_user: auth.session.userId,
            by_email: auth.session.email,
            summary,
            affected_student_ids: [],
            undo_snapshot: []
          })
          .select()
          .single();
        if (impErr) return fail(impErr);

        for (const r of rows) {
          if (!r.included || !['New', 'Update', 'Move'].includes(r.status)) {
            summary.skipped++;
            skippedRows.push(r);
            continue;
          }
          if (r.status === 'New') {
            const { data: inserted, error } = await supabase
              .from('allowed_students')
              .insert({
                student_id: r.rollNo,
                full_name: r.name,
                email: r.email,
                class_id: r.classId || preview.targetClassId || null,
                status: 'active',
                is_active: true,
                import_id: impRow.id
              })
              .select()
              .single();
            if (error) {
              summary.skipped++;
              skippedRows.push({ ...r, note: error.message });
              continue;
            }
            affectedStudentIds.push(inserted.id);
            undoSnapshot.push({ action: 'added', studentId: inserted.id });
            summary.added++;
          } else {
            const { data: prev } = await supabase
              .from('allowed_students')
              .select('*')
              .eq('id', r.existingStudentId)
              .single();
            if (!prev) {
              summary.skipped++;
              skippedRows.push(r);
              continue;
            }
            const { error } = await supabase
              .from('allowed_students')
              .update({
                student_id: r.rollNo,
                full_name: r.name,
                email: r.email,
                ...(r.status === 'Move' && r.classId ? { class_id: r.classId } : {})
              })
              .eq('id', prev.id);
            if (error) {
              summary.skipped++;
              skippedRows.push({ ...r, note: error.message });
              continue;
            }
            undoSnapshot.push({ action: r.status === 'Move' ? 'moved' : 'updated', prev });
            affectedStudentIds.push(prev.id);
            if (r.status === 'Move') summary.moved++;
            else summary.updated++;
          }
        }

        const { data: finalImp } = await supabase
          .from('roster_imports')
          .update({
            summary,
            affected_student_ids: affectedStudentIds,
            undo_snapshot: undoSnapshot
          })
          .eq('id', impRow.id)
          .select()
          .single();

        previewCache.delete(previewId);
        await writeAudit(supabase, auth.session, 'commit_import', preview.filename, summary);
        return ok({ importRecord: finalImp, summary, skippedRows });
      } catch (e) {
        return fail(e);
      }
    },

    async undoImport(importId) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const { data: imp, error } = await supabase.from('roster_imports').select('*').eq('id', importId).single();
        if (error) return fail(error);
        if (imp.undone_at) return fail('Import already undone.');

        let removed = 0;
        let restored = 0;
        for (const snap of imp.undo_snapshot || []) {
          if (snap.action === 'added') {
            const { count } = await supabase
              .from('student_attempts')
              .select('id', { count: 'exact', head: true })
              .eq('student_id', snap.studentId);
            if ((count || 0) === 0) {
              await supabase.from('allowed_students').delete().eq('id', snap.studentId);
              removed++;
            }
          } else if (snap.prev) {
            await supabase
              .from('allowed_students')
              .update({
                student_id: snap.prev.student_id,
                full_name: snap.prev.full_name,
                email: snap.prev.email,
                class_id: snap.prev.class_id
              })
              .eq('id', snap.prev.id);
            restored++;
          }
        }
        await supabase.from('roster_imports').update({ undone_at: new Date().toISOString() }).eq('id', importId);
        await writeAudit(supabase, auth.session, 'undo_import', imp.filename, { removed, restored });
        return ok({ importId, removed, restored });
      } catch (e) {
        return fail(e);
      }
    },

    async listImports() {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const { data, error } = await supabase
          .from('roster_imports')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(50);
        if (error) return fail(error);
        return ok((data || []).map((r) => ({
          id: r.id,
          classId: r.class_id,
          filename: r.filename,
          by: r.by_email,
          at: r.created_at,
          summary: r.summary || {},
          undoneAt: r.undone_at
        })));
      } catch (e) {
        return fail(e);
      }
    }
  },

  tasks: {
    async listTasks({ classId = 'all', from = null, to = null } = {}) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const snap = await loadCoreSnapshot(supabase, classId, 90);
        const rows = snap.tasks
          .filter((t) => {
            if (classId && classId !== 'all' && t.classIds?.length && !t.classIds.includes(classId)) return false;
            if (from && t.taskDate < from) return false;
            if (to && t.taskDate > to) return false;
            return true;
          })
          .map((t) => {
            const targetStudents = snap.students.filter(
              (s) => s.status === 'active' && (!t.classIds?.length || t.classIds.includes(s.classId))
            );
            const targetIds = new Set(targetStudents.map((s) => s.id));
            const comps = snap.taskCompletions.filter((c) => c.taskId === t.id && targetIds.has(c.studentId));
            return {
              ...t,
              completedCount: comps.length,
              totalStudents: targetStudents.length,
              completionRate: targetStudents.length ? comps.length / targetStudents.length : 0
            };
          });
        return ok(rows);
      } catch (e) {
        return fail(e);
      }
    },

    async createTask(data) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const taskDate = data.taskDate || toDayKey(new Date(), DEFAULT_TIMEZONE);
        const { data: row, error } = await supabase
          .from('tasks')
          .insert({
            title: String(data.title || 'Untitled Task').trim(),
            instructions: String(data.instructions || ''),
            task_date: taskDate,
            opens_at: data.opensAt || `${taskDate}T00:00:00+05:30`,
            due_at: data.dueAt || `${taskDate}T23:59:59+05:30`,
            allow_late: data.allowLate !== false,
            published: data.published !== false,
            closed_early: false,
            class_ids: Array.isArray(data.classIds) ? data.classIds : [],
            rule: data.rule,
            created_by: auth.session.userId,
            created_by_email: auth.session.email
          })
          .select()
          .single();
        if (error) return fail(error);
        await writeAudit(supabase, auth.session, 'create_task', row.title, { taskDate });
        return ok(mapTaskRow(row));
      } catch (e) {
        return fail(e);
      }
    },

    async updateTask(id, patch) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const payload = {};
        if (patch.title !== undefined) payload.title = patch.title;
        if (patch.instructions !== undefined) payload.instructions = patch.instructions;
        if (patch.taskDate !== undefined) payload.task_date = patch.taskDate;
        if (patch.opensAt !== undefined) payload.opens_at = patch.opensAt;
        if (patch.dueAt !== undefined) payload.due_at = patch.dueAt;
        if (patch.allowLate !== undefined) payload.allow_late = patch.allowLate;
        if (patch.published !== undefined) payload.published = patch.published;
        if (patch.closedEarly !== undefined) payload.closed_early = patch.closedEarly;
        if (patch.classIds !== undefined) payload.class_ids = patch.classIds;
        if (patch.rule !== undefined) payload.rule = patch.rule;

        const { data: row, error } = await supabase.from('tasks').update(payload).eq('id', id).select().single();
        if (error) return fail(error);
        await writeAudit(supabase, auth.session, 'update_task', row.title, patch);
        return ok(mapTaskRow(row));
      } catch (e) {
        return fail(e);
      }
    },

    async closeTask(id) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const { data: row, error } = await supabase
          .from('tasks')
          .update({ closed_early: true, due_at: new Date().toISOString() })
          .eq('id', id)
          .select()
          .single();
        if (error) return fail(error);
        await writeAudit(supabase, auth.session, 'close_task', row.title);
        return ok(mapTaskRow(row));
      } catch (e) {
        return fail(e);
      }
    },

    async getTaskStatus(taskId, classId = 'all') {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const snap = await loadCoreSnapshot(supabase, classId, 60);
        const task = snap.tasks.find((t) => t.id === taskId);
        if (!task) return fail('Task not found.');
        const tz = snap.settings.timezone || DEFAULT_TIMEZONE;
        const students = snap.students.filter((s) =>
          s.status === 'active' &&
          (classId === 'all' || !classId ? (!task.classIds?.length || task.classIds.includes(s.classId)) : s.classId === classId)
        );
        const attemptsByStu = indexBy(snap.attempts, (a) => a.studentId);
        const scenesByStu = indexBy(snap.sceneProgress, (sp) => sp.studentId);
        const compByStu = new Map(snap.taskCompletions.filter((c) => c.taskId === taskId).map((c) => [c.studentId, c]));
        const classesMap = new Map(snap.classes.map((c) => [c.id, c.name]));

        const rows = students.map((s) => {
          const atts = attemptsByStu.get(s.id) || [];
          const scs = scenesByStu.get(s.id) || [];
          const comp = compByStu.get(s.id);
          const evalRes = evaluateTask(task.rule, atts, scs, {
            opensAt: task.opensAt,
            dueAt: task.dueAt,
            allowLate: task.allowLate
          });
          const winAttempts = atts.filter((a) => a.occurredAt >= task.opensAt);
          const isCompleted = Boolean(comp || evalRes.done);
          const late = Boolean(comp ? comp.late : evalRes.late);
          const status = isCompleted
            ? (late ? 'Completed (Late)' : 'Completed')
            : (winAttempts.length > 0 || evalRes.progress > 0 ? 'In Progress' : 'Not Started');

          const dayAtts = atts.filter((a) => toDayKey(a.occurredAt, tz) === task.taskDate);
          const actDay = snap.activityDays.find((d) => d.studentId === s.id && d.day === task.taskDate);

          return {
            studentId: s.id,
            rollNo: s.rollNo,
            name: s.name,
            email: s.email,
            className: classesMap.get(s.classId) || '',
            status,
            completedAt: comp?.completedAt || evalRes.completedAt || null,
            late,
            manualOverride: Boolean(comp?.overrideBy),
            overrideReason: comp?.overrideReason || null,
            attempts: winAttempts.length,
            accuracy: computeAccuracy(winAttempts),
            xpToday: dayAtts.reduce((sum, a) => sum + Number(a.xpAwarded || 0), 0),
            activeMinutes: Math.round((Number(actDay?.activeSeconds || 0) / 60) * 10) / 10,
            progress: isCompleted ? 1 : evalRes.progress
          };
        });

        return ok({ task, rows });
      } catch (e) {
        return fail(e);
      }
    },

    async overrideCompletion(taskId, studentId, reason) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        if (!String(reason || '').trim()) return fail('A reason is required.');
        const supabase = getSupabaseClient();
        const { data: task } = await supabase.from('tasks').select('*').eq('id', taskId).single();
        const nowIso = new Date().toISOString();
        const late = task?.due_at ? nowIso > task.due_at : false;
        const { error } = await supabase.from('task_completions').upsert({
          task_id: taskId,
          student_id: studentId,
          completed_at: nowIso,
          late,
          snapshot: { progress: 1 },
          override_by: auth.session.email,
          override_reason: String(reason).trim()
        }, { onConflict: 'task_id,student_id' });
        if (error) return fail(error);
        await writeAudit(supabase, auth.session, 'override_task_completion', `${task?.title || taskId} :: ${studentId}`, { reason });
        return ok({ taskId, studentId, overrideBy: auth.session.email });
      } catch (e) {
        return fail(e);
      }
    }
  },

  progress: {
    async getClassToday(classId, date = null) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const snap = await loadCoreSnapshot(supabase, classId, 14);
        const tz = snap.settings.timezone || DEFAULT_TIMEZONE;
        const targetDate = date || toDayKey(new Date(), tz);
        const targetClassId = classId && classId !== 'all' ? classId : snap.classes[0]?.id;

        const task = snap.tasks.find(
          (t) => t.published && t.taskDate === targetDate && (!targetClassId || !t.classIds?.length || t.classIds.includes(targetClassId))
        ) || snap.tasks.find((t) => t.published && (!targetClassId || !t.classIds?.length || t.classIds.includes(targetClassId))) || null;

        const students = snap.students.filter((s) => s.status === 'active' && (!targetClassId || s.classId === targetClassId));
        const stuIds = new Set(students.map((s) => s.id));
        const dayAtts = snap.attempts.filter((a) => stuIds.has(a.studentId) && toDayKey(a.occurredAt, tz) === targetDate);
        const dayActs = snap.activityDays.filter((d) => stuIds.has(d.studentId) && d.day === targetDate);

        const activeTodayCount = dayActs.filter(isActiveDay).length;
        const avgXpToday = students.length
          ? Math.round(dayAtts.reduce((s, a) => s + Number(a.xpAwarded || 0), 0) / Math.max(1, activeTodayCount || students.length))
          : 0;
        const avgAccuracy = computeAccuracy(dayAtts);
        const avgActiveMinutes = activeTodayCount
          ? Math.round((dayActs.reduce((s, d) => s + Number(d.activeSeconds || 0), 0) / 60 / activeTodayCount) * 10) / 10
          : 0;

        const weekFrom = addDaysToDayKey(targetDate, -6);
        const weekTaskIds = new Set(snap.tasks.filter((t) => t.taskDate >= weekFrom && t.taskDate <= targetDate).map((t) => t.id));
        const tasksCompletedWeek = snap.taskCompletions.filter((c) => stuIds.has(c.studentId) && weekTaskIds.has(c.taskId)).length;

        const buckets = { completed: [], inProgress: [], notStarted: [] };
        if (task) {
          const stRes = await supabaseAdapter.tasks.getTaskStatus(task.id, targetClassId || 'all');
          if (stRes.ok) {
            for (const row of stRes.data.rows) {
              if (row.status.startsWith('Completed')) buckets.completed.push(row);
              else if (row.status === 'In Progress') buckets.inProgress.push(row);
              else buckets.notStarted.push(row);
            }
          }
        } else {
          buckets.notStarted = students.map((s) => ({
            studentId: s.id,
            rollNo: s.rollNo,
            name: s.name,
            email: s.email,
            status: 'Not Started',
            late: false
          }));
        }

        return ok({
          date: targetDate,
          classId: targetClassId,
          task,
          buckets,
          kpis: {
            totalStudents: students.length,
            activeToday: activeTodayCount,
            avgXpToday,
            avgAccuracy,
            avgActiveMinutes,
            tasksCompletedWeek
          }
        });
      } catch (e) {
        return fail(e);
      }
    },

    async getStudentSummary(studentId, range = 30) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const snap = await loadCoreSnapshot(supabase, 'all', range);
        const stu = snap.students.find((s) => s.id === studentId);
        if (!stu) return fail('Student not found.');
        const tz = snap.settings.timezone || DEFAULT_TIMEZONE;
        const today = toDayKey(new Date(), tz);
        const fromDay = addDaysToDayKey(today, -(Number(range || 30) - 1));

        const atts = snap.attempts.filter((a) => a.studentId === studentId && toDayKey(a.occurredAt, tz) >= fromDay);
        const acts = snap.activityDays.filter((d) => d.studentId === studentId && d.day >= fromDay);
        const scenes = snap.sceneProgress.filter((sp) => sp.studentId === studentId);
        const comps = snap.taskCompletions.filter((c) => c.studentId === studentId);
        const tasks = snap.tasks.filter((t) => t.published && (!t.classIds?.length || t.classIds.includes(stu.classId)));
        const cloudProg = stu.claimedBy ? snap.cloudProgressByUser.get(stu.claimedBy) : null;

        const attemptXp = atts.reduce((s, a) => s + Number(a.xpAwarded || 0), 0);
        const xp = cloudProg && (Number(cloudProg.xp || 0) > 0 || Number(cloudProg.stats?.hintXpSpent || 0) > 0)
          ? Number(cloudProg.xp || 0)
          : attemptXp;
        const solved = atts.filter((a) => a.correct);
        const hintsPerSolve = solved.length ? solved.reduce((s, a) => s + Number(a.hintsUsed || 0), 0) / solved.length : 0;
        const activeMinutes = Math.round((acts.reduce((s, d) => s + Number(d.activeSeconds || 0), 0) / 60) * 10) / 10;

        return ok({
          student: stu,
          xp,
          streak: Math.max(computeStreak(acts, today), Number(cloudProg?.streak || 0)),
          accuracy: computeAccuracy(atts),
          firstTakeAccuracy: computeFirstTakeAccuracy(atts),
          activeMinutes,
          hintsPerSolve: Math.round(hintsPerSolve * 100) / 100,
          scenes,
          tasks: tasks.map((t) => {
            const comp = comps.find((c) => c.taskId === t.id);
            return {
              ...t,
              status: comp ? (comp.late ? 'late' : 'on_time') : 'missed',
              completedAt: comp?.completedAt || null,
              overrideReason: comp?.overrideReason || null
            };
          })
        });
      } catch (e) {
        return fail(e);
      }
    },

    async getStudentTimeline(studentId, { page = 1, pageSize = 50, module = 'all' } = {}) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        let query = supabase
          .from('student_attempts')
          .select('*', { count: 'exact' })
          .eq('student_id', studentId)
          .order('occurred_at', { ascending: false });
        if (module && module !== 'all') query = query.eq('module', module);
        const start = (page - 1) * pageSize;
        const { data, count, error } = await query.range(start, start + pageSize - 1);
        if (error) return fail(error);
        return ok({ items: (data || []).map(mapAttemptRow), total: count || 0, page, pageSize });
      } catch (e) {
        return fail(e);
      }
    },

    async getSceneMatrix(classId, moduleFilter = 'all') {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const snap = await loadCoreSnapshot(supabase, classId, 30);
        const students = snap.students.filter((s) => s.status === 'active');
        const scenes = [];
        for (const [mod, list] of Object.entries(MODULE_SCENES)) {
          if (moduleFilter !== 'all' && mod !== moduleFilter) continue;
          for (const sc of list) scenes.push({ module: mod, scene: sc.id, label: sc.label });
        }
        const spMap = new Map(snap.sceneProgress.map((sp) => [`${sp.studentId}:${sp.module}:${sp.scene}`, sp.stars]));
        const matrix = students.map((s) => {
          const starsByScene = {};
          let totalStars = 0;
          for (const sc of scenes) {
            const st = spMap.get(`${s.id}:${sc.module}:${sc.scene}`) || 0;
            starsByScene[`${sc.module}:${sc.scene}`] = st;
            totalStars += st;
          }
          return { studentId: s.id, rollNo: s.rollNo, name: s.name, totalStars, starsByScene };
        });
        return ok({ scenes, rows: matrix });
      } catch (e) {
        return fail(e);
      }
    },

    async getChallengeStats(classId = 'all', range = 30) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const snap = await loadCoreSnapshot(supabase, classId, range);
        const allDurs = snap.attempts.map((a) => Number(a.durationMs || 0)).filter((n) => n > 0).sort((a, b) => a - b);
        const medianAll = allDurs.length ? allDurs[Math.floor(allDurs.length / 2)] : 15000;
        const byChallenge = indexBy(snap.attempts, (a) => a.challengeId);
        const catalogMap = new Map(CATALOG_CHALLENGES.map((c) => [c.id, c]));
        const stats = [];

        for (const [challengeId, list] of byChallenge.entries()) {
          const diff = computeDifficultyIndex(list, medianAll);
          if (diff === null) continue;
          const meta = catalogMap.get(challengeId);
          stats.push({
            challengeId,
            title: meta?.title || challengeId,
            module: list[0].module,
            scene: list[0].scene,
            attempts: list.length,
            successRate: computeAccuracy(list),
            avgHints: Math.round((list.reduce((s, a) => s + Number(a.hintsUsed || 0), 0) / list.length) * 100) / 100,
            avgTimeMs: Math.round(list.reduce((s, a) => s + Number(a.durationMs || 0), 0) / list.length),
            difficultyIndex: diff,
            sampleWrong: list.filter((a) => !a.correct).slice(0, 5)
          });
        }
        stats.sort((a, b) => b.difficultyIndex - a.difficultyIndex);
        return ok(stats);
      } catch (e) {
        return fail(e);
      }
    },

    async getTrends(classId = 'all', range = 14) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const snap = await loadCoreSnapshot(supabase, classId, range);
        const tz = snap.settings.timezone || DEFAULT_TIMEZONE;
        const today = toDayKey(new Date(), tz);
        const stuSet = new Set(snap.students.map((s) => s.id));
        const days = [];
        for (let i = range - 1; i >= 0; i--) {
          const day = addDaysToDayKey(today, -i);
          const dayAtts = snap.attempts.filter((a) => stuSet.has(a.studentId) && toDayKey(a.occurredAt, tz) === day);
          const dayActs = snap.activityDays.filter((d) => stuSet.has(d.studentId) && d.day === day);
          const dayComps = snap.taskCompletions.filter((c) => stuSet.has(c.studentId) && toDayKey(c.completedAt, tz) === day);
          days.push({
            day,
            activeStudents: dayActs.filter(isActiveDay).length,
            completions: dayComps.length,
            accuracy: computeAccuracy(dayAtts),
            activeMinutes: Math.round(dayActs.reduce((s, d) => s + Number(d.activeSeconds || 0), 0) / 60)
          });
        }
        return ok(days);
      } catch (e) {
        return fail(e);
      }
    },

    async getActivityCalendar({ studentId = null, classId = 'all' } = {}, range = 30) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const snap = await loadCoreSnapshot(supabase, classId, range);
        const tz = snap.settings.timezone || DEFAULT_TIMEZONE;
        const today = toDayKey(new Date(), tz);
        const stuIds = studentId ? new Set([studentId]) : new Set(snap.students.map((s) => s.id));
        const days = [];
        for (let i = range - 1; i >= 0; i--) {
          const day = addDaysToDayKey(today, -i);
          const acts = snap.activityDays.filter((d) => stuIds.has(d.studentId) && d.day === day);
          days.push({
            day,
            activeCount: acts.filter(isActiveDay).length,
            activeMinutes: Math.round(acts.reduce((s, d) => s + Number(d.activeSeconds || 0), 0) / 60),
            attemptsCount: acts.reduce((s, d) => s + Number(d.attemptsCount || 0), 0)
          });
        }
        return ok(days);
      } catch (e) {
        return fail(e);
      }
    },

    async resetSceneProgress(studentId, module, scene, reason) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        if (!String(reason || '').trim()) return fail('A reason is required.');
        const supabase = getSupabaseClient();
        const { error } = await supabase
          .from('student_scene_progress')
          .delete()
          .eq('student_id', studentId)
          .eq('module', module)
          .eq('scene', String(scene));
        if (error) return fail(error);
        await writeAudit(supabase, auth.session, 'reset_scene_progress', `${studentId}:${module}:${scene}`, { reason });
        return ok({ studentId, module, scene });
      } catch (e) {
        return fail(e);
      }
    }
  },

  reports: {
    async getAtRisk(classId = 'all') {
      const res = await supabaseAdapter.students.listStudents({ classId, flag: 'at-risk', pageSize: 500 });
      if (!res.ok) return res;
      return ok(res.data.items);
    },

    async getIntegrityFlags(classId = 'all', range = 30) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const snap = await loadCoreSnapshot(supabase, classId, range);
        const { data: dismissals } = await supabase.from('integrity_dismissals').select('*');
        const dismissedSet = new Set((dismissals || []).map((d) => `${d.student_id}:${d.flag_key}`));
        const tz = snap.settings.timezone || DEFAULT_TIMEZONE;
        const out = [];

        for (const s of snap.students) {
          const atts = snap.attempts.filter((a) => a.studentId === s.id);
          const acts = snap.activityDays.filter((d) => d.studentId === s.id);
          const flags = detectIntegrityFlags({
            attempts: atts,
            activityDays: acts,
            timeZone: tz,
            thresholds: snap.settings.integrityThresholds
          });
          for (const f of flags) {
            if (dismissedSet.has(`${s.id}:${f.key}`)) continue;
            out.push({ ...f, studentId: s.id, rollNo: s.rollNo, name: s.name, email: s.email });
          }
        }
        return ok(out);
      } catch (e) {
        return fail(e);
      }
    },

    async dismissIntegrityFlag(studentId, flagKey, note) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const { error } = await supabase.from('integrity_dismissals').insert({
          student_id: studentId,
          flag_key: flagKey,
          dismissed_by: auth.session.email,
          note: String(note || '')
        });
        if (error) return fail(error);
        await writeAudit(supabase, auth.session, 'dismiss_integrity_flag', `${studentId}:${flagKey}`, { note });
        return ok({ studentId, flagKey });
      } catch (e) {
        return fail(e);
      }
    },

    async getNeverSignedIn(classId = 'all') {
      const res = await supabaseAdapter.students.listStudents({ classId, status: 'Never signed in', pageSize: 500 });
      if (!res.ok) return res;
      return ok(res.data.items);
    },

    async compareClasses(classIds = [], range = 14) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const snap = await loadCoreSnapshot(supabase, 'all', range);
        const targets = classIds.length ? snap.classes.filter((c) => classIds.includes(c.id)) : snap.classes;
        return ok(targets.map((c) => {
          const students = snap.students.filter((s) => s.classId === c.id && s.status === 'active');
          const stuIds = new Set(students.map((s) => s.id));
          const atts = snap.attempts.filter((a) => stuIds.has(a.studentId));
          const acts = snap.activityDays.filter((d) => stuIds.has(d.studentId));
          const comps = snap.taskCompletions.filter((tc) => stuIds.has(tc.studentId));
          return {
            classId: c.id,
            className: c.name,
            studentCount: students.length,
            avgXp: students.length ? Math.round(atts.reduce((s, a) => s + Number(a.xpAwarded || 0), 0) / students.length) : 0,
            accuracy: computeAccuracy(atts),
            activeMinutesAvg: students.length ? Math.round(acts.reduce((s, d) => s + Number(d.activeSeconds || 0), 0) / 60 / students.length) : 0,
            taskCompletions: comps.length
          };
        }));
      } catch (e) {
        return fail(e);
      }
    },

    async getTopImprovers(classId = 'all', range = 7) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const snap = await loadCoreSnapshot(supabase, classId, range * 2);
        const tz = snap.settings.timezone || DEFAULT_TIMEZONE;
        const today = toDayKey(new Date(), tz);
        const curFrom = addDaysToDayKey(today, -(range - 1));
        const prevFrom = addDaysToDayKey(today, -(range * 2 - 1));
        const prevTo = addDaysToDayKey(today, -range);
        const ranked = snap.students.filter((s) => s.status === 'active').map((s) => {
          const atts = snap.attempts.filter((a) => a.studentId === s.id);
          const curXp = atts.filter((a) => toDayKey(a.occurredAt, tz) >= curFrom).reduce((sum, a) => sum + Number(a.xpAwarded || 0), 0);
          const prevXp = atts.filter((a) => {
            const d = toDayKey(a.occurredAt, tz);
            return d >= prevFrom && d <= prevTo;
          }).reduce((sum, a) => sum + Number(a.xpAwarded || 0), 0);
          return { studentId: s.id, rollNo: s.rollNo, name: s.name, curXp, prevXp, deltaXp: curXp - prevXp };
        });
        ranked.sort((a, b) => b.deltaXp - a.deltaXp);
        return ok(ranked.slice(0, 5));
      } catch (e) {
        return fail(e);
      }
    },

    async computeMarks(classId, rubric = null, range = 30) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const snap = await loadCoreSnapshot(supabase, classId, range);
        const tz = snap.settings.timezone || DEFAULT_TIMEZONE;
        const today = toDayKey(new Date(), tz);
        const fromDay = addDaysToDayKey(today, -(Number(range || 30) - 1));
        const usedRubric = rubric || snap.settings.marksRubric;
        const tasks = snap.tasks.filter(
          (t) => t.published && t.taskDate >= fromDay && t.taskDate <= today &&
          (classId === 'all' || !classId || !t.classIds?.length || t.classIds.includes(classId))
        );
        const workingDays = Math.max(1, Number(range || 30));

        const rows = snap.students.filter((s) => s.status === 'active').map((s) => {
          const atts = snap.attempts.filter((a) => a.studentId === s.id);
          const acts = snap.activityDays.filter((d) => d.studentId === s.id && isActiveDay(d));
          const comps = new Map(snap.taskCompletions.filter((c) => c.studentId === s.id).map((c) => [c.taskId, c]));
          const taskOutcomes = tasks.map((t) => {
            const c = comps.get(t.id);
            return { status: c ? (c.late ? 'late' : 'on_time') : 'missed' };
          });
          const scores = computeStudentMarks({
            taskOutcomes,
            attempts: atts,
            activeDaysCount: acts.length,
            workingDaysCount: workingDays,
            rubric: usedRubric
          });
          return { studentId: s.id, rollNo: s.rollNo, name: s.name, email: s.email, ...scores };
        });
        return ok({ rubric: usedRubric, rows, periodFrom: fromDay, periodTo: today });
      } catch (e) {
        return fail(e);
      }
    },

    async saveMarksSnapshot({ classId, title, periodFrom, periodTo, rubric, rows }) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const { data: row, error } = await supabase
          .from('marks_snapshots')
          .insert({
            class_id: classId === 'all' ? null : classId,
            title: String(title || `Marks Snapshot ${periodTo}`),
            period_from: periodFrom,
            period_to: periodTo,
            rubric,
            rows,
            locked_by: auth.session.email
          })
          .select()
          .single();
        if (error) return fail(error);
        await writeAudit(supabase, auth.session, 'lock_marks_snapshot', row.title, { classId, count: rows?.length || 0 });
        return ok({
          id: row.id,
          classId: row.class_id,
          title: row.title,
          periodFrom: row.period_from,
          periodTo: row.period_to,
          rubric: row.rubric,
          rows: row.rows,
          lockedBy: row.locked_by,
          createdAt: row.created_at
        });
      } catch (e) {
        return fail(e);
      }
    },

    async listSnapshots() {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const { data, error } = await supabase.from('marks_snapshots').select('*').order('created_at', { ascending: false });
        if (error) return fail(error);
        return ok((data || []).map((r) => ({
          id: r.id,
          classId: r.class_id,
          title: r.title,
          periodFrom: r.period_from,
          periodTo: r.period_to,
          rubric: r.rubric,
          rows: r.rows,
          lockedBy: r.locked_by,
          createdAt: r.created_at
        })));
      } catch (e) {
        return fail(e);
      }
    },

    async getDailyTaskSheet(date = null, classId = 'all') {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const { data, error } = await supabase.rpc('get_daily_task_sheet', {
          p_date: date || null,
          p_class_id: classId && classId !== 'all' ? classId : null
        });
        if (error) return fail(error);
        return ok(data || []);
      } catch (e) {
        return fail(e);
      }
    }
  },

  settings: {
    async getSettings() {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const { data, error } = await supabase.from('app_settings').select('*').eq('id', 1).maybeSingle();
        if (error) return fail(error);
        return ok(mapSettingsRow(data));
      } catch (e) {
        return fail(e);
      }
    },

    async updateSettings(patch) {
      const auth = requireAdmin();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const payload = {};
        if (patch.allowedDomain !== undefined) payload.allowed_domain = patch.allowedDomain;
        if (patch.domainExceptions !== undefined) payload.domain_exceptions = patch.domainExceptions;
        if (patch.timezone !== undefined) payload.timezone = patch.timezone;
        if (patch.inactivityDays !== undefined) payload.inactivity_days = patch.inactivityDays;
        if (patch.atRiskThresholds !== undefined) payload.at_risk_thresholds = patch.atRiskThresholds;
        if (patch.integrityThresholds !== undefined) payload.integrity_thresholds = patch.integrityThresholds;
        if (patch.leaderboardVisible !== undefined) payload.leaderboard_visible = patch.leaderboardVisible;
        if (patch.idleSignoutMinutes !== undefined) payload.idle_signout_minutes = patch.idleSignoutMinutes;
        if (patch.marksRubric !== undefined) payload.marks_rubric = patch.marksRubric;
        if (patch.autoRefreshSeconds !== undefined) payload.auto_refresh_seconds = patch.autoRefreshSeconds;
        if (patch.googleSheetsConfig !== undefined) payload.google_sheets_config = patch.googleSheetsConfig;

        const { data, error } = await supabase.from('app_settings').update(payload).eq('id', 1).select().single();
        if (error) return fail(error);
        await writeAudit(supabase, auth.session, 'update_settings', 'app_settings', patch);
        return ok(mapSettingsRow(data));
      } catch (e) {
        return fail(e);
      }
    },

    async listFaculty() {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const { data, error } = await supabase.from('faculty_members').select('*').order('created_at');
        if (error) return fail(error);
        return ok((data || []).map((r) => ({
          id: r.id,
          name: r.full_name,
          email: r.email,
          role: r.role,
          active: r.active
        })));
      } catch (e) {
        return fail(e);
      }
    },

    async addFaculty(data) {
      const auth = requireAdmin();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const email = String(data?.email || '').trim().toLowerCase();
        const name = String(data?.name || '').trim();
        const role = data?.role === 'admin' ? 'admin' : 'faculty';
        if (!email || !name) return fail('Name and email are required.');
        const { data: row, error } = await supabase
          .from('faculty_members')
          .insert({ email, full_name: name, role, active: true })
          .select()
          .single();
        if (error) return fail(error);
        await writeAudit(supabase, auth.session, 'add_faculty', email, { role });
        return ok({ id: row.id, name: row.full_name, email: row.email, role: row.role, active: row.active });
      } catch (e) {
        return fail(e);
      }
    },

    async removeFaculty(id) {
      const auth = requireAdmin();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        const { data: target } = await supabase.from('faculty_members').select('*').eq('id', id).single();
        if (!target) return fail('Faculty not found.');
        if (target.email.toLowerCase() === auth.session.email.toLowerCase()) {
          return fail('You cannot remove your own admin account.');
        }
        const { error } = await supabase.from('faculty_members').delete().eq('id', id);
        if (error) return fail(error);
        await writeAudit(supabase, auth.session, 'remove_faculty', target.email);
        return ok({ id });
      } catch (e) {
        return fail(e);
      }
    }
  },

  audit: {
    async log(action, target, details = {}) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      const supabase = getSupabaseClient();
      await writeAudit(supabase, auth.session, action, target, details);
      return ok(true);
    },

    async listAudit({ actor = '', action = 'all', from = '', to = '', page = 1, pageSize = 200 } = {}) {
      const auth = requireAdmin();
      if (!auth.ok) return fail(auth.error);
      try {
        const supabase = getSupabaseClient();
        let query = supabase.from('audit_logs').select('*', { count: 'exact' }).order('at', { ascending: false });
        if (actor) query = query.ilike('by_email', `%${actor}%`);
        if (action && action !== 'all') query = query.eq('action', action);
        if (from) query = query.gte('at', `${from}T00:00:00Z`);
        if (to) query = query.lte('at', `${to}T23:59:59Z`);
        const start = (page - 1) * pageSize;
        const { data, count, error } = await query.range(start, start + pageSize - 1);
        if (error) return fail(error);
        return ok({
          items: (data || []).map((r) => ({
            id: r.id,
            at: r.at,
            by: r.by_email,
            action: r.action,
            target: r.target,
            details: r.details
          })),
          total: count || 0
        });
      } catch (e) {
        return fail(e);
      }
    }
  }
};
