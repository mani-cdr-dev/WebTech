import { getAdapter } from './index.js';

/**
 * @typedef {{ id: string, name: string, year: string, section: string, term: string, archived: boolean, studentCount?: number }} Class
 */

/** List classes (Role: faculty | admin). */
export const listClasses = (opts) => getAdapter().classes.listClasses(opts);
/** Create a class (Role: faculty | admin). */
export const createClass = (data) => getAdapter().classes.createClass(data);
/** Update a class (Role: faculty | admin). */
export const updateClass = (id, patch) => getAdapter().classes.updateClass(id, patch);
/** Archive or unarchive a class (Role: faculty | admin). */
export const archiveClass = (id, archived) => getAdapter().classes.archiveClass(id, archived);
/** Duplicate a class for a new term (Role: faculty | admin). */
export const duplicateClassForTerm = (id, term) => getAdapter().classes.duplicateClassForTerm(id, term);
