/** What the app remembers on the phone between runs. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

export const SERVER_KEY = 'line.server';
export const TIP_KEY = 'line.tipDismissed';
const SESSION_KEY = 'line.session';
const OLD_KEYS = ['line.name', 'line.passcode']; // from the version that had a shared passcode

/** Saved sign-in, so the app can open straight onto a ringing call. */
export async function saveSession(username: string, token: string) {
  try {
    await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify({ username, token }));
  } catch {
    // not saved: the person signs in again next time
  }
}

export async function clearSession() {
  try {
    await SecureStore.deleteItemAsync(SESSION_KEY);
    for (const k of OLD_KEYS) await SecureStore.deleteItemAsync(k);
  } catch {
    // ignore
  }
}

export async function loadSession(): Promise<{ username: string; token: string } | null> {
  try {
    const raw = await SecureStore.getItemAsync(SESSION_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    return typeof v.username === 'string' && typeof v.token === 'string' ? v : null;
  } catch {
    return null;
  }
}

export async function saveServer(server: string) {
  await AsyncStorage.setItem(SERVER_KEY, server).catch(() => {});
}

export async function loadServer(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(SERVER_KEY);
  } catch {
    return null;
  }
}
