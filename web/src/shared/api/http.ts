import type { Clip, Created, Health, Joined, Review, Snapshot } from './types';

async function request<T>(path: string, token?: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const detail =
      data && typeof data === 'object' && 'detail' in data && typeof data.detail === 'string'
        ? data.detail
        : `请求失败（${response.status}）`;
    throw new Error(detail);
  }
  if (data === null) throw new Error('服务返回空响应，请确认后端已启动');
  return data as T;
}
export const createSession = () => request<Created>('/api/sessions', undefined, {});
export const getHealth = () => request<Health>('/api/health');
export const joinSession = (pairToken: string) =>
  request<Joined>('/api/sessions/join', undefined, { pairToken });
export const getSnapshot = (sessionId: string, token: string) =>
  request<Snapshot>(`/api/sessions/${sessionId}`, token);
export const reviewClip = (clipId: string, token: string, body: Review) =>
  request<Clip>(`/api/clips/${clipId}/review`, token, body);
