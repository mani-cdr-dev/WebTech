import { getAdapter } from './index.js';

/**
 * @typedef {{ id: string, classId: string|null, filename: string, by: string, at: string, summary: object, undoneAt: string|null }} ImportRecord
 */

/** Preview parsed roster rows with validation statuses (Role: faculty | admin). */
export const previewImport = (rows, options) => getAdapter().roster.previewImport(rows, options);
/** Commit an import preview atomically (Role: faculty | admin). */
export const commitImport = (previewId, updatedRows) => getAdapter().roster.commitImport(previewId, updatedRows);
/** Undo a previous import (Role: faculty | admin). */
export const undoImport = (importId) => getAdapter().roster.undoImport(importId);
/** List import history (Role: faculty | admin). */
export const listImports = () => getAdapter().roster.listImports();
