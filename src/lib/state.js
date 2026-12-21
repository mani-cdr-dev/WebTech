export const STORAGE_KEY = 'webtcinema.v1';
const LEGACY_STORAGE_KEY = 'webtworld.v1';
const ACTIVE_USER_KEY = 'webtcinema.activeUser';
const THEME_PREF_KEY = 'webtcinema.theme';
const THEME_DIRTY_KEY = 'webtcinema.themeDirty';
const XP_DIRTY_PREFIX = 'webtcinema.xpDirty';
export const CURRENT_VERSION = 1;

export function writeXpSpendDirty(dirty, userId = null) {
  try {
    if (typeof localStorage === 'undefined') return;
    const uid = userId || readActiveUserId() || 'guest';
    const key = `${XP_DIRTY_PREFIX}:${uid}`;
    if (dirty) localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
  } catch {
    // Ignore restricted storage
  }
}

export function isXpSpendDirty(userId = null) {
  try {
    if (typeof localStorage === 'undefined') return false;
    const uid = userId || readActiveUserId() || 'guest';
    return localStorage.getItem(`${XP_DIRTY_PREFIX}:${uid}`) === '1';
  } catch {
    return false;
  }
}

export function clearXpSpendDirty(userId = null) {
  writeXpSpendDirty(false, userId);
}

export function readThemePref() {
  try {
    const val = typeof localStorage !== 'undefined' ? localStorage.getItem(THEME_PREF_KEY) : null;
    return val === 'light' || val === 'dark' ? val : null;
  } catch {
    return null;
  }
}

export function writeThemePref(theme, { dirty = false } = {}) {
  try {
    if (typeof localStorage === 'undefined') return;
    const normalized = theme === 'light' ? 'light' : 'dark';
    localStorage.setItem(THEME_PREF_KEY, normalized);
    if (dirty) localStorage.setItem(THEME_DIRTY_KEY, '1');
    else localStorage.removeItem(THEME_DIRTY_KEY);
  } catch {
    // Ignore restricted storage
  }
}

export function isThemePrefDirty() {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(THEME_DIRTY_KEY) === '1';
  } catch {
    return false;
  }
}

export function clearThemePrefDirty() {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(THEME_DIRTY_KEY);
  } catch {
    // Ignore restricted storage
  }
}

let activeUserId = null;
let syncHandler = null;
let telemetryHandler = null;

function readActiveUserId() {
  if (activeUserId) return activeUserId;
  try {
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(ACTIVE_USER_KEY) : null;
    if (stored) activeUserId = stored;
    return stored || null;
  } catch {
    return null;
  }
}

export function getActiveStorageKey() {
  const uid = readActiveUserId();
  return uid ? `${STORAGE_KEY}:${uid}` : STORAGE_KEY;
}

export function setActiveUserId(userId) {
  activeUserId = userId ? String(userId) : null;
  try {
    if (typeof localStorage !== 'undefined') {
      if (activeUserId) localStorage.setItem(ACTIVE_USER_KEY, activeUserId);
      else localStorage.removeItem(ACTIVE_USER_KEY);
    }
  } catch {
    // Ignore restricted storage
  }
  const current = loadState();
  for (const fn of listeners) fn(current);
  return current;
}

export function clearUserLocalCache(userId) {
  const targetUid = userId || readActiveUserId();
  try {
    if (typeof localStorage !== 'undefined') {
      if (targetUid) {
        localStorage.removeItem(`${STORAGE_KEY}:${targetUid}`);
        localStorage.removeItem(`${XP_DIRTY_PREFIX}:${targetUid}`);
      }
      localStorage.removeItem(ACTIVE_USER_KEY);
    }
  } catch {
    // Ignore restricted storage
  }
  activeUserId = null;
}

export function registerSyncHandler(fn) {
  syncHandler = typeof fn === 'function' ? fn : null;
  return () => {
    if (syncHandler === fn) syncHandler = null;
  };
}

export function registerTelemetryHandler(fn) {
  telemetryHandler = typeof fn === 'function' ? fn : null;
  return () => {
    if (telemetryHandler === fn) telemetryHandler = null;
  };
}

function emitTelemetry(evt) {
  if (!telemetryHandler) return;
  try {
    telemetryHandler(evt);
  } catch {
    // Non-blocking
  }
}

export const RANKS = [
  { name: 'Extra', minXp: 0 },
  { name: 'Supporting Actor', minXp: 100 },
  { name: 'Lead', minXp: 300 },
  { name: 'Director', minXp: 650 },
  { name: 'Producer', minXp: 1100 },
  { name: 'Legend', minXp: 1700 }
];

export const BADGE_DEFS = [
  { id: 'first-take', name: 'First Take', desc: 'Answer a challenge on the very first Take.' },
  { id: 'no-reels-lost', name: 'No Reels Lost', desc: 'Finish a Scene with all 3 Reels intact.' },
  { id: 'tag-titan', name: 'Tag Titan', desc: 'Complete an HTML Scramble Scene.' },
  { id: 'style-star', name: 'Style Star', desc: 'Complete a CSS Scramble Scene.' },
  { id: 'form-wizard', name: 'Form Wizard', desc: 'Pass a Forms Match-the-Following round.' },
  { id: 'scope-master', name: 'Scope Master', desc: 'Solve 10 Scope Studio challenges.' },
  { id: 'workshop-auteur', name: 'Workshop Auteur', desc: 'Pass 5 Function Workshop forms.' },
  { id: 'premiere', name: 'Premiere', desc: 'Earn 3 stars on any Scene.' },
  { id: 'popup-pro', name: 'Pop-up Pro', desc: 'Master Pop-up Boxes & Dialogs challenges.' },
  { id: 'event-director', name: 'Event Director', desc: 'Solve Events & Triggers challenges.' },
  { id: 'bubble-master', name: 'Bubble Master', desc: 'Conquer Event Flow capture & bubble challenges.' },
  { id: 'dom-surgeon', name: 'DOM Surgeon', desc: 'Solve DOM Module challenges.' },
  { id: 'clean-cut', name: 'Clean Cut', desc: 'Build DOM elements cleanly without innerHTML.' },
  { id: 'core-complete', name: 'Core Complete', desc: 'Master JS Core Language challenges.' },
  { id: 'async-ace', name: 'Async Ace', desc: 'Solve Browser & Async challenges.' }
];

function todayKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function defaultState() {
  return {
    version: CURRENT_VERSION,
    xp: 0,
    streak: 0,
    lastActiveDate: null,
    soundEnabled: false,
    theme: 'dark',
    badges: [],
    stats: {
      scopeSolved: 0,
      functionsSolved: 0,
      formsSolved: 0,
      htmlScenesDone: 0,
      cssScenesDone: 0,
      popupsXp: 0,
      eventsXp: 0,
      domXp: 0,
      coreXp: 0,
      browserXp: 0,
      hintXpSpent: 0
    },
    modules: {
      html: { unlockedScene: 0, currentScene: 0, currentItem: 0, sceneProgress: {}, stars: {} },
      css: { unlockedScene: 0, currentScene: 0, currentItem: 0, sceneProgress: {}, stars: {} },
      forms: { unlockedScene: 0, currentScene: 0, stars: {} },
      jsScope: { solvedIds: [], mode: 'predict', predictIdx: 0, mapIdx: 0, typeIdx: 0, courtIdx: 0 },
      jsFunc: { solvedIds: [], funcIdx: 0, activeTab: 'scope' },
      jsPopups: { solvedIds: [], scene: 1, mode: 'predict', idx: 0 },
      jsEvents: { solvedIds: [], scene: 1, mode: 'predict', idx: 0 },
      jsDom: { solvedIds: [], scene: 1, mode: 'predict', idx: 0 },
      jsCore: { solvedIds: [], scene: 1, mode: 'predict', idx: 0 },
      jsBrowser: { solvedIds: [], scene: 1, mode: 'predict', idx: 0 }
    }
  };
}

/**
 * Migrates older persisted payloads to CURRENT_VERSION.
 */
export function migrateState(raw) {
  if (!raw || typeof raw !== 'object') return defaultState();
  const base = defaultState();
  return {
    ...base,
    ...raw,
    version: CURRENT_VERSION,
    soundEnabled: Boolean(raw.soundEnabled),
    theme: raw.theme === 'light' ? 'light' : 'dark',
    badges: Array.isArray(raw.badges) ? [...new Set(raw.badges)] : [],
    stats: { ...base.stats, ...(raw.stats || {}) },
    modules: {
      html: { ...base.modules.html, ...(raw.modules?.html || {}) },
      css: { ...base.modules.css, ...(raw.modules?.css || {}) },
      forms: { ...base.modules.forms, ...(raw.modules?.forms || {}) },
      jsScope: { ...base.modules.jsScope, ...(raw.modules?.jsScope || {}) },
      jsFunc: { ...base.modules.jsFunc, ...(raw.modules?.jsFunc || {}) },
      jsPopups: { ...base.modules.jsPopups, ...(raw.modules?.jsPopups || {}) },
      jsEvents: { ...base.modules.jsEvents, ...(raw.modules?.jsEvents || {}) },
      jsDom: { ...base.modules.jsDom, ...(raw.modules?.jsDom || {}) },
      jsCore: { ...base.modules.jsCore, ...(raw.modules?.jsCore || {}) },
      jsBrowser: { ...base.modules.jsBrowser, ...(raw.modules?.jsBrowser || {}) }
    }
  };
}

function mergeNumberMap(a = {}, b = {}) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b || {})) {
    const numA = Number(out[k]);
    const numB = Number(v);
    if (!Number.isNaN(numB)) {
      out[k] = Number.isNaN(numA) ? numB : Math.max(numA, numB);
    } else if (out[k] === undefined) {
      out[k] = v;
    }
  }
  return out;
}

function mergeUniqueIds(a = [], b = []) {
  return [...new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])])];
}

export function hasMeaningfulProgress(raw) {
  if (!raw || typeof raw !== 'object') return false;
  const s = migrateState(raw);
  if (s.xp > 0 || s.streak > 0 || s.badges.length > 0) return true;
  if (Object.keys(s.modules.html.stars || {}).length > 0) return true;
  if (Object.keys(s.modules.css.stars || {}).length > 0) return true;
  if (Object.keys(s.modules.forms.stars || {}).length > 0) return true;
  return ['jsScope', 'jsFunc', 'jsPopups', 'jsEvents', 'jsDom', 'jsCore', 'jsBrowser'].some(
    (k) => (s.modules[k]?.solvedIds?.length || 0) > 0
  );
}

/**
 * Merges local and cloud states without losing XP, badges, stars, or solved challenge IDs.
 */
export function mergeStates(localRaw, remoteRaw) {
  if (!remoteRaw) return migrateState(localRaw);
  if (!localRaw) return migrateState(remoteRaw);

  const local = migrateState(localRaw);
  const remote = migrateState(remoteRaw);

  let streak = Math.max(local.streak, remote.streak);
  let lastActiveDate = remote.lastActiveDate || local.lastActiveDate || null;
  if (local.lastActiveDate && remote.lastActiveDate) {
    if (local.lastActiveDate > remote.lastActiveDate) {
      lastActiveDate = local.lastActiveDate;
      streak = local.streak;
    } else if (remote.lastActiveDate > local.lastActiveDate) {
      lastActiveDate = remote.lastActiveDate;
      streak = remote.streak;
    } else {
      lastActiveDate = remote.lastActiveDate;
      streak = Math.max(local.streak, remote.streak);
    }
  }

  const mergedModules = {
    html: {
      ...remote.modules.html,
      unlockedScene: Math.max(local.modules.html.unlockedScene || 0, remote.modules.html.unlockedScene || 0),
      stars: mergeNumberMap(local.modules.html.stars, remote.modules.html.stars),
      sceneProgress: mergeNumberMap(local.modules.html.sceneProgress, remote.modules.html.sceneProgress)
    },
    css: {
      ...remote.modules.css,
      unlockedScene: Math.max(local.modules.css.unlockedScene || 0, remote.modules.css.unlockedScene || 0),
      stars: mergeNumberMap(local.modules.css.stars, remote.modules.css.stars),
      sceneProgress: mergeNumberMap(local.modules.css.sceneProgress, remote.modules.css.sceneProgress)
    },
    forms: {
      ...remote.modules.forms,
      unlockedScene: Math.max(local.modules.forms.unlockedScene || 0, remote.modules.forms.unlockedScene || 0),
      stars: mergeNumberMap(local.modules.forms.stars, remote.modules.forms.stars)
    },
    jsScope: {
      ...remote.modules.jsScope,
      solvedIds: mergeUniqueIds(local.modules.jsScope.solvedIds, remote.modules.jsScope.solvedIds)
    },
    jsFunc: {
      ...remote.modules.jsFunc,
      solvedIds: mergeUniqueIds(local.modules.jsFunc.solvedIds, remote.modules.jsFunc.solvedIds)
    },
    jsPopups: {
      ...remote.modules.jsPopups,
      solvedIds: mergeUniqueIds(local.modules.jsPopups.solvedIds, remote.modules.jsPopups.solvedIds)
    },
    jsEvents: {
      ...remote.modules.jsEvents,
      solvedIds: mergeUniqueIds(local.modules.jsEvents.solvedIds, remote.modules.jsEvents.solvedIds)
    },
    jsDom: {
      ...remote.modules.jsDom,
      solvedIds: mergeUniqueIds(local.modules.jsDom.solvedIds, remote.modules.jsDom.solvedIds)
    },
    jsCore: {
      ...remote.modules.jsCore,
      solvedIds: mergeUniqueIds(local.modules.jsCore.solvedIds, remote.modules.jsCore.solvedIds)
    },
    jsBrowser: {
      ...remote.modules.jsBrowser,
      solvedIds: mergeUniqueIds(local.modules.jsBrowser.solvedIds, remote.modules.jsBrowser.solvedIds)
    }
  };

  const mergedStats = { ...local.stats };
  for (const key of Object.keys(remote.stats)) {
    const a = Number(local.stats[key]) || 0;
    const b = Number(remote.stats[key]) || 0;
    mergedStats[key] = Math.max(a, b);
  }
  mergedStats.scopeSolved = Math.max(mergedStats.scopeSolved, mergedModules.jsScope.solvedIds.length);
  mergedStats.functionsSolved = Math.max(mergedStats.functionsSolved, mergedModules.jsFunc.solvedIds.length);

  const localSpent = Number(local.stats?.hintXpSpent) || 0;
  const remoteSpent = Number(remote.stats?.hintXpSpent) || 0;
  let mergedXp = Math.max(local.xp, remote.xp);
  if (localSpent > remoteSpent) {
    mergedXp = local.xp;
  } else if (remoteSpent > localSpent) {
    mergedXp = remote.xp;
  }

  return {
    version: CURRENT_VERSION,
    xp: mergedXp,
    streak,
    lastActiveDate,
    soundEnabled: remoteRaw.soundEnabled !== undefined ? remote.soundEnabled : local.soundEnabled,
    theme: remoteRaw.theme ? remote.theme : local.theme,
    badges: mergeUniqueIds(local.badges, remote.badges),
    stats: mergedStats,
    modules: mergedModules
  };
}

export function loadState() {
  try {
    const key = getActiveStorageKey();
    const uid = readActiveUserId();
    const raw = localStorage.getItem(key) || (!uid ? localStorage.getItem(LEGACY_STORAGE_KEY) : null);
    if (!raw) {
      const fresh = defaultState();
      const pref = readThemePref();
      if (pref) fresh.theme = pref;
      return fresh;
    }
    const migrated = migrateState(JSON.parse(raw));
    if (isThemePrefDirty()) {
      const pref = readThemePref();
      if (pref) migrated.theme = pref;
    }
    return migrated;
  } catch {
    return defaultState();
  }
}

export function loadGuestState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return null;
    return migrateState(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function clearGuestState() {
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Ignore restricted storage
  }
}

const listeners = new Set();

export function onStateChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function replaceStateFromCloud(rawState) {
  const next = migrateState(rawState);
  try {
    localStorage.setItem(getActiveStorageKey(), JSON.stringify(next));
  } catch {
    // Ignore storage quota issues in restricted browsers
  }
  for (const fn of listeners) fn(next);
  return next;
}

export function saveState(state, { immediateSync = false } = {}) {
  try {
    localStorage.setItem(getActiveStorageKey(), JSON.stringify(state));
  } catch {
    // Ignore storage quota issues in restricted browsers
  }
  for (const fn of listeners) fn(state);
  if (syncHandler) {
    try {
      syncHandler(state, { immediate: immediateSync });
    } catch {
      // Cloud sync errors should not break local gameplay
    }
  }
}

export function getRank(xp) {
  let current = RANKS[0];
  let next = RANKS[1] || null;
  for (let i = 0; i < RANKS.length; i++) {
    if (xp >= RANKS[i].minXp) {
      current = RANKS[i];
      next = RANKS[i + 1] || null;
    }
  }
  return { current, next };
}

export function updateStreak(state) {
  const today = todayKey();
  if (state.lastActiveDate === today) return state;
  if (state.lastActiveDate) {
    const prev = new Date(`${state.lastActiveDate}T00:00:00`);
    const curr = new Date(`${today}T00:00:00`);
    const diffDays = Math.round((curr - prev) / (1000 * 60 * 60 * 24));
    state.streak = diffDays === 1 ? state.streak + 1 : 1;
  } else {
    state.streak = 1;
  }
  state.lastActiveDate = today;
  return state;
}

export function awardXP({ firstTake = false, usedHint = false, bonus = 0 } = {}) {
  const state = loadState();
  updateStreak(state);
  const earned = 10 + (usedHint ? 0 : 5) + (firstTake ? 5 : 0) + bonus;
  state.xp += earned;
  if (firstTake && !state.badges.includes('first-take')) {
    state.badges.push('first-take');
  }
  saveState(state);
  emitTelemetry({ kind: 'xp', earned, firstTake, usedHint, bonus });
  return { earned, state };
}

export function spendHintXP(cost = 5) {
  const state = loadState();
  const amount = Math.max(0, Number(cost) || 0);
  if (state.xp < amount) return { ok: false, state };
  state.xp = Math.max(0, state.xp - amount);
  state.stats = {
    ...(state.stats || {}),
    hintXpSpent: (Number(state.stats?.hintXpSpent) || 0) + amount
  };
  writeXpSpendDirty(true);
  saveState(state, { immediateSync: true });
  emitTelemetry({ kind: 'hint', cost: amount });
  return { ok: true, state };
}

export function grantBadge(badgeId) {
  const state = loadState();
  if (!state.badges.includes(badgeId)) {
    state.badges.push(badgeId);
    saveState(state);
  }
  return state;
}

export function recordSceneCompletion(moduleKey, sceneIndex, takesUsed, reelsRemaining) {
  const state = loadState();
  updateStreak(state);
  const mod = state.modules[moduleKey];
  if (!mod) return state;
  const stars = takesUsed <= 1 ? 3 : takesUsed === 2 ? 2 : 1;
  const prevStars = mod.stars[sceneIndex] || 0;
  mod.stars[sceneIndex] = Math.max(prevStars, stars);
  if (sceneIndex + 1 > (mod.unlockedScene || 0)) {
    mod.unlockedScene = sceneIndex + 1;
  }
  if (reelsRemaining === 3 && !state.badges.includes('no-reels-lost')) {
    state.badges.push('no-reels-lost');
  }
  if (stars === 3 && !state.badges.includes('premiere')) {
    state.badges.push('premiere');
  }
  if (moduleKey === 'html') {
    state.stats.htmlScenesDone += 1;
    if (!state.badges.includes('tag-titan')) state.badges.push('tag-titan');
  }
  if (moduleKey === 'css') {
    state.stats.cssScenesDone += 1;
    if (!state.badges.includes('style-star')) state.badges.push('style-star');
  }
  if (moduleKey === 'forms') {
    state.stats.formsSolved += 1;
    if (!state.badges.includes('form-wizard')) state.badges.push('form-wizard');
  }
  saveState(state);
  emitTelemetry({ kind: 'scene', moduleKey, sceneIndex, stars, xp: state.xp });
  return { state, stars };
}

export function recordJsSolve(kind, itemId) {
  const state = loadState();
  updateStreak(state);
  if (kind === 'scope') {
    if (!state.modules.jsScope.solvedIds.includes(itemId)) {
      state.modules.jsScope.solvedIds.push(itemId);
      state.stats.scopeSolved = state.modules.jsScope.solvedIds.length;
    }
    if (state.stats.scopeSolved >= 10 && !state.badges.includes('scope-master')) {
      state.badges.push('scope-master');
    }
  } else if (kind === 'func') {
    if (!state.modules.jsFunc.solvedIds.includes(itemId)) {
      state.modules.jsFunc.solvedIds.push(itemId);
      state.stats.functionsSolved = state.modules.jsFunc.solvedIds.length;
    }
    if (state.stats.functionsSolved >= 5 && !state.badges.includes('workshop-auteur')) {
      state.badges.push('workshop-auteur');
    }
  } else if (state.modules[kind]) {
    if (!state.modules[kind].solvedIds.includes(itemId)) {
      state.modules[kind].solvedIds.push(itemId);
    }
    const count = state.modules[kind].solvedIds.length;
    if (kind === 'jsPopups' && count >= 5 && !state.badges.includes('popup-pro')) state.badges.push('popup-pro');
    if (kind === 'jsEvents' && count >= 5 && !state.badges.includes('event-director')) state.badges.push('event-director');
    if (kind === 'jsDom' && count >= 5 && !state.badges.includes('dom-surgeon')) state.badges.push('dom-surgeon');
    if (kind === 'jsCore' && count >= 10 && !state.badges.includes('core-complete')) state.badges.push('core-complete');
    if (kind === 'jsBrowser' && count >= 5 && !state.badges.includes('async-ace')) state.badges.push('async-ace');
  }
  saveState(state);
  emitTelemetry({ kind: 'solve', moduleKey: kind, itemId });
  return state;
}

export function awardTrackXP(trackStatKey, { firstTake = false, usedHint = false, bonus = 0 } = {}) {
  const { earned } = awardXP({ firstTake, usedHint, bonus });
  const state = loadState();
  if (trackStatKey && typeof state.stats[trackStatKey] === 'number') {
    state.stats[trackStatKey] += earned;
    saveState(state);
  }
  return { earned, state };
}

export function saveModuleProgress(moduleKey, patch) {
  const state = loadState();
  if (!state.modules[moduleKey]) return state;
  state.modules[moduleKey] = { ...state.modules[moduleKey], ...patch };
  saveState(state);
  return state;
}

export function saveSceneProgress(moduleKey, sceneIdx, itemIdx) {
  const state = loadState();
  const mod = state.modules[moduleKey];
  if (!mod) return state;
  const sp = { ...(mod.sceneProgress || {}), [sceneIdx]: itemIdx };
  state.modules[moduleKey] = {
    ...mod,
    currentScene: sceneIdx,
    currentItem: itemIdx,
    sceneProgress: sp
  };
  saveState(state);
  return state;
}

export function toggleSound() {
  const state = loadState();
  state.soundEnabled = !state.soundEnabled;
  saveState(state);
  return state.soundEnabled;
}

export function toggleTheme() {
  const state = loadState();
  state.theme = state.theme === 'light' ? 'dark' : 'light';
  writeThemePref(state.theme, { dirty: true });
  saveState(state);
  return state.theme;
}

export function resetAllProgress() {
  const fresh = defaultState();
  saveState(fresh);
  return fresh;
}

export function exportProgressJson() {
  return JSON.stringify(loadState(), null, 2);
}

export function importProgressJson(text) {
  const parsed = JSON.parse(text);
  const migrated = migrateState(parsed);
  saveState(migrated);
  return migrated;
}
