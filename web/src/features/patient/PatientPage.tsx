import { useEffect, useRef, useState } from 'react';
import { joinSession } from '../../shared/api/http';
import { connectLive } from '../../shared/api/live';
import type { SessionCredential } from '../../shared/api/types';
import { CameraIcon } from '../../shared/icons';
import { errorMessage, loadSession, saveSession } from '../../shared/session';
import { browserRecorder, RecordingController, type RecordingState } from './recorder';

const labels: Record<RecordingState, string> = {
  idle: '准备好后，点击开始',
  starting: '正在连接摄像头',
  recording: '正在录制并上传',
  stopping: '正在发送最后片段',
  error: '录制已中断',
};

function Capture({ session }: { session: SessionCredential }) {
  const video = useRef<HTMLVideoElement>(null);
  const controller = useRef<RecordingController | null>(null);
  const [state, setState] = useState<RecordingState>('idle');
  const [error, setError] = useState('');
  useEffect(() => {
    const recording = new RecordingController({
      getMedia: () => {
        if (!navigator.mediaDevices?.getUserMedia)
          return Promise.reject(new Error('摄像头需要 HTTPS 或 localhost，请按真机联调说明连接'));
        return navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15 } },
          audio: false,
        });
      },
      connect: () => connectLive(session.sessionId, session.token),
      createRecorder: browserRecorder,
      onState(next, message) {
        setState(next);
        setError(message || '');
      },
      onPreview(stream) {
        if (video.current) video.current.srcObject = stream;
      },
    });
    controller.current = recording;
    return () => recording.destroy();
  }, [session.sessionId, session.token]);
  const active = state === 'recording' || state === 'stopping';
  return (
    <section className="patient-body">
      <div className="section-title">
        <h1>开始表达</h1>
        <span className="connection">已配对</span>
      </div>
      <div className="capture">
        <video
          ref={video}
          autoPlay
          muted
          playsInline
          hidden={!active}
          aria-label="摄像头实时预览"
          className="camera-video"
        />
        {!active && (
          <div className="camera-empty">
            <CameraIcon />
            <span>摄像头预览</span>
          </div>
        )}
      </div>
      <p className="record-status" role="status">
        {labels[state]}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button
        className="primary record-button"
        disabled={state === 'starting' || state === 'stopping'}
        onClick={() => {
          if (active) controller.current!.stop();
          else void controller.current!.start();
        }}
      >
        {active ? '结束录制' : state === 'starting' ? '正在连接' : '开始录制'}
      </button>
      <p className="source-note">Mock 演示：视频会上传，识别结果为模拟数据。</p>
    </section>
  );
}

export function PatientPage() {
  const [pairToken] = useState(() => new URLSearchParams(location.hash.slice(1)).get('pair'));
  const [session, setSession] = useState<SessionCredential | null>(() =>
    pairToken ? null : loadSession('patient'),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function join() {
    setBusy(true);
    setError('');
    try {
      const joined = await joinSession(pairToken!);
      const credential = { sessionId: joined.sessionId, token: joined.patientToken };
      saveSession('patient', credential);
      history.replaceState(null, '', location.pathname);
      setSession(credential);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="patient-layout">
      <header className="app-header">
        <a className="wordmark" href="/patient">
          手语问诊
        </a>
        <span className="mock-label">Mock 演示</span>
      </header>
      {session ? (
        <Capture session={session} />
      ) : (
        <section className="join-screen">
          <CameraIcon />
          <h1>{pairToken ? '加入本次问诊' : '扫码加入问诊'}</h1>
          {pairToken ? (
            <button className="primary" disabled={busy} onClick={() => void join()}>
              {busy ? '正在加入' : '加入问诊'}
            </button>
          ) : (
            <p>请扫描医生平板上的二维码。</p>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </section>
      )}
    </main>
  );
}
