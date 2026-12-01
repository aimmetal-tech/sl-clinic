import type { SessionCredential } from './api/types';

export function loadSession(role: 'patient' | 'clinician'): SessionCredential | null {
  const value = sessionStorage.getItem(`signclinic:${role}`);
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'sessionId' in parsed &&
      'token' in parsed &&
      typeof parsed.sessionId === 'string' &&
      typeof parsed.token === 'string'
    )
      return parsed as SessionCredential;
  } catch {
    /* A stale or edited browser-storage value cannot restore a session. */
  }
  sessionStorage.removeItem(`signclinic:${role}`);
  return null;
}
export function saveSession(role: 'patient' | 'clinician', credential: SessionCredential) {
  sessionStorage.setItem(`signclinic:${role}`, JSON.stringify(credential));
}
export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : '操作失败，请重试';
}
