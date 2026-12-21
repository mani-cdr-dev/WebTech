import { getAdapter } from './index.js';

/** Get workspace settings (Role: faculty | admin). */
export const getSettings = () => getAdapter().settings.getSettings();
/** Update settings (Role: admin only). */
export const updateSettings = (patch) => getAdapter().settings.updateSettings(patch);
/** List faculty members (Role: faculty | admin). */
export const listFaculty = () => getAdapter().settings.listFaculty();
/** Add a faculty/admin member (Role: admin only). */
export const addFaculty = (data) => getAdapter().settings.addFaculty(data);
/** Remove a faculty/admin member (Role: admin only). */
export const removeFaculty = (id) => getAdapter().settings.removeFaculty(id);
