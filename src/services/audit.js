import { getAdapter } from './index.js';

/** Write an audit entry (Role: faculty | admin). */
export const logAudit = (action, target, details) => getAdapter().audit.log(action, target, details);
/** List audit entries with filters (Role: admin only). */
export const listAudit = (filters) => getAdapter().audit.listAudit(filters);
