import { deserializeSession, serializeSession } from './sessionStorageData';

const SESSION_STORAGE_KEY = 'konnectx.auth.session.v1';

export async function readPersistedSession() {
  return deserializeSession(globalThis.localStorage.getItem(SESSION_STORAGE_KEY));
}

export async function writePersistedSession(session) {
  globalThis.localStorage.setItem(SESSION_STORAGE_KEY, serializeSession(session));
}

export async function clearPersistedSession() {
  globalThis.localStorage.removeItem(SESSION_STORAGE_KEY);
}
