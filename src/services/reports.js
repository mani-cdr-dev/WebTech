import { getAdapter } from './index.js';

/** Get at-risk students (Role: faculty | admin). */
export const getAtRisk = (classId) => getAdapter().reports.getAtRisk(classId);
/** Get integrity flags (Role: faculty | admin). */
export const getIntegrityFlags = (classId, range) => getAdapter().reports.getIntegrityFlags(classId, range);
/** Dismiss an integrity flag with note (Role: faculty | admin). */
export const dismissIntegrityFlag = (studentId, flagKey, note) =>
  getAdapter().reports.dismissIntegrityFlag(studentId, flagKey, note);
/** Get never-signed-in students (Role: faculty | admin). */
export const getNeverSignedIn = (classId) => getAdapter().reports.getNeverSignedIn(classId);
/** Compare classes side by side (Role: faculty | admin). */
export const compareClasses = (classIds, range) => getAdapter().reports.compareClasses(classIds, range);
/** Get top 5 improvers (Role: faculty | admin). */
export const getTopImprovers = (classId, range) => getAdapter().reports.getTopImprovers(classId, range);
/** Compute configurable rubric marks (Role: faculty | admin). */
export const computeMarks = (classId, rubric, range) => getAdapter().reports.computeMarks(classId, rubric, range);
/** Lock a marks snapshot (Role: faculty | admin). */
export const saveMarksSnapshot = (payload) => getAdapter().reports.saveMarksSnapshot(payload);
/** List locked marks snapshots (Role: faculty | admin). */
export const listSnapshots = () => getAdapter().reports.listSnapshots();
/** Fetch flat daily task tracking rows formatted for Google Sheets (Role: faculty | admin). */
export const getDailyTaskSheet = (date, classId) =>
  getAdapter().reports.getDailyTaskSheet ? getAdapter().reports.getDailyTaskSheet(date, classId) : { ok: true, data: [], error: null };
