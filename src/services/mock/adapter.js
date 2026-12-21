import { requireAdmin, requireFaculty } from '../../auth/session.js';
import { CATALOG_CHALLENGES, MODULE_SCENES } from '../catalog.js';
import {
  addDaysToDayKey,
  computeAccuracy,
  computeDifficultyIndex,
  computeFirstTakeAccuracy,
  computeStreak,
  computeStudentMarks,
  DEFAULT_TIMEZONE,
  detectAtRiskReasons,
  detectIntegrityFlags,
  isActiveDay,
  toDayKey
} from '../metrics.js';
import { evaluateImportRows } from '../rosterParser.js';
import { evaluateTask } from '../rules.js';
import { getMockStore, saveMockStore } from './store.js';

function ok(data) {
  return { ok: true, data, error: null };
}

function fail(msg) {
  return { ok: false, data: null, error: String(msg || 'Request failed.') };
}

function uid(prefix = 'id') {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function addAudit(store, byEmail, action, target, details = {}) {
  store.audit.unshift({
    id: uid('aud'),
    at: new Date().toISOString(),
    by: byEmail || 'system',
    action,
    target: String(target || ''),
    details
  });
}

function indexBy(arr, keyFn) {
  const map = new Map();
  for (const item of arr) {
    const k = keyFn(item);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(item);
  }
  return map;
}

export const mockAdapter = {
  classes: {
    async listClasses({ term = null, includeArchived = false } = {}) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const rows = store.classes.filter((c) => {
          if (!includeArchived && c.archived) return false;
          if (term && term !== 'all' && c.term !== term) return false;
          return true;
        });
        return ok(rows.map((c) => ({
          ...c,
          studentCount: store.students.filter((s) => s.classId === c.id && s.status === 'active').length
        })));
      } catch (e) {
        return fail(e.message);
      }
    },

    async createClass(data) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const cls = {
          id: uid('cls'),
          name: String(data?.name || 'New Class').trim(),
          year: String(data?.year || 'E2').trim(),
          section: String(data?.section || 'CSE').trim(),
          term: String(data?.term || '2026-27').trim(),
          archived: false
        };
        store.classes.push(cls);
        await addAudit(store, auth.session.email, 'create_class', cls.name, cls);
        await saveMockStore(store);
        return ok(cls);
      } catch (e) {
        return fail(e.message);
      }
    },

    async updateClass(id, patch) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const cls = store.classes.find((c) => c.id === id);
        if (!cls) return fail('Class not found.');
        Object.assign(cls, {
          name: patch.name ?? cls.name,
          year: patch.year ?? cls.year,
          section: patch.section ?? cls.section,
          term: patch.term ?? cls.term
        });
        await addAudit(store, auth.session.email, 'update_class', cls.name, patch);
        await saveMockStore(store);
        return ok({ ...cls });
      } catch (e) {
        return fail(e.message);
      }
    },

    async archiveClass(id, archived = true) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const cls = store.classes.find((c) => c.id === id);
        if (!cls) return fail('Class not found.');
        cls.archived = Boolean(archived);
        await addAudit(store, auth.session.email, archived ? 'archive_class' : 'unarchive_class', cls.name);
        await saveMockStore(store);
        return ok({ ...cls });
      } catch (e) {
        return fail(e.message);
      }
    },

    async duplicateClassForTerm(id, term) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const src = store.classes.find((c) => c.id === id);
        if (!src) return fail('Source class not found.');
        const copy = {
          ...src,
          id: uid('cls'),
          name: `${src.name} (${term})`,
          term: String(term || src.term),
          archived: false
        };
        store.classes.push(copy);
        const srcStudents = store.students.filter((s) => s.classId === id && s.status === 'active');
        for (const s of srcStudents) {
          store.students.push({
            ...s,
            id: uid('stu'),
            classId: copy.id
          });
        }
        await addAudit(store, auth.session.email, 'duplicate_class', copy.name, { sourceId: id, term });
        await saveMockStore(store);
        return ok(copy);
      } catch (e) {
        return fail(e.message);
      }
    }
  },

  students: {
    async listStudents({ classId = 'all', search = '', status = 'all', flag = 'all', page = 1, pageSize = 250 } = {}) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const tz = store.settings?.timezone || DEFAULT_TIMEZONE;
        const today = toDayKey(new Date(), tz);
        const q = String(search || '').trim().toLowerCase();

        const attemptsByStu = indexBy(store.attempts, (a) => a.studentId);
        const actByStu = indexBy(store.activityDays, (d) => d.studentId);
        const compByStu = indexBy(store.taskCompletions, (c) => c.studentId);
        const publishedTasks = store.tasks.filter((t) => t.published);

        let rows = store.students
          .filter((s) => classId === 'all' || !classId || s.classId === classId)
          .map((s) => {
            const atts = attemptsByStu.get(s.id) || [];
            const acts = actByStu.get(s.id) || [];
            const comps = compByStu.get(s.id) || [];
            const todayAct = acts.find((d) => d.day === today);
            const activeToday = isActiveDay(todayAct);
            const signStatus = !s.firstLoginAt
              ? 'Never signed in'
              : activeToday
                ? 'Active today'
                : 'Signed in';

            const totalXp = atts.reduce((sum, a) => sum + Number(a.xpAwarded || 0), 0);
            const accuracy = computeAccuracy(atts);
            const streak = computeStreak(acts, today);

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
              thresholds: store.settings?.atRiskThresholds
            });
            const integrityFlags = detectIntegrityFlags({
              attempts: atts,
              activityDays: acts,
              timeZone: tz,
              thresholds: store.settings?.integrityThresholds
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
        return ok({
          items: rows.slice(start, start + pageSize),
          total,
          page,
          pageSize
        });
      } catch (e) {
        return fail(e.message);
      }
    },

    async getStudent(id) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const student = store.students.find((s) => s.id === id);
        if (!student) return fail('Student not found.');
        const cls = store.classes.find((c) => c.id === student.classId) || null;
        const notes = store.notes.filter((n) => n.studentId === id);
        return ok({ ...student, className: cls?.name || '', notes });
      } catch (e) {
        return fail(e.message);
      }
    },

    async addStudent(data) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const rollNo = String(data?.rollNo || '').trim().toUpperCase();
        const name = String(data?.name || '').trim();
        const email = String(data?.email || '').trim().toLowerCase();
        if (!rollNo || !name || !email) return fail('Roll number, name, and email are required.');
        if (store.students.some((s) => s.email.toLowerCase() === email)) {
          return fail('A student with this email already exists.');
        }
        const stu = {
          id: uid('stu'),
          classId: data.classId || store.classes[0]?.id || null,
          rollNo,
          name,
          email,
          status: 'active',
          firstLoginAt: null,
          lastLoginAt: null,
          consentAt: null
        };
        store.students.push(stu);
        await addAudit(store, auth.session.email, 'add_student', `${rollNo} (${email})`);
        await saveMockStore(store);
        return ok(stu);
      } catch (e) {
        return fail(e.message);
      }
    },

    async updateStudent(id, patch) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const stu = store.students.find((s) => s.id === id);
        if (!stu) return fail('Student not found.');
        Object.assign(stu, {
          rollNo: patch.rollNo !== undefined ? String(patch.rollNo).trim().toUpperCase() : stu.rollNo,
          name: patch.name !== undefined ? String(patch.name).trim() : stu.name,
          email: patch.email !== undefined ? String(patch.email).trim().toLowerCase() : stu.email,
          classId: patch.classId ?? stu.classId,
          status: patch.status ?? stu.status
        });
        await addAudit(store, auth.session.email, 'update_student', stu.rollNo, patch);
        await saveMockStore(store);
        return ok({ ...stu });
      } catch (e) {
        return fail(e.message);
      }
    },

    async moveStudent(id, classId) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const stu = store.students.find((s) => s.id === id);
        if (!stu) return fail('Student not found.');
        const prevClass = stu.classId;
        stu.classId = classId;
        await addAudit(store, auth.session.email, 'move_student', stu.rollNo, { from: prevClass, to: classId });
        await saveMockStore(store);
        return ok({ ...stu });
      } catch (e) {
        return fail(e.message);
      }
    },

    async setStudentStatus(id, status) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const stu = store.students.find((s) => s.id === id);
        if (!stu) return fail('Student not found.');
        stu.status = status === 'inactive' ? 'inactive' : 'active';
        await addAudit(store, auth.session.email, 'set_student_status', stu.rollNo, { status: stu.status });
        await saveMockStore(store);
        return ok({ ...stu });
      } catch (e) {
        return fail(e.message);
      }
    },

    async addNote(studentId, noteText) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const note = {
          id: uid('note'),
          studentId,
          authorEmail: auth.session.email,
          note: String(noteText || '').trim(),
          createdAt: new Date().toISOString()
        };
        if (!note.note) return fail('Note cannot be empty.');
        store.notes.unshift(note);
        await saveMockStore(store);
        return ok(note);
      } catch (e) {
        return fail(e.message);
      }
    },

    async anonymiseAndDelete(id) {
      const auth = requireAdmin();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const stu = store.students.find((s) => s.id === id);
        if (!stu) return fail('Student not found.');
        const hasAttempts = store.attempts.some((a) => a.studentId === id);
        const origRoll = stu.rollNo;
        if (hasAttempts) {
          stu.rollNo = `ANON-${id.slice(-6).toUpperCase()}`;
          stu.name = 'Anonymised Student';
          stu.email = `anonymised-${id.slice(-6)}@deleted.local`;
          stu.status = 'inactive';
        } else {
          store.students = store.students.filter((s) => s.id !== id);
        }
        await addAudit(store, auth.session.email, 'anonymise_delete_student', origRoll, { hasAttempts });
        await saveMockStore(store);
        return ok({ id, anonymised: hasAttempts });
      } catch (e) {
        return fail(e.message);
      }
    }
  },

  roster: {
    async previewImport(rows, options = {}) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const classesByName = {};
        for (const c of store.classes) {
          classesByName[c.name.toLowerCase()] = c.id;
          classesByName[c.section.toLowerCase()] = c.id;
        }
        const evaluated = evaluateImportRows(rows, {
          mapping: options.mapping,
          targetClassId: options.targetClassId,
          existingStudents: store.students,
          classesByName,
          allowedDomain: store.settings?.allowedDomain || 'rguktn.ac.in',
          domainExceptions: store.settings?.domainExceptions || []
        });
        const previewId = uid('prv');
        store.previews[previewId] = {
          id: previewId,
          filename: options.filename || 'import.csv',
          targetClassId: options.targetClassId || null,
          rows: evaluated,
          createdAt: new Date().toISOString()
        };
        await saveMockStore(store);
        return ok({ previewId, rows: evaluated });
      } catch (e) {
        return fail(e.message);
      }
    },

    async commitImport(previewId, updatedRows = null) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const preview = store.previews[previewId];
        if (!preview) return fail('Preview not found or expired.');
        const rows = updatedRows || preview.rows;
        const importId = uid('imp');

        const summary = { added: 0, updated: 0, moved: 0, skipped: 0 };
        const affectedStudentIds = [];
        const undoSnapshot = [];
        const skippedRows = [];

        for (const r of rows) {
          if (!r.included || !['New', 'Update', 'Move'].includes(r.status)) {
            summary.skipped++;
            skippedRows.push(r);
            continue;
          }
          if (r.status === 'New') {
            const newStu = {
              id: uid('stu'),
              classId: r.classId || preview.targetClassId || store.classes[0]?.id || null,
              rollNo: r.rollNo,
              name: r.name,
              email: r.email,
              status: 'active',
              importId,
              firstLoginAt: null,
              lastLoginAt: null,
              consentAt: null
            };
            store.students.push(newStu);
            affectedStudentIds.push(newStu.id);
            undoSnapshot.push({ action: 'added', studentId: newStu.id });
            summary.added++;
          } else {
            const existing = store.students.find((s) => s.id === r.existingStudentId);
            if (!existing) {
              summary.skipped++;
              skippedRows.push(r);
              continue;
            }
            undoSnapshot.push({ action: r.status === 'Move' ? 'moved' : 'updated', prev: { ...existing } });
            existing.rollNo = r.rollNo;
            existing.name = r.name;
            existing.email = r.email;
            if (r.status === 'Move' && r.classId) existing.classId = r.classId;
            affectedStudentIds.push(existing.id);
            if (r.status === 'Move') summary.moved++;
            else summary.updated++;
          }
        }

        const record = {
          id: importId,
          classId: preview.targetClassId,
          filename: preview.filename,
          by: auth.session.email,
          at: new Date().toISOString(),
          summary,
          affectedStudentIds,
          undoSnapshot,
          undoneAt: null
        };
        store.imports.unshift(record);
        delete store.previews[previewId];
        await addAudit(store, auth.session.email, 'commit_import', preview.filename, summary);
        await saveMockStore(store);
        return ok({ importRecord: record, summary, skippedRows });
      } catch (e) {
        return fail(e.message);
      }
    },

    async undoImport(importId) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const imp = store.imports.find((i) => i.id === importId);
        if (!imp) return fail('Import record not found.');
        if (imp.undoneAt) return fail('Import already undone.');

        let removed = 0;
        let restored = 0;
        for (const snap of imp.undoSnapshot || []) {
          if (snap.action === 'added') {
            const hasAttempts = store.attempts.some((a) => a.studentId === snap.studentId);
            if (!hasAttempts) {
              store.students = store.students.filter((s) => s.id !== snap.studentId);
              removed++;
            }
          } else if (snap.prev) {
            const idx = store.students.findIndex((s) => s.id === snap.prev.id);
            if (idx >= 0) {
              store.students[idx] = { ...snap.prev };
              restored++;
            }
          }
        }

        imp.undoneAt = new Date().toISOString();
        await addAudit(store, auth.session.email, 'undo_import', imp.filename, { removed, restored });
        await saveMockStore(store);
        return ok({ importId, removed, restored });
      } catch (e) {
        return fail(e.message);
      }
    },

    async listImports() {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        return ok([...store.imports]);
      } catch (e) {
        return fail(e.message);
      }
    }
  },

  tasks: {
    async listTasks({ classId = 'all', from = null, to = null } = {}) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const rows = store.tasks
          .filter((t) => {
            if (classId && classId !== 'all' && t.classIds?.length && !t.classIds.includes(classId)) return false;
            if (from && t.taskDate < from) return false;
            if (to && t.taskDate > to) return false;
            return true;
          })
          .map((t) => {
            const targetStudents = store.students.filter(
              (s) => s.status === 'active' && (!t.classIds?.length || t.classIds.includes(s.classId))
            );
            const targetIds = new Set(targetStudents.map((s) => s.id));
            const comps = store.taskCompletions.filter((c) => c.taskId === t.id && targetIds.has(c.studentId));
            return {
              ...t,
              completedCount: comps.length,
              totalStudents: targetStudents.length,
              completionRate: targetStudents.length ? comps.length / targetStudents.length : 0
            };
          })
          .sort((a, b) => String(b.taskDate).localeCompare(String(a.taskDate)));
        return ok(rows);
      } catch (e) {
        return fail(e.message);
      }
    },

    async createTask(data) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const taskDate = data.taskDate || toDayKey(new Date(), store.settings?.timezone || DEFAULT_TIMEZONE);
        const task = {
          id: uid('task'),
          title: String(data.title || 'Untitled Task').trim(),
          instructions: String(data.instructions || ''),
          taskDate,
          opensAt: data.opensAt || `${taskDate}T00:00:00+05:30`,
          dueAt: data.dueAt || `${taskDate}T23:59:59+05:30`,
          allowLate: data.allowLate !== false,
          published: data.published !== false,
          closedEarly: false,
          classIds: Array.isArray(data.classIds) ? data.classIds : [],
          rule: data.rule,
          createdBy: auth.session.email
        };
        store.tasks.unshift(task);

        // Evaluate existing attempts against the new task immediately
        const attemptsByStu = indexBy(store.attempts, (a) => a.studentId);
        const scenesByStu = indexBy(store.sceneProgress, (sp) => sp.studentId);
        for (const s of store.students) {
          if (task.classIds.length && !task.classIds.includes(s.classId)) continue;
          const res = evaluateTask(
            task.rule,
            attemptsByStu.get(s.id) || [],
            scenesByStu.get(s.id) || [],
            { opensAt: task.opensAt, dueAt: task.dueAt, allowLate: task.allowLate }
          );
          if (res.done) {
            store.taskCompletions.push({
              taskId: task.id,
              studentId: s.id,
              completedAt: res.completedAt || new Date().toISOString(),
              late: res.late,
              snapshot: { progress: res.progress },
              overrideBy: null,
              overrideReason: null
            });
          }
        }

        await addAudit(store, auth.session.email, 'create_task', task.title, { taskDate: task.taskDate });
        await saveMockStore(store);
        return ok(task);
      } catch (e) {
        return fail(e.message);
      }
    },

    async updateTask(id, patch) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const task = store.tasks.find((t) => t.id === id);
        if (!task) return fail('Task not found.');
        Object.assign(task, patch);
        await addAudit(store, auth.session.email, 'update_task', task.title, patch);
        await saveMockStore(store);
        return ok({ ...task });
      } catch (e) {
        return fail(e.message);
      }
    },

    async closeTask(id) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const task = store.tasks.find((t) => t.id === id);
        if (!task) return fail('Task not found.');
        task.closedEarly = true;
        task.dueAt = new Date().toISOString();
        await addAudit(store, auth.session.email, 'close_task', task.title);
        await saveMockStore(store);
        return ok({ ...task });
      } catch (e) {
        return fail(e.message);
      }
    },

    async getTaskStatus(taskId, classId = 'all') {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const task = store.tasks.find((t) => t.id === taskId);
        if (!task) return fail('Task not found.');
        const tz = store.settings?.timezone || DEFAULT_TIMEZONE;
        const students = store.students.filter((s) =>
          s.status === 'active' &&
          (classId === 'all' || !classId ? (!task.classIds?.length || task.classIds.includes(s.classId)) : s.classId === classId)
        );
        const attemptsByStu = indexBy(store.attempts, (a) => a.studentId);
        const scenesByStu = indexBy(store.sceneProgress, (sp) => sp.studentId);
        const compByStu = new Map(
          store.taskCompletions.filter((c) => c.taskId === taskId).map((c) => [c.studentId, c])
        );
        const classesMap = new Map(store.classes.map((c) => [c.id, c.name]));

        const rows = students.map((s) => {
          const atts = attemptsByStu.get(s.id) || [];
          const scs = scenesByStu.get(s.id) || [];
          const comp = compByStu.get(s.id);
          const evalRes = evaluateTask(task.rule, atts, scs, {
            opensAt: task.opensAt,
            dueAt: task.dueAt,
            allowLate: task.allowLate
          });
          const winAttempts = atts.filter((a) => a.occurredAt >= task.opensAt && a.occurredAt <= (task.allowLate ? '9999' : task.dueAt));
          const isCompleted = Boolean(comp || evalRes.done);
          const late = Boolean(comp ? comp.late : evalRes.late);
          const status = isCompleted
            ? (late ? 'Completed (Late)' : 'Completed')
            : (winAttempts.length > 0 || evalRes.progress > 0 ? 'In Progress' : 'Not Started');

          const dayAtts = atts.filter((a) => toDayKey(a.occurredAt, tz) === task.taskDate);
          const actDay = store.activityDays.find((d) => d.studentId === s.id && d.day === task.taskDate);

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
        return fail(e.message);
      }
    },

    async overrideCompletion(taskId, studentId, reason) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        if (!String(reason || '').trim()) return fail('A reason is required for manual completion override.');
        const store = await getMockStore();
        const task = store.tasks.find((t) => t.id === taskId);
        const stu = store.students.find((s) => s.id === studentId);
        if (!task || !stu) return fail('Task or student not found.');

        const existing = store.taskCompletions.find((c) => c.taskId === taskId && c.studentId === studentId);
        const nowIso = new Date().toISOString();
        const late = nowIso > task.dueAt;
        if (existing) {
          existing.completedAt = nowIso;
          existing.late = late;
          existing.overrideBy = auth.session.email;
          existing.overrideReason = String(reason).trim();
        } else {
          store.taskCompletions.push({
            taskId,
            studentId,
            completedAt: nowIso,
            late,
            snapshot: { progress: 1 },
            overrideBy: auth.session.email,
            overrideReason: String(reason).trim()
          });
        }
        await addAudit(store, auth.session.email, 'override_task_completion', `${task.title} :: ${stu.rollNo}`, { reason });
        await saveMockStore(store);
        return ok({ taskId, studentId, overrideBy: auth.session.email });
      } catch (e) {
        return fail(e.message);
      }
    }
  },

  progress: {
    async getClassToday(classId, date = null) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const tz = store.settings?.timezone || DEFAULT_TIMEZONE;
        const targetDate = date || toDayKey(new Date(), tz);
        const targetClassId = classId && classId !== 'all' ? classId : store.classes[0]?.id;
        const task = store.tasks.find(
          (t) => t.published && t.taskDate === targetDate && (!targetClassId || !t.classIds?.length || t.classIds.includes(targetClassId))
        ) || store.tasks.find((t) => t.published && (!targetClassId || !t.classIds?.length || t.classIds.includes(targetClassId))) || null;

        const students = store.students.filter((s) => s.status === 'active' && (!targetClassId || s.classId === targetClassId));
        const studentIds = new Set(students.map((s) => s.id));
        const dayAttempts = store.attempts.filter((a) => studentIds.has(a.studentId) && toDayKey(a.occurredAt, tz) === targetDate);
        const dayActivities = store.activityDays.filter((d) => studentIds.has(d.studentId) && d.day === targetDate);

        const activeTodayCount = dayActivities.filter(isActiveDay).length;
        const avgXpToday = students.length
          ? Math.round(dayAttempts.reduce((s, a) => s + Number(a.xpAwarded || 0), 0) / Math.max(1, activeTodayCount || students.length))
          : 0;
        const avgAccuracy = computeAccuracy(dayAttempts);
        const avgActiveMinutes = activeTodayCount
          ? Math.round((dayActivities.reduce((s, d) => s + Number(d.activeSeconds || 0), 0) / 60 / activeTodayCount) * 10) / 10
          : 0;

        const weekFrom = addDaysToDayKey(targetDate, -6);
        const weekTaskIds = new Set(store.tasks.filter((t) => t.taskDate >= weekFrom && t.taskDate <= targetDate).map((t) => t.id));
        const tasksCompletedWeek = store.taskCompletions.filter((c) => studentIds.has(c.studentId) && weekTaskIds.has(c.taskId)).length;

        let buckets = { completed: [], inProgress: [], notStarted: [] };
        if (task) {
          const statusRes = await mockAdapter.tasks.getTaskStatus(task.id, targetClassId || 'all');
          if (statusRes.ok) {
            for (const row of statusRes.data.rows) {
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
        return fail(e.message);
      }
    },

    async getStudentSummary(studentId, range = 30) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const stu = store.students.find((s) => s.id === studentId);
        if (!stu) return fail('Student not found.');
        const tz = store.settings?.timezone || DEFAULT_TIMEZONE;
        const today = toDayKey(new Date(), tz);
        const fromDay = addDaysToDayKey(today, -(Number(range || 30) - 1));

        const atts = store.attempts.filter((a) => a.studentId === studentId && toDayKey(a.occurredAt, tz) >= fromDay);
        const acts = store.activityDays.filter((d) => d.studentId === studentId && d.day >= fromDay);
        const scenes = store.sceneProgress.filter((sp) => sp.studentId === studentId);
        const comps = store.taskCompletions.filter((c) => c.studentId === studentId);
        const tasks = store.tasks.filter((t) => t.published && (!t.classIds?.length || t.classIds.includes(stu.classId)));

        const xp = atts.reduce((s, a) => s + Number(a.xpAwarded || 0), 0);
        const solved = atts.filter((a) => a.correct);
        const hintsPerSolve = solved.length ? solved.reduce((s, a) => s + Number(a.hintsUsed || 0), 0) / solved.length : 0;
        const activeMinutes = Math.round((acts.reduce((s, d) => s + Number(d.activeSeconds || 0), 0) / 60) * 10) / 10;

        return ok({
          student: stu,
          xp,
          streak: computeStreak(acts, today),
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
        return fail(e.message);
      }
    },

    async getStudentTimeline(studentId, { page = 1, pageSize = 50, module = 'all' } = {}) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        let atts = store.attempts
          .filter((a) => a.studentId === studentId && (module === 'all' || a.module === module))
          .sort((a, b) => new Date(b.occurredAt) - new Date(a.occurredAt));
        const total = atts.length;
        const start = (page - 1) * pageSize;
        return ok({ items: atts.slice(start, start + pageSize), total, page, pageSize });
      } catch (e) {
        return fail(e.message);
      }
    },

    async getSceneMatrix(classId, moduleFilter = 'all') {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const students = store.students.filter((s) => s.status === 'active' && (classId === 'all' || !classId || s.classId === classId));
        const scenes = [];
        for (const [mod, list] of Object.entries(MODULE_SCENES)) {
          if (moduleFilter !== 'all' && mod !== moduleFilter) continue;
          for (const sc of list) scenes.push({ module: mod, scene: sc.id, label: sc.label });
        }
        const spMap = new Map(store.sceneProgress.map((sp) => [`${sp.studentId}:${sp.module}:${sp.scene}`, sp.stars]));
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
        return fail(e.message);
      }
    },

    async getChallengeStats(classId = 'all', range = 30) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const tz = store.settings?.timezone || DEFAULT_TIMEZONE;
        const fromDay = addDaysToDayKey(toDayKey(new Date(), tz), -(Number(range || 30) - 1));
        const atts = store.attempts.filter((a) =>
          (classId === 'all' || !classId || a.classId === classId) &&
          toDayKey(a.occurredAt, tz) >= fromDay
        );

        const allDurs = atts.map((a) => Number(a.durationMs || 0)).filter((n) => n > 0).sort((a, b) => a - b);
        const medianAll = allDurs.length ? allDurs[Math.floor(allDurs.length / 2)] : 15000;

        const byChallenge = indexBy(atts, (a) => a.challengeId);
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
        return fail(e.message);
      }
    },

    async getTrends(classId = 'all', range = 14) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const tz = store.settings?.timezone || DEFAULT_TIMEZONE;
        const today = toDayKey(new Date(), tz);
        const students = store.students.filter((s) => classId === 'all' || !classId || s.classId === classId);
        const stuSet = new Set(students.map((s) => s.id));

        const days = [];
        for (let i = range - 1; i >= 0; i--) {
          const day = addDaysToDayKey(today, -i);
          const dayAtts = store.attempts.filter((a) => stuSet.has(a.studentId) && toDayKey(a.occurredAt, tz) === day);
          const dayActs = store.activityDays.filter((d) => stuSet.has(d.studentId) && d.day === day);
          const dayComps = store.taskCompletions.filter((c) => stuSet.has(c.studentId) && toDayKey(c.completedAt, tz) === day);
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
        return fail(e.message);
      }
    },

    async getActivityCalendar({ studentId = null, classId = 'all' } = {}, range = 30) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const tz = store.settings?.timezone || DEFAULT_TIMEZONE;
        const today = toDayKey(new Date(), tz);
        const stuIds = studentId
          ? new Set([studentId])
          : new Set(store.students.filter((s) => classId === 'all' || !classId || s.classId === classId).map((s) => s.id));

        const days = [];
        for (let i = range - 1; i >= 0; i--) {
          const day = addDaysToDayKey(today, -i);
          const acts = store.activityDays.filter((d) => stuIds.has(d.studentId) && d.day === day);
          days.push({
            day,
            activeCount: acts.filter(isActiveDay).length,
            activeMinutes: Math.round(acts.reduce((s, d) => s + Number(d.activeSeconds || 0), 0) / 60),
            attemptsCount: acts.reduce((s, d) => s + Number(d.attemptsCount || 0), 0)
          });
        }
        return ok(days);
      } catch (e) {
        return fail(e.message);
      }
    },

    async resetSceneProgress(studentId, module, scene, reason) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        if (!String(reason || '').trim()) return fail('A reason is required to reset scene progress.');
        const store = await getMockStore();
        store.sceneProgress = store.sceneProgress.filter(
          (sp) => !(sp.studentId === studentId && sp.module === module && String(sp.scene) === String(scene))
        );
        await addAudit(store, auth.session.email, 'reset_scene_progress', `${studentId}:${module}:${scene}`, { reason });
        await saveMockStore(store);
        return ok({ studentId, module, scene });
      } catch (e) {
        return fail(e.message);
      }
    }
  },

  reports: {
    async getAtRisk(classId = 'all') {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      const res = await mockAdapter.students.listStudents({ classId, flag: 'at-risk', pageSize: 500 });
      if (!res.ok) return res;
      return ok(res.data.items);
    },

    async getIntegrityFlags(classId = 'all', range = 30) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const tz = store.settings?.timezone || DEFAULT_TIMEZONE;
        const fromDay = addDaysToDayKey(toDayKey(new Date(), tz), -(Number(range || 30) - 1));
        const dismissedSet = new Set(store.integrityDismissals.map((d) => `${d.studentId}:${d.flagKey}`));
        const students = store.students.filter((s) => classId === 'all' || !classId || s.classId === classId);
        const out = [];

        for (const s of students) {
          const atts = store.attempts.filter((a) => a.studentId === s.id && toDayKey(a.occurredAt, tz) >= fromDay);
          const acts = store.activityDays.filter((d) => d.studentId === s.id && d.day >= fromDay);
          const flags = detectIntegrityFlags({
            attempts: atts,
            activityDays: acts,
            timeZone: tz,
            thresholds: store.settings?.integrityThresholds
          });
          for (const f of flags) {
            if (dismissedSet.has(`${s.id}:${f.key}`)) continue;
            out.push({
              ...f,
              studentId: s.id,
              rollNo: s.rollNo,
              name: s.name,
              email: s.email
            });
          }
        }
        return ok(out);
      } catch (e) {
        return fail(e.message);
      }
    },

    async dismissIntegrityFlag(studentId, flagKey, note) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        store.integrityDismissals.push({
          id: uid('dis'),
          studentId,
          flagKey,
          dismissedBy: auth.session.email,
          note: String(note || ''),
          createdAt: new Date().toISOString()
        });
        await addAudit(store, auth.session.email, 'dismiss_integrity_flag', `${studentId}:${flagKey}`, { note });
        await saveMockStore(store);
        return ok({ studentId, flagKey });
      } catch (e) {
        return fail(e.message);
      }
    },

    async getNeverSignedIn(classId = 'all') {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      const res = await mockAdapter.students.listStudents({ classId, status: 'Never signed in', pageSize: 500 });
      if (!res.ok) return res;
      return ok(res.data.items);
    },

    async compareClasses(classIds = [], range = 14) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const tz = store.settings?.timezone || DEFAULT_TIMEZONE;
        const fromDay = addDaysToDayKey(toDayKey(new Date(), tz), -(Number(range || 14) - 1));
        const targets = classIds.length ? store.classes.filter((c) => classIds.includes(c.id)) : store.classes;
        const rows = targets.map((c) => {
          const students = store.students.filter((s) => s.classId === c.id && s.status === 'active');
          const stuIds = new Set(students.map((s) => s.id));
          const atts = store.attempts.filter((a) => stuIds.has(a.studentId) && toDayKey(a.occurredAt, tz) >= fromDay);
          const acts = store.activityDays.filter((d) => stuIds.has(d.studentId) && d.day >= fromDay);
          const comps = store.taskCompletions.filter((tc) => stuIds.has(tc.studentId));
          return {
            classId: c.id,
            className: c.name,
            studentCount: students.length,
            avgXp: students.length ? Math.round(atts.reduce((s, a) => s + Number(a.xpAwarded || 0), 0) / students.length) : 0,
            accuracy: computeAccuracy(atts),
            activeMinutesAvg: students.length ? Math.round(acts.reduce((s, d) => s + Number(d.activeSeconds || 0), 0) / 60 / students.length) : 0,
            taskCompletions: comps.length
          };
        });
        return ok(rows);
      } catch (e) {
        return fail(e.message);
      }
    },

    async getTopImprovers(classId = 'all', range = 7) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const tz = store.settings?.timezone || DEFAULT_TIMEZONE;
        const today = toDayKey(new Date(), tz);
        const curFrom = addDaysToDayKey(today, -(range - 1));
        const prevFrom = addDaysToDayKey(today, -(range * 2 - 1));
        const prevTo = addDaysToDayKey(today, -range);
        const students = store.students.filter((s) => s.status === 'active' && (classId === 'all' || !classId || s.classId === classId));
        const ranked = students.map((s) => {
          const atts = store.attempts.filter((a) => a.studentId === s.id);
          const curXp = atts.filter((a) => toDayKey(a.occurredAt, tz) >= curFrom).reduce((sum, a) => sum + Number(a.xpAwarded || 0), 0);
          const prevXp = atts.filter((a) => {
            const d = toDayKey(a.occurredAt, tz);
            return d >= prevFrom && d <= prevTo;
          }).reduce((sum, a) => sum + Number(a.xpAwarded || 0), 0);
          return {
            studentId: s.id,
            rollNo: s.rollNo,
            name: s.name,
            curXp,
            prevXp,
            deltaXp: curXp - prevXp
          };
        });
        ranked.sort((a, b) => b.deltaXp - a.deltaXp);
        return ok(ranked.slice(0, 5));
      } catch (e) {
        return fail(e.message);
      }
    },

    async computeMarks(classId, rubric = null, range = 30) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const tz = store.settings?.timezone || DEFAULT_TIMEZONE;
        const today = toDayKey(new Date(), tz);
        const fromDay = addDaysToDayKey(today, -(Number(range || 30) - 1));
        const usedRubric = rubric || store.settings?.marksRubric;
        const students = store.students.filter((s) => s.status === 'active' && (classId === 'all' || !classId || s.classId === classId));
        const tasks = store.tasks.filter(
          (t) => t.published && t.taskDate >= fromDay && t.taskDate <= today &&
          (classId === 'all' || !classId || !t.classIds?.length || t.classIds.includes(classId))
        );
        const workingDays = Math.max(1, Number(range || 30));

        const rows = students.map((s) => {
          const atts = store.attempts.filter((a) => a.studentId === s.id && toDayKey(a.occurredAt, tz) >= fromDay);
          const acts = store.activityDays.filter((d) => d.studentId === s.id && d.day >= fromDay && isActiveDay(d));
          const comps = new Map(store.taskCompletions.filter((c) => c.studentId === s.id).map((c) => [c.taskId, c]));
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
          return {
            studentId: s.id,
            rollNo: s.rollNo,
            name: s.name,
            email: s.email,
            ...scores
          };
        });
        return ok({ rubric: usedRubric, rows, periodFrom: fromDay, periodTo: today });
      } catch (e) {
        return fail(e.message);
      }
    },

    async saveMarksSnapshot({ classId, title, periodFrom, periodTo, rubric, rows }) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const snap = {
          id: uid('snap'),
          classId,
          title: String(title || `Marks Snapshot ${periodTo}`),
          periodFrom,
          periodTo,
          rubric,
          rows,
          lockedBy: auth.session.email,
          createdAt: new Date().toISOString()
        };
        store.snapshots.unshift(snap);
        await addAudit(store, auth.session.email, 'lock_marks_snapshot', snap.title, { classId, count: rows?.length || 0 });
        await saveMockStore(store);
        return ok(snap);
      } catch (e) {
        return fail(e.message);
      }
    },

    async listSnapshots() {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        return ok([...store.snapshots]);
      } catch (e) {
        return fail(e.message);
      }
    }
  },

  settings: {
    async getSettings() {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        return ok({ ...store.settings });
      } catch (e) {
        return fail(e.message);
      }
    },

    async updateSettings(patch) {
      const auth = requireAdmin();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        store.settings = { ...store.settings, ...patch };
        await addAudit(store, auth.session.email, 'update_settings', 'app_settings', patch);
        await saveMockStore(store);
        return ok({ ...store.settings });
      } catch (e) {
        return fail(e.message);
      }
    },

    async listFaculty() {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        return ok([...store.faculty]);
      } catch (e) {
        return fail(e.message);
      }
    },

    async addFaculty(data) {
      const auth = requireAdmin();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const email = String(data?.email || '').trim().toLowerCase();
        const name = String(data?.name || '').trim();
        const role = data?.role === 'admin' ? 'admin' : 'faculty';
        if (!email || !name) return fail('Name and email are required.');
        if (store.faculty.some((f) => f.email.toLowerCase() === email)) {
          return fail('Faculty email already exists.');
        }
        const entry = { id: uid('fac'), email, name, role, active: true };
        store.faculty.push(entry);
        await addAudit(store, auth.session.email, 'add_faculty', email, { role });
        await saveMockStore(store);
        return ok(entry);
      } catch (e) {
        return fail(e.message);
      }
    },

    async removeFaculty(id) {
      const auth = requireAdmin();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        const target = store.faculty.find((f) => f.id === id);
        if (!target) return fail('Faculty member not found.');
        if (target.email.toLowerCase() === auth.session.email.toLowerCase()) {
          return fail('You cannot remove your own admin account.');
        }
        store.faculty = store.faculty.filter((f) => f.id !== id);
        await addAudit(store, auth.session.email, 'remove_faculty', target.email);
        await saveMockStore(store);
        return ok({ id });
      } catch (e) {
        return fail(e.message);
      }
    }
  },

  audit: {
    async log(action, target, details = {}) {
      const auth = requireFaculty();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        await addAudit(store, auth.session.email, action, target, details);
        await saveMockStore(store);
        return ok(true);
      } catch (e) {
        return fail(e.message);
      }
    },

    async listAudit({ actor = '', action = 'all', from = '', to = '', page = 1, pageSize = 200 } = {}) {
      const auth = requireAdmin();
      if (!auth.ok) return fail(auth.error);
      try {
        const store = await getMockStore();
        let rows = [...store.audit];
        if (actor) rows = rows.filter((r) => r.by.toLowerCase().includes(actor.toLowerCase()));
        if (action && action !== 'all') rows = rows.filter((r) => r.action === action);
        if (from) rows = rows.filter((r) => r.at.slice(0, 10) >= from);
        if (to) rows = rows.filter((r) => r.at.slice(0, 10) <= to);
        const start = (page - 1) * pageSize;
        return ok({ items: rows.slice(start, start + pageSize), total: rows.length });
      } catch (e) {
        return fail(e.message);
      }
    }
  }
};
