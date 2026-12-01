import type { Clip, Created, Joined, Review, Snapshot } from './types';

async function request<T>(path: string, token?: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (!response.ok)
    throw new Error(typeof data.detail === 'string' ? data.detail : '请求失败，请重试');
  return data as T;
}
export const createSession = () => request<Created>('/api/sessions', undefined, {});
export const joinSession = (pairToken: string) =>
  request<Joined>('/api/sessions/join', undefined, { pairToken });
export const getSnapshot = (sessionId: string, token: string) =>
  request<Snapshot>(`/api/sessions/${sessionId}`, token);
export const reviewClip = (clipId: string, token: string, body: Review) =>
  request<Clip>(`/api/clips/${clipId}/review`, token, body);
