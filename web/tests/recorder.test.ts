import { describe, expect, it, vi } from 'vitest';
import {
  RecordingController,
  type RecorderDevice,
  type RecordingState,
} from '../src/features/patient/recorder';
import type { LiveChannel } from '../src/shared/api/live';
import type { ClientEvent, ServerEvent } from '../src/shared/api/types';

function setup() {
  const sent: (ClientEvent | Blob)[] = [];
  const waits = new Map<string, (value: unknown) => void>();
  let onClose: (message: string) => void = () => {};
  let buffered = 0;
  const close = vi.fn();
  const channel: LiveChannel = {
    get bufferedAmount() {
      return buffered;
    },
    send(data) {
      sent.push(data);
      if (!(data instanceof Blob) && data.type === 'recording.start')
        waits.get('recording.started')!({ type: 'recording.started', streamId: 'stream' });
      if (!(data instanceof Blob) && data.type === 'recording.stop')
        waits.get('recording.stopped')!({ type: 'recording.stopped', streamId: 'stream' });
    },
    waitFor<K extends ServerEvent['type']>(type: K) {
      return new Promise<Extract<ServerEvent, { type: K }>>((resolve) => {
        waits.set(type, (value) => resolve(value as Extract<ServerEvent, { type: K }>));
      });
    },
    close,
    onClose(callback) {
      onClose = callback;
    },
  };
  const stopTrack = vi.fn();
  const media = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream;
  const recorder: RecorderDevice = {
    state: 'inactive',
    mimeType: 'video/webm',
    ondataavailable: null,
    onstop: null,
    onerror: null,
    start: vi.fn(function (this: RecorderDevice) {
      Object.assign(this, { state: 'recording' });
    }),
    stop() {
      Object.assign(this, { state: 'inactive' });
      queueMicrotask(() => {
        emit('tail');
        recorder.onstop?.call(recorder as MediaRecorder, new Event('stop'));
      });
    },
  };
  function emit(text: string) {
    recorder.ondataavailable?.call(
      recorder as MediaRecorder,
      { data: new Blob([text]) } as BlobEvent,
    );
  }
  const onState = vi.fn<(state: RecordingState, error?: string) => void>();
  const deps = {
    getMedia: vi.fn(async () => media),
    connect: vi.fn(async () => channel),
    createRecorder: vi.fn(() => recorder),
    onState,
    onPreview: vi.fn(),
  };
  const controller = new RecordingController(deps);
  return {
    controller,
    deps,
    recorder,
    sent,
    stopTrack,
    close,
    onState,
    emit,
    disconnect: () => onClose('连接已中断'),
    congest: () => {
      buffered = 5 * 1024 * 1024;
    },
    channel,
    media,
  };
}

describe('recording lifecycle', () => {
  it('sends final bytes before recording.stop and releases resources', async () => {
    const f = setup();
    await f.controller.start();
    f.emit('first');
    f.controller.stop();
    await vi.waitFor(() => expect(f.onState).toHaveBeenLastCalledWith('idle', undefined));
    expect(f.recorder.start).toHaveBeenCalledWith(1000);
    expect(f.sent.map((data) => (data instanceof Blob ? 'blob' : data.type))).toEqual([
      'recording.start',
      'blob',
      'blob',
      'recording.stop',
    ]);
    expect(await (f.sent[2] as Blob).text()).toBe('tail');
    expect(f.stopTrack).toHaveBeenCalledOnce();
    expect(f.close).toHaveBeenCalledOnce();
  });
  it('cleans a connection that resolves after camera permission failed', async () => {
    const f = setup();
    let connected!: (value: LiveChannel) => void;
    f.deps.getMedia.mockRejectedValue(new Error('摄像头权限被拒绝'));
    f.deps.connect.mockImplementation(
      () =>
        new Promise((resolve) => {
          connected = resolve;
        }),
    );
    await f.controller.start();
    connected(f.channel);
    await Promise.resolve();
    expect(f.onState).toHaveBeenLastCalledWith('error', '摄像头权限被拒绝');
    expect(f.close).toHaveBeenCalledOnce();
    expect(f.deps.createRecorder).not.toHaveBeenCalled();
  });
  it('stops the camera when the upload connection breaks', async () => {
    const f = setup();
    await f.controller.start();
    f.disconnect();
    await Promise.resolve();
    expect(f.stopTrack).toHaveBeenCalledOnce();
    expect(f.onState).toHaveBeenLastCalledWith('error', '连接已中断');
    expect(f.sent).toHaveLength(1);
  });
  it('interrupts on backpressure without adding more binary data', async () => {
    const f = setup();
    await f.controller.start();
    f.congest();
    f.emit('backlog');
    await Promise.resolve();
    expect(f.stopTrack).toHaveBeenCalledOnce();
    expect(f.sent).toHaveLength(1);
    expect(f.onState.mock.lastCall?.[0]).toBe('error');
  });
  it('releases a late camera grant after the component unmounts', async () => {
    const f = setup();
    let granted!: (value: MediaStream) => void;
    f.deps.getMedia.mockImplementation(
      () =>
        new Promise((resolve) => {
          granted = resolve;
        }),
    );
    const starting = f.controller.start();
    f.controller.destroy();
    granted(f.media);
    await starting;
    expect(f.stopTrack).toHaveBeenCalledOnce();
    expect(f.close).toHaveBeenCalledOnce();
    expect(f.onState).toHaveBeenCalledTimes(1);
  });
});
