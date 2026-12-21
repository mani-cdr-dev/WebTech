import { getAdapter } from './index.js';

/** Get class Today view KPIs, task, and status buckets (Role: faculty | admin). */
export const getClassToday = (classId, date) => getAdapter().progress.getClassToday(classId, date);
/** Get single student summary across a date range (Role: faculty | admin). */
export const getStudentSummary = (studentId, range) => getAdapter().progress.getStudentSummary(studentId, range);
/** Get paginated student attempt timeline (Role: faculty | admin). */
export const getStudentTimeline = (studentId, opts) => getAdapter().progress.getStudentTimeline(studentId, opts);
/** Get mastery heat map matrix (Role: faculty | admin). */
export const getSceneMatrix = (classId, moduleFilter) => getAdapter().progress.getSceneMatrix(classId, moduleFilter);
/** Get hardest challenge statistics (Role: faculty | admin). */
export const getChallengeStats = (classId, range) => getAdapter().progress.getChallengeStats(classId, range);
/** Get daily/weekly trends (Role: faculty | admin). */
export const getTrends = (classId, range) => getAdapter().progress.getTrends(classId, range);
/** Get activity calendar grid (Role: faculty | admin). */
export const getActivityCalendar = (scope, range) => getAdapter().progress.getActivityCalendar(scope, range);
/** Reset one student scene's progress with audited reason (Role: faculty | admin). */
export const resetSceneProgress = (studentId, module, scene, reason) =>
  getAdapter().progress.resetSceneProgress(studentId, module, scene, reason);
