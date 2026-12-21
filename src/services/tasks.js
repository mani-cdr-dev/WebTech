import { getAdapter } from './index.js';

/**
 * @typedef {{ id: string, title: string, instructions: string, taskDate: string, opensAt: string, dueAt: string, allowLate: boolean, published: boolean, classIds: string[], rule: object, createdBy: string }} Task
 */

/** List tasks (Role: faculty | admin). */
export const listTasks = (opts) => getAdapter().tasks.listTasks(opts);
/** Create a task (Role: faculty | admin). */
export const createTask = (data) => getAdapter().tasks.createTask(data);
/** Update a task (Role: faculty | admin). */
export const updateTask = (id, patch) => getAdapter().tasks.updateTask(id, patch);
/** Close a task early (Role: faculty | admin). */
export const closeTask = (id) => getAdapter().tasks.closeTask(id);
/** Get per-student completion status for a task (Role: faculty | admin). */
export const getTaskStatus = (taskId, classId) => getAdapter().tasks.getTaskStatus(taskId, classId);
/** Manually mark a task completed with audited reason (Role: faculty | admin). */
export const overrideCompletion = (taskId, studentId, reason) => getAdapter().tasks.overrideCompletion(taskId, studentId, reason);
