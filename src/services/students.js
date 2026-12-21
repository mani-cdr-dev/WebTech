import { getAdapter } from './index.js';

/**
 * @typedef {{ id: string, classId: string, rollNo: string, name: string, email: string, status: 'active'|'inactive', firstLoginAt: string|null, lastLoginAt: string|null, consentAt: string|null }} Student
 */

/** List students with filters and pagination (Role: faculty | admin). */
export const listStudents = (opts) => getAdapter().students.listStudents(opts);
/** Get single student profile & notes (Role: faculty | admin). */
export const getStudent = (id) => getAdapter().students.getStudent(id);
/** Add a student manually (Role: faculty | admin). */
export const addStudent = (data) => getAdapter().students.addStudent(data);
/** Update a student (Role: faculty | admin). */
export const updateStudent = (id, patch) => getAdapter().students.updateStudent(id, patch);
/** Move a student to another class (Role: faculty | admin). */
export const moveStudent = (id, classId) => getAdapter().students.moveStudent(id, classId);
/** Activate or deactivate a student (Role: faculty | admin). */
export const setStudentStatus = (id, status) => getAdapter().students.setStudentStatus(id, status);
/** Add a private faculty note (Role: faculty | admin). */
export const addStudentNote = (studentId, note) => getAdapter().students.addNote(studentId, note);
/** Anonymise (if attempts exist) or delete student (Role: admin only). */
export const anonymiseAndDelete = (id) => getAdapter().students.anonymiseAndDelete(id);
