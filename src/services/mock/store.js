import { ADMIN_EMAIL } from '../../auth/session.js';
import {
  DEFAULT_AT_RISK_THRESHOLDS,
  DEFAULT_INTEGRITY_THRESHOLDS,
  DEFAULT_RUBRIC,
  DEFAULT_TIMEZONE
} from '../metrics.js';

const DB_NAME = 'webtcinema_faculty_mock_v1';
const STORE_NAME = 'kv';
const STORE_KEY = 'faculty_db';

export function createEmptyStore() {
  return {
    classes: [],
    students: [],
    attempts: [],
    sceneProgress: [],
    activityDays: [],
    tasks: [],
    taskCompletions: [],
    notes: [],
    integrityDismissals: [],
    imports: [],
    previews: {},
    snapshots: [],
    faculty: [
      { id: 'fac-admin-1', name: 'Vasu', email: ADMIN_EMAIL, role: 'admin', active: true },
      { id: 'fac-2', name: 'Faculty Reviewer', email: 'faculty2@rguktn.ac.in', role: 'faculty', active: true }
    ],
    settings: {
      allowedDomain: 'rguktn.ac.in',
      domainExceptions: [],
      timezone: DEFAULT_TIMEZONE,
      inactivityDays: 3,
      atRiskThresholds: { ...DEFAULT_AT_RISK_THRESHOLDS },
      integrityThresholds: { ...DEFAULT_INTEGRITY_THRESHOLDS },
      leaderboardVisible: false,
      idleSignoutMinutes: 0,
      marksRubric: { ...DEFAULT_RUBRIC },
      autoRefreshSeconds: 30,
      googleSheetsConfig: {}
    },
    audit: []
  };
}

let memoryStore = null;
let loaded = false;

function openIdb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('No IndexedDB'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key) {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(key, value) {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const req = tx.objectStore(STORE_NAME).put(value, key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function getMockStore() {
  if (loaded && memoryStore) return memoryStore;
  try {
    const persisted = await idbGet(STORE_KEY);
    if (persisted && typeof persisted === 'object') {
      memoryStore = { ...createEmptyStore(), ...persisted };
      loaded = true;
      return memoryStore;
    }
  } catch {
    // Fallback to in-memory store in Node/Vitest or restricted browsers
  }
  memoryStore = createEmptyStore();
  loaded = true;
  return memoryStore;
}

export async function saveMockStore(next) {
  memoryStore = next;
  loaded = true;
  try {
    await idbSet(STORE_KEY, next);
  } catch {
    // Ignore IDB errors in Node/Vitest
  }
  return memoryStore;
}

export function resetMockStoreSync() {
  memoryStore = createEmptyStore();
  loaded = true;
  return memoryStore;
}
