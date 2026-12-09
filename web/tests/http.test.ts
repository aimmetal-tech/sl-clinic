import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSession } from '../src/shared/api/http';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('api error messages', () => {
  it('reports the status when an error response has no body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 502 })),
    );
    await expect(createSession()).rejects.toThrow('请求失败（502）');
  });

  it('reports a friendly message when the backend returns an empty body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 200 })),
    );
    await expect(createSession()).rejects.toThrow('服务返回空响应，请确认后端已启动');
  });

  it('uses the backend detail message when present', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ detail: '会话不存在' }), {
            status: 404,
            headers: { 'Content-Type': 'application/json' },
          }),
      ),
    );
    await expect(createSession()).rejects.toThrow('会话不存在');
  });
});
