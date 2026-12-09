import { useEffect, useState } from 'react';
import { MOCK_REPLAY_CLIPS } from '../../shared/mock/fixtures';
import { Mark } from '../../shared/icons';
import { flagLabel } from './summary';

const REPLAY_INTERVAL_MS = 4800;

export function ReplayPanel({ onExit }: { onExit: () => void }) {
  const clips = MOCK_REPLAY_CLIPS;
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [videoMissing, setVideoMissing] = useState(false);
  const clip = clips[index];

  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      setIndex((value) => (value + 1) % clips.length);
    }, REPLAY_INTERVAL_MS);
    return () => clearTimeout(timer);
  }, [playing, index, clips.length]);

  return (
    <main className="clinician-layout">
      <header className="app-header">
        <a className="wordmark" href="/clinician">
          <Mark />
          手语问诊
        </a>
        <div className="header-actions">
          <span className="mock-label">演示数据</span>
          <button onClick={onExit}>退出回放</button>
        </div>
      </header>
      <div className="session-heading">
        <div>
          <h1>CSL-Clinic 演示回放</h1>
          <p>只读回放，不写入真实会话，可用于现场长陈述与弱网兜底。</p>
        </div>
        <span className="connection">
          第 {index + 1} / {clips.length} 段
        </span>
      </div>
      <div className="replay-body">
        <section className="replay-stage" aria-label="演示视频">
          {videoMissing ? (
            <p className="replay-placeholder">
              演示视频待接入：将 CSL-Clinic 片段放到 web/public/replay/csl-clinic.mp4 后即可播放。
            </p>
          ) : (
            <video
              className="replay-video"
              src="/replay/csl-clinic.mp4"
              controls
              onError={() => setVideoMissing(true)}
            />
          )}
          <div className="replay-controls">
            <button onClick={() => setIndex((value) => (value - 1 + clips.length) % clips.length)}>
              上一段
            </button>
            <button className="primary" onClick={() => setPlaying((value) => !value)}>
              {playing ? '暂停' : '播放'}
            </button>
            <button onClick={() => setIndex((value) => (value + 1) % clips.length)}>下一段</button>
          </div>
        </section>
        <section className="replay-reading" aria-label="当前回放片段">
          <p className="replay-meta">
            <span>
              录制 {clip.streamOrder} / 片段 {clip.sequence}
            </span>
            <span>来源：演示回放</span>
          </p>
          <h2 className="phrase">{clip.correctedText || clip.rawText}</h2>
          {clip.rawText && (
            <div className="raw">
              <span>识别原文</span>
              <p>{clip.rawText}</p>
            </div>
          )}
          {clip.reviewFlags.length > 0 && (
            <p className="attention">
              需核对：{clip.reviewFlags.map((flag) => flagLabel(flag)).join('、')}
            </p>
          )}
          <ol className="replay-list">
            {clips.map((item, itemIndex) => (
              <li key={item.clipId}>
                <button
                  className="clip-row"
                  aria-pressed={itemIndex === index}
                  onClick={() => setIndex(itemIndex)}
                >
                  <span className="clip-number">
                    {item.streamOrder}-{item.sequence}
                  </span>
                  <span className="clip-text">{item.correctedText || item.rawText}</span>
                  <span className="clip-status">演示数据</span>
                </button>
              </li>
            ))}
          </ol>
          <p className="replay-usage">
            样本来源：CSL-Clinic 公开数据集。仅用于现场演示与弱网兜底，不得冒充实拍识别结果；
            回放数据不写入 MySQL，不参与真实复核。
          </p>
        </section>
      </div>
      <footer className="session-footer">
        <span>CSL-Clinic 样本仅用于演示</span>
        <span>不写入 MySQL，不参与真实复核</span>
      </footer>
    </main>
  );
}
