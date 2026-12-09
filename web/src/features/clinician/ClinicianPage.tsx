import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { createSession, getSnapshot, reviewClip } from '../../shared/api/http';
import { connectLive, type LiveChannel } from '../../shared/api/live';
import type { Clip, SessionCredential, Snapshot } from '../../shared/api/types';
import { Mark } from '../../shared/icons';
import { mergeClips, mergeSnapshot } from '../../shared/merge';
import { MOCK_CREATED, MOCK_SNAPSHOT } from '../../shared/mock/fixtures';
import { errorMessage, loadSession, saveSession } from '../../shared/session';
import { ReplayPanel } from './ReplayPanel';
import { flagLabel, summarizeClips } from './summary';

/** 仅开发环境生效的离线预览：/clinician?mock=1，默认仍连真实 /api。 */
const MOCK_PREVIEW =
  import.meta.env.DEV && new URLSearchParams(location.search).get('mock') === '1';

const statusNames: Record<Clip['status'], string> = {
  queued: '等待处理',
  recognizing: '识别中',
  correcting: '整理中',
  completed: '已完成',
  failed: '处理失败',
};
const reviewNames: Record<Clip['reviewStatus'], string> = {
  pending: '待核对',
  confirmed: '已核对',
  repeat_requested: '需要重述',
};

function Pairing({ token }: { token: string }) {
  const url = new URL('/patient', location.origin);
  url.hash = new URLSearchParams({ pair: token }).toString();
  const link = url.href;
  const [image, setImage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(link, { width: 208, margin: 2 })
      .then((data) => {
        if (active) setImage(data);
      })
      .catch((caught: unknown) => {
        if (active) setError(errorMessage(caught));
      });
    return () => {
      active = false;
    };
  }, [link]);
  return (
    <section className="pairing">
      <div>
        {image ? (
          <img src={image} alt="患者加入本次问诊的二维码" width="208" height="208" />
        ) : (
          <p role="status">正在生成二维码</p>
        )}
      </div>
      <div>
        <h2>等待患者加入</h2>
        <p>手机扫码后，点击「加入问诊」。</p>
        <a className="text-link" href={link} target="_blank" rel="noreferrer">
          打开患者页
        </a>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}

function ReviewEditor({
  clip,
  token,
  mock,
  onSaved,
}: {
  clip: Clip;
  token: string;
  mock?: boolean;
  onSaved: (clip: Clip) => void;
}) {
  const [note, setNote] = useState(clip.reviewNote);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function save(reviewStatus: 'confirmed' | 'repeat_requested') {
    if (mock) {
      onSaved({
        ...clip,
        reviewStatus,
        reviewNote: note,
        version: clip.version + 1,
      });
      return;
    }
    setSaving(true);
    setError('');
    try {
      onSaved(await reviewClip(clip.clipId, token, { reviewStatus, reviewNote: note }));
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="review">
      <h2>医护复核</h2>
      <p>与患者确认后，记录核对结果。</p>
      <label htmlFor="review-note">复核备注</label>
      <textarea
        id="review-note"
        value={note}
        onChange={(event) => setNote(event.target.value)}
        maxLength={2000}
        disabled={clip.status !== 'completed' || saving}
        placeholder="记录核对结果"
      />
      <div className="review-actions">
        <button
          className="primary"
          disabled={clip.status !== 'completed' || saving}
          onClick={() => void save('confirmed')}
        >
          {saving ? '正在保存' : '已核对'}
        </button>
        <button
          disabled={clip.status !== 'completed' || saving}
          onClick={() => void save('repeat_requested')}
        >
          请患者重述
        </button>
      </div>
      <p className="review-state" role="status">
        {reviewNames[clip.reviewStatus]}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

export function ClinicianPage() {
  const currentClip = useRef<HTMLElement>(null);
  const [session, setSession] = useState<SessionCredential | null>(() =>
    MOCK_PREVIEW
      ? {
          sessionId: MOCK_CREATED.sessionId,
          token: MOCK_CREATED.clinicianToken,
          pairToken: MOCK_CREATED.pairToken,
        }
      : loadSession('clinician'),
  );
  const [snapshot, setSnapshot] = useState<Snapshot | null>(() =>
    MOCK_PREVIEW ? MOCK_SNAPSHOT : null,
  );
  const [selectedId, setSelectedId] = useState<string | null>(() =>
    MOCK_PREVIEW ? (MOCK_SNAPSHOT.clips[0]?.clipId ?? null) : null,
  );
  const [connection, setConnection] = useState<'connecting' | 'connected' | 'error'>(
    MOCK_PREVIEW ? 'connected' : 'connecting',
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [replay, setReplay] = useState(false);
  useEffect(() => {
    if (!session || MOCK_PREVIEW) return;
    let active = true;
    let live: LiveChannel | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function acceptSnapshot(value: Snapshot) {
      if (!active) return;
      setSnapshot((previous) => mergeSnapshot(previous, value));
      setSelectedId((previous) => previous ?? value.clips[0]?.clipId ?? null);
    }
    async function open() {
      try {
        const channel = await connectLive(session!.sessionId, session!.token, (event) => {
          if (!active) return;
          if (event.type === 'session.snapshot') acceptSnapshot(event.session);
          if (event.type === 'clip.updated') {
            setSnapshot((previous) =>
              previous
                ? { ...previous, clips: mergeClips(previous.clips, [event.clip]) }
                : previous,
            );
            setSelectedId((previous) => previous ?? event.clip.clipId);
          }
        });
        if (!active) {
          channel.close();
          return;
        }
        live = channel;
        channel.onClose((message) => {
          if (!active) return;
          setConnection('error');
          setError(message);
          timer = setTimeout(() => {
            if (active) void open();
          }, 1500);
        });
        setConnection('connected');
        setError('');
        acceptSnapshot(await getSnapshot(session!.sessionId, session!.token));
      } catch (caught) {
        if (active) {
          setConnection('error');
          setError(errorMessage(caught));
        }
      }
    }
    void open();
    return () => {
      active = false;
      clearTimeout(timer);
      live?.close();
    };
  }, [session, retry]);
  async function create() {
    if (MOCK_PREVIEW) {
      setSnapshot(MOCK_SNAPSHOT);
      setSelectedId(MOCK_SNAPSHOT.clips[0]?.clipId ?? null);
      setError('');
      return;
    }
    if (session && !window.confirm('新建后将切换当前会话，尚未保存的复核备注不会保留。继续吗？'))
      return;
    setBusy(true);
    setError('');
    try {
      const created = await createSession();
      const next = {
        sessionId: created.sessionId,
        token: created.clinicianToken,
        pairToken: created.pairToken,
      };
      saveSession('clinician', next);
      setSnapshot(null);
      setSelectedId(null);
      setConnection('connecting');
      setSession(next);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }
  if (replay) return <ReplayPanel onExit={() => setReplay(false)} />;
  const clips = snapshot?.clips ?? [];
  const summary = summarizeClips(clips);
  const usingMock = MOCK_PREVIEW || clips.some((clip) => clip.source === 'mock');
  const sourceLabel = MOCK_PREVIEW
    ? 'Mock 演示'
    : clips.length === 0
      ? '等待会话'
      : [
          ...new Set(
            clips.map((clip) =>
              clip.source === 'mock'
                ? '模拟识别'
                : clip.source === 'replay'
                  ? '演示回放'
                  : '实拍识别',
            ),
          ),
        ].join(' / ');
  const selected = clips.find((clip) => clip.clipId === selectedId) ?? clips[0];
  const recording = snapshot?.streams.some((stream) => stream.state === 'recording');
  const lastStream = snapshot?.streams.at(-1);
  return (
    <main className="clinician-layout">
      <header className="app-header">
        <a className="wordmark" href="/clinician">
          <Mark />
          手语问诊
        </a>
        <div className="header-actions">
          <span className={usingMock ? 'mock-label' : 'source-label'}>{sourceLabel}</span>
          <button onClick={() => setReplay(true)}>演示回放</button>
          {session && (
            <button disabled={busy} onClick={() => void create()}>
              新建会话
            </button>
          )}
        </div>
      </header>
      {!session ? (
        <section className="welcome">
          <h1>开始一次问诊</h1>
          <p>创建会话后，患者扫码加入。</p>
          <button className="primary" disabled={busy} onClick={() => void create()}>
            {busy ? '正在创建' : '创建会话'}
          </button>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </section>
      ) : (
        <>
          <div className="session-heading">
            <div>
              <h1>当前问诊</h1>
              <p>普通问诊 / 急诊核对</p>
            </div>
            <span className="connection" role="status">
              {connection === 'error'
                ? '连接中断'
                : connection === 'connecting'
                  ? '正在连接'
                  : recording
                    ? '患者正在录制'
                    : snapshot?.paired
                      ? '患者已加入'
                      : '等待配对'}
            </span>
          </div>
          {snapshot && clips.length > 0 && (
            <section className="triage" aria-label="急诊核对摘要">
              <div className="triage-head">
                <h2>急诊核对</h2>
                <div className="triage-metrics">
                  <span className="triage-metric">
                    待核对 <strong>{summary.pending}</strong> 段
                  </span>
                  <span className="triage-metric">
                    过敏 <strong>{summary.allergy.length}</strong> 段
                  </span>
                  <span className="triage-metric">
                    用药 <strong>{summary.medication.length}</strong> 段
                  </span>
                  <span className="triage-metric">
                    否定 <strong>{summary.negation}</strong> 段
                  </span>
                  <span className="triage-metric">
                    时间 <strong>{summary.time}</strong> 段
                  </span>
                  <span className="triage-metric">
                    拒识/低置信 <strong>{summary.uncertain.length}</strong> 段
                  </span>
                </div>
              </div>
              {summary.allergy.length > 0 && (
                <div className="triage-list">
                  {summary.allergy.map((clip) => (
                    <button
                      key={clip.clipId}
                      className="triage-item"
                      onClick={() => {
                        setSelectedId(clip.clipId);
                        currentClip.current?.scrollIntoView({ block: 'start' });
                      }}
                    >
                      过敏 {clip.streamOrder}-{clip.sequence}：
                      {clip.correctedText || clip.rawText || '待识别'}
                    </button>
                  ))}
                </div>
              )}
              {summary.medication.length > 0 && (
                <div className="triage-list">
                  {summary.medication.map((clip) => (
                    <button
                      key={clip.clipId}
                      className="triage-item"
                      onClick={() => {
                        setSelectedId(clip.clipId);
                        currentClip.current?.scrollIntoView({ block: 'start' });
                      }}
                    >
                      用药 {clip.streamOrder}-{clip.sequence}：
                      {clip.correctedText || clip.rawText || '待识别'}
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}
          {error && (
            <div className="connection-error" role="alert">
              <p>{error}</p>
              <button onClick={() => setRetry((value) => value + 1)}>重新连接</button>
            </div>
          )}
          {!snapshot && !error && (
            <section className="loading" aria-label="正在读取会话">
              <div />
              <div />
              <div />
            </section>
          )}
          {snapshot && !snapshot.paired && session.pairToken && (
            <Pairing token={session.pairToken} />
          )}
          {snapshot?.paired && !selected && (
            <section className="waiting">
              <h2>{recording ? '正在接收视频' : '等待患者开始录制'}</h2>
              <p>
                {recording
                  ? '首段处理完成后将在这里显示。'
                  : lastStream?.state === 'interrupted'
                    ? '上次录制已中断，请在手机重新开始。'
                    : '在手机点击「开始录制」。'}
              </p>
            </section>
          )}
          {selected && (
            <div className="desk">
              <figure ref={currentClip} className="reading" aria-label="当前片段">
                <p className="reading-kicker">当前片段</p>
                <figcaption className="reading-meta">
                  <span>
                    录制 {selected.streamOrder} / 片段 {selected.sequence}
                  </span>
                  <span>
                    {selected.status === 'completed'
                      ? reviewNames[selected.reviewStatus]
                      : statusNames[selected.status]}
                  </span>
                </figcaption>
                <h2 className="phrase">
                  {selected.correctedText || selected.rawText || statusNames[selected.status]}
                </h2>
                {selected.rawText && (
                  <div className="raw">
                    <span>识别原文</span>
                    <p>{selected.rawText}</p>
                  </div>
                )}
                {selected.reviewFlags.length > 0 && (
                  <p className="attention">
                    需核对：{selected.reviewFlags.map((flag) => flagLabel(flag)).join('、')}
                  </p>
                )}
                {selected.error && (
                  <p className="error" role="alert">
                    {selected.error}
                  </p>
                )}
                <p className="source-note">
                  来源：
                  {selected.source === 'mock'
                    ? '模拟识别'
                    : selected.source === 'replay'
                      ? '演示回放'
                      : '实拍识别'}
                </p>
              </figure>
              <ReviewEditor
                key={selected.clipId}
                clip={selected}
                token={session.token}
                mock={MOCK_PREVIEW}
                onSaved={(saved) =>
                  setSnapshot((previous) =>
                    previous
                      ? { ...previous, clips: mergeClips(previous.clips, [saved]) }
                      : previous,
                  )
                }
              />
              <section className="history">
                <h2>
                  问诊记录 <span className="history-count">{clips.length}</span>
                </h2>
                <div className="clip-list">
                  {clips.map((clip) => (
                    <button
                      key={clip.clipId}
                      className="clip-row"
                      aria-pressed={selected.clipId === clip.clipId}
                      onClick={() => {
                        setSelectedId(clip.clipId);
                        currentClip.current!.scrollIntoView({ block: 'start' });
                      }}
                    >
                      <span className="clip-number">
                        {clip.streamOrder}-{clip.sequence}
                      </span>
                      <span className="clip-text">
                        {clip.correctedText || clip.rawText || statusNames[clip.status]}
                      </span>
                      <span className="clip-status">
                        {clip.status === 'completed'
                          ? reviewNames[clip.reviewStatus]
                          : statusNames[clip.status]}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            </div>
          )}
          <footer className="session-footer">
            <span>结果随片段更新</span>
            <span>
              {lastStream?.state === 'interrupted'
                ? '录制已中断，已入队片段继续处理'
                : 'Mock 识别，不调用外部模型'}
            </span>
          </footer>
        </>
      )}
    </main>
  );
}
