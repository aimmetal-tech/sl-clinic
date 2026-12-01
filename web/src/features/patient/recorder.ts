import type { LiveChannel } from '../../shared/api/live';
import { errorMessage } from '../../shared/session';

export type RecordingState = 'idle' | 'starting' | 'recording' | 'stopping' | 'error';
export type RecorderDevice = Pick<
  MediaRecorder,
  'mimeType' | 'state' | 'start' | 'stop' | 'ondataavailable' | 'onstop' | 'onerror'
>;
type Dependencies = {
  getMedia: () => Promise<MediaStream>;
  connect: () => Promise<LiveChannel>;
  createRecorder: (stream: MediaStream) => RecorderDevice;
  onState: (state: RecordingState, error?: string) => void;
  onPreview: (stream: MediaStream | null) => void;
};

export class RecordingController {
  private generation = 0;
  private media: MediaStream | null = null;
  private channel: LiveChannel | null = null;
  private recorder: RecorderDevice | null = null;
  private streamId = '';
  private state: RecordingState = 'idle';
  private disposed = false;
  constructor(private deps: Dependencies) {}

  private publish(state: RecordingState, error?: string) {
    this.state = state;
    if (!this.disposed) this.deps.onState(state, error);
  }
  private release() {
    this.generation++;
    if (this.recorder?.state === 'recording') this.recorder.stop();
    this.media?.getTracks().forEach((track) => track.stop());
    this.channel?.close();
    this.recorder = null;
    this.media = null;
    this.channel = null;
    if (!this.disposed) this.deps.onPreview(null);
  }
  private fail(error: unknown) {
    this.publish('error', errorMessage(error));
    this.release();
  }
  async start() {
    if (this.state === 'starting' || this.state === 'recording' || this.state === 'stopping')
      return;
    this.publish('starting');
    const generation = ++this.generation;
    try {
      const [media, channel] = await Promise.all([
        this.deps.getMedia().then((stream) => {
          if (generation !== this.generation) {
            stream.getTracks().forEach((track) => track.stop());
            throw new Error('录制已取消');
          }
          this.media = stream;
          return stream;
        }),
        this.deps.connect().then((socket) => {
          if (generation !== this.generation) {
            socket.close();
            throw new Error('录制已取消');
          }
          this.channel = socket;
          return socket;
        }),
      ]);
      if (this.disposed) {
        this.release();
        return;
      }
      channel.onClose((message) => {
        if (generation === this.generation && this.state !== 'stopping')
          this.fail(new Error(message));
      });
      const recorder = this.deps.createRecorder(media);
      this.recorder = recorder;
      const started = channel.waitFor('recording.started');
      channel.send({ type: 'recording.start', mimeType: recorder.mimeType });
      this.streamId = (await started).streamId;
      if (generation !== this.generation) return;
      recorder.ondataavailable = ({ data }) => {
        if (generation !== this.generation || data.size === 0) return;
        if (channel.bufferedAmount > 4 * 1024 * 1024) {
          this.fail(new Error('视频发送积压，录制已中断，请检查网络后重新开始'));
          return;
        }
        try {
          channel.send(data);
        } catch (error) {
          this.fail(error);
        }
      };
      recorder.onstop = () => {
        if (generation === this.generation) void this.finish(channel);
      };
      recorder.onerror = () => this.fail(new Error('浏览器录制失败，请重新开始'));
      this.deps.onPreview(media);
      recorder.start(1000);
      this.publish('recording');
    } catch (error) {
      if (generation === this.generation) this.fail(error);
    }
  }
  stop() {
    if (this.state !== 'recording') return;
    this.publish('stopping');
    this.recorder!.stop();
  }
  private async finish(channel: LiveChannel) {
    this.publish('stopping');
    try {
      const stopped = channel.waitFor('recording.stopped');
      channel.send({ type: 'recording.stop', streamId: this.streamId });
      await stopped;
      this.release();
      this.publish('idle');
    } catch (error) {
      this.fail(error);
    }
  }
  destroy() {
    this.disposed = true;
    this.release();
  }
}

export function browserRecorder(stream: MediaStream): RecorderDevice {
  if (!('MediaRecorder' in window))
    throw new Error('当前浏览器不支持视频录制，请使用较新的 Chrome 或 Safari');
  const mimeType = [
    'video/webm;codecs=vp8',
    'video/webm;codecs=vp9',
    'video/webm',
    'video/mp4',
  ].find((type) => MediaRecorder.isTypeSupported(type));
  if (!mimeType) throw new Error('当前浏览器不支持 WebM 或 MP4 录制');
  return new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 1_000_000 });
}
