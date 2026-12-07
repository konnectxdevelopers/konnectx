import * as SecureStore from 'expo-secure-store';
import { deserializeSession, serializeSession } from './sessionStorageData';

const SESSION_STORAGE_KEY = 'konnectx.auth.session.v1';

export async function readPersistedSession() {
  return deserializeSession(await SecureStore.getItemAsync(SESSION_STORAGE_KEY));
}

export async function writePersistedSession(session) {
  await SecureStore.setItemAsync(SESSION_STORAGE_KEY, serializeSession(session));
}

export async function clearPersistedSession() {
  await SecureStore.deleteItemAsync(SESSION_STORAGE_KEY);
}
